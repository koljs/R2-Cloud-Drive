# R2 Cloud Drive 技术交接文档

本文档用于让其他 AI 或开发者快速理解本项目，避免反复通读 4000+ 行 `worker.js`。

## 1. 项目定位

这是一个单文件 Cloudflare Worker 云盘应用，前端页面、API 路由、鉴权、R2 文件读写、D1 元数据层、分布式存储节点逻辑全部写在 `worker.js` 中。

核心能力：

- Cloudflare Workers 提供 HTTP 服务。
- Cloudflare R2 存储真实文件对象和分布式文件 manifest。
- Cloudflare D1 作为 KV 风格元数据存储，维护虚拟路径、目录索引、剪贴板、存储节点配置和临时上传会话。
- 前端为服务端渲染的 HTML + CSS + 原生 JavaScript，Material Design 风格。
- `/shared` 虚拟目录公开只读，无需登录。
- 支持普通上传、R2 multipart 上传、分布式分片上传、Range 下载。

## 2. 文件结构

```text
.
├── worker.js          # 主程序：UI、API、R2/D1/分布式存储全部在此
├── README.MD          # 使用/部署说明，当前终端查看可能出现编码乱码
├── API说明文档.MD     # 项目介绍文件
├── TECHNICAL_DOC.md   # 本技术交接文档
└── version.json       # 版本信息文件，用于前端自动检查更新
```

当前仓库没有 `wrangler.toml`。部署时需要在 Cloudflare Dashboard 或 Wrangler 中绑定：

```toml
[[r2_buckets]]
binding = "R2_BUCKET"
bucket_name = "your-bucket-name"

[[d1_databases]]
binding = "DB"
database_name = "your-db-name"
database_id = "your-database-id"
```

可选环境变量：

| 变量 | 用途 |
| --- | --- |
| `ACCESS_PASSWORD` | 登录密码；不设置则公开访问管理端 |
| `SITE_TITLE` | 站点标题 |
| `CLOUD_ICON_URL` | 顶部/登录页图标 |
| `LOGIN_BACKGROUND_URL` | 登录页背景图 |
| `STORAGE_NODE_TOKEN` | 当前 Worker 作为存储节点时校验主控请求 |
| `DOWNLOAD_RANGE_SIZE_MB` | 服务端拼接分布式文件时的内部读取片段大小，范围 1~32 MiB，默认 32 MiB |

## 3. 代码分层速览

`worker.js` 大致可以按行号分为这些区域：

| 区域 | 作用 |
| --- | --- |
| `MIME_TYPES`、`getMimeType`、`getFileIcon` 等 | 文件类型、图标、格式化、安全转义工具 |
| `renderHTML`、`renderLoginPage`、`renderSharedPage`、`renderDrivePage` | 服务端生成完整 HTML 页面 |
| HTML 内嵌 `<script>` | 前端交互：上传、下载、预览、剪贴板、主题、节点管理、孤儿清扫、版本检查 |
| 常量区：`SHARED_PREFIX` 起 | 后端核心常量 |
| D1 KV 封装：`ensureD1KvSchema`、`d1KvStore`、`requireFsKv` | 将 D1 包装成 KV 接口 |
| 虚拟文件系统：`putFileEntry`、`listDirectory`、`copyVirtualPath`、`moveVirtualPath`、`deleteVirtualPath` | 用 D1 元数据映射 R2 对象 |
| 分布式存储：`allocateDistributedParts`、`manifestResponse`、`streamManifestFile`、`handleStorageNodeApi` | 节点容量均衡、manifest、跨节点读写 |
| `export default.fetch` | 主路由入口 |

关键常量片段：

```js
const SHARED_PREFIX = 'shared';
const STORAGE_TOTAL_BYTES = 10 * 1024 * 1024 * 1024;

const SESSION_COOKIE = 'r2drive_session';
const SESSION_DURATION = 7 * 24 * 60 * 60 * 1000;

const STORAGE_NODES_KV_KEY = 'storage_nodes';
const MULTIPART_SESSION_PREFIX = 'multipart_session_';
const R2_MULTIPART_SESSION_PREFIX = 'r2multipart_session_';
const D1_KV_TABLE = 'r2drive_kv';

const MAIN_STORAGE_NODE_ID = 'main';
const FS_FILE_PREFIX = 'r2drive:fs:file:';
const FS_FOLDER_PREFIX = 'r2drive:fs:folder:';
const FS_DIR_PREFIX = 'r2drive:fs:dir:';
const NODE_PART_PREFIX = 'r2drive_node_part_';
const STORAGE_NODE_USAGE_PREFIX = 'storage_node_usage:';
const BACKUP_DIRS_PREFIX = 'backup_dirs:';

const MANIFEST_CONTENT_TYPE = 'application/vnd.r2drive.manifest+json';
const MANIFEST_VERSION = 1;
const DOWNLOAD_RANGE_SIZE_BYTES = 32 * 1024 * 1024;
const DISTRIBUTED_UPLOAD_THRESHOLD_BYTES = 512 * 1024;
```

注意：前端也有一组上传/下载阈值常量。目前代码中直传阈值和分布式阈值都是 `512 * 1024`（512 KiB），即大于 512 KiB 会倾向走分布式逻辑；分布式失败时自动回退到 R2 Multipart Upload。每个分片最大 90 MiB，最多 10,000 个 part。

## 4. D1 元数据设计

项目只创建一张 D1 表，把 D1 当 KV 使用：

```js
CREATE TABLE IF NOT EXISTS r2drive_kv (
  "key" TEXT PRIMARY KEY,
  "value" TEXT NOT NULL,
  expires_at INTEGER
)
```

KV 封装的核心行为：

```js
function d1KvStore(DB) {
  return {
    async get(key) { /* SELECT value, expires_at; 过期则删除 */ },
    async put(key, value, options = {}) { /* INSERT ... ON CONFLICT UPDATE */ },
    async delete(key) { /* DELETE BY key */ },
    async list({ prefix = '', cursor = '', limit = 1000 } = {}) {
      /* 按 key 范围分页列出 prefix */
    }
  };
}

function requireFsKv(env) {
  if (env.DB) return d1KvStore(env.DB);
  if (!env.CLIPBOARD_KV) throw new Error('DB binding is required for file path mapping');
  return env.CLIPBOARD_KV;
}
```

主要 key 约定：

| key 前缀 | value 内容 | 用途 |
| --- | --- | --- |
| `r2drive:fs:file:<virtualPath>` | 文件元数据 JSON | 虚拟路径到 R2 key/manifest 的映射 |
| `r2drive:fs:folder:<virtualPath>` | 文件夹元数据 JSON | 空文件夹和目录树 |
| `r2drive:fs:dir:<virtualPath>` | 目录索引 JSON | 加速列表展示 |
| `storage_nodes` | 节点配置数组 JSON | 主控保存外部存储节点 |
| `storage_node_usage:<nodeId>` | 数字 | 主控估算节点已用容量 |
| `multipart_session_<id>` | 分布式上传 session JSON | 分布式上传临时状态，24h TTL |
| `r2multipart_session_<uploadId>` | R2 multipart session JSON | R2 multipart 上传临时状态，24h TTL |
| `clipboard_<id>` | 剪贴板 JSON | 跨页面复制/剪切状态，24h TTL |
| `backup_dirs:<clientId>` | 目录路径数组 JSON | 备份目录同步，用户跨设备保留同步目录，无过期 |

虚拟路径处理重点：

