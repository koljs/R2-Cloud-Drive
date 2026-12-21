// Minimal local test harness for worker.js: in-memory R2, SQLite-backed D1 and a Node HTTP bridge.
// No external dependencies. Run with Node 22+ (node:sqlite is built in).
import http from 'node:http';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Cloudflare Workers provides FixedLengthStream natively. Polyfill it for Node so local tests
// exercise the same exact-length enforcement that production uses for manifest downloads.
if (typeof globalThis.FixedLengthStream !== 'function') {
  globalThis.FixedLengthStream = class FixedLengthStream extends TransformStream {
    constructor(expectedLength) {
      let seen = 0;
      super({
        transform(chunk, controller) {
          seen += chunk.byteLength;
          if (seen > expectedLength) throw new Error(`FixedLengthStream overflow: ${seen}/${expectedLength}`);
          controller.enqueue(chunk);
        },
        flush() {
          if (seen !== expectedLength) throw new Error(`FixedLengthStream length mismatch: ${seen}/${expectedLength}`);
        }
      });
    }
  };
}

export const REPO_ROOT = path.resolve(__dirname, '..');

/** Load worker.js as an ES module (copy to .mjs so no package.json is required). */
export async function loadWorker() {
  const tmpDir = path.join(__dirname, '.tmp');
  await mkdir(tmpDir, { recursive: true });
  const target = path.join(tmpDir, 'worker-' + Date.now() + '.mjs');
  await copyFile(path.join(REPO_ROOT, 'worker.js'), target);
  try {
    const mod = await import(pathToFileURL(target).href + '?t=' + Date.now());
    return mod.default;
  } finally {
    await rm(target, { force: true }).catch(() => {});
  }
}

function normalizeBindValue(value) {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

class MockD1Statement {
  constructor(db, sql) {
    this.db = db;
    this.sql = String(sql);
    this.params = [];
  }
  bind(...params) {
    this.params = params.map(normalizeBindValue);
    return this;
  }
  _isSelect() {
    return /^\s*(SELECT|WITH|PRAGMA)\b/i.test(this.sql);
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
  }
  async first(column) {
    const row = this.db.prepare(this.sql).get(...this.params);
    if (!row) return null;
    if (column !== undefined) return row[column] ?? null;
    return { ...row };
  }
  async all() {
    const rows = this.db.prepare(this.sql).all(...this.params).map(row => ({ ...row }));
    return { success: true, results: rows, meta: { changes: 0 } };
  }
  async raw() {
    const stmt = this.db.prepare(this.sql);
    stmt.setReturnArrays?.(true);
    return stmt.all(...this.params);
  }
}

export class MemoryD1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
  }
  prepare(sql) {
    return new MockD1Statement(this.db, sql);
  }
  async batch(statements) {
    const results = [];
    for (const stmt of statements) {
      results.push(stmt._isSelect() ? await stmt.all() : await stmt.run());
    }
    return results;
  }
  async exec(sql) {
    this.db.exec(sql);
    return { count: 1 };
  }
}

function toBytes(value) {
  if (value == null) return new Uint8Array(0);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  if (typeof value === 'string') return new TextEncoder().encode(value);
  throw new TypeError('Unsupported R2 put value: ' + Object.prototype.toString.call(value));
}

async function bodyToBytes(body) {
  if (body == null) return new Uint8Array(0);
  if (body instanceof ReadableStream) {
    const chunks = [];
    let total = 0;
    const reader = body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        chunks.push(chunk);
        total += chunk.byteLength;
      }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
    return out;
  }
  return toBytes(body);
}

function streamFromBytes(bytes, chunkSize = 64 * 1024) {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.byteLength) { controller.close(); return; }
      const end = Math.min(bytes.byteLength, offset + chunkSize);
      controller.enqueue(bytes.slice(offset, end));
      offset = end;
    }
  });
}