```js
function normalizeVirtualPath(path = '') {
  return String(path || '')
    .replace(/\\/g, '/')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .split('/')
    .filter(Boolean)
    .join('/');
}

function assertVirtualPath(path = '', options = {}) {
  const clean = normalizeVirtualPath(path);
  if (!clean && !options.allowRoot) throw new Error('invalid path');
  if (/[\u0000-\u001F]/.test(clean)) throw new Error('invalid path');
  const parts = clean.split('/').filter(Boolean);
  if (parts.some(part => part === '.' || part === '..')) throw new Error('invalid path');
  return clean;
}
```

结论：R2 对象 key 不等于用户看到的路径。用户路径是 D1 里的虚拟路径，真实 R2 key 由 `createStorageKeyForPath` 生成，并通过 `fileEntry` 映射。

## 5. 文件元数据与目录索引

文件 entry 通常来自：

```js
function fileEntryFromR2Meta(path, storageKey, meta, overrides = {}) {
  return {
    type: 'file',
    path,
    name: virtualPathName(path),
    parent: virtualParentPath(path),
    storageKey,
    size: overrides.size ?? manifestSizeFromMetadata(meta) ?? meta.size ?? 0,
    contentType: overrides.contentType || meta.httpMetadata?.contentType || getMimeType(path),
    uploaded: overrides.uploaded || meta.uploaded?.toISOString?.() || new Date().toISOString(),
    storageType: overrides.storageType || 'r2',
    createdAt: overrides.createdAt || new Date().toISOString()
  };
}
```

目录列表核心是 `listDirectory(env, path)`：

- 优先读取 `r2drive:fs:dir:<path>` 目录索引。
- 文件夹和文件元数据分别存在 folder/file key。
- 新建、上传、复制、移动、删除都会同步更新目录索引。

常用操作函数：

| 函数 | 作用 |
| --- | --- |
| `putFolderEntry(env, path)` | 创建文件夹元数据并补齐父级 |
| `replaceFileEntry(env, R2, entry)` | 写入/替换文件映射，必要时清理旧 R2 引用 |
| `copyVirtualPath(env, R2, from, to)` | 复制文件或文件夹树 |
| `moveVirtualPath(env, R2, from, to)` | 移动/重命名文件或文件夹树 |
| `deleteVirtualPath(env, R2, path)` | 删除文件或文件夹树，批量 D1 操作 + 异步 R2 清理 |

**v1.1.5 ctx 修复**：`fetch` handler 新增 `ctx` (ExecutionContext) 参数，`scheduleStorageCleanup` 通过 `ctx.waitUntil()` 保持 Worker 存活直到 R2 对象删除完成，彻底解决删除后空间不释放的根因。所有静默错误吞没（`/* ignore */`）替换为 `console.error` 日志。

**v1.1.4 删除优化**：删除操作已重构为批量 D1 模式，性能大幅提升：

- 新增 `d1KvStore.batchDelete(keys)`：将多条 DELETE 合并为 `DB.batch()` 调用，每批最多 100 条。
- 新增 `d1KvStore.batchGetJson(keys)`：批量读取 JSON 值，用于在删除前一次性收集存储键。
- 新增 `collectVirtualPathPaths(env, folderPath)`：仅遍历目录索引收集路径，不再逐个读取文件条目，避免 N+1 查询。
- 新增 `batchDeleteKvKeys(env, keys)` / `batchGetKvJson(env, keys)`：带降级回退的批量操作封装。
- `scheduleStorageCleanup(env, R2, entries)`：R2 实际对象清理改为 fire-and-forget 异步执行，不再阻塞删除响应的 HTTP 返回。
- `deleteVirtualPath` / `deleteMultipleVirtualPaths` 重写：
  1. 轻量收集路径（仅读目录索引）
  2. 批量读取文件条目获取 storageKey
  3. 批量删除所有 D1 元数据
  4. 异步清理 R2 对象

对于含 500 个文件的文件夹，旧代码需 ~1000 次独立 D1 查询，新代码仅需 ~10-20 次批量查询。

## 6. HTTP 路由表

主入口：

```js
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const R2 = env.R2_BUCKET;
    // node API -> 登录/公开共享 -> 鉴权 -> 管理 API/UI
  }
}
```

公开/半公开路由：

| 路由 | 方法 | 鉴权 | 作用 |
| --- | --- | --- | --- |
| `/api/node/*` | 多种 | 节点 token | 当前 Worker 作为存储节点时提供分片 PUT/GET/DELETE、ping、storage、r2-list |
| `/login` | GET | 否 | 登录页 |
| `/api/login` | POST | 否 | 校验 `ACCESS_PASSWORD`，写 cookie |
| `/api/logout` | POST | 否 | 清理 cookie |
| `/sw.js` | GET/HEAD | 否 | 下载加速 Service Worker 源码（`serviceWorkerSource()`），仅拦截同源 `/__r2dl` |
| `/shared` | GET | 否 | 公开共享目录 UI |
| `/api/shared-list` | GET | 否 | 公开共享目录列表 |
| `/api/download?path=shared/...` | GET/HEAD | 否 | 公开下载 shared 下文件 |
| `/api/clipboard` | GET/POST/DELETE | 代码中未强制登录 | 持久化剪贴板 |

需要登录的管理路由：

| 路由 | 方法 | 作用 |
| --- | --- | --- |
| `/` | GET | 主云盘页面 |
| `/api/list?path=` | GET | 列目录 |
| `/api/storage` | GET | 总容量和各节点容量 |
| `/api/storage-nodes` | GET/POST/DELETE | 管理外部存储节点 |
| `/api/storage-nodes/test?id=` | POST | 测试节点连通和容量 |
| `/api/storage-nodes/r2-files?id=&cursor=` | GET | 浏览节点/主控 R2 对象列表（v1.1.6） |
| `/api/download?path=` | GET/HEAD | 下载/预览文件，支持 Range |
| `/api/upload?path=` | POST | 普通直传到主 R2 |
| `/api/multipart/init` | POST | 初始化 R2 multipart 上传 |
| `/api/multipart/part` | POST | 上传 R2 multipart part |
| `/api/multipart/complete` | POST | 完成 R2 multipart 上传并写 D1 映射 |
| `/api/multipart/abort` | POST | 中止 R2 multipart |
| `/api/distributed/init` | POST | 初始化分布式上传，分配节点 |
| `/api/distributed/main-part` | PUT | 上传分布式 part 到主控 R2 |
| `/api/distributed/complete` | POST | 写 manifest，登记文件 |
| `/api/distributed/abort` | POST | 清理未完成分片 |
| `/api/clipboard/paste` | POST | 服务端复制/移动 |
| `/api/delete?path=` | DELETE | 删除虚拟文件/目录（单文件/文件夹） |
| `/api/delete-batch` | POST | 批量删除（body: `{"paths": [...]}`），内部使用批量 D1 操作 |
| `/api/orphan-cleanup` | POST | 孤儿文件扫描（`action: "scan"`）与清理（`action: "clean"`） |
| `/api/rename` | POST | 移动/重命名 |
| `/api/mkdir` | POST | 创建文件夹 |
| `/api/backup-dirs` | GET | 获取客户端备份目录列表 |
| `/api/backup-dirs` | POST | 批量替换客户端备份目录（全量同步） |
| `/api/backup-dirs/add` | POST | 添加单个备份目录 |
| `/api/backup-dirs` | DELETE | 删除备份目录（指定 path）或清空全部 |

鉴权逻辑：

```js
async function isAuthenticated(request, env) {
  if (!env.ACCESS_PASSWORD) return true;
  const token = getCookie(request, SESSION_COOKIE);
  return token && await verifyToken(token, env.ACCESS_PASSWORD);
}
```

注意：`verifyToken` 当前只解析 token 时间并检查 7 天有效期，没有重新校验 HMAC 签名：

```js
async function verifyToken(token, secret) {
  try {
    const { t, s } = JSON.parse(atob(token));
    if (Date.now() - t > SESSION_DURATION) return false;
    return true; // simplified - production: re-verify HMAC
  } catch { return false; }
}
```

如果要增强安全性，优先修这里。

## 7. 上传流程

前端入口是 `uploadFiles -> pumpUploadQueue -> runUploadTask`（v1.3.0 上传队列，最大 2 并发；支持暂停/继续/取消/重试，任务状态持久化到 `localStorage`）。关键阈值：

```js
const DIRECT_UPLOAD_LIMIT = 512 * 1024;
const MULTIPART_DEFAULT_CHUNK = 32 * 1024 * 1024;
const MULTIPART_MAX_CHUNK = 90 * 1024 * 1024;
const MULTIPART_MAX_PARTS = 10000;
```

当前意图：

- 小文件：`/api/upload` 直接写主 R2。
- 较大文件：前端优先走 `/api/distributed/init` 分布式分片。
- 如果分布式失败，`runUploadTask` 会回退到 R2 multipart，具体看 `runUploadTask`、`uploadDistributedTask`、`uploadMultipartTask`。

### 7.1 普通上传

```js
if (path === '/api/upload' && request.method === 'POST') {
  const filePath = url.searchParams.get('path');
  const cleanPath = assertVirtualPath(filePath);
  const mime = getMimeType(filePath);
  const storageKey = await createStorageKeyForPath(env, R2, cleanPath, 'file');
  const object = await R2.put(storageKey, request.body, {
    httpMetadata: { contentType: mime }
  });
  await replaceFileEntry(env, R2, fileEntryFromR2Meta(cleanPath, storageKey, object, {
    contentType: mime,
    storageType: 'r2'
  }));
  return Response.json({ ok: true });
}
```

### 7.2 R2 multipart 上传

流程：

1. `/api/multipart/init` 创建 R2 multipart upload，并把 session 写入 D1 KV。
2. `/api/multipart/part` 上传每个 part。
3. `/api/multipart/complete` complete 后写入 D1 文件映射。
4. `/api/multipart/abort` 中止并删除 session。

session key：`r2multipart_session_<uploadId>`，TTL 24 小时。

### 7.3 分布式上传（文件映射 + 分片存储）

#### 7.3.1 核心概念：两层解耦

虚拟文件系统通过 **文件映射表（D1）** + **分片存储（R2）** 两层解耦实现分布式存储。用户看到的是虚拟路径，实际数据以分片形式散落在各节点 R2 中，主控 R2 只保存 manifest 索引。

| 概念 | 存储位置 | 内容 | 类比 |
|------|---------|------|------|
| **虚拟路径** | 用户心智模型 | `videos/movie.mp4` | 你看到的文件名 |
| **文件映射（D1 entry）** | 主控 D1 | `{storageKey: "manifest_xyz", storageType: "distributed", size: 1GB}` | 文件的"身份证" |
| **Manifest（分片索引）** | 主控 R2 | `{parts: [{nodeId:"node-1", key:"part_001", size:32MB}, ...]}` | 分片的"藏宝图" |
| **分片（Part）** | 各节点 R2 | 实际二进制数据片段 | 拼图的"碎片" |

#### 7.3.2 文件映射表（D1 → R2 的桥梁）

每种 `storageType` 对应不同的映射逻辑：

| storageType | D1 中的 storageKey | R2 中实际存储的内容 | 适用场景 |
|------------|-------------------|-------------------|---------|
| `r2` | `file_a1b2c3`（UUID） | 完整文件二进制 | 小文件直传 |
| `distributed` | `manifest_d4e5f6`（UUID） | Manifest JSON → 指向各节点分片 | 大文件分布式 |
| `multipart_session_*` | 临时 session key | 上传中的临时状态 | 上传进行中 |

**文件复制时的去重**：当用户复制文件时，新旧虚拟路径的 D1 entry 指向**同一个 storageKey**，不会在 R2 中重复存储数据。删除时需检查该 storageKey 是否还有其他虚拟路径引用。

```
复制前:
   D1: r2drive:fs:file:photos/a.jpg → storageKey: file_abc → R2: file_abc (实际数据)

复制后 (photos/a.jpg → backup/a.jpg):
   D1: r2drive:fs:file:photos/a.jpg  → storageKey: file_abc ─┐
   D1: r2drive:fs:file:backup/a.jpg  → storageKey: file_abc ─┤ 指向同一个 R2 对象
                                                              │
   R2: file_abc (实际数据) ←────────────────────────────────┘
```

#### 7.3.3 分布式文件的分片结构

以 1 GB 的 `movie.mp4` 为例，分 32 个 32 MB 分片，分配到 3 个节点（主控 + 节点A + 节点B）：

```
┌─────────────────────────────────────────────────────────────────┐
│  D1 文件映射                                                     │
│  key: "r2drive:fs:file:videos/movie.mp4"                        │
│  value: { storageKey: "manifest_xyz", storageType: "distributed" }│
└──────────────────────────┬──────────────────────────────────────┘
                           │ 指向
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│  主控 R2: manifest_xyz (Manifest JSON)                           │
│  {                                                               │
│    "type": "distributed-file",                                   │
│    "version": 1,                                                 │
│    "size": 1073741824,                                           │
│    "contentType": "video/mp4",                                   │
│    "parts": [                                                    │
│      { "partNumber": 1,  "size": 32MB, "nodeId": "main",        │
│        "key": "r2drive_node_part_sessionX_000001" },             │
│      { "partNumber": 2,  "size": 32MB, "nodeId": "node-A",      │
│        "key": "r2drive_node_part_sessionX_000002" },             │
│      { "partNumber": 3,  "size": 32MB, "nodeId": "node-B",      │
│        "key": "r2drive_node_part_sessionX_000003" },             │
│      ... (共 32 个 part)                                         │
│    ]                                                             │
│  }                                                               │
└───────┬──────────────────┬──────────────────┬───────────────────┘
        │ 主控 R2          │ 节点A R2          │ 节点B R2
        ▼                  ▼                  ▼
   ┌─────────┐       ┌─────────┐       ┌─────────┐
   │ part_001│       │ part_002│       │ part_003│
   │ (32 MB) │       │ (32 MB) │       │ (32 MB) │
   ├─────────┤       ├─────────┤       ├─────────┤
   │ part_004│       │ part_005│       │ part_006│
   │ (32 MB) │       │ (32 MB) │       │ (32 MB) │
   ├─────────┤       ├─────────┤       ├─────────┤
   │  ...    │       │  ...    │       │  ...    │
   └─────────┘       └─────────┘       └─────────┘
   主控 12 个 part    节点A 10 个 part    节点B 10 个 part
```

#### 7.3.4 下载时的分片拼接

下载 `movie.mp4` 时，Worker 按 manifest 的 parts 数组顺序，从各节点 R2 逐片拉取并流式拼接输出：

| 步骤 | 操作 | 数据来源 |
|------|------|---------|
| 1 | 读 D1 获取 `{storageKey: "manifest_xyz", storageType: "distributed"}` | 主控 D1 |
| 2 | 读 R2 获取 manifest JSON，得到 32 个 part 的信息 | 主控 R2 |
| 3 | 按 `partNumber` 排序 → 依次拉取每个 part | — |
| 3a | `nodeId == "main"` → `R2.get(partKey)` | 主控 R2 |
| 3b | `nodeId != "main"` → `fetch(nodeUrl + /api/node/part?key=...)` (Bearer token) | 外部节点 |
| 4 | 原生流桥接拼接各 part（`FixedLengthStream` / `IdentityTransformStream`）→ 返回给客户端 | 原生管线，不经 JS 逐块处理 |