function etagFor(bytes) {
  return createHash('sha1').update(bytes).digest('hex');
}

export class MemoryR2Bucket {
  constructor(name = 'bucket') {
    this.name = name;
    this.objects = new Map();
    this.uploads = new Map();
    this.ops = { get: 0, put: 0, head: 0, delete: 0, list: 0 };
  }

  _meta(obj) {
    return {
      key: obj.key,
      size: obj.bytes.byteLength,
      etag: obj.etag,
      uploaded: obj.uploaded,
      httpMetadata: { ...(obj.httpMetadata || {}) },
      customMetadata: { ...(obj.customMetadata || {}) }
    };
  }

  _bodyObject(obj, bytes) {
    return {
      ...this._meta(obj),
      body: streamFromBytes(bytes),
      async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
      async text() { return new TextDecoder().decode(bytes); },
      async json() { return JSON.parse(new TextDecoder().decode(bytes)); },
      async blob() { return new Blob([bytes]); }
    };
  }

  async head(key) {
    this.ops.head++;
    const obj = this.objects.get(String(key));
    return obj ? this._meta(obj) : null;
  }

  async get(key, options = {}) {
    this.ops.get++;
    const obj = this.objects.get(String(key));
    if (!obj) return null;
    const range = options?.range;
    if (range) {
      const offset = Math.max(0, Number(range.offset) || 0);
      const length = Math.max(0, Number(range.length ?? (obj.bytes.byteLength - offset)) || 0);
      const sliced = obj.bytes.slice(offset, Math.min(obj.bytes.byteLength, offset + length));
      return this._bodyObject(obj, sliced);
    }
    return this._bodyObject(obj, obj.bytes);
  }

  async put(key, value, options = {}) {
    this.ops.put++;
    const bytes = await bodyToBytes(value);
    const object = {
      key: String(key),
      bytes,
      etag: etagFor(bytes),
      uploaded: new Date(),
      httpMetadata: { ...(options?.httpMetadata || {}) },
      customMetadata: { ...(options?.customMetadata || {}) }
    };
    this.objects.set(object.key, object);
    return this._meta(object);
  }

  async delete(keys) {
    this.ops.delete++;
    const list = Array.isArray(keys) ? keys : [keys];
    for (const key of list) this.objects.delete(String(key));
  }

  async list(options = {}) {
    this.ops.list++;
    const prefix = String(options.prefix || '');
    const limit = Math.min(1000, Math.max(1, Number(options.limit || 1000)));
    const start = Number(options.cursor || 0) || 0;
    const keys = [...this.objects.keys()].filter(k => k.startsWith(prefix)).sort();
    const page = keys.slice(start, start + limit);
    const objects = page.map(k => {
      const obj = this.objects.get(k);
      const meta = { key: obj.key, size: obj.bytes.byteLength, etag: obj.etag, uploaded: obj.uploaded };
      if ((options.include || []).includes('customMetadata')) meta.customMetadata = { ...obj.customMetadata };
      if ((options.include || []).includes('httpMetadata')) meta.httpMetadata = { ...obj.httpMetadata };
      return meta;
    });
    const truncated = start + page.length < keys.length;
    return { objects, truncated, cursor: truncated ? String(start + page.length) : undefined, delimitedPrefixes: [] };
  }

  async createMultipartUpload(key, options = {}) {
    const uploadId = randomUUID().replace(/-/g, '');
    const record = {
      key: String(key),
      uploadId,
      options,
      parts: new Map(),
      aborted: false,
      completed: false
    };
    this.uploads.set(uploadId, record);
    const bucket = this;
    return bucket._multipartHandle(record);
  }

  async resumeMultipartUpload(key, uploadId) {
    const record = this.uploads.get(String(uploadId));
    if (!record || record.key !== String(key)) throw new Error('multipart upload not found');
    return this._multipartHandle(record);
  }