#### 7.3.5 节点用量追踪

主控 D1 维护 `storage_node_usage:<nodeId>` 记录各节点已上传的累计字节数，作为分配算法的 `used` 输入：

| D1 Key | Value | 更新时机 |
|--------|-------|---------|
| `storage_node_usage:main` | `{"used": 402653184}` | 分布式上传 complete 时 +Δ |
| `storage_node_usage:node-A` | `{"used": 335544320}` | 分布式上传 complete 时 +Δ |
| `storage_node_usage:node-B` | `{"used": 335544320}` | 分布式上传 complete 时 +Δ |

**容量估算 vs 实时查询**：分配节点时，`used` 取 D1 估算值和节点实时容量查询值的**最大值**，避免因容量统计延迟导致新上传过度分配给刚完成上传的节点。

## 8. 下载与 Range

统一下载入口：

```js
if (path === '/api/download') {
  const filePath = url.searchParams.get('path');
  return storedVirtualFileResponse(request, R2, filePath, env);
}
```

`storedVirtualFileResponse` 会：

1. 查 D1 中的 file entry。
2. 根据 `storageKey` 读 R2。
3. 如果对象是普通文件，走 `r2ObjectResponse`。
4. 如果对象是 manifest，走 `manifestResponse`。

普通 R2 文件支持 `Range`：

```js
function parseByteRange(rangeHeader, size) { /* 解析 bytes=start-end */ }
function r2RangeOptions(range) {
  return range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : {};
}
```

分布式文件下载：

- `manifestResponse` 根据总大小解析 Range，并校验 `If-Range`（v1.3.0）。
- `concatManifestPartStreams` 用 `createDownloadBridge(expectedBytes)` 创建原生桥：优先 `FixedLengthStream(expectedBytes)`，否则 `IdentityTransformStream()`，最后兜底 `TransformStream()`（v1.3.0 后续修复）。
- 每个分段由 `openManifestSegmentBody` 返回原始 R2 / `fetch` body，再用 `source.body.pipeTo(writable, { preventClose: !last })` 原生泵送；最后一段自动关闭 writable，触发 `FixedLengthStream` 的字节数校验（v1.3.0 后续修复）。
- 为什么不用 JS `ReadableStream.pull` 循环逐块 `reader.read()` + `controller.enqueue()`：Workers 免费版单次调用只有 10ms CPU，逐块经过 JS 的转发在半 GB / 多 GB 文件上会烧完 CPU 预算，isolate 被静默终止，响应流在约 10MB 处直接被浏览器当作正常结束，出现「很快下载完成但实际只有 11MB」。原生流桥接几乎不消耗 JS CPU，且长度不符会显式报错。
- 主控 R2 part 用 `openR2PartBody`（`R2.get` + range）读取。
- 外部节点 part 用 `openNodePartBody` 请求 `/api/node/part?key=...`，带 `Authorization: Bearer <token>`，校验 206 与 `Content-Length`。
- 内部读取片段默认 32 MiB（`DOWNLOAD_RANGE_SIZE_MB`）；任一节点请求失败或提前结束会 `writable.abort(err)`，不再静默截断。

统一下载响应头（v1.3.0）：

```js
function contentDispositionAttachment(filename) { /* attachment; filename="ascii"; filename*=UTF-8''... */ }
function normalizeEtag(value) { /* 去掉 W/ 前缀后比较 */ }
function ifRangeAllowsRange(request, etag) { /* If-Range 不匹配则忽略 Range，返回完整 200 */ }
```

- 所有下载响应统一带 `Accept-Ranges: bytes`、`Content-Length`、`Content-Disposition: attachment`、`X-Content-Type-Options: nosniff`，有 ETag 时一并返回。
- 文件夹 ZIP 下载的 `HEAD` 返回附件头但不生成 ZIP 流（`zipDownloadHeadResponse`）。

前端大文件下载（v1.3.3 重写）：

- 小文件（< 64 MiB）直接 `<a download>` 指向 `/api/download`，浏览器原生下载。
- 大文件（>= 64 MiB）优先走页面内分段保存（File System Access API）：`showSaveFilePicker()` 选择保存位置后，由页面按 8 MiB 单元、最多 4 个连接并行发 Range 请求 `/api/download`，并用 `writable.write({ type: 'write', position, data })` 写到 `FileSystemWritableFileStream` 的精确偏移；传输中心显示进度/速度并支持暂停 / 继续 / 取消 / 重试；不依赖 Service Worker，因此不受 Chrome 5 分钟 SW 存活上限影响，每个 Worker 调用只读取 1 个分片，不会触达 Workers 免费版 50 子请求上限。
- 浏览器不支持 `showSaveFilePicker` 时回退到下载加速 Service Worker（`/sw.js`）：隐藏 iframe 导航到 `/__r2dl?u=<目标下载地址>`，SW 返回 `Content-Disposition: attachment` 的流式响应，由浏览器接管下载；SW 每次发起 32 MiB 的 Range 子请求，失败自动重试 4 次。
- 不能使用 `<a download>` 指向 `/__r2dl`：Chromium 会绕过 Service Worker 直接请求网络，导致 404。必须用 iframe 导航触发 SW 拦截，且 iframe 需保留到任务结束，提前移除会中断下载。
- 直连整文件下载在有外部节点的分布式场景下最多只能取约 50 个分片（约 1.6GB），因此大文件直连前会通过响应头 `X-R2-Parts` 判断分片数，超过 40 时直接提示使用支持分段保存的浏览器，避免下载到一半失败。

## 9. 存储节点模式

同一份 `worker.js` 可部署成主控，也可部署成外部存储节点。

节点 API 入口：

```js
if (path.startsWith('/api/node/')) {
  return handleStorageNodeApi(request, env);
}
```

节点鉴权：

```js
function isNodeRequestAuthorized(request, env) {
  const expected = env.STORAGE_NODE_TOKEN || env.ACCESS_PASSWORD;
  if (!expected) return false;
  const auth = request.headers.get('Authorization') || '';
  return auth === `Bearer ${expected}`;
}
```

节点提供：

| 路由 | 方法 | 用途 |
| --- | --- | --- |
| `/api/node/ping` | GET | 健康检查 |
| `/api/node/storage` | GET | 统计节点 R2 已用容量和总容量 |
| `/api/node/r2-list?cursor=&limit=` | GET | 列出节点 R2 对象，支持分页（v1.1.6） |
| `/api/node/part?key=&size=` | PUT | 保存分片 |
| `/api/node/part?key=` | GET/HEAD | 读取分片，支持 Range |
| `/api/node/part?key=` | DELETE | 删除分片 |

主控保存节点配置时，返回给前端的 `publicNode` 不包含 token；token 只留在 D1 的 `storage_nodes` 中。

## 10. 前端页面与交互

服务端渲染：

| 函数 | 页面 |
| --- | --- |
| `renderLoginPage` | 登录页 |
| `renderSharedPage` | 公开共享页 |
| `renderDrivePage` | 管理端云盘页 |
| `renderHTML` | 通用 HTML 外壳和 CSS |

前端主要函数：