  _multipartHandle(record) {
    const bucket = this;
    return {
      key: record.key,
      uploadId: record.uploadId,
      async uploadPart(partNumber, body) {
        if (record.aborted || record.completed) throw new Error('multipart upload is closed');
        const bytes = await bodyToBytes(body);
        const etag = etagFor(bytes);
        record.parts.set(Number(partNumber), { bytes, etag });
        return { partNumber: Number(partNumber), etag };
      },
      async complete(parts) {
        if (record.aborted || record.completed) throw new Error('multipart upload is closed');
        const list = [...(parts || [])].map(p => ({ partNumber: Number(p.partNumber), etag: String(p.etag || '') }))
          .sort((a, b) => a.partNumber - b.partNumber);
        const buffers = [];
        let total = 0;
        for (const part of list) {
          const stored = record.parts.get(part.partNumber);
          if (!stored) throw new Error('missing multipart part ' + part.partNumber);
          if (part.etag && part.etag !== stored.etag) throw new Error('multipart part etag mismatch ' + part.partNumber);
          buffers.push(stored.bytes);
          total += stored.bytes.byteLength;
        }
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const buf of buffers) { merged.set(buf, offset); offset += buf.byteLength; }
        record.completed = true;
        record.parts.clear();
        bucket.uploads.delete(record.uploadId);
        return await bucket.put(record.key, merged, record.options);
      },
      async abort() {
        record.aborted = true;
        record.parts.clear();
        bucket.uploads.delete(record.uploadId);
      }
    };
  }
}

export function createEnv({ r2 = new MemoryR2Bucket('main'), db = new MemoryD1(), extra = {} } = {}) {
  return {
    R2_BUCKET: r2,
    DB: db,
    ACCESS_PASSWORD: '',
    SITE_TITLE: 'Test Drive',
    ...extra
  };
}

/** Bridge a Worker fetch handler to a local HTTP server. */
export async function startHttpServer(worker, env, { host = '127.0.0.1', port = 0 } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const origin = 'http://' + (req.headers.host || `${host}:${server.address().port}`);
      const url = new URL(req.url, origin);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        headers.set(key, Array.isArray(value) ? value.join(', ') : String(value));
      }
      let body;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        body = Buffer.concat(chunks);
        if (!body.length) body = undefined;
      }
      const request = new Request(url, { method: req.method, headers, body, duplex: body ? 'half' : undefined });
      const ctx = { waitUntil() {}, passThroughOnException() {} };
      const response = await worker.fetch(request, env, ctx);
      res.statusCode = response.status;
      const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
      for (const [key, value] of response.headers) {
        if (key.toLowerCase() === 'set-cookie') continue;
        res.setHeader(key, value);
      }
      if (setCookies.length) res.setHeader('set-cookie', setCookies);
      if (!response.body || req.method === 'HEAD') {
        res.end();
        return;
      }
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!res.write(Buffer.from(value))) await once(res, 'drain');
        }
      } catch (err) {
        // Response already started; destroy socket to emulate an aborted stream.
        res.destroy(err);
        return;
      } finally {
        try { reader.releaseLock(); } catch (_) {}
      }
      res.end();
    } catch (err) {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('content-type', 'text/plain; charset=utf-8');
      }
      res.end(String(err?.stack || err));
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  return {
    server,
    origin: `http://${host}:${address.port}`,
    close: () => new Promise(resolve => server.close(resolve))
  };
}

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function deterministicBytes(size, seed = 1) {
  const out = new Uint8Array(size);
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = 0; i < size; i++) {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    out[i] = x & 0xff;
  }
  return out;
}

export const CSRF_HEADERS = { 'X-R2Drive-CSRF': 'same-origin' };

// Node's undici fetch requires `duplex: 'half'` whenever a stream body is sent; Workers does not.
const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  if (init && init.body != null && init.duplex === undefined) init = { ...init, duplex: 'half' };
  return nativeFetch(input, init);
};