| 函数 | 用途 |
| --- | --- |
| `setView` | 网格/列表视图切换 |
| `openPreview` / `loadPreview` | 图片/视频/音频/PDF/文本预览 |
| `copySelected` / `cutSelected` / `pasteFiles` | 剪贴板操作 |
| `uploadFiles` / `pumpUploadQueue` / `runUploadTask` | 上传队列（v1.3.0）：入队、最大 2 并发、调度直传/分布式/multipart |
| `renderTransferPanel` / `openTransferPanel` / `refreshTransferUI` | 全局传输中心抽屉（上传/下载任务列表、过滤、历史持久化） |
| `startDownload` / `prepareAndHandDownload` / `triggerNativeBrowserDownload` | 下载交给浏览器原生下载管理器；大文件经 SW iframe 加速通道 |
| `describeDownloadError` | 把 401/403/404/410/416/5xx 翻译成可读错误 |
| `loadStorageNodes` / `saveStorageNode` | 节点管理弹窗 |
| `viewNodeR2Files` / `loadNodeR2Files` / `renderNodeR2Files` | R2 文件浏览（v1.1.6），在存储节点弹窗内分页查看各节点 R2 对象 |
| `updateStorageInfo` | 容量显示 |
| `toggleDarkMode` | 深色模式 |

代码是内嵌在 HTML 字符串中的脚本，修改时要注意模板字符串转义、中文和 `${...}` 插值。

**前端资源（CDN 与字体）**：为了中国大陆访问速度，前端已不再引用 Google Fonts 和 Google Material Icons CDN：
- 字体使用系统原生字体栈（`PingFang SC`、`Microsoft YaHei` 等），不依赖外部字体服务。
- Material Icons 图标字体通过 BootCDN（`cdn.bootcdn.net`）加载，并额外定义了 `.material-icons-round` 的字体规则以兼容原有类名。
- 如需恢复 Google 原版 CDN 或更换其他 CDN，修改 `renderHTML` 中的 `<link>` 标签和对应 CSS 变量即可。

## 11. 关键业务规则

- `shared` 是固定公开目录名；未登录用户只能列表和下载 `shared/` 下内容。
- 虚拟路径不能包含控制字符、`.`、`..`。
- 文件夹是 D1 元数据概念，不一定对应 R2 prefix。
- R2 根目录保存真实对象；D1 负责映射虚拟目录。
- 复制文件时可能复用同一 `storageKey`；删除时必须检查是否还有其他虚拟路径引用。
- 分布式文件的真实内容散落在主控 R2 和外部节点 R2；主控 R2 保存 manifest 索引。
- 删除分布式文件时必须清理 manifest 中列出的所有 part，并更新节点用量估算。
- 外部节点 token 不写入 manifest，只保存在主控 D1 的节点配置里。

## 12. 快速定位清单

想改登录：

- `generateToken`
- `verifyToken`
- `isAuthenticated`
- `/login`
- `/api/login`
- `/api/logout`

想改文件列表：

- `listDirectory`
- `getDirectoryIndex`
- `renderDrivePage`
- `/api/list`

想改上传：

- 前端：`uploadFiles`、`pumpUploadQueue`、`runUploadTask`、`uploadDirectTask`、`uploadMultipartTask`、`uploadDistributedTask`
- 后端：`/api/upload`、`/api/multipart/*`、`/api/distributed/*`

想改下载：

- 前端：`startDownload`、`prepareAndHandDownload`、`triggerNativeBrowserDownload`、`registerDownloadServiceWorker`
- Service Worker：`r2DriveDownloadWorker`（`/sw.js`、`/__r2dl`）
- 后端：`storedVirtualFileResponse`、`storedFileResponse`、`manifestResponse`、`streamManifestFile`、`openManifestSegmentBody`、`concatManifestPartStreams`、`contentDispositionAttachment`

想改节点：

- `getStorageNodes`
- `saveStorageNodes`
- `allocateDistributedParts`
- `handleStorageNodeApi`
- `/api/storage-nodes*`

想改复制/移动/删除：

- `copyVirtualPath`
- `moveVirtualPath`
- `deleteVirtualPath` / `deleteMultipleVirtualPaths`
- `collectVirtualPathPaths`（轻量路径收集，仅读索引）
- `batchDeleteKvKeys` / `batchGetKvJson`（批量 D1 操作封装）
- `scheduleStorageCleanup`（异步 R2 清理，不阻塞响应）
- `cleanupUnreferencedStorage`
- `/api/clipboard/paste`
- `/api/delete`
- `/api/delete-batch`
- `/api/rename`

想改孤儿清扫：

- `findOrphanStorageKeys` / `deleteOrphanStorageKeys`
- `findAllReferencedStorageKeys` / `collectManifestPartKeys`
- `/api/orphan-cleanup`
- 前端：`openOrphanCleanup` / `scanOrphans` / `deleteSelectedOrphans`

想改版本检查：

- `version.json`（仓库根目录）
- 前端：`checkVersionUpdate` / `applyVersionResult`
- 前端常量：`CURRENT_VERSION` / `CURRENT_VERSION_CODE` / `VERSION_CHECK_URL`

## 15. 备份目录同步（v1.1.7 新增）

纯 API 功能，不在前端 UI 中体现。用于用户独立客户端跨设备保留同步目录配置。

### 设计思路

- 每个客户端使用唯一 `clientId` 标识自身（如设备 UUID、用户自定义名称）。
- 服务端以 `backup_dirs:{clientId}` 为 key 在 D1 KV 中存储该客户端的备份目录路径数组（JSON 格式）。
- 客户端可在启动时从服务端拉取目录列表，关闭时推送更新，实现跨设备同步。

### API 端点

| 方法 | 路径 | 用途 |
|------|------|------|
| GET | `/api/backup-dirs?clientId=` | 获取客户端已保存的备份目录列表 |
| POST | `/api/backup-dirs` | 全量替换备份目录（用于完整同步） |
| POST | `/api/backup-dirs/add` | 添加单个备份目录 |
| DELETE | `/api/backup-dirs?clientId=&path=` | 删除指定目录（不传 path 则清空全部） |

### 核心函数

| 函数 | 作用 |
|------|------|
| `getBackupDirs(env, clientId)` | 获取客户端备份目录列表 |
| `saveBackupDirs(env, clientId, dirs)` | 全量保存（会去重） |
| `addBackupDir(env, clientId, dirPath)` | 添加单个目录（不重复） |
| `removeBackupDir(env, clientId, dirPath)` | 移除单个目录 |
| `clearBackupDirs(env, clientId)` | 清空客户端所有目录 |

### 典型集成模式（独立客户端）

```
// 1. 启动时拉取同步目录
const res = await fetch('/api/backup-dirs?clientId=' + deviceId);
const { dirs } = await res.json();
// dirs = ["photos/2024", "documents/work", ...]
// 客户端根据 dirs 设置本地同步任务

// 2. 用户修改同步目录后推送更新
await fetch('/api/backup-dirs', {
  method: 'POST',
  body: JSON.stringify({ clientId: deviceId, dirs: updatedDirs })
});

// 3. 设备 B 上同样用 deviceId，拉取相同的目录列表
```

## 16. 版本更新检查

### version.json

仓库根目录的 `version.json` 用于前端自动版本检查：

```json
{
  "version": "1.1.5",
  "versionCode": 115,
  "releaseDate": "2026-05-29",
  "releaseNotes": "...",
  "downloadUrl": "https://github.com/HandsomeMJZ/R2-Cloud-Drive"
}
```

| 字段 | 说明 |
| --- | --- |
| `version` | 语义化版本号（展示用） |
| `versionCode` | 整数版本码（比较用）：major×100 + minor×10 + patch |
| `releaseDate` | 发布日期 |
| `releaseNotes` | 更新说明 |
| `downloadUrl` | 下载/仓库链接 |

### 前端检查逻辑

- 页面加载时自动 fetch GitHub Raw URL：`https://raw.githubusercontent.com/HandsomeMJZ/R2-Cloud-Drive/main/version.json`
- 比较远程 `versionCode` 与当前 `CURRENT_VERSION_CODE`（常量 115）
- 检查结果缓存到 `sessionStorage`，6 小时内不重复请求
- 如果有新版本：页脚版本号旁显示红色「有新版本」角标，悬停弹出 tooltip 显示更新详情
- 如果已是最新：tooltip 显示绿色「已是最新版本」

### 发布新版本时的操作

1. 更新 `worker.js` 页脚版本号和 `CURRENT_VERSION` / `CURRENT_VERSION_CODE` 常量
2. 更新 `version.json` 中的版本号、版本码、发布日期和更新说明
3. 提交并推送到 GitHub main 分支
4. 所有已部署的 Worker 实例会在用户下次访问时自动检测到更新

## 17. 最小调用示例

登录：

```http
POST /api/login
Content-Type: application/json

{"password":"your-password"}
```

列目录：

```http
GET /api/list?path=folder/subfolder
```

普通上传：

```http
POST /api/upload?path=folder/a.txt
Content-Type: text/plain

hello
```

下载：

```http
GET /api/download?path=folder/a.txt
Range: bytes=0-1023
```

创建文件夹：

```http
POST /api/mkdir
Content-Type: application/json

{"path":"folder/new-dir"}
```

重命名/移动：

```http
POST /api/rename
Content-Type: application/json

{"from":"folder/a.txt","to":"folder/b.txt"}
```

删除：

```http
DELETE /api/delete?path=folder/b.txt
```

批量删除：

```http
POST /api/delete-batch
Content-Type: application/json

{"paths":["folder/a.txt","folder/subdir","another/file.pdf"]}
```

响应示例：

```json
{"ok":true,"deleted":3,"cleanupFailed":0}
```

> 注意：删除操作已优化为批量 D1 模式，元数据删除完成后立即返回响应，R2 实际对象清理在后台异步执行（best-effort）。

分布式上传初始化：

```http
POST /api/distributed/init
Content-Type: application/json

{
  "path": "big/video.mp4",
  "size": 1048576000,
  "contentType": "video/mp4",
  "chunkSize": 33554432,
  "parts": 32
}
```

完成分布式上传：

```http
POST /api/distributed/complete
Content-Type: application/json

{"sessionId":"..."}
```

## 18. v1.3.0 传输中心、原生下载与 Service Worker 加速

### 18.1 全局传输中心

- 入口：顶部栏传输图标（`#transferTrigger`）、侧边栏「传输任务」、完成提示的「传输中心」按钮。
- 抽屉：`#transferDrawer`，包含过滤标签（全部 / 上传 / 下载）、清空已结束、任务列表 `#transferList`。
- 状态：`transferTasks`（内存列表）+ `localStorage['r2drive_transfer_tasks_v1']`（持久化，最多 `MAX_TRANSFER_HISTORY = 60` 条）。
- 上传任务由 `uploadFiles -> pumpUploadQueue` 调度，最大并发 `MAX_CONCURRENT_UPLOADS = 2`；`uploadRuntime` 保存 XHR/断点状态（multipart `uploadId` + 已完成 parts，distributed `sessionId` + `doneDistParts`）。
- 上传任务操作：暂停（abort XHR 并保留断点）、继续、取消、重试、移除；完成后自动调用 `refreshDirectoryView()` 刷新当前目录。
- 下载任务记录：`type: 'download'`，`status` 为 `preparing` / `handed` / `error`，`viaSw` 标记是否走加速通道；操作支持重新下载、移除、重试。

### 18.2 浏览器原生下载接管

- 所有下载（小文件、大文件、文件夹 ZIP）都交给浏览器原生下载管理器，不再在页面内用 `showSaveFilePicker` 写文件。
- `prepareAndHandDownload(task)`：先 `HEAD` 目标地址检查状态和大小，再决定触发方式：
  - 小文件（`< SW_DOWNLOAD_THRESHOLD = 64 MiB`）：`<a download>` 直接指向 `/api/download`。
  - 大文件：隐藏 `<iframe>` 导航到 `/__r2dl?u=<encodeURIComponent(target)>`。
- `describeDownloadError(status)` 把 HTTP 状态码翻译为可读提示。

### 18.3 下载加速 Service Worker

- `/sw.js` 由 `serviceWorkerSource()` 返回，内容为 `r2DriveDownloadWorker.toString()`，带 `Service-Worker-Allowed: /`、`no-cache`。
- 只拦截同源且 `pathname === '/__r2dl'` 的 GET/HEAD 请求；`u` 参数只允许同源 `/api/download` 与 `/api/share-download`（`ALLOWED_TARGETS`）。
- 处理流程：`HEAD` 目标获取 `Content-Length` / `Accept-Ranges` / `ETag` / `Content-Disposition`；解析请求的 `Range` / `If-Range`；返回带 `Content-Disposition: attachment` 的 `ReadableStream`。
- 流式读取：每次只发起一个 `CHUNK_SIZE = 32 MiB` 的 Range 子请求，逐块 `controller.enqueue`，结束后关闭 reader / abort 上游；取消时中止上游请求。上游失败（网络错误、5xx、分段提前结束）时自动重试剩余字节，最多 4 次（指数退避 300ms ~ 2.5s），4xx 鉴权/不存在类错误立即失败。
- 关键约束：**必须用 iframe 导航触发**。Chromium 对 `<a download>` 请求不经过 Service Worker，会直接打到 Worker 返回 404；且 iframe 需保留在 DOM 中（`swDownloadFrames` 以任务 id 索引），提前移除会中断下载。重试同一任务时先释放旧 iframe，再创建新的。

### 18.5 下载任务实时进度与暂停 / 继续 / 取消（v1.3.2）

页面把任务 id 与本次尝试的 run id 传给下载加速 SW：`/__r2dl?u=<target>&id=<taskId>&rid=<runId>`。

- SW 侧 `controls` 表保存每个任务的控制对象 `{paused, cancelled, waiters, wake}`；`message` 监听 `{type:'r2dl-control', id, rid, action}`，支持 `pause` / `resume` / `cancel`。
- 进度回报：每 250ms 最多一次 `postMessage({type:'r2dl-progress', id, rid, loaded, total})` 给同源窗口；结束时发 `r2dl-done`，失败发 `r2dl-error`。无长度 / 无 Range 的响应（如流式 ZIP）发 `r2dl-detached`，页面把任务降级为「浏览器下载」不再显示控制按钮。
- 暂停：`pull()` 检测到 `ctrl.paused` 后中止当前上游 Range 请求并保持 `chunkRemaining` 精确记录未发送字节，然后挂起等待 `resume`；继续时只重新请求剩余字节（`chunkStart = nextOffset - chunkRemaining`），已发送数据不会重复或丢失。暂停不会让 Worker 长连接空挂。
- 取消：`ctrl.cancelled = true` 唤醒挂起的 `pull()`，抛出错误让 `controller.error(err)` 终止响应流，浏览器下载变为 canceled，上游 `fetch` 被 abort。
- 页面侧：`prepareAndHandDownload` 对走 SW 的任务先置为 `running`；`handleDownloadWorkerMessage` 用 run id 过滤旧尝试的消息，更新 `loaded/speed` 并调用 `updateTransferRowDOM`（只改当前行，不整面板重渲染），每秒最多持久化一次；`pauseDownloadTask` / `resumeDownloadTask` / `cancelDownloadTask` 发送控制消息并同步任务状态。
- 任务按钮：`running`（`mode === 'fsa'` 或 `viaSw`）显示暂停 + 取消；`paused` 显示继续 + 取消；`preparing` 显示取消（在交接前打标记，`prepareAndHandDownload` 检测到 `canceled` 就直接返回）；`handed`（浏览器直下）提示在浏览器下载管理器中暂停/取消；`error` / `canceled` 显示重试 + 移除。
- 侧边栏布局：`.sidebar` 改为固定高度弹性列，导航项包在 `.sidebar-scroll`（`flex:1; min-height:0; overflow-y:auto`）内，`.storage-info` 设为 `flex-shrink:0` 并固定在底部，新增菜单项只让导航区滚动，不再把容量卡片挤出视口。


### 18.4 大文件截断修复：Workers 原生流桥接

现象：下载数 GB 的分布式视频时，浏览器任务很快显示完成，但落地文件只有约 10MB 左右，且没有任何报错。

根因：Workers 免费版每次调用只有 10ms CPU。旧实现 `concatManifestPartStreams` 通过 JS `ReadableStream.pull` 循环 `reader.read()` → `controller.enqueue()` 逐块转发字节，几 GB 文件在免费版会烧完 CPU 预算，isolate 被静默终止，响应流直接结束，浏览器按「正常接收完」处理。

修复：

- `createDownloadBridge(expectedBytes)`：优先用 Workers 原生 `FixedLengthStream(expectedBytes)`，退化到 `IdentityTransformStream()`，最后兜底 `TransformStream()`（仅本地环境 / 兼容分支）。
- 每个 manifest 分段 `openManifestSegmentBody` 返回原始 `R2ObjectBody.body` 或外部节点 `fetch` 的 `res.body`，通过 `pipeTo(writable, { preventClose: !last })` 原生泵送，字节不经过 JS。
- 段数多于 1 时用 `preventClose` 保持桥接可写，最后一段 `pipeTo` 自动关闭；`FixedLengthStream` 在字节数不足或超出时抛错。
- 任意分段打开失败、读取失败、节点不返回 206 / 长度不匹配：`writable.abort(err)`，下载显式失败而不是返回短文件。
- 本地测试用 `tests/helpers.mjs` 中的 `FixedLengthStream` polyfill 校验长度；`probe-truncate-detect2.mjs` 把首个分片对象缩短后，下载会显式报错（`other side closed` / length mismatch），`detected = true`。
- 300MB 跨主控 R2 + 外部节点、10 个 2MiB 分片的多段下载 SHA-256 一致；67MiB 端到端下载 SHA-256 一致。


### 18.6 数 GB 文件下载中途失败修复（v1.3.3）：页面内分段保存

现象：4.71GB 视频下载到约 1.65GB 时失败。

根因有两层，分别对应两条下载路径：

- **Service Worker 长流路径**：Chromium 对 Service Worker 有硬性的约 5 分钟存活上限（即使正在 `FetchEvent.respondWith()` 流式输出也会被终止），按几 MB/s 的速度到 5 分钟正好在 1~2GB 左右被中断；Firefox 也有类似上限。
- **直连整文件路径**：Workers 免费版每次调用最多 50 个外部子请求（`fetch` 到外部存储节点；R2/KV/D1 等内部服务另计）。4.71GB 分布式文件按 32 MiB 分片约 151 片，单次请求流式拼接会在约第 50 片（50 × 32 MiB ≈ 1.6GB）处耗尽子请求预算而失败，与 1.65GB 的失败位置吻合。旧逻辑在 SW 未接管时会静默回退直连，因此触发该上限。

修复：

- 大文件（>= 64 MiB）在支持 File System Access API 的 Chrome / Edge 桌面版上改用**页面内分段保存**（`startFsaDownload` / `fsaRunLoop` / `fsaTransferChunk`）：
  - `showSaveFilePicker({ suggestedName })` 在点击的用户激活期内立即调用（文件大小已知时先选保存位置再发 HEAD；大小未知时 HEAD 后若激活仍有效也走此路径）。
  - 每块 16 MiB：`GET /api/download` 带 `Range: bytes=<loaded>-<end>`，校验 `206`、`Content-Range` 精确匹配；读到的字节 `await writable.write(chunk)` 并累加 `loaded`。（v1.3.4 起改为 8 MiB 单元多路并发；v1.3.5 起为最多 6 并发 + 约 1 MiB / 120ms 合并写入，见 §18.7、§18.8。）
  - 任意分段失败（网络、5xx、提前结束、范围不符）自动重试最多 5 次（指数退避 300ms~3s），重试只请求 `task.loaded` 之后的剩余字节，不重复不丢失；4xx（401/403/404/410/416 等）立即失败。
  - 暂停：`run.paused = true` 并 `AbortController.abort()` 当前请求，已完成字节已在磁盘，进度冻结；继续时从 `task.loaded` 重新请求剩余范围。取消/移除：`disposeFsaRun` 唤醒循环并通过 `writable.abort()` 丢弃临时写入。重试：错误时保留打开的 writable 与断点，点击重试直接从 `task.loaded` 继续。
  - 每个 Worker 调用只处理 16 MiB（通常 1~2 个 manifest 分片），不触发 50 子请求上限，也不会消耗超过 10ms CPU；整个过程不经过 Service Worker，完全避开 5 分钟 SW 存活限制。
  - 任务 `mode = 'fsa'`，`transferActionButtons` / `pauseDownloadTask` / `resumeDownloadTask` / `cancelDownloadTask` / `retryDownloadTask` 按 `mode` 分流；SW 消息处理对 `mode === 'fsa'` 的任务忽略，避免旧尝试串消息。
- Service Worker 回退路径（无 FSA 环境）改为 32 MiB 分块并在 `pull()` 内加入分段重试（最多 4 次，剩余范围精确续传；暂停时立即 abort 当前上游请求）；收到暂停消息会立刻 `ctrl.abortActive()`，不再等下一块数据。
- 直连兜底保护：`manifestResponse` 增加响应头 `X-R2-Parts`；`prepareAndHandDownload` 在无法用 FSA 也无法用 SW 且分片数 > 40 时直接报错提示改用桌面版 Chrome / Edge，而不是启动一个会在 1.6GB 处失败的下载。

验证（`probe-fsa-download.mjs`，96MiB、8MiB 分片、伪 `showSaveFilePicker`）：
- 下载中暂停进度冻结（16777216 → 16777216），继续后恢复增长；
- 注入一次 HTTP 500 后自动重试成功，任务保持下载中；
- 取消后 writer 被 abort、任务显示已取消；
- 重试后完整落盘：100675641 字节、SHA-256 与源一致，最大 Range 16,777,216 字节；
- 选择保存位置时取消 → 任务标记已取消，无报错；
- 页面零错误；旧回归（67MiB SW 端到端、260MiB SW 暂停/取消/重试、300MiB 跨节点、截断检测）全部通过。


### 18.7 大文件下载只有几十 KB/s：原因排查与多连接并行（v1.3.4，v1.3.5 调整）

代码里没有任何人为限速或 sleep。逐跳看带宽：浏览器 ↔ Cloudflare 边缘（Worker）↔ 主控 R2 / 外部存储节点。任一跳是瓶颈，整个下载就只有该跳的速度；分段保存只是按顺序搬运字节，不会放大也不会缩小带宽。

常见原因（按可能性排序）：

1. **`*.workers.dev` 域名在本地网络被限速/高丢包**。这是数 GB 文件下载卡在几十 KB/s 最常见的场景：单 TCP 连接在丢包或 QoS 下吞吐上不去，且速度随时间段波动。判断：同网络下上传速度/切手机热点/代理对比是否同量级，或浏览器 DevTools Network 中单个 `/api/download` 请求的 Timing 显示 Content Download 阶段极慢。
2. **分布式文件落在慢的外部存储节点**。>= 512 KiB 的文件会按 32 MiB 分片分散到主控 R2 和配置的存储节点；下载时主控 Worker 逐片代理。若某分片在慢节点（海外 VPS、低带宽隧道、线路抖动），对应区段明显变慢。判断：只存主控 R2 的普通文件（未配置节点或单文件对象）速度是否正常；存储节点页面逐个节点测速。
3. **单连接串行拉取的固有开销**：v1.3.3 的 FSA 路径一次只发一个 16 MiB Range 请求，单流被限速时没有任何并行度可利用，且每次请求都有 Worker 冷启动 + manifest 读取 + 节点 RTT。

不是原因的因素：Workers 免费版 10ms CPU / 50 个子请求、Service Worker 5 分钟存活上限只会造成失败或截断，不会限速；浏览器/磁盘写入不是瓶颈；`FixedLengthStream` 原生桥接也不限速。

v1.3.4 改动（页面内分块保存引擎重写）：

- `FSA_UNIT_BYTES = 8 MiB`、`FSA_CONCURRENCY = 4`：整文件切成 8 MiB 单元，`fsaLaunchWorkers` 起最多 4 个 `fsaWorkerLoop`，每个 worker 取下一个未认领单元执行 `fsaFetchUnit`。
- 写入改用 `writable.write({ type: 'write', position: unit.start + unit.received, data: value })`，单元可乱序完成、按绝对偏移落盘；`unit.received` 是每单元的续传游标，`run.loaded` 只在写入成功后累加，进度/速度口径不变。
- 暂停：`abortFsaActive` 给每个活动单元的 controller 打 `stopRequested` 并 abort，字节不丢；继续时各单元从未写完的 `unit.start + unit.received` 续传。
- 单元失败自动重试最多 5 次（指数退避，只重取该单元剩余字节；4xx 立即失败）；全部重试耗尽时 `failFsaRun` 标记 `run.failed`、abort 其余单元并保留打开的 writable，点击重试复用断点重新起 worker（`run.busy` 防重入，末段 `fsaFinishPass` 发现仍有未完成单元会重新 launch，避免提前 `close()` 产生截断文件）。
- 取消 / 移除：`disposeFsaRun` → abort 全部单元 → `fsaFinishPass` 中 `writable.abort()` 丢弃临时写入。
- 每个 8 MiB 请求只对应 1 个 32 MiB manifest 分片，仍是每次 Worker 调用 1 个外部子请求，免费版限制依旧安全。

验证（`probe-fsa-download.mjs`，96MiB、8MiB 分片、4 线程模拟延迟 + 注入 500 + 末单元刻意挂起）：暂停后进度冻结（32MiB 不变）、继续恢复、注入 500 自动重试成功、取消后 writer aborted、重试后 100,675,641 字节 SHA-256 一致且写入字节总数 == 文件大小（无重叠无缺口）、最大 Range 8,388,608 字节、picker 取消为已取消、pageErrors 为空；回归 e2e（67MiB SW 路径）、300MB 跨节点、截断检测全部通过。

> v1.3.5 起并发上限由 4 提升到 6，并改为合并写入；速度显示口径重写，详见 §18.8。


### 18.8 速度显示严重偏低与 FSA 写入开销修复（v1.3.5）

现象：升级到 v1.3.4 后，传输中心显示速度只有十几~几十 KB/s，体感比浏览器原生下载（几 MB/s）慢很多；实际字节仍在持续写入。

根因（显示口径 bug，`noteFsaProgress`）：

- 旧实现每次收到网络分块都先执行 `task.loaded = loaded`，但只有距离上次采样超过 200ms 的那一次才更新 `_lastProgressAt` 并计算速度。
- 于是到采样时刻，`prevLoaded = task.loaded` 取到的是**上一次分块**的已传字节（也就是 10~30ms 前的那个分块），而 `elapsed` 却是距上次采样的 200ms+。`instant = 单个分块大小 / 0.2s`，与真实吞吐无关：在真实 3~10 MB/s 的链路上，64KB 分块会被算成约 320 KB/s，16KB 分块只有约 80 KB/s，SMALL 尾块甚至只有十几 KB/s。
- 初始测速在 `probe-fsa-download.mjs` 中同样复现：实际约 20 MB/s 的本地下载，旧代码显示 1.67 MB/s / 378 KB/s；修复后同场景显示 27 MB/s。

v1.3.5 改动：

- 新增统一测速器 `resetTransferSpeed` / `sampleTransferSpeed` / `transferDisplaySpeed`：
  - 只在采样点（间隔 >= 250ms）比较 `loaded` 与 `_speedLoaded`（上一次采样保存的字节），计算窗口真实增量；
  - 平滑权重 0.4；若距上次采样超过 1500ms（停顿、暂停、重试退避），丢弃旧均值直接用新窗口增量；
  - `transferDisplaySpeed` 在超过 2.5s 没有新采样时显示 0，不再把陈旧速度挂在界面上；
  - FSA 与 Service Worker 两条进度来源都走同一测速器；启动 / 继续 / 重试时各自 `resetTransferSpeed`。
- 修复 `noteFsaProgress` 的更新节奏：每个网络块都更新进度与测速，但 DOM 更新仍按 200ms 节流。
- 合并 FSA 写入，降低每次 `writable.write` 的异步 IPC 开销：
  - `unit` 新增 `written`（已提交偏移）、`pending` / `pendingBytes`（待写缓冲）；`fsaFetchUnit` 每收到一块先入缓冲，达到 `FSA_WRITE_FLUSH_BYTES = 1 MiB` 或 `FSA_WRITE_FLUSH_MS = 120ms` 才调用一次 `flushFsaUnit`。
  - `flushFsaUnit` 合并缓冲、按 `unit.start + unit.written` 绝对偏移写入，写成功后才累加 `unit.written` 与 `run.loaded`；暂停 / 取消 / 失败时 `dropFsaUnitBuffer` 丢弃未提交缓冲，重试从 `unit.written` 重新拉取缺失尾部，不重复不丢字节。
  - 低速链路上每个分块间隔大于 120ms，会逐块立刻写入，进度与测速仍然连续。
- `FSA_CONCURRENCY` 由 4 提升到 6，进一步掩盖单请求延迟与慢节点跳数。

验证（`probe-fsa-download.mjs` + `probe-speed-accuracy.mjs`）：

- 速度精度：页面注入每 64KB / 20ms 的限速流（6 路合计约 15~19 MB/s），三次采样显示 13.3 / 12.8 / 17.2 MB/s，实测 14.4 / 17.6 / 15.9 MB/s，显示/实测中位数 0.96；修复前同场景会显示 ~0.1~0.3 MB/s。
- 写入合并：96 MiB 文件共 205 次 `writable.write`（约 1573 个网络分块），平均 491 KB/次，最大单次 3.8 MB；写入总字节与文件大小一致。
- 完整回归：`probe-fsa-download.mjs`（暂停冻结 / 继续 / 注入 500 重试 / 取消 abort / 重试后 SHA-256 一致 / 最大 Range 8 MiB / picker 取消）、`probe-download-control.mjs`（260 MiB SW 控制）、`e2e.mjs`、`probe-300mb.mjs` 全部通过，pageErrors 为空。
