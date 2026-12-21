/**
 * R2 Cloud Drive - Cloudflare Worker
 * Material Design Style
 * By HandsomeMJZ
 * ============================================
 * 配置说明 (Configuration)
 * ============================================
 *
 * 1. R2 存储桶 (必须)
 *    在 wrangler.toml 中绑定 R2 存储桶:
 *    [[r2_buckets]]
 *    binding = "R2_BUCKET"
 *    bucket_name = "your-bucket-name"
 *
 * 2. D1 数据库 (必须 - 用于文件路径映射和上传会话)
 *    在 wrangler.toml 中绑定 D1:
 *    [[d1_databases]]
 *    binding = "DB"
 *    database_name = "your-db-name"
 *    database_id = "your-database-id"
 *
 * 3. 访问密码 (可选 - 不设置则为公开访问)
 *    在 Worker 环境变量中设置:
 *    ACCESS_PASSWORD = "your-password"
 *
 * 4. 站点标题 (可选)
 *    SITE_TITLE = "My Cloud Drive"
 *
 * 5. 云盘图标 (可选 - 图片链接)
 *    CLOUD_ICON_URL = "https://example.com/icon.png"
 *
 * 6. 登录页背景图 (可选 - 图片链接，不设置则为淡灰色)
 *    LOGIN_BACKGROUND_URL = "https://example.com/login-bg.jpg"
 *
 * 7. 存储节点密钥 (可选 - 节点 Worker 接收分片时使用)
 *    STORAGE_NODE_TOKEN = "your-node-token"
 */

const MIME_TYPES = {
  // Images
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp',
  // Videos
  mp4: 'video/mp4', webm: 'video/webm', ogg: 'video/ogg', avi: 'video/x-msvideo',
  mov: 'video/quicktime', mkv: 'video/x-matroska',
  // Audio
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', aac: 'audio/aac',
  m4a: 'audio/mp4', opus: 'audio/opus',
  // Documents
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // Text
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv',
  html: 'text/html', css: 'text/css', js: 'text/javascript',
  json: 'application/json', xml: 'application/xml',
  // Archives
  zip: 'application/zip', tar: 'application/x-tar', gz: 'application/gzip',
  rar: 'application/x-rar-compressed', '7z': 'application/x-7z-compressed',
};

function getMimeType(filename) {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function getFileIcon(filename) {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico'];
  const videoExts = ['mp4', 'webm', 'ogg', 'avi', 'mov', 'mkv'];
  const audioExts = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'opus'];
  const docExts = ['pdf', 'doc', 'docx'];
  const sheetExts = ['xls', 'xlsx', 'csv'];
  const slideExts = ['ppt', 'pptx'];
  const codeExts = ['js', 'ts', 'py', 'java', 'c', 'cpp', 'go', 'rs', 'rb', 'php', 'html', 'css', 'json', 'xml', 'yaml', 'yml'];
  const archiveExts = ['zip', 'tar', 'gz', 'rar', '7z'];
  const textExts = ['txt', 'md', 'log'];

  if (imageExts.includes(ext)) return { icon: 'image', color: '#34A853' };
  if (videoExts.includes(ext)) return { icon: 'movie', color: '#EA4335' };
  if (audioExts.includes(ext)) return { icon: 'audio_file', color: '#FBBC04' };
  if (docExts.includes(ext)) return { icon: 'description', color: '#4285F4' };
  if (sheetExts.includes(ext)) return { icon: 'table_chart', color: '#34A853' };
  if (slideExts.includes(ext)) return { icon: 'slideshow', color: '#FF6D00' };
  if (codeExts.includes(ext)) return { icon: 'code', color: '#9C27B0' };
  if (archiveExts.includes(ext)) return { icon: 'folder_zip', color: '#795548' };
  if (textExts.includes(ext)) return { icon: 'article', color: '#607D8B' };
  return { icon: 'insert_drive_file', color: '#5F6368' };
}

function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatDate(date) {
  if (!date) return '-';
  return new Date(date).toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
    timeZone: 'Asia/Shanghai'
  });
}

// RFC 6266 / 5987 attachment header with an ASCII fallback for older browsers and clients.
function contentDispositionAttachment(filename = 'download') {
  const safe = String(filename || 'download').replace(/[\r\n]/g, ' ').trim() || 'download';
  const ascii = safe.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_').slice(0, 150) || 'download';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

function escapeAttr(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtml(value = '') {
  return escapeAttr(value);
}

function jsString(value = '') {
  return JSON.stringify(String(value ?? ''));
}

function jsAttr(source = '') {
  return escapeAttr(source);
}

function renderLogoIcon(iconUrl = '', fallbackIcon = 'cloud') {
  const url = String(iconUrl || '').trim();
  if (url) {
    return `<div class="logo-icon logo-icon-custom"><img src="${escapeAttr(url)}" alt=""></div>`;
  }
  return `<div class="logo-icon"><span class="material-icons-round">${fallbackIcon}</span></div>`;
}

function renderHTML(content, title = 'R2 云盘') {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${title}</title>
<link href="https://cdn.jsdelivr.net/npm/material-icons@1.13.12/iconfont/round.css" rel="stylesheet">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23F29900'/%3E%3Cpath d='M20 44h26a9 9 0 0 0 1.6-17.9A13 13 0 0 0 22 23a10.5 10.5 0 0 0-2 21z' fill='%23fff'/%3E%3C/svg%3E">
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  [hidden] { display: none !important; }

    :root {
    --primary: #1A73E8;
    --primary-light: #E8F0FE;
    --primary-dark: #1557B0;
    --surface: #FFFFFF;
    --background: #F8F9FA;
    --on-surface: #202124;
    --on-surface-variant: #5F6368;
    --outline: #DADCE0;
    --error: #D93025;
    --success: #1E8E3E;
    --warning: #F29900;
    --shadow-1: 0 1px 2px rgba(60,64,67,.3), 0 1px 3px 1px rgba(60,64,67,.15);
    --shadow-2: 0 1px 3px rgba(60,64,67,.3), 0 4px 8px 3px rgba(60,64,67,.15);
    --shadow-3: 0 4px 8px 3px rgba(60,64,67,.15), 0 1px 3px rgba(60,64,67,.3);
    --radius-s: 4px;
    --radius-m: 8px;
    --radius-l: 16px;
    --radius-xl: 28px;
    --font-display: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
    --font-body: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", Roboto, sans-serif;
  }

  /* ── Dark Mode ── */
  [data-theme="dark"] {
    --primary: #8AB4F8;
    --primary-light: #1A2332;
    --primary-dark: #C6DAFC;
    --surface: #1E1E1E;
    --background: #121212;
    --on-surface: #E8EAED;
    --on-surface-variant: #9AA0A6;
    --outline: #3C4043;
    --error: #F28B82;
    --success: #81C995;
    --warning: #FDD663;
    --shadow-1: 0 1px 2px rgba(0,0,0,.3), 0 1px 3px 1px rgba(0,0,0,.15);
    --shadow-2: 0 1px 3px rgba(0,0,0,.3), 0 4px 8px 3px rgba(0,0,0,.15);
    --shadow-3: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3);
  }
  [data-theme="dark"] .snackbar { background: #3C4043; color: #E8EAED; }
  [data-theme="dark"] .snackbar-action { color: #8AB4F8; }
  [data-theme="dark"] .selection-bar { background: #1A2332; color: #8AB4F8; }
  [data-theme="dark"] .selection-bar .icon-btn { color: #8AB4F8; }
  [data-theme="dark"] .login-card { background: #1E1E1E; }
  [data-theme="dark"] .file-card-icon[style*="FFF8E1"] { background: #3C2E00 !important; }

  html, body { height: 100vh; overflow: hidden; }
  body {
    font-family: var(--font-body);
    background: var(--background);
    color: var(--on-surface);
    height: 100vh;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    -webkit-font-smoothing: antialiased;
  }

  /* ── Top App Bar ── */
  .app-bar {
    z-index: 100;
    height: 64px;
    background: var(--surface);
    border-bottom: 1px solid var(--outline);
    display: flex; align-items: center;
    padding: 0 24px; gap: 16px;
    box-shadow: var(--shadow-1);
  }
  .app-bar-logo {
    display: flex; align-items: center; gap: 10px;
    text-decoration: none; color: inherit;
  }
  .logo-icon {
    width: 40px; height: 40px;
    background: linear-gradient(135deg, #FFB74D 0%, #FB8C00 100%);
    border-radius: 12px;
    display: flex; align-items: center; justify-content: center;
    color: white; font-size: 20px;
    overflow: hidden; flex-shrink: 0;
  }
  /* Material Icons Round：jsDelivr CDN 提供 @font-face 和基础样式，此处增强对齐和尺寸稳定性 */
  .material-icons-round {
    font-family: "Material Icons Round";
    font-weight: normal;
    font-style: normal;
    font-size: 24px;
    line-height: 1;
    letter-spacing: normal;
    text-transform: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    white-space: nowrap;
    word-wrap: normal;
    direction: ltr;
    flex-shrink: 0;
    vertical-align: middle;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
    -moz-osx-font-smoothing: grayscale;
    font-feature-settings: "liga";
  }
  .logo-icon .material-icons-round { font-size: inherit; }
  .logo-icon-custom { background: transparent; }
  .logo-icon-custom img {
    width: 100%; height: 100%;
    display: block; object-fit: cover;
  }
  .app-bar-title {
    font-family: var(--font-display);
    font-size: 22px; font-weight: 400;
    color: var(--on-surface);
  }
  .app-bar-spacer { flex: 1; }
  .app-bar-actions { display: flex; align-items: center; gap: 8px; }

  /* ── Icon Button ── */
  .icon-btn {
    width: 40px; height: 40px;
    border: none; background: transparent; cursor: pointer;
    border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    color: var(--on-surface-variant);
    transition: background .2s;
    position: relative;
  }
  .icon-btn:hover { background: rgba(60,64,67,.08); }
  .icon-btn:active { background: rgba(60,64,67,.12); }
  .icon-btn .material-icons-round { font-size: 20px; }

  .theme-ripple {
    position: fixed; left: 0; top: 0; z-index: 10000;
    width: 1px; height: 1px; border-radius: 50%;
    pointer-events: none; transform: translate(-50%, -50%) scale(0);
    transition: transform .55s cubic-bezier(.4, 0, .2, 1);
    will-change: transform;
  }
  ::view-transition-old(root),
  ::view-transition-new(root) {
    animation: none;
    mix-blend-mode: normal;
  }

  /* ── Layout ── */
  .layout { display: flex; flex: 1; min-height: 0; }

  /* ── Sidebar ── */
  .sidebar {
    width: 256px; flex-shrink: 0;
    background: var(--surface);
    padding: 8px 0;
    border-right: 1px solid var(--outline);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-height: 0;
  }
  /* Navigation items live in a scrollable middle region, so the storage card below
     stays pinned to the bottom of the viewport no matter how many menu items exist. */
  .sidebar-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: rgba(128,128,128,.35) transparent;
  }
  .sidebar-scroll::-webkit-scrollbar { width: 6px; }
  .sidebar-scroll::-webkit-scrollbar-thumb { background: rgba(128,128,128,.32); border-radius: 3px; }
  .sidebar-scroll::-webkit-scrollbar-thumb:hover { background: rgba(128,128,128,.5); }
  .sidebar-scroll::-webkit-scrollbar-track { background: transparent; }
  .sidebar-section { padding: 8px 0; flex-shrink: 0; }
  .sidebar-label {
    font-family: var(--font-display);
    font-size: 11px; font-weight: 500;
    color: var(--on-surface-variant);
    letter-spacing: .8px; text-transform: uppercase;
    padding: 8px 16px 4px;
  }
  .sidebar-item {
    display: flex; align-items: center; gap: 12px;
    padding: 0 16px; height: 40px; cursor: pointer;
    border-radius: var(--radius-xl); margin: 2px 8px;
    border: none; background: transparent;
    color: var(--on-surface-variant);
    transition: background .15s;
    text-decoration: none; font-size: 14px;
    font-family: var(--font-body); font-weight: 500;
    width: calc(100% - 16px); text-align: left;
  }
  .sidebar-item:hover { background: rgba(60,64,67,.08); }
  .sidebar-item.active {
    background: var(--primary-light);
    color: var(--primary-dark);
    font-weight: 700;
  }
  .sidebar-item.active .material-icons-round { color: var(--primary); }
  .sidebar-item .material-icons-round { font-size: 20px; }
  .sidebar-divider { height: 1px; background: var(--outline); margin: 8px 16px; }

  /* ── Main Content ── */
  .main { flex: 1; padding: 24px 32px; overflow-x: hidden; overflow-y: auto; min-height: 0; }

  /* ── Breadcrumb ── */
  .breadcrumb {
    display: flex; align-items: center; gap: 4px;
    margin-bottom: 20px; flex-wrap: wrap;
  }
  .breadcrumb-item {
    display: flex; align-items: center; gap: 4px;
    font-family: var(--font-display); font-size: 14px;
  }
  .breadcrumb-link {
    color: var(--on-surface-variant); text-decoration: none;
    padding: 4px 8px; border-radius: var(--radius-s);
    transition: background .15s;
  }
  .breadcrumb-link:hover { background: rgba(60,64,67,.08); color: var(--on-surface); }
  .breadcrumb-current { color: var(--on-surface); font-weight: 500; padding: 4px 8px; }
  .breadcrumb-sep { color: var(--on-surface-variant); font-size: 18px; }

  /* ── Toolbar ── */
  .toolbar {
    display: flex; align-items: center; gap: 12px;
    margin-bottom: 16px; flex-wrap: wrap;
  }
  .toolbar-right { margin-left: auto; display: flex; align-items: center; gap: 8px; }

  /* ── FAB ── */
  .fab {
    display: inline-flex; align-items: center; gap: 8px;
    background: var(--primary); color: white;
    border: none; border-radius: var(--radius-xl);
    padding: 0 24px; height: 48px; cursor: pointer;
    font-family: var(--font-display); font-size: 14px; font-weight: 500;
    box-shadow: var(--shadow-2); transition: box-shadow .2s, background .2s;
    letter-spacing: .25px;
  }
  .fab:hover { background: var(--primary-dark); box-shadow: var(--shadow-3); }
  .fab .material-icons-round { font-size: 18px; }

  /* ── Outlined Button ── */
  .btn-outlined {
    display: inline-flex; align-items: center; gap: 8px;
    background: transparent; color: var(--primary);
    border: 1px solid var(--outline); border-radius: var(--radius-xl);
    padding: 0 20px; height: 40px; cursor: pointer;
    font-family: var(--font-display); font-size: 14px; font-weight: 500;
    transition: background .15s, border-color .15s;
  }
  .btn-outlined:hover { background: var(--primary-light); border-color: var(--primary); }
  .btn-outlined .material-icons-round { font-size: 18px; }

  /* ── File Grid ── */
  .file-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 8px;
    margin-bottom: 32px;
  }
  .file-card {
    background: var(--surface);
    border: 1px solid var(--outline);
    border-radius: var(--radius-m);
    padding: 12px;
    cursor: pointer;
    transition: box-shadow .15s, border-color .15s;
    display: flex; flex-direction: column; gap: 8px;
    position: relative; user-select: none;
  }
  .file-card:hover { box-shadow: var(--shadow-2); border-color: transparent; }
  .file-card.selected { border-color: var(--primary); background: var(--primary-light); }
  .file-card-icon {
    width: 48px; height: 48px;
    border-radius: var(--radius-s);
    display: flex; align-items: center; justify-content: center;
    font-size: 28px;
  }
  .file-card-name {
    font-size: 13px; font-weight: 500;
    color: var(--on-surface);
    overflow: hidden; text-overflow: ellipsis;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    line-height: 1.4;
  }
  .file-card-meta {
    font-size: 11px; color: var(--on-surface-variant);
    display: flex; flex-direction: column; gap: 2px;
  }
  .file-card-actions {
    position: absolute; top: 8px; right: 8px;
    opacity: 0; transition: opacity .15s;
  }
  .file-card:hover .file-card-actions { opacity: 1; }

  /* ── File List (Table) ── */
  .file-list { width: 100%; border-collapse: collapse; }
  .file-list th {
    text-align: left; padding: 8px 12px;
    font-size: 12px; font-weight: 500;
    color: var(--on-surface-variant);
    border-bottom: 1px solid var(--outline);
    white-space: nowrap; cursor: pointer; user-select: none;
  }
  .file-list th:hover { color: var(--on-surface); }
  .file-list th .th-inner { display: flex; align-items: center; gap: 4px; }
  .file-list td { padding: 6px 12px; border-bottom: 1px solid var(--outline); }
  .file-list tr:hover td { background: rgba(60,64,67,.04); }
  .file-list tr.selected td { background: var(--primary-light); }
  .file-row-icon { display: flex; align-items: center; gap: 12px; }
  .file-row-name {
    font-size: 14px; color: var(--on-surface); cursor: pointer;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 400px;
  }
  .file-row-name:hover { color: var(--primary); text-decoration: underline; }
  .file-row-meta { font-size: 13px; color: var(--on-surface-variant); white-space: nowrap; }
  .file-row-actions { opacity: 0; display: flex; gap: 4px; }
  tr:hover .file-row-actions { opacity: 1; }

  /* ── Empty State ── */
  .empty-state {
    display: flex; flex-direction: column; align-items: center;
    justify-content: center; padding: 80px 0; gap: 16px;
    color: var(--on-surface-variant);
  }
  .empty-state > .material-icons-round { font-size: 80px; opacity: .4; color: var(--primary); }
  .empty-state h3 { font-family: var(--font-display); font-size: 20px; font-weight: 400; }
  .empty-state p { font-size: 14px; text-align: center; max-width: 300px; }

  /* ── Modal ── */
  .modal-overlay {
    position: fixed; inset: 0; z-index: 200;
    background: rgba(0,0,0,.6);
    display: flex; align-items: center; justify-content: center;
    padding: 24px; opacity: 0; pointer-events: none;
    transition: opacity .2s;
  }
  .modal-overlay.open { opacity: 1; pointer-events: all; }
  .modal {
    background: var(--surface); border-radius: var(--radius-l);
    width: 100%; max-width: 480px;
    box-shadow: var(--shadow-3);
    transform: translateY(20px) scale(.97);
    transition: transform .2s;
    overflow: hidden;
  }
  .modal-overlay.open .modal { transform: none; }
  .modal-header {
    padding: 24px 24px 16px;
    display: flex; align-items: center; gap: 12px;
  }
  .modal-title { font-family: var(--font-display); font-size: 20px; font-weight: 400; }
  .modal-body { padding: 0 24px 16px; }
  .modal-footer {
    padding: 8px 16px 16px;
    display: flex; justify-content: flex-end; gap: 8px;
  }
  .share-summary {
    display: flex; align-items: center; gap: 10px;
    padding: 10px 12px; margin-bottom: 16px;
    border: 1px solid var(--outline); border-radius: var(--radius-m);
    background: rgba(60,64,67,.04);
  }
  #shareModal .modal { max-width: 720px; max-height: calc(100dvh - 48px); display: flex; flex-direction: column; }
  #shareModal .modal-body { overflow-y: auto; min-height: 0; }
  #settingsModal .modal-body { overflow-y: auto; max-height: min(62vh, 540px); }
  #shareModal .modal-header, #shareModal .modal-footer { flex-shrink: 0; }
  #shareModal .share-records { max-height: none; overflow: visible; }
  #shareModal .share-record-meta { overflow-wrap: anywhere; }
  #shareModal .modal-footer { flex-wrap: wrap; }
  /* 存储节点弹窗：限制在视口内，节点列表与弹窗主体可纵向滚动，避免内容被裁剪 */
  #storageNodesModal .modal {
    max-width: 560px; max-height: calc(100dvh - 48px);
    display: flex; flex-direction: column;
  }
  #storageNodesModal .modal-header, #storageNodesModal .modal-footer { flex-shrink: 0; }
  #storageNodesModal .modal-body {
    flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
    padding-right: 16px;
  }
  #storageNodesModal .node-list {
    max-height: min(40vh, 320px); overflow-y: auto;
    margin-bottom: 12px; padding-right: 4px;
  }
  @media (max-width: 560px) {
    #storageNodesModal .node-list { max-height: 34vh; }
  }
  /* 矮视口下只保留弹窗主体一层滚动，避免嵌套滚动条 */
  @media (max-height: 560px) {
    #storageNodesModal .node-list { max-height: none; overflow: visible; padding-right: 0; }
  }
  .share-summary .material-icons-round { color: var(--primary); }
  .share-summary-main { min-width: 0; flex: 1; }
  .share-summary-label { font-size: 12px; color: var(--on-surface-variant); margin-bottom: 2px; }
  .share-summary-path { font-size: 14px; color: var(--on-surface); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .share-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .share-form-grid .full { grid-column: 1 / -1; }
  .share-hint { font-size: 12px; color: var(--on-surface-variant); margin-top: 6px; line-height: 1.45; }
  .share-result {
    display: none; margin-top: 16px; padding: 12px;
    border: 1px solid var(--outline); border-radius: var(--radius-m);
    background: var(--primary-light);
  }
  .share-result.open { display: block; }
  .share-link-row { display: flex; gap: 8px; align-items: center; margin-top: 8px; }
  .share-link-row .text-field { flex: 1; min-width: 0; }
  .share-records {
    margin-top: 18px; border-top: 1px solid var(--outline);
    padding-top: 14px; display: flex; flex-direction: column; gap: 8px;
    max-height: 260px; overflow-y: auto;
  }
  .share-record-row {
    border: 1px solid var(--outline); border-radius: var(--radius-m);
    padding: 10px 12px; background: var(--surface);
  }
  .share-record-row.editing { border-color: var(--primary); background: var(--primary-light); }
  .share-record-top { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
  .share-record-url {
    flex: 1; min-width: 0; font-size: 13px; color: var(--primary);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .share-record-meta { font-size: 12px; color: var(--on-surface-variant); line-height: 1.5; }
  .share-record-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .share-record-actions .btn-outlined { height: 32px; padding: 0 10px; font-size: 12px; }
  .share-record-empty {
    padding: 14px; border: 1px dashed var(--outline); border-radius: var(--radius-m);
    color: var(--on-surface-variant); font-size: 13px; text-align: center;
  }
  @media (max-width: 640px) {
    .share-form-grid { grid-template-columns: 1fr; }
    .share-link-row { flex-direction: column; align-items: stretch; }
  }

  /* ── Transfer Center (全局传输中心) ── */
  .transfer-trigger { position: relative; }
  .transfer-badge, .sidebar-badge {
    display: none; align-items: center; justify-content: center;
    min-width: 18px; height: 18px; padding: 0 5px;
    border-radius: 999px; background: var(--primary); color: #fff;
    font-size: 10px; font-weight: 700; line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .transfer-badge { position: absolute; top: 4px; right: 4px; box-shadow: 0 0 0 2px var(--surface); }
  .transfer-badge.show, .sidebar-badge.show { display: inline-flex; }
  .transfer-badge.active { animation: transferPulse 1.6s ease-in-out infinite; }
  .sidebar-badge { margin-left: auto; background: var(--primary); color: #fff; }
  @keyframes transferPulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.12); } }
  .transfer-backdrop {
    position: fixed; inset: 0; z-index: 185;
    background: rgba(0,0,0,.32); opacity: 0; pointer-events: none;
    transition: opacity .2s ease;
  }
  .transfer-backdrop.open { opacity: 1; pointer-events: auto; }
  .transfer-drawer {
    position: fixed; top: 0; right: 0; bottom: 0; z-index: 190;
    width: min(440px, 100vw); background: var(--surface);
    border-left: 1px solid var(--outline);
    box-shadow: -8px 0 32px rgba(0,0,0,.18);
    display: flex; flex-direction: column;
    transform: translateX(102%); transition: transform .26s cubic-bezier(.4,0,.2,1);
    visibility: hidden;
  }
  .transfer-drawer.open { transform: none; visibility: visible; }
  body.theme-hollow .transfer-drawer { background: var(--glass-bg-strong); backdrop-filter: var(--glass-blur); -webkit-backdrop-filter: var(--glass-blur); border-left: 1px solid var(--glass-border); }
  .transfer-header {
    display: flex; align-items: flex-start; gap: 12px;
    padding: 20px 20px 14px; border-bottom: 1px solid var(--outline);
    flex-shrink: 0;
  }
  .transfer-heading { flex: 1; min-width: 0; }
  .transfer-heading-title { display: flex; align-items: center; gap: 8px; font-family: var(--font-display); font-size: 19px; font-weight: 500; color: var(--on-surface); }
  .transfer-heading-title .material-icons-round { font-size: 22px; color: var(--primary); }
  .transfer-summary { margin-top: 4px; font-size: 12px; color: var(--on-surface-variant); line-height: 1.5; }
  .transfer-tabs {
    display: flex; align-items: center; gap: 6px;
    padding: 10px 16px; border-bottom: 1px solid var(--outline); flex-shrink: 0;
  }
  .transfer-tab {
    border: none; background: transparent; cursor: pointer;
    padding: 6px 12px; border-radius: 999px;
    font-family: var(--font-body); font-size: 13px; font-weight: 500;
    color: var(--on-surface-variant); transition: background .15s, color .15s;
    display: inline-flex; align-items: center; gap: 6px;
  }
  .transfer-tab:hover { background: rgba(60,64,67,.08); }
  .transfer-tab.active { background: var(--primary-light); color: var(--primary-dark); }
  .transfer-tab-count { font-size: 11px; opacity: .8; font-variant-numeric: tabular-nums; }
  [data-theme="dark"] .transfer-tab:hover { background: rgba(232,234,237,.08); }
  .transfer-clear {
    margin-left: auto; border: none; background: transparent; cursor: pointer;
    font-family: var(--font-body); font-size: 12px; color: var(--primary);
    padding: 6px 8px; border-radius: var(--radius-s); white-space: nowrap;
  }
  .transfer-clear:hover { background: var(--primary-light); }
  .transfer-clear:disabled { opacity: .4; cursor: default; background: transparent; }
  .transfer-list {
    flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
    padding: 10px 12px 24px; display: flex; flex-direction: column; gap: 8px;
  }
  .transfer-empty {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 10px; padding: 64px 24px; color: var(--on-surface-variant); text-align: center;
    font-size: 13px; line-height: 1.6;
  }
  .transfer-empty .material-icons-round { font-size: 52px; opacity: .32; color: var(--primary); }
  .transfer-empty strong { font-size: 15px; font-weight: 500; color: var(--on-surface); }
  .transfer-item {
    display: flex; align-items: flex-start; gap: 10px;
    padding: 12px; border: 1px solid var(--outline);
    border-radius: 12px; background: var(--surface);
  }
  body.theme-hollow .transfer-item { background: var(--glass-bg); border-color: var(--glass-border); }
  .transfer-item.status-error { border-color: rgba(217,48,37,.35); }
  .transfer-item.status-done { border-color: rgba(30,142,62,.3); }
  .transfer-type-icon {
    width: 36px; height: 36px; border-radius: 10px; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center;
    background: var(--primary-light); color: var(--primary);
  }
  .transfer-type-icon .material-icons-round { font-size: 20px; }
  .transfer-item.type-download .transfer-type-icon { background: rgba(52,168,83,.14); color: #1E8E3E; }
  [data-theme="dark"] .transfer-item.type-download .transfer-type-icon { color: #81C995; background: rgba(129,201,149,.14); }
  .transfer-item.type-upload .transfer-type-icon { background: rgba(26,115,232,.12); color: var(--primary); }
  .transfer-main { flex: 1; min-width: 0; }
  .transfer-top { display: flex; align-items: center; gap: 8px; }
  .transfer-name {
    flex: 1; min-width: 0; font-size: 13px; font-weight: 500; color: var(--on-surface);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .transfer-status {
    flex-shrink: 0; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 999px;
    background: rgba(60,64,67,.08); color: var(--on-surface-variant);
  }
  .transfer-status.st-running, .transfer-status.st-preparing { background: var(--primary-light); color: var(--primary-dark); }
  .transfer-status.st-done { background: rgba(30,142,62,.12); color: var(--success); }
  .transfer-status.st-error { background: rgba(217,48,37,.12); color: var(--error); }
  .transfer-status.st-paused { background: rgba(242,153,0,.16); color: #B06000; }
  [data-theme="dark"] .transfer-status.st-paused { color: var(--warning); }
  .transfer-status.st-handed { background: rgba(52,168,83,.14); color: var(--success); }
  .transfer-sub {
    margin-top: 4px; font-size: 12px; color: var(--on-surface-variant);
    line-height: 1.5; overflow-wrap: anywhere;
  }
  .transfer-item.status-error .transfer-sub { color: var(--error); }
  .transfer-progress {
    height: 5px; margin-top: 8px; border-radius: 999px; background: var(--outline); overflow: hidden;
  }
  .transfer-progress-fill {
    height: 100%; width: 0%; border-radius: inherit; background: var(--primary);
    transition: width .15s linear, background .15s;
  }
  .transfer-item.status-done .transfer-progress-fill { background: var(--success); }
  .transfer-item.status-error .transfer-progress-fill { background: var(--error); }
  .transfer-item.status-paused .transfer-progress-fill { background: var(--warning); }
  .transfer-actions { display: flex; align-items: center; gap: 2px; flex-shrink: 0; margin-top: -2px; }
  .transfer-act {
    width: 32px; height: 32px; border: none; background: transparent; border-radius: 50%;
    display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
    color: var(--on-surface-variant); transition: background .15s, color .15s;
  }
  .transfer-act:hover { background: rgba(60,64,67,.08); color: var(--primary); }
  .transfer-act[data-transfer-action="remove"]:hover, .transfer-act[data-transfer-action="cancel"]:hover { color: var(--error); background: rgba(217,48,37,.08); }
  .transfer-act .material-icons-round { font-size: 18px; }
  .transfer-error-msg { margin-top: 4px; font-size: 11px; color: var(--error); line-height: 1.45; overflow-wrap: anywhere; }
  @media (max-width: 560px) {
    .transfer-header { padding: 16px 16px 12px; }
    .transfer-tabs { padding: 8px 12px; overflow-x: auto; }
    .transfer-list { padding: 8px 8px 20px; }
  }

  /* ── Toolbar Search ── */
  .toolbar-search {
    display: flex; align-items: center; gap: 6px;
    height: 40px; min-width: 200px; max-width: 320px; flex: 1 1 220px;
    padding: 0 8px 0 12px; border: 1px solid var(--outline); border-radius: var(--radius-xl);
    background: var(--surface); transition: border-color .15s, box-shadow .15s;
  }
  .toolbar-search:focus-within { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light); }
  .toolbar-search > .material-icons-round { font-size: 18px; color: var(--on-surface-variant); flex-shrink: 0; }
  .toolbar-search input {
    flex: 1; min-width: 0; border: none; outline: none; background: transparent;
    font-family: var(--font-body); font-size: 13px; color: var(--on-surface); height: 100%;
  }
  .toolbar-search input::placeholder { color: var(--on-surface-variant); }
  .toolbar-search .icon-btn { width: 28px; height: 28px; flex-shrink: 0; }
  .toolbar-search .icon-btn .material-icons-round { font-size: 16px; }
  body.theme-hollow .toolbar-search { background: var(--glass-bg); border-color: var(--glass-border); }
  .search-empty {
    display: flex; flex-direction: column; align-items: center; gap: 8px;
    padding: 56px 16px; color: var(--on-surface-variant); font-size: 13px; text-align: center;
  }
  .search-empty .material-icons-round { font-size: 44px; opacity: .35; }
  @media (max-width: 720px) {
    .toolbar-search { order: 3; max-width: none; flex-basis: 100%; }
  }

  /* ── Global Drag & Drop Overlay ── */
  .drop-overlay {
    position: fixed; inset: 0; z-index: 280;
    display: flex; align-items: center; justify-content: center;
    background: rgba(26,115,232,.12); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
    opacity: 0; pointer-events: none; transition: opacity .15s ease;
  }
  .drop-overlay.open { opacity: 1; pointer-events: auto; }
  .drop-overlay-card {
    display: flex; flex-direction: column; align-items: center; gap: 10px;
    padding: 40px 56px; border-radius: 24px; border: 2px dashed var(--primary);
    background: var(--surface); box-shadow: var(--shadow-3); text-align: center;
  }
  .drop-overlay-card .material-icons-round { font-size: 56px; color: var(--primary); }
  .drop-overlay-card strong { font-size: 18px; font-weight: 500; color: var(--on-surface); }
  .drop-overlay-card span { font-size: 13px; color: var(--on-surface-variant); }

  /* ── Upload Modal Tip ── */
  .upload-tip {
    display: flex; gap: 10px; align-items: flex-start;
    padding: 12px 14px; border-radius: var(--radius-m);
    background: var(--primary-light); color: var(--on-surface);
    font-size: 12px; line-height: 1.6;
  }
  .upload-tip .material-icons-round { font-size: 18px; color: var(--primary); flex-shrink: 0; margin-top: 1px; }
  .upload-tip strong { display: block; font-size: 13px; font-weight: 600; margin-bottom: 2px; }

  /* ── Upload Zone ── */
  .upload-zone {
    border: 2px dashed var(--outline); border-radius: var(--radius-m);
    padding: 40px 24px; text-align: center;
    cursor: pointer; transition: border-color .15s, background .15s;
    margin-bottom: 16px;
  }
  .upload-zone:hover, .upload-zone.drag-over {
    border-color: var(--primary); background: var(--primary-light);
  }
  .upload-zone .material-icons-round { font-size: 48px; color: var(--primary); margin-bottom: 12px; }
  .upload-zone h4 { font-family: var(--font-display); font-size: 16px; margin-bottom: 4px; }
  .upload-zone p { font-size: 13px; color: var(--on-surface-variant); }

  /* ── Preview Modal ── */
  .preview-overlay {
    position: fixed; inset: 0; z-index: 220;
    background: rgba(0,0,0,.7);
    display: flex; align-items: center; justify-content: center;
    padding: 16px;
    opacity: 0; pointer-events: none;
    transition: opacity .2s;
  }
  .preview-overlay.open { opacity: 1; pointer-events: all; }
  .preview-modal {
    background: var(--surface); border-radius: var(--radius-l);
    width: 100%; max-width: 92vw;
    height: 88vh;
    box-shadow: var(--shadow-3);
    display: flex; flex-direction: column;
    overflow: hidden;
  }
  .preview-header {
    display: flex; align-items: center; gap: 12px;
    padding: 14px 20px;
    border-bottom: 1px solid var(--outline);
    flex-shrink: 0;
  }
  .preview-title {
    font-family: var(--font-display);
    font-size: 16px; font-weight: 500;
    flex: 1; overflow: hidden;
    text-overflow: ellipsis; white-space: nowrap;
  }
  .preview-header-actions {
    display: flex; align-items: center; gap: 4px;
  }
  .preview-body {
    flex: 1; min-height: 0;
    display: flex; align-items: center; justify-content: center;
    overflow: hidden;
    background: var(--background);
  }
  .preview-body img {
    max-width: 100%; max-height: 100%;
    object-fit: contain;
    padding: 8px;
  }
  .preview-body video {
    max-width: 100%; max-height: 100%;
    width: 100%; padding: 8px;
  }
  .preview-body audio {
    width: 80%; padding: 0 24px;
  }
  .preview-body iframe,
  .preview-body embed {
    width: 100%; height: 100%;
    border: none;
  }
  .preview-body .preview-text-wrap {
    width: 100%; height: 100%;
    overflow: auto;
    padding: 16px 24px;
  }
  .preview-body .preview-text-wrap pre {
    font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
    font-size: 13px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-all;
    color: var(--on-surface);
    margin: 0;
  }
  .preview-loading {
    display: flex; flex-direction: column;
    align-items: center; gap: 12px;
    color: var(--on-surface-variant);
  }
  .preview-unavailable {
    display: flex; flex-direction: column;
    align-items: center; gap: 12px;
    color: var(--on-surface-variant);
    padding: 24px; text-align: center;
  }
  .preview-unavailable .material-icons-round { font-size: 64px; opacity: .4; }
  .preview-unavailable h3 { font-family: var(--font-display); font-size: 18px; font-weight: 400; margin: 0; }
  .preview-unavailable p { font-size: 14px; margin: 0; max-width: 360px; }

  /* ── Progress ── */
  .progress-list { display: flex; flex-direction: column; gap: 8px; max-height: 200px; overflow-y: auto; }
  .progress-item { display: flex; flex-direction: column; gap: 4px; }
  .progress-item-name { font-size: 13px; display: flex; justify-content: space-between; }
  .progress-bar { height: 4px; background: var(--outline); border-radius: 2px; overflow: hidden; }
  .progress-fill { height: 100%; background: var(--primary); border-radius: 2px; transition: width .3s; }
  .progress-fill.done { background: var(--success); }
  .progress-fill.error { background: var(--error); }

  /* ── Input ── */
  .text-field {
    width: 100%; padding: 12px 16px;
    border: 1px solid var(--outline); border-radius: var(--radius-s);
    font-family: var(--font-body); font-size: 14px; color: var(--on-surface);
    background: var(--surface); outline: none; transition: border-color .15s;
  }
  .text-field:focus { border-color: var(--primary); border-width: 2px; }
  .field-label {
    display: block; font-size: 12px; font-weight: 500;
    color: var(--on-surface-variant); margin-bottom: 6px;
  }

  /* ── Chip ── */
  .chip {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 0 12px; height: 32px; border-radius: 16px;
    border: 1px solid var(--outline); background: transparent;
    font-size: 13px; cursor: pointer; font-family: var(--font-body);
    color: var(--on-surface); transition: background .15s;
  }
  .chip:hover { background: rgba(60,64,67,.08); }
  .chip.active { background: var(--primary-light); border-color: var(--primary); color: var(--primary-dark); }
  .chip .material-icons-round { font-size: 16px; }

  /* ── Snackbar ── */
  .snackbar {
    position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%) translateY(80px);
    background: #323232; color: white; border-radius: var(--radius-s);
    padding: 12px 24px; font-size: 14px; z-index: 300;
    display: flex; align-items: center; gap: 16px;
    box-shadow: var(--shadow-3); transition: transform .3s cubic-bezier(.4,0,.2,1);
    white-space: nowrap;
  }
  .snackbar.show { transform: translateX(-50%) translateY(0); }
  .snackbar-action { color: #BB86FC; font-weight: 500; cursor: pointer; background: none; border: none; font-size: 14px; }

  /* ── Login ── */
  .login-wrap {
    flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center;
    background: #F1F3F4;
    position: relative; overflow: hidden; padding: 24px;
  }
  [data-theme="dark"] .login-wrap { background: var(--background); }
  .login-bg-image {
    position: absolute; inset: 0; z-index: 0;
    width: 100%; height: 100%; object-fit: cover;
  }
  .login-theme-toggle {
    position: fixed; top: 24px; right: 24px; z-index: 2;
    background: var(--surface); box-shadow: var(--shadow-1);
  }
  .login-card {
    background: var(--surface); border-radius: var(--radius-l);
    padding: 48px 40px; width: 400px; max-width: 100%;
    box-shadow: var(--shadow-2); text-align: center;
    position: relative; z-index: 1;
  }
  .login-logo { margin-bottom: 32px; }
  .login-logo .logo-icon { width: 64px; height: 64px; margin: 0 auto 16px; border-radius: 20px; font-size: 32px; }
  .login-title { font-family: var(--font-display); font-size: 28px; font-weight: 400; margin-bottom: 8px; }
  .login-sub { color: var(--on-surface-variant); font-size: 14px; margin-bottom: 32px; }
  .login-btn {
    width: 100%; height: 48px; background: var(--primary); color: white;
    border: none; border-radius: var(--radius-xl); cursor: pointer;
    font-family: var(--font-display); font-size: 16px; font-weight: 500;
    margin-top: 16px; transition: background .15s; box-shadow: var(--shadow-1);
  }
  .login-btn:hover { background: var(--primary-dark); }
  .login-error { color: var(--error); font-size: 13px; margin-top: 8px; min-height: 20px; }

  /* ── View Toggle ── */
  .view-toggle { display: flex; border: 1px solid var(--outline); border-radius: var(--radius-m); overflow: hidden; }
  .view-toggle-btn {
    width: 40px; height: 36px; border: none; background: transparent;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; color: var(--on-surface-variant); transition: background .15s;
  }
  .view-toggle-btn:hover { background: rgba(60,64,67,.08); }
  .view-toggle-btn.active { background: var(--primary-light); color: var(--primary); }
  .view-toggle-btn .material-icons-round { font-size: 20px; }

  /* ── Responsive ── */
  @media (max-width: 768px) {
    .sidebar { display: none; }
    .main { padding: 16px; }
    .file-grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
    .app-bar-title { font-size: 18px; }
    .login-theme-toggle { top: 16px; right: 16px; }
  }

  /* ── Context Menu ── */
  .context-menu {
    position: fixed; z-index: 250;
    background: var(--surface); border-radius: var(--radius-m);
    box-shadow: var(--shadow-3); padding: 4px 0; min-width: 180px;
    display: none;
  }
  .context-menu.open { display: block; }
  .context-menu-item {
    display: flex; align-items: center; gap: 12px;
    padding: 10px 16px; cursor: pointer; font-size: 14px;
    color: var(--on-surface); transition: background .1s;
  }
  .context-menu-item:hover { background: rgba(60,64,67,.08); }
  .context-menu-item.danger { color: var(--error); }
  .context-menu-item .material-icons-round { font-size: 18px; color: var(--on-surface-variant); }
  .context-menu-item.danger .material-icons-round { color: var(--error); }
  .context-menu-divider { height: 1px; background: var(--outline); margin: 4px 0; }

  /* ── Storage Bar ── */
  .storage-info { padding: 14px 16px; flex-shrink: 0; margin-top: 0; border: none; border-top: 1px solid var(--outline); border-radius: 0; background: var(--surface); text-align: left; width: 100%; cursor: pointer; max-height: 60vh; overflow-y: auto; }
  .storage-info:hover { background: rgba(60,64,67,.08); }
  body.theme-hollow .storage-info { background: transparent; border-top-color: var(--glass-border); }
  .storage-bar { height: 4px; background: var(--outline); border-radius: 2px; overflow: hidden; margin: 6px 0; }
  .storage-fill { height: 100%; background: var(--primary); border-radius: 2px; }
  .storage-text { font-size: 12px; color: var(--on-surface-variant); }
  .storage-details { display: none; margin-top: 12px; gap: 10px; flex-direction: column; }
  .storage-info.expanded .storage-details { display: flex; }
  .storage-node-name { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--on-surface); }
  .storage-node-meta { font-size: 11px; color: var(--on-surface-variant); margin-top: 2px; }

  /* ── Selection Bar ── */
  .selection-bar {
    position: fixed; bottom: 0; left: 0; right: 0; z-index: 150;
    background: var(--primary); color: white; height: 56px;
    display: flex; align-items: center; padding: 0 24px; gap: 16px;
    transform: translateY(100%); transition: transform .25s cubic-bezier(.4,0,.2,1);
    box-shadow: 0 -2px 8px rgba(0,0,0,.2);
  }
  .selection-bar.open { transform: none; }
  .selection-bar-count { font-family: var(--font-display); font-size: 16px; font-weight: 500; flex: 1; }
    .selection-bar .icon-btn { color: white; }
  .selection-bar .icon-btn:hover { background: rgba(255,255,255,.15); }

  /* ── Action Bar (Horizontal) ── */
  .action-bar {
    display: flex; align-items: center; gap: 4px;
    background: var(--surface);
    border: 1px solid var(--outline);
    border-radius: var(--radius-m);
    padding: 4px 8px;
    margin-bottom: 16px;
    min-height: 48px;
    flex-wrap: wrap;
    box-shadow: var(--shadow-1);
    transition: opacity .2s;
  }
  .action-bar:empty { display: none; }
  .action-bar-count {
    font-size: 13px; font-weight: 500;
    color: var(--on-surface-variant);
    padding: 0 8px; white-space: nowrap;
  }
  .action-bar-divider {
    width: 1px; height: 28px;
    background: var(--outline); margin: 0 4px;
  }
  .action-btn {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 6px 12px;
    border: none; background: transparent;
    border-radius: var(--radius-s);
    cursor: pointer;
    font-family: var(--font-body); font-size: 13px; font-weight: 500;
    color: var(--on-surface-variant);
    transition: background .15s, color .15s;
    white-space: nowrap;
  }
  .action-btn:hover { background: rgba(60,64,67,.08); color: var(--on-surface); }
  .action-btn:active { background: rgba(60,64,67,.12); }
  .action-btn .material-icons-round { font-size: 18px; }
  .action-btn.danger:hover { color: var(--error); background: rgba(217,48,37,.08); }
  .action-btn:disabled {
    opacity: .38; cursor: default; pointer-events: none;
  }
  [data-theme="dark"] .action-btn:hover { background: rgba(232,234,237,.08); color: var(--on-surface); }
  [data-theme="dark"] .action-btn.danger:hover { background: rgba(242,139,130,.08); }
  .action-bar.download-only { display: none; }
  .action-bar.download-only.has-download { display: flex; }
  .download-progress {
    display: none; align-items: center; gap: 10px;
    margin-left: auto; min-width: 260px; max-width: 560px;
    flex: 1 1 360px; padding: 2px 4px;
  }
  .download-progress.open { display: flex; }
  .download-progress .material-icons-round {
    font-size: 18px; color: var(--primary); flex: 0 0 auto;
  }
  .download-progress-main {
    display: flex; flex-direction: column; gap: 5px;
    min-width: 0; flex: 1;
  }
  .download-progress-top {
    display: flex; align-items: center; justify-content: space-between;
    gap: 12px; min-width: 0; font-size: 12px;
  }
  .download-progress-name {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    color: var(--on-surface); font-weight: 500;
  }
  .download-progress-stats {
    color: var(--on-surface-variant); white-space: nowrap; flex: 0 0 auto;
  }
  .download-progress-bar {
    height: 6px; border-radius: 999px; overflow: hidden;
    background: var(--outline);
  }
  .download-progress-fill {
    width: 0%; height: 100%; border-radius: inherit;
    background: var(--primary); transition: width .15s linear, background .15s;
  }
  .download-progress.done .download-progress-fill { background: var(--success); }
  .download-progress.error .download-progress-fill { background: var(--error); }
  @media (max-width: 720px) {
    .download-progress { min-width: 100%; margin-left: 0; }
  }

  .node-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
  .node-row {
    display: flex; align-items: center; gap: 12px;
    padding: 10px 12px; border: 1px solid var(--outline);
    border-radius: var(--radius-m); background: var(--background);
  }
  .node-row-main { flex: 1; min-width: 0; }
  .node-row-title { font-size: 14px; font-weight: 500; color: var(--on-surface); }
  .node-row-sub { font-size: 12px; color: var(--on-surface-variant); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .node-row-bar { height: 4px; background: var(--outline); border-radius: 2px; overflow: hidden; margin-top: 8px; }
  .node-row-fill { height: 100%; background: var(--primary); border-radius: 2px; }
  .node-form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .node-form-grid .full { grid-column: 1 / -1; }
  @media (max-width: 560px) {
    .node-form-grid { grid-template-columns: 1fr; }
  }

  /* ── R2 File Viewer (in storage node modal) ── */
  .r2file-view { display: none; flex-direction: column; gap: 0; }
  .r2file-view.open { display: flex; }
  .r2file-toolbar { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
  .r2file-toolbar .node-row-title { flex: 1; }
  .r2file-list { display: flex; flex-direction: column; gap: 4px; max-height: min(45vh, 360px); overflow-y: auto; margin-bottom: 12px; }
  .r2file-row {
    display: flex; align-items: center; gap: 10px;
    padding: 8px 12px; border-radius: var(--radius-s);
    border: 1px solid transparent;
    font-size: 13px; font-family: 'Consolas','Monaco',monospace;
    color: var(--on-surface);
  }
  .r2file-row:hover { background: rgba(60,64,67,.06); }
  .r2file-key {
    flex: 1; min-width: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .r2file-size { font-size: 12px; color: var(--on-surface-variant); white-space: nowrap; flex-shrink: 0; }
  .r2file-stats { font-size: 12px; color: var(--on-surface-variant); margin-bottom: 8px; }
  .r2file-load-more { text-align: center; margin-top: 4px; }
  .r2file-load-more button {
    padding: 6px 20px; border: 1px solid var(--outline);
    border-radius: var(--radius-xl); background: transparent;
    cursor: pointer; font-size: 13px; color: var(--primary);
    transition: background .15s;
  }
  .r2file-load-more button:hover { background: rgba(60,64,67,.08); }
  .r2file-load-more button:disabled { opacity: .38; cursor: default; }
  .node-view-toggle { display: none; }
  .node-view-toggle.open { display: flex; }

  /* ── Orphan Cleanup ── */
  .orphan-list { display: flex; flex-direction: column; gap: 4px; max-height: 360px; overflow-y: auto; margin-bottom: 12px; }
  .orphan-row {
    display: flex; align-items: center; gap: 10px;
    padding: 8px 12px; border-radius: var(--radius-s);
    cursor: pointer; transition: background .1s;
    border: 1px solid transparent;
  }
  .orphan-row:hover { background: rgba(60,64,67,.06); }
  .orphan-row:has(input:checked) { background: var(--primary-light); border-color: var(--primary); }
  .orphan-check { width: 18px; height: 18px; flex-shrink: 0; cursor: pointer; accent-color: var(--primary); }
  .orphan-key {
    flex: 1; min-width: 0; font-size: 13px; font-family: 'Consolas','Monaco',monospace;
    color: var(--on-surface); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .orphan-size { font-size: 12px; color: var(--on-surface-variant); white-space: nowrap; flex-shrink: 0; }
  .orphan-select-all { display: flex; align-items: center; gap: 8px; padding: 4px 12px; margin-bottom: 4px; font-size: 13px; color: var(--on-surface-variant); cursor: pointer; }
  .orphan-stats { font-size: 12px; color: var(--on-surface-variant); padding: 0 12px; margin-bottom: 8px; }
  @keyframes spin { to { transform: rotate(360deg); } }

    /* ── Dark Mode Toggle ── */
  /* Icon is handled by JS toggleDarkMode() */

  /* ── Foot Bar ── */
  .foot-bar {
    background: var(--surface);
    border-top: 1px solid var(--outline);
    padding: 12px 24px;
    font-size: 12px;
    color: var(--on-surface-variant);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    flex-wrap: wrap;
    text-align: center;
    line-height: 1.6;
  }
  .foot-bar a {
    color: var(--primary);
    text-decoration: none;
  }
  .foot-bar a:hover {
    text-decoration: underline;
  }
  .foot-bar-sep {
    color: var(--outline);
    user-select: none;
  }
  @media (max-width: 768px) {
    .foot-bar {
      padding: 10px 16px;
      flex-direction: column;
      gap: 6px;
    }
    .foot-bar-sep {
      display: none;
    }
  }

  /* Glass surfaces, round selection controls and floating action island (pull.js). */
  :root {
    --glass-blur: blur(28px) saturate(190%);
    --glass-bg: rgba(255,255,255,.60);
    --glass-bg-strong: rgba(255,255,255,.86);
    --glass-border: rgba(255,255,255,.70);
    --glass-shadow: 0 8px 32px rgba(31,38,135,.16), inset 0 1px 0 rgba(255,255,255,.65);
    --font-body: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
    --font-display: var(--font-body);
  }
  [data-theme="dark"] {
    --glass-bg: rgba(28,28,32,.55); --glass-bg-strong: rgba(28,28,32,.88);
    --glass-border: rgba(255,255,255,.22);
    --glass-shadow: 0 8px 32px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.18);
  }
  body.theme-hollow { background: radial-gradient(1200px 600px at 12% -10%,rgba(26,115,232,.16),transparent 60%), radial-gradient(1000px 520px at 88% -8%,rgba(156,39,176,.14),transparent 60%), var(--background); }
  body.theme-hollow::before, body.has-custom-bg::before { content:''; position:fixed; inset:0; pointer-events:none; z-index:0; }
  body.theme-hollow::before { background:radial-gradient(640px 380px at 55% 88%,rgba(52,168,83,.14),transparent 70%); }
  body.has-custom-bg::before { background:linear-gradient(rgba(248,249,250,.45),rgba(248,249,250,.65)),var(--drive-bg-image) center / cover no-repeat; }
  [data-theme="dark"] body.has-custom-bg::before { background:linear-gradient(rgba(18,18,18,.50),rgba(18,18,18,.72)),var(--drive-bg-image) center / cover no-repeat; }
  .app-bar, .layout, body > main, .login-wrap, .foot-bar { position:relative; z-index:1; }
  body:not(.theme-hollow) .foot-bar { background:var(--surface); backdrop-filter:none; -webkit-backdrop-filter:none; }
  body.theme-hollow .app-bar, body.theme-hollow .sidebar, body.theme-hollow .foot-bar, body.theme-hollow .action-bar, body.theme-hollow .file-list { background:var(--glass-bg); backdrop-filter:var(--glass-blur); -webkit-backdrop-filter:var(--glass-blur); border-color:var(--glass-border); }
  body.theme-hollow .modal, body.theme-hollow .preview-modal, body.theme-hollow .context-menu, body.theme-hollow .login-card { background:var(--glass-bg-strong); backdrop-filter:var(--glass-blur); -webkit-backdrop-filter:var(--glass-blur); border:1px solid var(--glass-border); box-shadow:var(--glass-shadow); border-radius:24px; }
  body.theme-hollow .file-card { background:var(--glass-bg); backdrop-filter:var(--glass-blur); -webkit-backdrop-filter:var(--glass-blur); border:1px solid var(--glass-border); box-shadow:var(--glass-shadow); border-radius:20px; animation:cardIn .35s ease backwards; }
  body.theme-hollow .file-card.selected { background:var(--primary-light); border-color:var(--primary); }
  @keyframes cardIn { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:none; } }
  .file-card-top { display:flex; align-items:center; justify-content:space-between; margin-bottom:8px; }
  .row-check { width:24px; height:24px; border-radius:50%; border:2px solid rgba(128,128,128,.55); background:var(--surface); display:inline-flex; align-items:center; justify-content:center; cursor:pointer; flex:none; padding:0; }
  body.theme-hollow .row-check { background:var(--glass-bg); }
  .row-check .material-icons-round { font-size:16px; visibility:hidden; }
  .row-check.on, .row-check.partial { background:var(--primary); border-color:var(--primary); color:var(--surface); }
  .row-check.on .material-icons-round, .row-check.partial .material-icons-round { visibility:visible; }
  .file-card.cut, .file-list tr.cut { opacity:.55; }
  body.theme-hollow .selection-bar { left:50%; right:auto; transform:translateX(-50%) translateY(120px); bottom:22px; width:max-content; max-width:calc(100vw - 24px); height:auto; min-height:56px; padding:8px 10px; gap:4px; background:rgba(22,22,28,.82); color:#fff; border:1px solid rgba(255,255,255,.25); border-radius:999px; box-shadow:0 12px 40px rgba(0,0,0,.4); backdrop-filter:var(--glass-blur); overflow-x:auto; visibility:hidden; }
  body.theme-hollow .selection-bar.open { transform:translateX(-50%) translateY(0); visibility:visible; }
  .selection-bar-count { flex:none; padding:0 8px; font-size:14px; white-space:nowrap; }
  body.theme-hollow .selection-bar .icon-btn { color:#fff; flex:none; }
  body.theme-hollow .snackbar { border-radius:999px; backdrop-filter:var(--glass-blur); }
  .upload-item { flex-wrap:wrap; }
  .upload-item-pct { min-width:180px; width:auto; text-align:right; font-variant-numeric:tabular-nums; }
  #settingsModal .modal { max-width:640px; max-height:90dvh; overflow-y:auto; }
  .bg-preview { width:100%; aspect-ratio:16/9; background:var(--background) center / cover no-repeat; border:1px solid var(--outline); border-radius:16px; margin-bottom:16px; display:flex; align-items:center; justify-content:center; color:var(--on-surface-variant); }
  .settings-actions { display:flex; gap:8px; flex-wrap:wrap; }
  .preview-modal { width:min(1100px,96vw); height:88dvh; max-height:94dvh; }
  .preview-header-actions { flex-shrink:0; }
  .preview-body .preview-text-wrap { width:100%; height:100%; overflow:auto; align-self:stretch; }
  .preview-body .preview-text-wrap pre { margin:0; white-space:pre; overflow:visible; }
  .code-editor { width:100%; height:100%; display:flex; flex-direction:column; background:var(--surface); }
  .code-toolbar { display:flex; align-items:center; gap:12px; padding:8px 12px; border-bottom:1px solid var(--outline); font-size:12px; flex-wrap:wrap; }
  .code-status { flex:1; color:var(--on-surface-variant); }
  .code-surface { position:relative; flex:1; min-height:0; overflow:hidden; }
  .code-surface pre, .code-surface textarea { position:absolute; inset:0; width:100%; height:100%; border:0; margin:0; padding:16px; font:14px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace; letter-spacing:normal; tab-size:4; white-space:pre; overflow:auto; text-align:left; border-radius:0; }
  .code-surface pre { pointer-events:none; color:var(--on-surface); background:transparent; }
  .code-surface textarea { resize:none; background:transparent; color:transparent; caret-color:var(--on-surface); -webkit-text-fill-color:transparent; outline:none; }
  .code-surface textarea::selection { background:rgba(66,133,244,.30); }
  .tok-comment { color:#5c8062; } .tok-string { color:#a53e20; } .tok-keyword { color:#8654b5; font-weight:600; } .tok-number { color:#146a9a; } .tok-key { color:#1565c0; }
  [data-theme="dark"] .tok-comment { color:#8aab80; } [data-theme="dark"] .tok-string { color:#e7ad85; } [data-theme="dark"] .tok-keyword { color:#c5a3f0; } [data-theme="dark"] .tok-number { color:#8dcce8; } [data-theme="dark"] .tok-key { color:#8ab4f8; }
  @media (max-width:768px) {
    .app-bar { padding:0 10px; gap:8px; } .app-bar-title { max-width:36vw; font-size:16px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .app-bar-actions { gap:0; } .app-bar-actions .icon-btn { width:34px; height:36px; } .desktop-only { display:none; }
    .toolbar { flex-wrap:wrap; gap:8px; } .action-bar { flex-wrap:nowrap; overflow-x:auto; } .action-btn { flex-shrink:0; }
    .action-btn span:not(.material-icons-round) { display:none; } .file-card-actions { opacity:1; }
    .preview-overlay { padding:6px; } .preview-modal { width:100%; height:94dvh; } .preview-header { padding:10px; }
    .preview-header-actions { gap:0; } .selection-bar-count { font-size:12px; } .selection-bar .icon-btn { width:34px; }
    .main { padding-bottom:90px; } .upload-item-pct { width:100%; text-align:left; }
  }
  @media (prefers-reduced-motion:reduce) { .file-card { animation:none; } }

  /* ── Version Update Badge ── */
  .version-info {
    display: inline-flex; align-items: center; gap: 6px;
    cursor: pointer; position: relative;
    text-decoration: none; color: inherit;
    transition: color .15s;
    /* Expand hover area upward so the mouse doesn't lose hover when bridging to tooltip */
    padding-top: 6px; margin-top: -6px;
  }
  .version-info:hover { color: var(--primary); }
  .version-badge {
    display: none;
    font-size: 10px; font-weight: 700;
    background: var(--error); color: #fff;
    border-radius: 10px; padding: 1px 7px;
    line-height: 1.6; white-space: nowrap;
    animation: versionPulse 2s ease-in-out infinite;
  }
  .version-badge.show { display: inline; }
  @keyframes versionPulse {
    0%, 100% { opacity: 1; }
    50% { opacity: .65; }
  }
  /* Transparent hover bridge — keeps :hover active while cursor crosses the gap */
  .version-info::before {
    content: ''; position: absolute;
    bottom: 100%; left: 0; right: 0;
    height: 22px;
    background: transparent;
  }
  .version-tooltip {
    opacity: 0; visibility: hidden;
    pointer-events: none;
    position: absolute; bottom: calc(100% + 4px); left: 50%;
    transform: translateX(-50%) translateY(6px);
    background: var(--surface);
    border: 1px solid var(--outline); border-radius: var(--radius-m);
    box-shadow: var(--shadow-3); padding: 14px 18px; min-width: 260px;
    z-index: 500; text-align: left; cursor: default;
    transition: opacity .2s ease, visibility .2s ease, transform .2s cubic-bezier(.4,0,.2,1);
    transition-delay: .3s; /* delay hiding — gives time to reach the link */
  }
  .version-info:hover .version-tooltip {
    opacity: 1; visibility: visible;
    pointer-events: auto;
    transform: translateX(-50%) translateY(0);
    transition-delay: 0s; /* show instantly */
  }
  .version-tooltip-title {
    font-size: 14px; font-weight: 600; color: var(--on-surface); margin-bottom: 6px;
  }
  .version-tooltip-body { font-size: 12px; color: var(--on-surface-variant); line-height: 1.6; margin-bottom: 10px; }
  .version-tooltip-link {
    font-size: 12px; color: var(--primary); text-decoration: none; font-weight: 500;
  }
  .version-tooltip-link:hover { text-decoration: underline; }
</style>
</head>
<body>
${content}

<footer class="foot-bar">
  <span class="version-info" id="versionInfo" title="检查更新">
    <span>v1.3.5</span>
    <span class="version-badge" id="versionBadge">有新版本</span>
    <span class="version-tooltip" id="versionTooltip">
      <div class="version-tooltip-title">版本更新检查</div>
      <div class="version-tooltip-body" id="versionTooltipBody">正在检查...</div>
      <a class="version-tooltip-link" id="versionTooltipLink" href="https://github.com/HandsomeMJZ/R2-Cloud-Drive" target="_blank" rel="noopener noreferrer">前往 GitHub 查看 →</a>
    </span>
  </span>
  <span class="foot-bar-sep">|</span>
  <a href="https://github.com/HandsomeMJZ" target="_blank" rel="noopener noreferrer">Github@HandsomeMJZ</a>
  <span class="foot-bar-sep">|</span>
  <span>用户存储之内容需符合当地法律法规，本程序不承担法律责任。</span>
</footer>

<div class="snackbar" id="snackbar">
  <span id="snackbar-msg"></span>
  <button class="snackbar-action" onclick="hideSnackbar()" style="display:none" id="snackbar-action-btn"></button>
</div>

<div class="preview-overlay" id="previewOverlay" onclick="if(event.target===this)closePreview()">
  <div class="preview-modal">
    <div class="preview-header">
      <span class="material-icons-round" style="color:var(--primary)">visibility</span>
      <span class="preview-title" id="previewTitle">预览</span>
      <div class="preview-header-actions">
        <button class="icon-btn" id="previewDlBtn" title="下载" onclick="doPreviewDownload()">
          <span class="material-icons-round">download</span>
        </button>
        <button class="icon-btn" onclick="closePreview()" title="关闭">
          <span class="material-icons-round">close</span>
        </button>
      </div>
    </div>
    <div class="preview-body" id="previewBody">
      <div class="preview-loading">
        <span class="material-icons-round" style="font-size:48px;opacity:.4">hourglass_empty</span>
        <p>加载中...</p>
      </div>
    </div>
  </div>
</div>

<div class="context-menu" id="contextMenu">
  <div class="context-menu-item" onclick="ctxCopy()">
    <span class="material-icons-round">content_copy</span><span>复制</span>
  </div>
  <div class="context-menu-item" onclick="ctxCut()">
    <span class="material-icons-round">content_cut</span><span>剪切</span>
  </div>
  <div class="context-menu-item" onclick="ctxPaste()">
    <span class="material-icons-round">content_paste</span><span>粘贴</span>
  </div>
  <div class="context-menu-item" onclick="ctxShare()">
    <span class="material-icons-round">ios_share</span><span>分享设置</span>
  </div>
  <div class="context-menu-divider"></div>
  <div class="context-menu-item" onclick="ctxPreview()">
    <span class="material-icons-round">visibility</span><span>预览</span>
  </div>
  <div class="context-menu-item" onclick="ctxDownload()">
    <span class="material-icons-round">download</span><span>下载</span>
  </div>
  <div class="context-menu-item" onclick="ctxRename()">
    <span class="material-icons-round">drive_file_rename_outline</span><span>重命名</span>
  </div>
  <div class="context-menu-item" onclick="ctxCopyLink()">
    <span class="material-icons-round">link</span><span>复制链接</span>
  </div>
  <div class="context-menu-divider"></div>
  <div class="context-menu-item danger" onclick="ctxDelete()">
    <span class="material-icons-round">delete_outline</span><span>删除</span>
  </div>
</div>

<script>
// ── State ──
let viewMode = localStorage.getItem('viewMode') || 'grid';
let selectedFiles = new Set();
let ctxTarget = null;
let currentPath = '';
let sortBy = 'name';
let sortDir = 1;

// ── Helper (client-side) ──
function formatSize(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatDate(date) {
  if (!date) return '-';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '-';
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

// ── Clipboard (Copy/Cut) ──
let clipboard = { items: [], action: null, sourcePath: '' }; // action: 'copy' or 'cut'

// ── Storage ──
const STORAGE_TOTAL = 10 * 1024 * 1024 * 1024; // 10 GB per account/node
let storageUsed = 0;
let storageExpanded = false;

// ── Snackbar ──
let snackbarTimer;
function showSnackbar(msg, action, actionCb) {
  const el = document.getElementById('snackbar');
  const msgEl = document.getElementById('snackbar-msg');
  const btnEl = document.getElementById('snackbar-action-btn');
  msgEl.textContent = msg;
  if (action && actionCb) {
    btnEl.textContent = action; btnEl.style.display = ''; btnEl.onclick = actionCb;
  } else { btnEl.style.display = 'none'; }
  el.classList.add('show');
  clearTimeout(snackbarTimer);
  snackbarTimer = setTimeout(hideSnackbar, 4000);
}
function hideSnackbar() { document.getElementById('snackbar').classList.remove('show'); }

const SW_DOWNLOAD_PATH = '/__r2dl';
const SW_DOWNLOAD_THRESHOLD = 64 * 1024 * 1024;
// Chunked save via File System Access API. Each request is small enough that the Worker stays far
// below the Workers free plan limits (10 ms CPU, 50 subrequests per invocation), and the page
// itself pumps the bytes so the download is not bound by Chrome's 5-minute Service Worker
// lifetime. Also gives exact progress, pause/resume and cancel without relying on a SW stream.
// 8 MiB range units fetched over up to FSA_CONCURRENCY parallel connections. Parallel units
// hide per-request latency (Worker cold start + storage-node hop) and work around single-stream
// throttling on lossy links, where one connection can sit at tens of KB/s.
const FSA_UNIT_BYTES = 8 * 1024 * 1024;
const FSA_CONCURRENCY = 6;
const FSA_MAX_RETRIES = 5;
const FSA_RETRY_BASE_MS = 300;
// Network chunks are coalesced before each File System Access write: one async write IPC per
// network chunk caps fast links, while the time threshold keeps progress live on slow links.
const FSA_WRITE_FLUSH_BYTES = 1024 * 1024;
const FSA_WRITE_FLUSH_MS = 120;
const fsaDownloadRuns = new Map(); // taskId -> run state (page-owned chunked save)
const TRANSFER_STORE_KEY = 'r2drive_transfer_tasks_v1';
const MAX_TRANSFER_HISTORY = 60;
const MAX_CONCURRENT_UPLOADS = 2;
let downloadServiceWorkerPromise = null;

function supportsChunkedSave() {
  return typeof window.showSaveFilePicker === 'function' && window.isSecureContext === true;
}

function disposeFsaRun(taskId) {
  const run = fsaDownloadRuns.get(taskId);
  if (!run) return;
  run.canceled = true;
  run.paused = false;
  run.failed = false;
  abortFsaActive(run);
  wakeFsaWaiters(run);
}

function downloadUrl(path) {
  if (window.__shareId) {
    const params = new URLSearchParams();
    params.set('id', window.__shareId);
    if (window.__shareTargetType !== 'file' && path) params.set('path', path);
    return '/api/share-download?' + params.toString();
  }
  return '/api/download?path=' + encodeURIComponent(path);
}

const CSRF_HEADER = { 'X-R2Drive-CSRF': 'same-origin' };
function jsonHeaders(extra) {
  return Object.assign({ 'Content-Type': 'application/json' }, CSRF_HEADER, extra || {});
}

function getFileSizeByName(name) {
  for (const el of document.querySelectorAll('[data-name]')) {
    if (el.dataset.name === name) return Number(el.dataset.size || 0);
  }
  return 0;
}

function formatTransferStats(loaded, total, speed, done) {
  if (done) return '100% · ' + formatSize(total || loaded) + ' · 完成';
  const speedText = formatSize(speed) + '/s';
  if (total > 0) {
    const pct = Math.min(100, Math.floor(loaded / total * 100));
    return pct + '% · ' + formatSize(loaded) + ' / ' + formatSize(total) + ' · ' + speedText;
  }
  return formatSize(loaded) + ' · ' + speedText;
}

function trackTransferSpeed(initialLoaded) {
  let lastBytes = Number(initialLoaded) || 0;
  let lastAt = performance.now();
  let speed = 0;
  return (loaded, force) => {
    const now = performance.now();
    const elapsed = (now - lastAt) / 1000;
    if (force || elapsed >= 0.35) {
      const instant = (loaded - lastBytes) / Math.max(elapsed, 0.001);
      speed = speed ? speed * 0.65 + instant * 0.35 : instant;
      lastBytes = loaded;
      lastAt = now;
    }
    return speed;
  };
}

// Shared download speed meter: the page-owned chunked save and the Service Worker relay both
// report here. Every sample compares against the bytes counted at the PREVIOUS sample over a
// window of at least SPEED_SAMPLE_MIN_MS, so the number reflects sustained throughput. Updating a
// "last loaded" value on every chunk while only sampling the clock on some of them (the v1.3.4
// bug) divided one network chunk by the whole window and showed tens of KB/s on multi-MB/s links.
const SPEED_SAMPLE_MIN_MS = 250;
const SPEED_STALE_MS = 1500;
const SPEED_SMOOTH_WEIGHT = 0.4;

function resetTransferSpeed(task, loaded) {
  if (!task) return;
  task._speedLoaded = Math.max(0, Number(loaded ?? task.loaded) || 0);
  task._speedAt = Date.now();
  task.speed = 0;
}

function sampleTransferSpeed(task, loaded, now) {
  if (!task || !(loaded >= 0)) return;
  if (!Number.isFinite(task._speedLoaded) || !Number.isFinite(task._speedAt) || !task._speedAt) {
    resetTransferSpeed(task, loaded);
    return;
  }
  const elapsedMs = now - task._speedAt;
  if (elapsedMs < SPEED_SAMPLE_MIN_MS) return;
  const prev = task._speedLoaded;
  task._speedLoaded = loaded;
  task._speedAt = now;
  if (loaded < prev) { task.speed = 0; return; }
  const instant = (loaded - prev) / (elapsedMs / 1000);
  // After a stall / retry / pause gap the old average is meaningless: trust the fresh window.
  if (!(task.speed > 0) || elapsedMs > SPEED_STALE_MS) task.speed = instant;
  else task.speed = task.speed * (1 - SPEED_SMOOTH_WEIGHT) + instant * SPEED_SMOOTH_WEIGHT;
}

function transferDisplaySpeed(task) {
  if (!task || !(task.speed > 0)) return 0;
  const at = Number(task._speedAt) || 0;
  // No fresh sample for a while (stalled request or retry backoff): report 0 instead of stale rate.
  if (at && Date.now() - at > SPEED_STALE_MS + 1000) return 0;
  return task.speed;
}

// ── Transfer Center state & persistence ──
let transferTasks = [];
let transferUiReady = false;
let transferDrawerOpen = false;
let transferFilter = 'all';
let transferSeq = 0;
const uploadQueue = [];
const uploadRuntime = new Map();
let activeUploadCount = 0;
let uploadBatchStats = { done: 0, failed: 0 };
let transferDrawerTimer = null;

function nextTransferId(prefix) {
  transferSeq++;
  return prefix + '_' + Date.now().toString(36) + '_' + transferSeq + '_' + Math.random().toString(36).slice(2, 7);
}

function isActiveTransferStatus(status) {
  return status === 'queued' || status === 'preparing' || status === 'running' || status === 'paused';
}

function findTransferTask(id) {
  for (let i = 0; i < transferTasks.length; i++) {
    if (transferTasks[i].id === id) return transferTasks[i];
  }
  return null;
}

function createTransferTask(fields) {
  const now = Date.now();
  const task = Object.assign({
    id: nextTransferId(fields.type === 'upload' ? 'up' : 'dl'),
    type: 'upload',
    name: '',
    path: '',
    target: '',
    size: 0,
    loaded: 0,
    speed: 0,
    status: 'queued',
    error: '',
    viaSw: false,
    mode: '',
    createdAt: now,
    updatedAt: now
  }, fields || {});
  transferTasks.unshift(task);
  return task;
}

function saveTransferHistory() {
  try {
    const snapshot = transferTasks.slice(0, MAX_TRANSFER_HISTORY + 10).map(function(t) {
      const active = isActiveTransferStatus(t.status);
      return {
        id: t.id,
        type: t.type,
        name: t.name,
        path: t.path || '',
        target: t.target || '',
        size: Number(t.size || 0),
        loaded: Number(t.loaded || 0),
        status: active ? 'error' : t.status,
        error: active ? '页面已关闭，任务已中断' : (t.error || ''),
        viaSw: !!t.viaSw,
        mode: t.mode || '',
        createdAt: t.createdAt,
        updatedAt: t.updatedAt
      };
    });
    const activeCount = transferTasks.filter(function(t) { return isActiveTransferStatus(t.status); }).length;
    const trimmed = snapshot.slice(0, Math.max(MAX_TRANSFER_HISTORY, activeCount));
    localStorage.setItem(TRANSFER_STORE_KEY, JSON.stringify(trimmed));
  } catch (_) {}
}

function loadTransferHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(TRANSFER_STORE_KEY) || '[]');
    if (!Array.isArray(raw)) return;
    transferTasks = raw.filter(function(t) {
      return t && typeof t.id === 'string' && (t.type === 'upload' || t.type === 'download') && typeof t.status === 'string';
    }).slice(0, MAX_TRANSFER_HISTORY + 10).map(function(t) {
      return {
        id: t.id,
        type: t.type,
        name: String(t.name || ''),
        path: String(t.path || ''),
        target: String(t.target || ''),
        size: Math.max(0, Number(t.size || 0)),
        loaded: Math.max(0, Number(t.loaded || 0)),
        speed: 0,
        status: isActiveTransferStatus(t.status) ? 'error' : t.status,
        error: isActiveTransferStatus(t.status) ? '页面已关闭，任务已中断' : String(t.error || ''),
        viaSw: !!t.viaSw,
        mode: t.mode === 'fsa' ? 'fsa' : (t.viaSw ? 'sw' : (t.mode || '')),
        createdAt: Number(t.createdAt || Date.now()),
        updatedAt: Number(t.updatedAt || Date.now())
      };
    });
  } catch (_) {
    transferTasks = [];
  }
}

function transferStatusLabel(task) {
  switch (task.status) {
    case 'queued': return '等待中';
    case 'preparing': return '准备中';
    case 'running': return task.type === 'upload' ? '上传中' : '下载中';
    case 'paused': return '已暂停';
    case 'handed': return '浏览器下载';
    case 'done': return '已完成';
    case 'error': return '失败';
    case 'canceled': return '已取消';
    default: return task.status || '';
  }
}

function transferSubtitle(task) {
  if (task.status === 'handed') {
    const bits = [];
    if (task.size > 0) bits.push(formatSize(task.size));
    bits.push(task.viaSw ? '浏览器下载 · 加速通道' : '浏览器下载 · 请在浏览器下载管理器中暂停/取消');
    return bits.join(' · ');
  }
  if (task.status === 'preparing') return task.type === 'download' ? '正在校验并准备下载...' : '正在准备上传...';
  if (task.status === 'queued') return '等待上传' + (task.size > 0 ? ' · ' + formatSize(task.size) : '');
  if (task.status === 'running') {
    const displaySpeed = transferDisplaySpeed(task);
    const speedText = displaySpeed > 0 ? ' · ' + formatSize(displaySpeed) + '/s' : '';
    if (task.size > 0) {
      const pct = Math.min(100, Math.floor(task.loaded / task.size * 100));
      return pct + '% · ' + formatSize(task.loaded) + ' / ' + formatSize(task.size) + speedText;
    }
    if (task.type === 'download') return (task.loaded > 0 ? formatSize(task.loaded) : '等待数据') + speedText;
    return '上传中...';
  }
  if (task.status === 'paused') {
    const total = task.size > 0 ? ' / ' + formatSize(task.size) : '';
    return '已暂停 · ' + formatSize(task.loaded) + total;
  }
  if (task.status === 'done') {
    const savedNote = task.type === 'download' && task.mode === 'fsa' ? ' · 已保存到本地' : '';
    return '已完成 · ' + formatSize(task.size || task.loaded) + savedNote + (task.path ? ' · ' + task.path : '');
  }
  if (task.status === 'error') return task.error ? '失败：' + task.error : '任务失败';
  if (task.status === 'canceled') return '已取消' + (task.loaded > 0 ? ' · 已传输 ' + formatSize(task.loaded) : '');
  return '';
}

function updateTransferBadge() {
  const active = transferTasks.filter(function(t) { return isActiveTransferStatus(t.status); });
  const count = active.length;
  const running = active.some(function(t) { return t.status === 'running' || t.status === 'queued' || t.status === 'preparing'; });
  const text = count > 99 ? '99+' : String(count);
  ['transferBadge', 'sidebarTransferBadge'].forEach(function(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('show', count > 0);
    el.classList.toggle('active', running);
  });
  const summary = document.getElementById('transferSummary');
  if (summary) {
    if (!count) summary.textContent = '大文件下载由加速通道托管，可在这里查看进度、暂停或取消';
    else {
      const uploadActive = active.filter(function(t) { return t.type === 'upload'; }).length;
      const downloadActive = active.filter(function(t) { return t.type === 'download'; }).length;
      const bits = [];
      if (uploadActive) bits.push('上传任务 ' + uploadActive + ' 个');
      if (downloadActive) bits.push('下载任务 ' + downloadActive + ' 个');
      summary.textContent = bits.join(' · ');
    }
  }
}

function transferActionButtons(task) {
  function btn(action, icon, title) {
    return '<button class="transfer-act" type="button" data-transfer-action="' + action + '" title="' + title + '" aria-label="' + title + '"><span class="material-icons-round">' + icon + '</span></button>';
  }
  let out = '';
  if (task.type === 'upload') {
    if (task.status === 'running') out += btn('pause', 'pause', '暂停') + btn('cancel', 'close', '取消');
    else if (task.status === 'queued' || task.status === 'preparing') out += btn('cancel', 'close', '取消');
    else if (task.status === 'paused') out += btn('resume', 'play_arrow', '继续') + btn('cancel', 'close', '取消');
    else if (task.status === 'error' || task.status === 'canceled') {
      const rt = uploadRuntime.get(task.id);
      if (rt && rt.file) out += btn('retry', 'refresh', '重试');
      out += btn('remove', 'delete_outline', '移除记录');
    } else out += btn('remove', 'delete_outline', '移除记录');
  } else {
    if (task.status === 'running' && (task.viaSw || task.mode === 'fsa')) out += btn('pause', 'pause', '暂停下载') + btn('cancel', 'close', '取消下载');
    else if (task.status === 'paused') out += btn('resume', 'play_arrow', '继续下载') + btn('cancel', 'close', '取消下载');
    else if (task.status === 'preparing') out += btn('cancel', 'close', '取消');
    else if (task.status === 'handed' || task.status === 'error' || task.status === 'canceled') {
      if (task.target) out += btn('retry', 'refresh', task.status === 'handed' ? '重新下载' : '重试');
      out += btn('remove', 'delete_outline', '移除记录');
    } else if (task.status === 'done') {
      out += btn('remove', 'delete_outline', '移除记录');
    }
  }
  return out;
}

function transferItemHTML(task) {
  const pct = task.size > 0 ? Math.max(0, Math.min(100, task.loaded / task.size * 100)) : 0;
  const icon = task.type === 'upload' ? 'cloud_upload' : 'download';
  const showBar = task.type === 'upload'
    ? (task.status === 'running' || task.status === 'paused' || task.status === 'done' || task.status === 'error' || task.status === 'canceled')
    : ((task.status === 'running' || task.status === 'paused' || task.status === 'done' || task.status === 'error' || task.status === 'canceled') && task.size > 0);
  const bar = showBar
    ? '<div class="transfer-progress"><div class="transfer-progress-fill" style="width:' + pct.toFixed(1) + '%"></div></div>'
    : '';
  return '<div class="transfer-item type-' + task.type + ' status-' + escapeHtml(task.status) + '" data-id="' + escapeHtml(task.id) + '">'
    + '<div class="transfer-type-icon"><span class="material-icons-round">' + icon + '</span></div>'
    + '<div class="transfer-main">'
    + '<div class="transfer-top"><span class="transfer-name" title="' + escapeHtml(task.name) + '">' + escapeHtml(task.name) + '</span>'
    + '<span class="transfer-status st-' + escapeHtml(task.status) + '">' + escapeHtml(transferStatusLabel(task)) + '</span></div>'
    + '<div class="transfer-sub">' + escapeHtml(transferSubtitle(task)) + '</div>'
    + bar
    + '</div>'
    + '<div class="transfer-actions">' + transferActionButtons(task) + '</div>'
    + '</div>';
}

function renderTransferPanel() {
  if (!transferUiReady) return;
  const listEl = document.getElementById('transferList');
  if (!listEl) return;
  updateTransferBadge();
  const counts = { all: transferTasks.length, upload: 0, download: 0 };
  transferTasks.forEach(function(t) { counts[t.type]++; });
  const countAll = document.getElementById('transferCountAll');
  const countUpload = document.getElementById('transferCountUpload');
  const countDownload = document.getElementById('transferCountDownload');
  if (countAll) countAll.textContent = counts.all ? String(counts.all) : '';
  if (countUpload) countUpload.textContent = counts.upload ? String(counts.upload) : '';
  if (countDownload) countDownload.textContent = counts.download ? String(counts.download) : '';
  const tabs = document.querySelectorAll('.transfer-tab');
  for (let i = 0; i < tabs.length; i++) tabs[i].classList.toggle('active', tabs[i].dataset.transferFilter === transferFilter);
  const finished = transferTasks.filter(function(t) { return !isActiveTransferStatus(t.status); });
  const clearBtn = document.getElementById('transferClearBtn');
  if (clearBtn) clearBtn.disabled = finished.length === 0;

  const filtered = transferTasks.filter(function(t) { return transferFilter === 'all' || t.type === transferFilter; });
  if (!filtered.length) {
    const emptyTitle = transferFilter === 'upload' ? '暂无上传任务' : (transferFilter === 'download' ? '暂无下载任务' : '暂无传输任务');
    const emptyDesc = transferFilter === 'download' ? '点击文件下载后，记录会出现在这里，实际进度由浏览器下载管理器展示。' : '上传或下载文件后，任务进度会显示在这里。';
    listEl.innerHTML = '<div class="transfer-empty"><span class="material-icons-round">swap_vert</span><strong>' + emptyTitle + '</strong><span>' + emptyDesc + '</span></div>';
    return;
  }
  listEl.innerHTML = filtered.map(transferItemHTML).join('');
}

function updateTransferRowDOM(task) {
  if (!transferDrawerOpen) return;
  const row = document.querySelector('.transfer-item[data-id="' + task.id + '"]');
  if (!row) return;
  const sub = row.querySelector('.transfer-sub');
  if (sub) sub.textContent = transferSubtitle(task);
  const fill = row.querySelector('.transfer-progress-fill');
  if (fill && task.size > 0) fill.style.width = Math.max(0, Math.min(100, task.loaded / task.size * 100)).toFixed(1) + '%';
}

function refreshTransferUI() {
  updateTransferBadge();
  if (transferDrawerOpen) renderTransferPanel();
  if (transferDrawerOpen) {
    clearTimeout(transferDrawerTimer);
    transferDrawerTimer = setTimeout(function() { if (transferDrawerOpen) renderTransferPanel(); }, 600);
  }
}

function ensureTransferUI() {
  if (transferUiReady) return true;
  const actions = document.querySelector('.app-bar-actions');
  if (!actions) return false;

  const trigger = document.createElement('button');
  trigger.className = 'icon-btn transfer-trigger';
  trigger.id = 'transferTrigger';
  trigger.type = 'button';
  trigger.title = '传输任务';
  trigger.setAttribute('aria-label', '传输任务');
  trigger.innerHTML = '<span class="material-icons-round">swap_vert</span><span class="transfer-badge" id="transferBadge"></span>';
  trigger.addEventListener('click', function(e) { e.stopPropagation(); toggleTransferPanel(); });
  actions.insertBefore(trigger, actions.firstChild);

  const sidebarSection = document.querySelector('.sidebar .sidebar-section');
  if (sidebarSection && document.getElementById('uploadModal')) {
    const sideBtn = document.createElement('button');
    sideBtn.className = 'sidebar-item';
    sideBtn.id = 'sidebarTransferBtn';
    sideBtn.type = 'button';
    sideBtn.innerHTML = '<span class="material-icons-round">swap_vert</span> 传输任务 <span class="sidebar-badge" id="sidebarTransferBadge"></span>';
    sideBtn.addEventListener('click', openTransferPanel);
    sidebarSection.insertBefore(sideBtn, sidebarSection.children[1] || null);
  }

  const holder = document.createElement('div');
  holder.innerHTML = '<div class="transfer-backdrop" id="transferBackdrop"></div>'
    + '<aside class="transfer-drawer" id="transferDrawer" aria-hidden="true" aria-label="传输中心">'
    + '<div class="transfer-header"><div class="transfer-heading">'
    + '<div class="transfer-heading-title"><span class="material-icons-round">swap_vert</span>传输中心</div>'
    + '<div class="transfer-summary" id="transferSummary"></div></div>'
    + '<button class="icon-btn" id="transferCloseBtn" type="button" title="关闭" aria-label="关闭传输中心"><span class="material-icons-round">close</span></button></div>'
    + '<div class="transfer-tabs" role="tablist">'
    + '<button class="transfer-tab active" type="button" data-transfer-filter="all" role="tab">全部 <span class="transfer-tab-count" id="transferCountAll"></span></button>'
    + '<button class="transfer-tab" type="button" data-transfer-filter="upload" role="tab">上传 <span class="transfer-tab-count" id="transferCountUpload"></span></button>'
    + '<button class="transfer-tab" type="button" data-transfer-filter="download" role="tab">下载 <span class="transfer-tab-count" id="transferCountDownload"></span></button>'
    + '<button class="transfer-clear" id="transferClearBtn" type="button">清除已结束</button>'
    + '</div>'
    + '<div class="transfer-list" id="transferList"></div>'
    + '</aside>';
  while (holder.firstChild) document.body.appendChild(holder.firstChild);

  document.getElementById('transferBackdrop').addEventListener('click', closeTransferPanel);
  document.getElementById('transferCloseBtn').addEventListener('click', closeTransferPanel);
  document.getElementById('transferClearBtn').addEventListener('click', clearFinishedTransfers);
  document.getElementById('transferList').addEventListener('click', function(e) {
    const btn = e.target.closest('[data-transfer-action]');
    if (!btn) return;
    const item = btn.closest('.transfer-item');
    if (!item) return;
    handleTransferAction(item.dataset.id, btn.dataset.transferAction);
  });
  const tabs = document.querySelectorAll('.transfer-tab');
  for (let i = 0; i < tabs.length; i++) {
    tabs[i].addEventListener('click', function() { setTransferFilter(this.dataset.transferFilter); });
  }
  transferUiReady = true;
  renderTransferPanel();
  return true;
}

function openTransferPanel() {
  ensureTransferUI();
  if (!transferUiReady) return;
  transferDrawerOpen = true;
  document.getElementById('transferBackdrop').classList.add('open');
  const drawer = document.getElementById('transferDrawer');
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  renderTransferPanel();
}

function closeTransferPanel() {
  if (!transferUiReady) return;
  transferDrawerOpen = false;
  document.getElementById('transferBackdrop').classList.remove('open');
  const drawer = document.getElementById('transferDrawer');
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
}

function toggleTransferPanel() {
  if (transferDrawerOpen) closeTransferPanel();
  else openTransferPanel();
}

function setTransferFilter(filter) {
  transferFilter = filter === 'upload' || filter === 'download' ? filter : 'all';
  renderTransferPanel();
}

function clearFinishedTransfers() {
  const before = transferTasks.length;
  transferTasks = transferTasks.filter(function(t) {
    if (isActiveTransferStatus(t.status)) return true;
    if (uploadRuntime.has(t.id)) delete uploadRuntime.get(t.id);
    disposeFsaRun(t.id);
    return false;
  });
  if (transferTasks.length !== before) {
    saveTransferHistory();
    refreshTransferUI();
  }
}

function removeTransferTask(id) {
  const task = findTransferTask(id);
  if (!task) return;
  if (task.type === 'upload' && isActiveTransferStatus(task.status)) {
    cancelUploadTask(id);
  }
  if (task.type === 'download' && isActiveTransferStatus(task.status)) {
    cancelDownloadTask(task);
  }
  if (task.type === 'download') {
    swDownloadFrames.delete(id);
    disposeFsaRun(id);
  }
  transferTasks = transferTasks.filter(function(t) { return t.id !== id; });
  const rt = uploadRuntime.get(id);
  if (rt && !rt.running) uploadRuntime.delete(id);
  saveTransferHistory();
  refreshTransferUI();
}

function handleTransferAction(id, action) {
  const task = findTransferTask(id);
  if (!task) return;
  if (task.type === 'upload') {
    if (action === 'pause') pauseUploadTask(id);
    else if (action === 'resume') resumeUploadTask(id);
    else if (action === 'cancel') cancelUploadTask(id);
    else if (action === 'retry') retryUploadTask(id);
    else if (action === 'remove') removeTransferTask(id);
  } else {
    if (action === 'pause') pauseDownloadTask(task);
    else if (action === 'resume') resumeDownloadTask(task);
    else if (action === 'cancel') cancelDownloadTask(task);
    else if (action === 'retry') retryDownloadTask(task);
    else if (action === 'remove') removeTransferTask(id);
  }
}

// ── Download task controls (progress / pause / resume / cancel via Service Worker) ──
function sendDownloadWorkerControl(task, action) {
  if (!task || !task.id) return false;
  if (!('serviceWorker' in navigator)) return false;
  const ctrl = navigator.serviceWorker.controller;
  if (!ctrl) return false;
  try {
    ctrl.postMessage({ type: 'r2dl-control', id: task.id, rid: task.runId || '', action: action });
    return true;
  } catch (_) {
    return false;
  }
}

// ── Page-owned chunked save (File System Access API) ──
// Large files are fetched as small ranged requests and written at their exact file offsets. Up to
// FSA_CONCURRENCY requests run in parallel, so per-request latency and single-connection throttling
// no longer cap the whole download at one stream's speed. Pause / cancel abort every in-flight
// request at once; a failed unit retries only the bytes not written yet, so no byte is duplicated
// or skipped.
function wakeFsaWaiters(run) {
  if (!run || !Array.isArray(run.waiters) || !run.waiters.length) return;
  const waiters = run.waiters;
  run.waiters = [];
  for (let i = 0; i < waiters.length; i++) {
    try { waiters[i](); } catch (_) {}
  }
}

function waitFsaRun(run) {
  if (run.canceled || (!run.paused && !run.failed)) return Promise.resolve();
  return new Promise(function(resolve) { run.waiters.push(resolve); });
}

function isFatalDownloadStatus(status) {
  return status === 400 || status === 401 || status === 403 || status === 404 ||
    status === 410 || status === 413 || status === 416;
}

function abortFsaActive(run) {
  if (!run || !Array.isArray(run.units)) return;
  for (let i = 0; i < run.units.length; i++) {
    const unit = run.units[i];
    if (unit.controller) {
      unit.stopRequested = true;
      try { unit.controller.abort(); } catch (_) {}
    }
  }
}

function fsaBuildUnits(total) {
  const units = [];
  for (let start = 0; start < total; start += FSA_UNIT_BYTES) {
    const end = Math.min(total - 1, start + FSA_UNIT_BYTES - 1);
    units.push({
      start: start,
      end: end,
      length: end - start + 1,
      // written = bytes already committed to the writable at this unit's absolute offset.
      written: 0,
      // pending = network chunks awaiting one coalesced writable.write (dropped on pause/cancel/error).
      pending: [],
      pendingBytes: 0,
      done: false,
      claimed: false,
      stopRequested: false,
      controller: null,
      reader: null
    });
  }
  return units;
}

function dropFsaUnitBuffer(unit) {
  unit.pending = [];
  unit.pendingBytes = 0;
}

// Commits everything buffered for this unit as one positioned write. The write is the only async
// IPC to the browser's file writer, so batching network chunks here (instead of one write per
// chunk) keeps fast links fast. Bytes are counted only after the write resolves: a failed write
// leaves unit.written unchanged and the retry re-fetches exactly the missing tail.
async function flushFsaUnit(task, run, unit) {
  if (!unit.pendingBytes) return;
  let data;
  if (unit.pending.length === 1) {
    data = unit.pending[0];
  } else {
    data = new Uint8Array(unit.pendingBytes);
    let offset = 0;
    for (let i = 0; i < unit.pending.length; i++) {
      data.set(unit.pending[i], offset);
      offset += unit.pending[i].byteLength;
    }
  }
  const position = unit.start + unit.written;
  unit.pending = [];
  unit.pendingBytes = 0;
  await run.writable.write({ type: 'write', position, data });
  unit.written += data.byteLength;
  run.loaded += data.byteLength;
  noteFsaProgress(task, run.loaded);
}

function noteFsaProgress(task, loaded) {
  const now = Date.now();
  task.loaded = loaded;
  sampleTransferSpeed(task, loaded, now);
  if (loaded < task.size && now - (task._lastUiAt || 0) < 200) return;
  task._lastUiAt = now;
  task.updatedAt = now;
  updateTransferRowDOM(task);
  if (now - (task._lastPersistAt || 0) >= 1000) {
    task._lastPersistAt = now;
    saveTransferHistory();
  }
}

async function fsaSleep(run, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (run.canceled || run.paused) return;
    await new Promise(function(resolve) {
      setTimeout(resolve, Math.min(120, Math.max(10, until - Date.now())));
    });
  }
}

// Fetches one unit (from its already-written offset up to its end) and commits received pieces at
// their absolute file positions (coalesced into ~1 MiB / 120 ms writes). Returns when the unit is
// done, paused, failed or canceled. Buffered bytes that were not committed yet are dropped on
// pause / cancel / error and fetched again from unit.written, so no byte is duplicated or skipped.
async function fsaFetchUnit(task, run, unit) {
  let attempts = 0;
  while (!run.canceled && !run.failed) {
    if (run.paused) { await waitFsaRun(run); continue; }
    if (unit.done) return;
    unit.stopRequested = false;
    const before = unit.written;
    const from = unit.start + unit.written;
    const remaining = unit.length - unit.written;
    if (remaining <= 0) { unit.done = true; return; }
    const controller = new AbortController();
    unit.controller = controller;
    let reader = null;
    let responseBody = null;
    try {
      const res = await fetch(task.target, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Range': 'bytes=' + from + '-' + unit.end },
        signal: controller.signal
      });
      responseBody = res.body;
      if (run.canceled || run.paused || run.failed) {
        try { if (res.body) await res.body.cancel(); } catch (_) {}
        continue;
      }
      if (res.status !== 206 || !res.body) {
        try { if (res.body) await res.body.cancel(); } catch (_) {}
        const err = new Error(res.status === 200 ? '服务器未按分段返回数据' : describeDownloadError(res.status));
        err.fatal = isFatalDownloadStatus(res.status);
        throw err;
      }
      const cr = /^bytes\\s+(\\d+)-(\\d+)\\/(\\d+|\\*)$/i.exec(res.headers.get('Content-Range') || '');
      if (!cr || Number(cr[1]) !== from || Number(cr[2]) !== unit.end) {
        try { await res.body.cancel(); } catch (_) {}
        throw new Error('服务器返回的分段范围不匹配');
      }
      reader = res.body.getReader();
      unit.reader = reader;
      let fetched = 0;
      let pendingSince = 0;
      while (true) {
        const result = await reader.read();
        if (run.canceled || run.paused || run.failed) {
          try { controller.abort(); } catch (_) {}
          break;
        }
        if (result.done) break;
        const value = result.value;
        if (!value || !value.byteLength) continue;
        if (fetched + value.byteLength > remaining) throw new Error('服务器返回的数据超出请求范围');
        fetched += value.byteLength;
        if (!unit.pendingBytes) pendingSince = Date.now();
        unit.pending.push(value);
        unit.pendingBytes += value.byteLength;
        if (unit.pendingBytes >= FSA_WRITE_FLUSH_BYTES || Date.now() - pendingSince >= FSA_WRITE_FLUSH_MS) {
          await flushFsaUnit(task, run, unit);
        }
      }
      if (run.canceled || run.paused || run.failed) { dropFsaUnitBuffer(unit); continue; }
      // A short body still commits what arrived: the retry resumes from the committed offset.
      if (unit.pendingBytes) await flushFsaUnit(task, run, unit);
      if (unit.written < unit.length) {
        throw new Error('下载分段提前结束（还差 ' + (unit.length - unit.written) + ' 字节）');
      }
      unit.done = true;
      return;
    } catch (err) {
      dropFsaUnitBuffer(unit);
      if (unit.stopRequested) continue;
      if (run.canceled || run.failed) return;
      if (run.paused) continue;
      if (unit.written > before) attempts = 0;
      attempts++;
      if (err && err.fatal) throw err;
      if (attempts > FSA_MAX_RETRIES) {
        const reason = (err && err.message) ? err.message : '网络错误';
        throw new Error(reason + '（已重试 ' + FSA_MAX_RETRIES + ' 次）');
      }
      await fsaSleep(run, Math.min(3000, FSA_RETRY_BASE_MS * Math.pow(2, attempts - 1)));
    } finally {
      unit.controller = null;
      unit.reader = null;
      if (reader) {
        try { reader.cancel().catch(function() {}); } catch (_) {}
      } else if (responseBody) {
        try { responseBody.cancel().catch(function() {}); } catch (_) {}
      }
    }
  }
}

async function fsaWorkerLoop(task, run) {
  while (!run.canceled && !run.failed) {
    if (run.paused) { await waitFsaRun(run); continue; }
    let unit = null;
    for (let i = 0; i < run.units.length; i++) {
      const candidate = run.units[i];
      if (!candidate.done && !candidate.claimed) { unit = candidate; break; }
    }
    if (!unit) return;
    unit.claimed = true;
    try {
      await fsaFetchUnit(task, run, unit);
    } catch (err) {
      unit.claimed = false;
      if (run.canceled || run.failed) return;
      failFsaRun(task, run, err);
      return;
    }
    unit.claimed = false;
  }
}

function failFsaRun(task, run, err) {
  if (run.failed || run.canceled) return;
  run.failed = true;
  abortFsaActive(run);
  wakeFsaWaiters(run);
  task.status = 'error';
  task.error = (err && err.message) || '下载失败';
  task.speed = 0;
  task.updatedAt = Date.now();
  saveTransferHistory();
  refreshTransferUI();
  showSnackbar('下载失败：' + task.error, '重试', function() { retryDownloadTask(task); });
}

function fsaLaunchWorkers(task, run) {
  if (run.busy || run.canceled) return;
  run.busy = true;
  const pass = ++run.pass;
  for (let i = 0; i < run.units.length; i++) {
    if (!run.units[i].done) run.units[i].claimed = false;
  }
  const count = Math.min(FSA_CONCURRENCY, Math.max(1, run.units.length));
  Promise.all(Array.from({ length: count }, function() {
    return fsaWorkerLoop(task, run);
  })).then(function() {
    if (run.pass !== pass) return;
    run.busy = false;
    return fsaFinishPass(task, run);
  }, function() {
    if (run.pass !== pass) return;
    run.busy = false;
    return fsaFinishPass(task, run);
  });
}

async function fsaFinishPass(task, run) {
  const owns = task._activeRun === run && fsaDownloadRuns.get(task.id) === run;
  if (run.canceled) {
    try { if (run.writable) await run.writable.abort(); } catch (_) {}
    run.writable = null;
    if (!owns) return;
    fsaDownloadRuns.delete(task.id);
    task._activeRun = null;
    task.status = 'canceled';
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  if (!owns) return;
  if (run.failed) return;
  if (run.units.some(function(unit) { return !unit.done; })) {
    // A retry re-armed this run while the failed pass was still unwinding: continue it.
    fsaLaunchWorkers(task, run);
    return;
  }
  try {
    await run.writable.close();
  } catch (err) {
    run.writable = null;
    run.failed = true;
    task.status = 'error';
    task.error = '保存文件失败：' + ((err && err.message) || '写入未完成');
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    showSnackbar('保存文件失败：' + task.error, '重试', function() { retryDownloadTask(task); });
    return;
  }
  run.writable = null;
  if (run.canceled || !owns) {
    if (run.canceled && owns) {
      fsaDownloadRuns.delete(task.id);
      task._activeRun = null;
      task.status = 'canceled';
      task.speed = 0;
      task.updatedAt = Date.now();
      saveTransferHistory();
      refreshTransferUI();
    }
    return;
  }
  fsaDownloadRuns.delete(task.id);
  task._activeRun = null;
  task.status = 'done';
  task.loaded = task.size;
  task.speed = 0;
  task.error = '';
  task.updatedAt = Date.now();
  task._lastPersistAt = 0;
  saveTransferHistory();
  refreshTransferUI();
  showSnackbar('下载完成，文件已保存到所选位置', '传输中心', openTransferPanel);
}

async function fsaRunLoop(task, run) {
  function owns() {
    return task._activeRun === run && fsaDownloadRuns.get(task.id) === run;
  }
  try {
    run.writable = await run.handle.createWritable();
  } catch (err) {
    if (!owns()) return;
    fsaDownloadRuns.delete(task.id);
    task._activeRun = null;
    task.status = 'error';
    task.error = '无法写入本地文件：' + ((err && err.name) || '写入失败');
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  if (run.canceled || !owns()) {
    if (owns()) {
      try { if (run.writable) await run.writable.abort(); } catch (_) {}
      run.writable = null;
      fsaDownloadRuns.delete(task.id);
      task._activeRun = null;
      task.status = 'canceled';
      task.speed = 0;
      task.updatedAt = Date.now();
      saveTransferHistory();
      refreshTransferUI();
    }
    return;
  }
  fsaLaunchWorkers(task, run);
}

function startFsaDownload(task, handle, size) {
  if (task.status === 'canceled') return;
  disposeFsaRun(task.id);
  const total = Number(size) || 0;
  if (!(total > 0)) {
    task.status = 'error';
    task.error = '无法获取文件大小';
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  const run = {
    taskId: task.id,
    paused: false,
    failed: false,
    canceled: false,
    waiters: [],
    writable: null,
    handle: handle,
    units: fsaBuildUnits(total),
    loaded: 0,
    busy: false,
    pass: 0
  };
  fsaDownloadRuns.set(task.id, run);
  task._activeRun = run;
  task.mode = 'fsa';
  task.viaSw = false;
  task.runId = '';
  task.size = total;
  task.loaded = 0;
  task.speed = 0;
  task.error = '';
  task.status = 'running';
  task._lastUiAt = 0;
  task._lastPersistAt = 0;
  resetTransferSpeed(task, 0);
  task.updatedAt = Date.now();
  saveTransferHistory();
  refreshTransferUI();
  showSnackbar('已开始保存，可在传输中心查看进度、暂停或取消', '传输中心', openTransferPanel);
  fsaRunLoop(task, run);
}

function pauseDownloadTask(task) {
  if (!task || task.status !== 'running') return;
  if (task.mode === 'fsa') {
    const run = fsaDownloadRuns.get(task.id);
    if (!run || run.canceled) {
      task.status = 'error';
      task.error = '下载通道已断开，请重试';
      task.speed = 0;
      task.updatedAt = Date.now();
      saveTransferHistory();
      refreshTransferUI();
      return;
    }
    run.paused = true;
    abortFsaActive(run);
    task.status = 'paused';
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  if (!task.viaSw) {
    showSnackbar('该任务由浏览器直接下载，请在浏览器下载管理器中暂停');
    return;
  }
  if (!sendDownloadWorkerControl(task, 'pause')) {
    task.status = 'error';
    task.error = '下载通道已断开，请重试';
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  task.status = 'paused';
  task.speed = 0;
  task.updatedAt = Date.now();
  saveTransferHistory();
  refreshTransferUI();
}

function resumeDownloadTask(task) {
  if (!task || task.status !== 'paused') return;
  if (task.mode === 'fsa') {
    const run = fsaDownloadRuns.get(task.id);
    if (!run || run.canceled) {
      retryDownloadTask(task);
      return;
    }
    run.paused = false;
    task.status = 'running';
    task._lastUiAt = 0;
    resetTransferSpeed(task, task.loaded);
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    wakeFsaWaiters(run);
    return;
  }
  if (!task.viaSw) {
    showSnackbar('该任务由浏览器直接下载，请在浏览器下载管理器中继续');
    return;
  }
  if (!sendDownloadWorkerControl(task, 'resume')) {
    // The worker that owned the stream is gone (e.g. tab reloaded): start over.
    retryDownloadTask(task);
    return;
  }
  task.status = 'running';
  resetTransferSpeed(task, task.loaded);
  task.updatedAt = Date.now();
  saveTransferHistory();
  refreshTransferUI();
}

function cancelDownloadTask(task) {
  if (!task) return;
  if (task.status === 'preparing') {
    // prepareAndHandDownload checks for this before handing the URL to the browser.
    task.status = 'canceled';
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  if (!isActiveTransferStatus(task.status)) return;
  if (task.mode === 'fsa') {
    disposeFsaRun(task.id);
    task.status = 'canceled';
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  if (task.viaSw) sendDownloadWorkerControl(task, 'cancel');
  task.status = 'canceled';
  task.speed = 0;
  task.updatedAt = Date.now();
  saveTransferHistory();
  refreshTransferUI();
  releaseSwDownloadFrame(task.id);
}

function updateDownloadTaskProgress(data) {
  const task = findTransferTask(data.id);
  if (!task || task.type !== 'download') return false;
  if (data.rid && task.runId && data.rid !== task.runId) return false;
  if (task.status !== 'running' && task.status !== 'paused') return false;
  const loaded = Math.max(0, Number(data.loaded) || 0);
  const total = Math.max(0, Number(data.total) || 0);
  const now = Date.now();
  if (task.status === 'running') sampleTransferSpeed(task, loaded, now);
  task.loaded = loaded;
  if (total > 0) task.size = total;
  task.updatedAt = now;
  updateTransferRowDOM(task);
  if (now - (task._lastPersistAt || 0) >= 1000) {
    task._lastPersistAt = now;
    saveTransferHistory();
  }
  return true;
}

function finishDownloadTask(data, ok) {
  const task = findTransferTask(data.id);
  if (!task || task.type !== 'download') return;
  if (data.rid && task.runId && data.rid !== task.runId) return;
  if (ok) {
    if (task.status === 'canceled') return;
    task.status = 'done';
    task.loaded = Number(data.total || data.loaded || task.loaded || task.size) || task.size || 0;
    if (Number(data.total) > 0) task.size = Number(data.total);
    task.speed = 0;
    task.error = '';
    task.updatedAt = Date.now();
    releaseSwDownloadFrame(task.id);
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  // Failure after an explicit cancel is expected; keep the canceled row as-is.
  if (task.status === 'canceled' || task.status === 'error') return;
  task.status = 'error';
  task.error = String(data.error || '下载中断');
  task.speed = 0;
  task.updatedAt = Date.now();
  releaseSwDownloadFrame(task.id);
  saveTransferHistory();
  refreshTransferUI();
}

function handleDownloadWorkerMessage(event) {
  const data = event && event.data;
  if (!data || typeof data !== 'object' || typeof data.id !== 'string') return;
  const msgTask = findTransferTask(data.id);
  if (msgTask && msgTask.mode === 'fsa') return;
  if (data.type === 'r2dl-progress') {
    updateDownloadTaskProgress(data);
  } else if (data.type === 'r2dl-done') {
    finishDownloadTask(data, true);
  } else if (data.type === 'r2dl-error') {
    finishDownloadTask(data, false);
  } else if (data.type === 'r2dl-detached') {
    const task = findTransferTask(data.id);
    if (!task || task.type !== 'download') return;
    if (data.rid && task.runId && data.rid !== task.runId) return;
    if (task.status !== 'running' && task.status !== 'paused') return;
    task.status = 'handed';
    task.viaSw = false;
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
  }
}

function initDownloadWorkerMessages() {
  if (!('serviceWorker' in navigator)) return;
  if (initDownloadWorkerMessages._bound) return;
  initDownloadWorkerMessages._bound = true;
  navigator.serviceWorker.addEventListener('message', handleDownloadWorkerMessage);
}

// ── Download: always hand off to the browser's native download manager ──
function describeDownloadError(status) {
  if (status === 401) return '登录状态已失效，请刷新页面后重新登录';
  if (status === 403) return '没有权限下载该文件（可能需要分享密码）';
  if (status === 404) return '文件不存在或已被删除';
  if (status === 410) return '分享已过期或访问次数已用完';
  if (status === 416) return '下载范围无效';
  if (status >= 500) return '服务器暂时无法响应（HTTP ' + status + '）';
  return '下载请求失败（HTTP ' + status + '）';
}

function registerDownloadServiceWorker() {
  if (downloadServiceWorkerPromise) return downloadServiceWorkerPromise;
  if (!('serviceWorker' in navigator)) {
    downloadServiceWorkerPromise = Promise.resolve(false);
    return downloadServiceWorkerPromise;
  }
  downloadServiceWorkerPromise = navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .then(function() { return navigator.serviceWorker.ready; })
    .then(function() {
      if (navigator.serviceWorker.controller) return true;
      return new Promise(function(resolve) {
        let settled = false;
        function finish(value) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
        const timer = setTimeout(function() { finish(!!navigator.serviceWorker.controller); }, 2500);
        navigator.serviceWorker.addEventListener('controllerchange', function() { finish(true); }, { once: true });
      });
    })
    .catch(function(err) {
      console.warn('[download-sw] register failed', err && err.message ? err.message : err);
      downloadServiceWorkerPromise = null;
      return false;
    });
  setInterval(function() {
    try {
      if (navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ type: 'PING' });
    } catch (_) {}
  }, 15000);
  return downloadServiceWorkerPromise;
}

function ensureDownloadServiceWorker() {
  if (navigator.serviceWorker && navigator.serviceWorker.controller) return Promise.resolve(true);
  return registerDownloadServiceWorker()
    .then(function(ok) { return !!(ok && navigator.serviceWorker && navigator.serviceWorker.controller); })
    .catch(function() { return false; });
}

// Chromium ignores Service Workers for anchor[download] requests, so a large file that must be
// relayed by the download Service Worker is started with a hidden iframe navigation instead.
// The Service Worker answers that navigation with Content-Disposition: attachment, which hands
// the stream to the browser's native download manager. The iframe is kept in the DOM until the
// task ends: removing it early would cancel the in-flight download.
const swDownloadFrames = new Map();

function releaseSwDownloadFrame(taskId) {
  if (!taskId) return;
  const frame = swDownloadFrames.get(taskId);
  if (!frame) return;
  swDownloadFrames.delete(taskId);
  setTimeout(function() {
    try { frame.remove(); } catch (_) {}
  }, 1500);
}

function triggerNativeBrowserDownload(url, filename, viaSw = false, taskId = '') {
  if (viaSw) {
    releaseSwDownloadFrame(taskId);
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('data-r2dl-frame', taskId || '1');
    frame.style.display = 'none';
    frame.src = url;
    document.body.appendChild(frame);
    if (taskId) swDownloadFrames.set(taskId, frame);
    return;
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'download';
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(function() { a.remove(); }, 1000);
}

function startDownload(path, size = 0) {
  if (!path) return;
  const filename = String(path).split('/').pop() || 'download';
  return startDownloadByTarget(downloadUrl(path), filename, Number(size) || 0, '', path);
}

function retryDownloadTask(task) {
  if (!task) return;
  if (task.mode === 'fsa') {
    const run = fsaDownloadRuns.get(task.id);
    if (run && run === task._activeRun && run.writable && !run.canceled) {
      // Keep the bytes already written: resume the unfinished units from their offsets.
      run.failed = false;
      run.paused = false;
      task.status = 'running';
      task.error = '';
      task._lastUiAt = 0;
      resetTransferSpeed(task, task.loaded);
      task.updatedAt = Date.now();
      saveTransferHistory();
      refreshTransferUI();
      wakeFsaWaiters(run);
      if (run.busy) {
        setTimeout(function() {
          if (fsaDownloadRuns.get(task.id) === run && !run.busy && !run.failed && !run.canceled) {
            fsaLaunchWorkers(task, run);
          }
        }, 80);
      } else {
        fsaLaunchWorkers(task, run);
      }
      return;
    }
    disposeFsaRun(task.id);
    if (!task.target) return;
    return startDownloadByTarget(task.target, task.name || 'download', Number(task.size) || 0, task.id, task.path || '');
  }
  if (!task.target) return;
  return startDownloadByTarget(task.target, task.name || 'download', Number(task.size) || 0, task.id, task.path || '');
}

function startDownloadByTarget(target, filename, size, existingId, sourcePath) {
  ensureTransferUI();
  let task = existingId ? findTransferTask(existingId) : null;
  if (!task) {
    for (let i = 0; i < transferTasks.length; i++) {
      const t = transferTasks[i];
      if (t.type === 'download' && t.target === target && (t.status === 'handed' || t.status === 'error' || t.status === 'canceled')) {
        task = t;
        break;
      }
    }
  }
  if (!task) {
    task = createTransferTask({
      type: 'download', name: filename, path: sourcePath || '', target: target,
      size: Number(size) || 0, loaded: 0, status: 'preparing', error: '', viaSw: false, mode: ''
    });
  } else {
    if (task.viaSw && isActiveTransferStatus(task.status)) sendDownloadWorkerControl(task, 'cancel');
    disposeFsaRun(task.id);
    task.name = filename;
    task.path = sourcePath || task.path || '';
    task.target = target;
    task.size = Number(size) || task.size || 0;
    task.loaded = 0;
    task.status = 'preparing';
    task.error = '';
    task.viaSw = false;
    task.mode = '';
    task.runId = '';
    task._activeRun = null;
    task._lastUiAt = 0;
    task._lastPersistAt = 0;
    resetTransferSpeed(task, 0);
    task.updatedAt = Date.now();
    transferTasks = [task].concat(transferTasks.filter(function(t) { return t.id !== task.id; }));
  }
  // Make sure a freshly started download is visible even if the user last filtered the list to uploads.
  if (transferFilter !== 'all' && transferFilter !== 'download') transferFilter = 'all';
  refreshTransferUI();
  return prepareAndHandDownload(task);
}

async function pickFsaSaveHandle(task) {
  if (!supportsChunkedSave()) return { handle: null, canceled: false };
  if (navigator.userActivation && !navigator.userActivation.isActive) return { handle: null, canceled: false };
  try {
    const handle = await window.showSaveFilePicker({ suggestedName: task.name || 'download' });
    return { handle: handle || null, canceled: false };
  } catch (err) {
    if (err && err.name === 'AbortError') return { handle: null, canceled: true };
    console.warn('[download-fsa] save picker unavailable', err && err.name ? err.name : err);
    return { handle: null, canceled: false };
  }
}

async function prepareAndHandDownload(task) {
  try {
    let picked = { handle: null, canceled: false };
    // Large file (size known from the listing): ask for the save location while the click's user
    // activation is still fresh, before any network round-trip.
    if (Number(task.size) >= SW_DOWNLOAD_THRESHOLD && task.status !== 'canceled') {
      picked = await pickFsaSaveHandle(task);
      if (picked.canceled) {
        if (task.status === 'canceled') return;
        task.status = 'canceled';
        task.speed = 0;
        task.error = '';
        task.updatedAt = Date.now();
        saveTransferHistory();
        refreshTransferUI();
        showSnackbar('已取消选择保存位置');
        return;
      }
      if (task.status === 'canceled') return;
    }
    const head = await fetch(task.target, { method: 'HEAD', credentials: 'same-origin', cache: 'no-store' });
    if (!head.ok) throw new Error(describeDownloadError(head.status));
    if (task.status === 'canceled') return;
    const headerSize = Number(head.headers.get('Content-Length') || 0);
    const effectiveSize = headerSize > 0 ? headerSize : Number(task.size || 0);
    let saveHandle = picked.handle;

    if (!saveHandle && effectiveSize >= SW_DOWNLOAD_THRESHOLD && task.status !== 'canceled') {
      // Size was unknown at click time (or below the hint): try the chunked save path now.
      const late = await pickFsaSaveHandle(task);
      if (late.canceled) {
        if (task.status === 'canceled') return;
        task.status = 'canceled';
        task.speed = 0;
        task.error = '';
        task.updatedAt = Date.now();
        saveTransferHistory();
        refreshTransferUI();
        showSnackbar('已取消选择保存位置');
        return;
      }
      if (task.status === 'canceled') return;
      saveHandle = late.handle;
    }
    if (saveHandle) {
      startFsaDownload(task, saveHandle, effectiveSize || task.size || 0);
      return;
    }

    let finalUrl = task.target;
    let viaSw = false;
    if (effectiveSize >= SW_DOWNLOAD_THRESHOLD) {
      const swReady = await ensureDownloadServiceWorker();
      if (task.status === 'canceled') return;
      if (swReady && navigator.serviceWorker && navigator.serviceWorker.controller) {
        // The id/rid let the Service Worker report progress and accept pause / resume / cancel commands.
        task.runId = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        finalUrl = SW_DOWNLOAD_PATH + '?u=' + encodeURIComponent(task.target)
          + '&id=' + encodeURIComponent(task.id)
          + '&rid=' + encodeURIComponent(task.runId);
        viaSw = true;
      } else {
        // Without chunking, a direct manifest download is limited to ~50 part subrequests on the
        // Workers free plan; do not start a download that would fail part-way through.
        const manifestParts = Number(head.headers.get('X-R2-Parts') || 0);
        if (manifestParts > 40) {
          throw new Error('当前浏览器不支持大文件分段保存，请使用桌面版 Chrome / Edge 并刷新页面后重试');
        }
      }
    }
    if (task.status === 'canceled') return;
    task.size = effectiveSize || task.size;
    task.loaded = 0;
    task._lastUiAt = 0;
    task._lastPersistAt = 0;
    resetTransferSpeed(task, 0);
    task.status = viaSw ? 'running' : 'handed';
    task.viaSw = viaSw;
    task.mode = viaSw ? 'sw' : 'direct';
    task.error = '';
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    triggerNativeBrowserDownload(finalUrl, task.name, viaSw, task.id);
    showSnackbar(viaSw ? '已开始下载，可在传输中心查看进度、暂停或取消' : '已开始下载，请在浏览器下载管理器中查看进度', '传输中心', openTransferPanel);
  } catch (err) {
    if (task.status === 'canceled') return;
    task.status = 'error';
    task.error = (err && err.message) || '下载失败';
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    showSnackbar('下载失败：' + task.error, '重试', function() { retryDownloadTask(task); });
  }
}

function trackBatchDownload(zipName) {
  ensureTransferUI();
  const task = createTransferTask({
    type: 'download', name: zipName || 'download.zip', path: '', target: '',
    size: 0, loaded: 0, status: 'handed', error: '', viaSw: false, mode: 'direct'
  });
  saveTransferHistory();
  refreshTransferUI();
  return task;
}

// ── View Mode ──
function setView(mode) {
  viewMode = mode; localStorage.setItem('viewMode', mode);
  document.querySelectorAll('.view-toggle-btn').forEach(b => b.classList.toggle('active', b.dataset.view === mode));
  const grid = document.getElementById('fileGrid');
  const list = document.getElementById('fileList');
  if (grid && list) { grid.style.display = mode === 'grid' ? '' : 'none'; list.style.display = mode === 'list' ? '' : 'none'; }
  syncSelectionDom();
}

// ── Preview ──
let previewPath = '';
let previewName = '';
let previewOriginalEtag = '';

function getPreviewType(name) {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const imageExts = ['jpg','jpeg','png','gif','webp','svg','bmp','ico'];
  const videoExts = ['mp4','webm','ogg','avi','mov','mkv'];
  const audioExts = ['mp3','wav','flac','aac','m4a','opus'];
  const textExts = ['txt','md','html','css','js','ts','py','java','c','cpp','h','hpp','go','rs','rb','php','json','xml','yaml','yml','log','sh','bash','sql','conf','ini','cfg','toml','env','gitignore','Makefile','Dockerfile','cmake','gradle','svelte','vue','jsx','tsx','mjs','cjs'];
  if (imageExts.includes(ext)) return 'image';
  if (videoExts.includes(ext)) return 'video';
  if (audioExts.includes(ext)) return 'audio';
  if (ext === 'pdf') return 'pdf';
  if (textExts.includes(ext)) return 'text';
  if (['doc','docx','xls','xlsx','ppt','pptx'].includes(ext)) return 'office';
  return null;
}

function openPreview(path, name) {
  previewPath = path;
  previewName = name;
  const overlay = document.getElementById('previewOverlay');
  document.getElementById('previewTitle').textContent = name;
  overlay.classList.add('open');
  loadPreview(path, name);
}

function closePreview() {
  const overlay = document.getElementById('previewOverlay');
  if (!overlay || !overlay.classList.contains('open')) return;
  overlay.classList.remove('open');
  const body = document.getElementById('previewBody');
  if (body) {
    body.innerHTML = '<div class="preview-loading"><span class="material-icons-round" style="font-size:48px;opacity:.4">hourglass_empty</span><p>加载中...</p></div>';
  }
  previewPath = '';
  previewName = '';
  previewOriginalEtag = '';
}

function doPreviewDownload() {
  if (previewPath && previewName) {
    const size = getFileSizeByName(previewName);
    startDownload(previewPath, size || 0);
  }
}

function loadPreview(path, name) {
  var body = document.getElementById('previewBody');
  if (!body) return;
  var type = getPreviewType(name);
  var url = downloadUrl(path);
  body.innerHTML = '';

  if (type === 'image') {
    var img = document.createElement('img');
    img.src = url;
    img.alt = name;
    img.onerror = function() {
      body.innerHTML = '<div class="preview-unavailable"><span class="material-icons-round">broken_image</span><h3>图片加载失败</h3><p>请尝试下载查看</p></div>';
    };
    body.appendChild(img);

  } else if (type === 'video') {
    var vid = document.createElement('video');
    vid.src = url;
    vid.controls = true;
    vid.autoplay = true;
    vid.style.cssText = 'max-height:100%;max-width:100%';
    body.appendChild(vid);

  } else if (type === 'audio') {
    var aud = document.createElement('audio');
    aud.src = url;
    aud.controls = true;
    aud.autoplay = true;
    aud.style.cssText = 'width:100%';
    body.appendChild(aud);

  } else if (type === 'pdf') {
    var iframe = document.createElement('iframe');
    iframe.src = url;
    iframe.title = name;
    body.appendChild(iframe);

  } else if (type === 'text') {
    body.innerHTML = '<div class="preview-text-wrap"><pre id="previewTextContent">加载中...</pre></div>';
    var PREVIEW_TEXT_MAX = 2 * 1024 * 1024;
    fetch(url)
      .then(function(r) {
        if (!r.ok) throw new Error('Failed to load');
        var len = Number(r.headers.get('Content-Length') || 0);
        previewOriginalEtag = r.headers.get('ETag') || '';
        if (len > PREVIEW_TEXT_MAX) throw new Error('too large');
        return r.text();
      })
      .then(function(text) {
        if (text.length > PREVIEW_TEXT_MAX) throw new Error('too large');
        renderCodeEditor(text, name, !!window.__shareId);
      })
      .catch(function(err) {
        var el = document.getElementById('previewTextContent');
        if (el) el.textContent = err && err.message === 'too large' ? '文件过大，无法在线预览或编辑，请下载查看。' : '文件加载失败，请尝试下载查看。';
      });

  } else if (type === 'office') {
    body.innerHTML = '<div class="preview-unavailable"><span class="material-icons-round">description</span><h3>暂不支持在线预览</h3><p>Office / WPS 文档暂不支持在线预览，请下载后使用本地软件查看。</p><button class="fab" style="box-shadow:none;margin-top:8px" onclick="doPreviewDownload()"><span class="material-icons-round">download</span> 下载文件</button></div>';

  } else {
    body.innerHTML = '<div class="preview-unavailable"><span class="material-icons-round">insert_drive_file</span><h3>暂不支持预览</h3><p>此文件类型暂不支持在线预览，请下载查看。</p><button class="fab" style="box-shadow:none;margin-top:8px" onclick="doPreviewDownload()"><span class="material-icons-round">download</span> 下载文件</button></div>';
  }
}

function codeLanguage(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['js','ts','jsx','tsx','mjs','cjs','java','c','cpp','h','hpp','go','rs','rb','php','py','sh','bash'].includes(ext)) return 'code';
  if (['json','yaml','yml','toml','ini','cfg','conf','env'].includes(ext)) return 'config';
  if (['html','xml','svg','css','md','txt','log','sql'].includes(ext)) return ext;
  return 'text';
}
function highlightCode(text, lang) {
  let html = escapeHtml(text);
  html = html.replace(/(&quot;.*?&quot;|&#39;.*?&#39;)/g, '<span class="tok-string">$1</span>');
  html = html.replace(/\\b(0x[a-fA-F0-9]+|\\d+(?:\\.\\d+)?)\\b/g, '<span class="tok-number">$1</span>');
  if (lang === 'config') html = html.replace(/^([\\w.-]+)(\\s*:|\\s*=)/gm, '<span class="tok-key">$1</span>$2');
  html = html.replace(/\\b(const|let|var|function|return|if|else|for|while|class|import|export|from|async|await|try|catch|def|None|True|False|int|float|char|void|struct|public|private|static|new|package|interface|type)\\b/g, '<span class="tok-keyword">$1</span>');
  html = html.replace(/(^|\\s)(#.*$|\\/\\/.*$)/gm, '$1<span class="tok-comment">$2</span>');
  return html;
}
function renderCodeEditor(text, name, readonly) {
  const body = document.getElementById('previewBody');
  if (!body) return;
  const lang = codeLanguage(name);
  body.innerHTML = '<div class="code-editor">'
    + '<div class="code-toolbar"><span>纯文本 / ' + escapeHtml(lang) + '</span><span class="code-status" id="codeStatus">' + (readonly ? '分享预览只读' : '可编辑，Ctrl+S 保存') + '</span>'
    + (readonly ? '' : '<button class="btn-outlined" onclick="saveCodeEditor()"><span class="material-icons-round">save</span> 保存</button>')
    + '</div><div class="code-surface"><pre id="codeHighlight"></pre><textarea id="codeTextarea" spellcheck="false" ' + (readonly ? 'readonly' : '') + '></textarea></div></div>';
  const textarea = document.getElementById('codeTextarea');
  const pre = document.getElementById('codeHighlight');
  const sync = () => { pre.innerHTML = highlightCode(textarea.value, lang) + '\\n'; pre.scrollTop = textarea.scrollTop; pre.scrollLeft = textarea.scrollLeft; };
  textarea.value = text;
  textarea.addEventListener('input', sync);
  textarea.addEventListener('scroll', sync);
  textarea.addEventListener('keydown', e => { if (!readonly && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveCodeEditor(); } });
  sync();
}
async function saveCodeEditor() {
  const textarea = document.getElementById('codeTextarea');
  const status = document.getElementById('codeStatus');
  if (!textarea || !previewPath || window.__shareId) return;
  status.textContent = '保存中...';
  try {
    const res = await fetch('/api/text-file?path=' + encodeURIComponent(previewPath), {
      method: 'PUT',
      headers: Object.assign({ 'Content-Type': 'text/plain;charset=UTF-8', 'If-Match': previewOriginalEtag || '' }, CSRF_HEADER),
      body: textarea.value
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '保存失败');
    previewOriginalEtag = data.etag || '';
    status.textContent = '已保存 ' + new Date().toLocaleTimeString();
    showSnackbar('文件已保存');
  } catch (err) {
    status.textContent = '保存失败：' + (err.message || '未知错误');
    showSnackbar(status.textContent);
  }
}

// ── Selection ──
// ── File Click: single click selects, double click previews (or downloads for unsupported types)
function handleFileClick(event, name) {
  if (event.target.closest('.row-check, .icon-btn, button, a')) return;
  if (event.detail === 1) {
    toggleSelect(name, event.currentTarget);
  } else if (event.detail === 2) {
    const path = currentPath ? currentPath + '/' + name : name;
    const type = getPreviewType(name);
    if (type) {
      openPreview(path, name);
    } else {
      const size = Number(event.currentTarget?.dataset.size || getFileSizeByName(name) || 0);
      startDownload(path, size);
    }
  }
}

// ── Folder Click: single click selects, double click navigates
function handleFolderClick(event, name, href) {
  if (event.target.closest('.row-check, .icon-btn, button, a')) return;
  if (event.ctrlKey || event.metaKey) {
    toggleSelect(name, event.currentTarget);
    return;
  }
  // Check if this is a single click or part of a double click
  if (event.detail === 1) {
    // Single click: toggle select (to allow rename, copy, etc.)
    toggleSelect(name, event.currentTarget);
  } else if (event.detail === 2) {
    // Double click: navigate into folder
    location.href = href;
  }
}

function toggleSelect(name, el) {
  if (selectedFiles.has(name)) selectedFiles.delete(name);
  else selectedFiles.add(name);
  syncSelectionDom();
  updateSelectionBar();
  updateActionBar();
}
function syncSelectionDom() {
  document.querySelectorAll('.file-card[data-name], .file-list tr[data-name]').forEach(el => {
    const isSel = selectedFiles.has(el.dataset.name);
    el.classList.toggle('selected', isSel);
    el.classList.toggle('cut', clipboard.action === 'cut' && clipboard.sourcePath === currentPath && clipboard.items.includes(el.dataset.name));
    el.querySelectorAll('.row-check:not(.all)').forEach(btn => btn.classList.toggle('on', isSel));
  });
  updateSelectAllState();
}
function selectableItems() {
  const names = new Set();
  document.querySelectorAll('.file-card[data-name], .file-list tr[data-name]').forEach(el => { if (el.dataset.name) names.add(el.dataset.name); });
  return [...names];
}
function toggleSelectAll() {
  const items = selectableItems();
  const allSelected = items.length > 0 && items.every(name => selectedFiles.has(name));
  if (allSelected) selectedFiles.clear(); else items.forEach(name => selectedFiles.add(name));
  syncSelectionDom();
  updateSelectionBar();
  updateActionBar();
}
function updateSelectAllState() {
  const items = selectableItems();
  const selectedCount = items.filter(name => selectedFiles.has(name)).length;
  document.querySelectorAll('.row-check.all').forEach(btn => {
    btn.classList.toggle('on', items.length > 0 && selectedCount === items.length);
    btn.classList.toggle('partial', selectedCount > 0 && selectedCount < items.length);
  });
}
function clearSelection() {
  selectedFiles.clear();
  syncSelectionDom();
  updateSelectionBar();
  updateActionBar();
}
function updateSelectionBar() {
  const bar = document.getElementById('selectionBar');
  if (!bar) return;
  const n = selectedFiles.size;
  bar.classList.toggle('open', n > 0);
  const countEl = document.getElementById('selectionCount');
  if (countEl) countEl.textContent = n + ' 个已选中';
  updateSelectAllState();
}
function setPasteButtonsDisabled(disabled) {
  document.querySelectorAll('#pasteBtn, #pasteBtnIsland').forEach(btn => { btn.disabled = !!disabled; });
}
function updateActionBar() {
  const bar = document.getElementById('actionBar');
  if (!bar) return;
  const countEl = document.getElementById('actionBarCount');
  const n = selectedFiles.size;
  if (countEl) countEl.textContent = n > 0 ? '已选 ' + n + ' 项' : '未选中';
  // Update paste button state (check clipboard in memory)
  setPasteButtonsDisabled(!clipboard.items.length);
  syncSelectionDom();
}

// ── Async check clipboard from metadata store on load ──
async function checkClipboardFromStore() {
  try {
    const res = await fetch('/api/clipboard?id=' + getClipboardId());
    const data = await res.json();
    if (data && Array.isArray(data.items) && data.items.length > 0) {
      clipboard = { items: data.items, action: data.action || null, sourcePath: data.sourcePath || '' };
      setPasteButtonsDisabled(false);
      syncSelectionDom();
    }
  } catch(e) { /* ignore */ }
}

// ── Dark Mode ──
function applyDarkMode(isDark) {
  const html = document.documentElement;
  if (isDark) html.setAttribute('data-theme', 'dark');
  else html.removeAttribute('data-theme');
  localStorage.setItem('theme', isDark ? 'dark' : '');
  document.querySelectorAll('#darkModeToggle .material-icons-round').forEach(icon => {
    icon.textContent = isDark ? 'light_mode' : 'dark_mode';
  });
}

function getThemeRipplePoint(event) {
  if (event && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
    return { x: event.clientX, y: event.clientY };
  }
  return { x: window.innerWidth - 48, y: 48 };
}

function getThemeRippleRadius(x, y) {
  return Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );
}

function animateThemeRipple(event, toDark, applyTheme) {
  const { x, y } = getThemeRipplePoint(event);
  const radius = getThemeRippleRadius(x, y);

  if (document.startViewTransition) {
    const transition = document.startViewTransition(applyTheme);
    transition.ready.then(() => {
      document.documentElement.animate({
        clipPath: [
          'circle(0px at ' + x + 'px ' + y + 'px)',
          'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)'
        ]
      }, {
        duration: 550,
        easing: 'cubic-bezier(.4, 0, .2, 1)',
        pseudoElement: '::view-transition-new(root)'
      });
    });
    return;
  }

  const ripple = document.createElement('span');
  const diameter = radius * 2;
  ripple.className = 'theme-ripple';
  ripple.style.left = x + 'px';
  ripple.style.top = y + 'px';
  ripple.style.width = diameter + 'px';
  ripple.style.height = diameter + 'px';
  ripple.style.background = toDark ? '#121212' : '#F1F3F4';
  document.body.appendChild(ripple);

  requestAnimationFrame(() => {
    ripple.style.transform = 'translate(-50%, -50%) scale(1)';
  });
  window.setTimeout(applyTheme, 500);
  window.setTimeout(() => ripple.remove(), 620);
}

function toggleDarkMode(event) {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const toDark = !isDark;
  animateThemeRipple(event, toDark, () => applyDarkMode(toDark));
}
function initDarkMode() {
  applyDarkMode(localStorage.getItem('theme') === 'dark');
}

// ── Clipboard ID (random per browser session, survives navigation) ──
function getClipboardId() {
  let id = sessionStorage.getItem('r2clipboardId');
  if (!id) {
    id = 'cb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('r2clipboardId', id);
  }
  return id;
}

// ── Clipboard Persistence via metadata API (survives page navigation) ──
async function saveClipboard() {
  try {
    await fetch('/api/clipboard?id=' + getClipboardId(), {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(clipboard)
    });
  } catch(e) { /* ignore */ }
}
async function loadClipboard() {
  try {
    const res = await fetch('/api/clipboard?id=' + getClipboardId());
    const data = await res.json();
    if (data && Array.isArray(data.items)) {
      clipboard = { items: data.items, action: data.action || null, sourcePath: data.sourcePath || '' };
    } else {
      clipboard = { items: [], action: null, sourcePath: '' };
    }
  } catch(e) { clipboard = { items: [], action: null, sourcePath: '' }; }
}
async function clearClipboard() {
  clipboard = { items: [], action: null, sourcePath: '' };
  try {
    await fetch('/api/clipboard?id=' + getClipboardId(), { method: 'DELETE', headers: CSRF_HEADER });
  } catch(e) { /* ignore */ }
  updateActionBar();
}

// ── Clipboard Operations ──
async function copySelected() {
  if (!selectedFiles.size) { showSnackbar('请先选择要复制的文件或文件夹'); return; }
  clipboard.items = [...selectedFiles];
  clipboard.action = 'copy';
  clipboard.sourcePath = currentPath;
  await saveClipboard();
  showSnackbar('已复制 ' + clipboard.items.length + ' 项，请进入目标文件夹后粘贴', '清除', () => clearClipboard());
  updateActionBar();
}
async function cutSelected() {
  if (!selectedFiles.size) { showSnackbar('请先选择要剪切的文件或文件夹'); return; }
  clipboard.items = [...selectedFiles];
  clipboard.action = 'cut';
  clipboard.sourcePath = currentPath;
  await saveClipboard();
  showSnackbar('已剪切 ' + clipboard.items.length + ' 项，请进入目标文件夹后粘贴', '清除', () => clearClipboard());
  updateActionBar();
}
async function pasteFiles() {
  // Reload clipboard from metadata store in case of page navigation
  await loadClipboard();
  if (!clipboard.items.length) { showSnackbar('剪贴板为空，请先复制或剪切'); setPasteButtonsDisabled(true); return; }
  const action = clipboard.action || 'copy';
  setPasteButtonsDisabled(true);
  showSnackbar('正在粘贴 ' + clipboard.items.length + ' 项...');

  try {
    const res = await fetch('/api/clipboard/paste', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({
        action,
        items: clipboard.items,
        sourcePath: clipboard.sourcePath || '',
        targetPath: currentPath || ''
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'paste failed');

    const results = Array.isArray(data.results) ? data.results : [];
    const failed = results.filter(item => !item.ok);
    if (failed.length) {
      clipboard.items = failed.map(item => item.name).filter(Boolean);
      await saveClipboard();
      showSnackbar('操作完成，失败 ' + failed.length + ' 项，正在刷新...');
      setTimeout(() => location.reload(), 600);
    } else {
      if (action === 'cut') await clearClipboard();
      else updateActionBar();
      showSnackbar('操作完成，正在刷新...');
      setTimeout(() => location.reload(), 600);
    }
  } catch(e) {
    showSnackbar('粘贴失败');
    updateActionBar();
  }
}

// ── Rename Selected ──
function renameSelected() {
  if (selectedFiles.size !== 1) { showSnackbar('请只选择一个文件进行重命名'); return; }
  const name = [...selectedFiles][0];
  const newName = prompt('重命名为:', name);
  if (!newName || newName === name) return;
  const oldPath = currentPath ? currentPath + '/' + name : name;
  const newPath = currentPath ? currentPath + '/' + newName : newName;
  fetch('/api/rename', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ from: oldPath, to: newPath })
  }).then(r => r.ok ? (showSnackbar('已重命名'), location.reload()) : showSnackbar('重命名失败'));
}

// ── Download Selected ──
function batchDownloadForm(names) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/api/batch-download';
  form.style.display = 'none';
  const zipName = String(currentPath || '').split('/').filter(Boolean).pop() || 'download';
  const nameInput = document.createElement('input');
  nameInput.type = 'hidden';
  nameInput.name = 'name';
  nameInput.value = zipName;
  form.appendChild(nameInput);
  names.forEach(name => {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'paths';
    input.value = currentPath ? currentPath + '/' + name : name;
    form.appendChild(input);
  });
  document.body.appendChild(form);
  form.submit();
  setTimeout(() => form.remove(), 60000);
  const zipTaskName = zipName.endsWith('.zip') ? zipName : zipName + '.zip';
  trackBatchDownload(zipTaskName);
  showSnackbar('正在打包下载 ' + names.length + ' 项，进度请在浏览器下载管理器中查看', '传输中心', openTransferPanel);
}

function downloadSelected() {
  if (!selectedFiles.size) { showSnackbar('请先选择要下载的文件'); return; }
  const names = [...selectedFiles];
  if (names.length === 1) {
    const path = currentPath ? currentPath + '/' + names[0] : names[0];
    startDownload(path, getFileSizeByName(names[0]));
  } else {
    // 批量下载：交给服务端打包成 ZIP（浏览器会拦截同一手势下的多次 window.open）
    batchDownloadForm(names);
  }
}

// ── Storage Calculation ──
async function updateStorageInfo() {
  try {
    const res = await fetch('/api/storage');
    const data = await res.json();
    storageUsed = data.used || 0;
    const storageTotal = data.total || STORAGE_TOTAL;
    const fillEl = document.getElementById('storageFill');
    const textEl = document.getElementById('storageText');
    if (fillEl) {
      const pct = Math.min(100, (storageUsed / storageTotal) * 100);
      fillEl.style.width = pct + '%';
      if (pct > 85) fillEl.style.background = 'var(--error)';
      else if (pct > 60) fillEl.style.background = 'var(--warning)';
    }
    if (textEl) {
      textEl.textContent = '已用 ' + formatSize(storageUsed) + ' / 共 ' + formatSize(storageTotal);
    }
    window.storageInfoData = data;
    renderStorageDetails(data.nodes || []);
  } catch(e) {
    const textEl = document.getElementById('storageText');
    if (textEl) textEl.textContent = '无法获取存储信息';
  }
}

function toggleStorageDetails() {
  storageExpanded = !storageExpanded;
  const info = document.getElementById('storageInfo');
  if (info) info.classList.toggle('expanded', storageExpanded);
  if (storageExpanded && !window.storageInfoData) updateStorageInfo();
}

function renderStorageDetails(nodes) {
  const list = document.getElementById('storageDetails');
  if (!list) return;
  if (!nodes.length) {
    list.innerHTML = '<div class="storage-node-meta">暂无节点容量信息</div>';
    return;
  }
  list.innerHTML = nodes.map(node => {
    const used = node.used || 0;
    const total = node.total || STORAGE_TOTAL;
    const pct = total > 0 ? Math.min(100, Math.round(used / total * 100)) : 0;
    const statusText = node.online === false ? ' · 离线' : (node.storageAvailable === false ? ' · 用量不可用' : '');
    return '<div>' +
      '<div class="storage-node-name"><span>' + escapeHtml(node.name || node.id) + '</span><span>' + pct + '%</span></div>' +
      '<div class="storage-bar"><div class="storage-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="storage-node-meta">' + formatSize(used) + ' / ' + formatSize(total) + statusText + '</div>' +
    '</div>';
  }).join('');
}
function deleteSelected() {
  if (!selectedFiles.size) {
    openOrphanCleanup();
    return;
  }
  if (!confirm('确定删除选中的 ' + selectedFiles.size + ' 个文件？')) return;
  const paths = [...selectedFiles].map(name => currentPath ? currentPath + '/' + name : name);
  fetch('/api/delete-batch', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ paths })
  }).then(r => r.ok ? (showSnackbar('已删除 ' + selectedFiles.size + ' 个文件'), location.reload()) : showSnackbar('删除失败'));
}

// ── Orphan File Cleanup ──
let orphanScanResults = [];

function openOrphanCleanup() {
  document.getElementById('orphanModal')?.classList.add('open');
  const list = document.getElementById('orphanList');
  const btn = document.getElementById('orphanScanBtn');
  if (list) list.innerHTML = '<div style="padding:16px;color:var(--on-surface-variant);text-align:center">点击"扫描"按钮查找未被引用的 R2 对象</div>';
  if (btn) { btn.disabled = false; btn.textContent = '开始扫描'; }
  orphanScanResults = [];
  updateOrphanSelectAll();
}
function closeOrphanCleanup() {
  document.getElementById('orphanModal')?.classList.remove('open');
}
async function scanOrphans() {
  const list = document.getElementById('orphanList');
  const btn = document.getElementById('orphanScanBtn');
  const stats = document.getElementById('orphanStats');
  if (list) list.innerHTML = '<div style="padding:16px;color:var(--on-surface-variant);text-align:center"><span class="material-icons-round" style="animation:spin 1s linear infinite;display:block;margin:0 auto 8px">sync</span>正在扫描 R2 对象...</div>';
  if (btn) { btn.disabled = true; btn.textContent = '扫描中...'; }
  if (stats) stats.textContent = '';

  try {
    const res = await fetch('/api/orphan-cleanup', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'scan' })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'scan failed');

    orphanScanResults = data.orphans || [];
    if (stats) {
      const totalSize = formatSize(data.totalSize || 0);
      stats.textContent = '共扫描 ' + (data.totalObjects || 0) + ' 个对象，发现 ' + orphanScanResults.length + ' 个孤儿文件 (' + totalSize + ')';
    }

    if (!orphanScanResults.length) {
      if (list) list.innerHTML = '<div style="padding:24px;color:var(--success);text-align:center"><span class="material-icons-round" style="font-size:48px;display:block;margin:0 auto 8px">check_circle</span>未发现孤儿文件，所有 R2 对象均被引用</div>';
    } else {
      if (list) {
        list.innerHTML = orphanScanResults.map((o, i) =>
          '<label class="orphan-row" data-index="' + i + '">' +
          '<input type="checkbox" class="orphan-check" onchange="updateOrphanSelectAll()" data-index="' + i + '">' +
          '<span class="orphan-key" title="' + escapeHtml(o.key) + '">' + escapeHtml(o.key) + '</span>' +
          '<span class="orphan-size">' + formatSize(o.size) + '</span>' +
          '</label>'
        ).join('');
      }
    }
    updateOrphanSelectAll();
  } catch (err) {
    if (list) list.innerHTML = '<div style="padding:16px;color:var(--error);text-align:center">扫描失败：' + escapeHtml(err.message || '未知错误') + '</div>';
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '重新扫描'; }
  }
}

function updateOrphanSelectAll() {
  const checkAll = document.getElementById('orphanCheckAll');
  const checks = document.querySelectorAll('.orphan-check');
  const delBtn = document.getElementById('orphanDeleteBtn');
  const label = document.getElementById('orphanSelectAllLabel');
  if (checkAll) checkAll.checked = checks.length > 0 && [...checks].every(c => c.checked);
  if (delBtn) delBtn.disabled = ![...checks].some(c => c.checked);
  if (label) label.style.display = checks.length > 0 ? '' : 'none';
}

function toggleOrphanSelectAll() {
  const checkAll = document.getElementById('orphanCheckAll');
  const checks = document.querySelectorAll('.orphan-check');
  const checked = checkAll?.checked || false;
  checks.forEach(c => { c.checked = checked; });
  updateOrphanSelectAll();
}

async function deleteSelectedOrphans() {
  const checks = document.querySelectorAll('.orphan-check:checked');
  if (!checks.length) return;
  const keys = [...checks].map(c => orphanScanResults[parseInt(c.dataset.index)]?.key).filter(Boolean);
  if (!keys.length) return;
  if (!confirm('确定删除选中的 ' + keys.length + ' 个孤儿文件？此操作不可撤销。')) return;

  const delBtn = document.getElementById('orphanDeleteBtn');
  const list = document.getElementById('orphanList');
  if (delBtn) { delBtn.disabled = true; delBtn.textContent = '删除中...'; }

  try {
    const res = await fetch('/api/orphan-cleanup', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'clean', keys })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'delete failed');

    showSnackbar('已删除 ' + (data.deleted || 0) + ' 个孤儿文件，释放 ' + formatSize(data.freedBytes || 0) +
      (data.failed ? '，失败 ' + data.failed + ' 个' : ''));

    // Remove deleted items from the list
    const deletedKeys = new Set(keys);
    orphanScanResults = orphanScanResults.filter(o => !deletedKeys.has(o.key));
    if (list) {
      const rows = list.querySelectorAll('.orphan-row');
      rows.forEach(row => {
        const idx = parseInt(row.dataset.index);
        if (idx >= 0 && idx < orphanScanResults.length && deletedKeys.has(orphanScanResults[idx]?.key)) {
          // Actually, after filtering, indices change. Let's just re-render.
        }
      });
      // Re-render remaining
      if (!orphanScanResults.length) {
        list.innerHTML = '<div style="padding:24px;color:var(--success);text-align:center"><span class="material-icons-round" style="font-size:48px;display:block;margin:0 auto 8px">check_circle</span>所有孤儿文件已清除</div>';
      } else {
        list.innerHTML = orphanScanResults.map((o, i) =>
          '<label class="orphan-row" data-index="' + i + '">' +
          '<input type="checkbox" class="orphan-check" onchange="updateOrphanSelectAll()" data-index="' + i + '">' +
          '<span class="orphan-key" title="' + escapeHtml(o.key) + '">' + escapeHtml(o.key) + '</span>' +
          '<span class="orphan-size">' + formatSize(o.size) + '</span>' +
          '</label>'
        ).join('');
      }
      const stats = document.getElementById('orphanStats');
      if (stats) {
        const remainingSize = orphanScanResults.reduce((s, o) => s + o.size, 0);
        stats.textContent = '剩余 ' + orphanScanResults.length + ' 个孤儿文件 (' + formatSize(remainingSize) + ')';
      }
    }
    updateOrphanSelectAll();
  } catch (err) {
    showSnackbar('删除失败：' + (err.message || '未知错误'));
  } finally {
    if (delBtn) { delBtn.disabled = false; delBtn.textContent = '删除选中'; }
  }
}

// ── Context Menu ──
function showCtxMenu(e, name) {
  e.preventDefault(); e.stopPropagation();
  ctxTarget = name;
  const menu = document.getElementById('contextMenu');
  if (!menu) return;

  // 先让菜单可见并移到屏幕外，以便测量真实尺寸
  menu.classList.add('open');
  menu.style.left = '-9999px';
  menu.style.top = '-9999px';

  // 强制重排以获取准确尺寸
  const menuW = menu.offsetWidth;
  const menuH = menu.offsetHeight;

  // 计算菜单位置，确保不超出屏幕边界（留 8px 安全边距）
  const MARGIN = 8;
  let x = e.clientX;
  let y = e.clientY;

  // 右侧溢出：向左偏移
  if (x + menuW > window.innerWidth - MARGIN) {
    x = Math.max(MARGIN, window.innerWidth - menuW - MARGIN);
  }
  // 底部溢出：向上偏移
  if (y + menuH > window.innerHeight - MARGIN) {
    y = Math.max(MARGIN, window.innerHeight - menuH - MARGIN);
  }
  // 确保不超出左/上边界
  x = Math.max(MARGIN, x);
  y = Math.max(MARGIN, y);

  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
}
document.addEventListener('click', () => document.getElementById('contextMenu')?.classList.remove('open'));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const drawer = document.getElementById('transferDrawer');
    if (drawer && drawer.classList.contains('open')) { closeTransferPanel(); return; }
    var po = document.getElementById('previewOverlay');
    if (po && po.classList.contains('open')) { closePreview(); return; }
    document.getElementById('contextMenu')?.classList.remove('open');
    clearSelection();
  }
});

function ctxItems() {
  if (!ctxTarget) return [];
  if (selectedFiles.has(ctxTarget) && selectedFiles.size > 1) return [...selectedFiles];
  return [ctxTarget];
}
async function ctxCopy() {
  const items = ctxItems();
  if (!items.length) return;
  clipboard.items = items;
  clipboard.action = 'copy';
  clipboard.sourcePath = currentPath;
  await saveClipboard();
  showSnackbar('已复制 ' + clipboard.items.length + ' 项，请进入目标文件夹后粘贴', '清除', () => clearClipboard());
  updateActionBar();
}
async function ctxCut() {
  const items = ctxItems();
  if (!items.length) return;
  clipboard.items = items;
  clipboard.action = 'cut';
  clipboard.sourcePath = currentPath;
  await saveClipboard();
  showSnackbar('已剪切 ' + clipboard.items.length + ' 项，请进入目标文件夹后粘贴', '清除', () => clearClipboard());
  updateActionBar();
}
function ctxPaste() {
  pasteFiles();
}
function ctxPreview() {
  if (!ctxTarget) return;
  const path = currentPath ? currentPath + '/' + ctxTarget : ctxTarget;
  openPreview(path, ctxTarget);
}
function previewSelected() {
  if (selectedFiles.size !== 1) { showSnackbar('请只选择一个文件进行预览'); return; }
  const name = [...selectedFiles][0];
  const path = currentPath ? currentPath + '/' + name : name;
  openPreview(path, name);
}
function ctxDownload() {
  if (!ctxTarget) return;
  const path = currentPath ? currentPath + '/' + ctxTarget : ctxTarget;
  startDownload(path, getFileSizeByName(ctxTarget));
}
function ctxRename() {
  if (!ctxTarget) return;
  const newName = prompt('重命名为:', ctxTarget);
  if (!newName || newName === ctxTarget) return;
  const oldPath = currentPath ? currentPath + '/' + ctxTarget : ctxTarget;
  const newPath = currentPath ? currentPath + '/' + newName : newName;
  fetch('/api/rename', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({from: oldPath, to: newPath}) })
    .then(r => r.ok ? (showSnackbar('已重命名'), location.reload()) : showSnackbar('重命名失败'));
}
function ctxCopyLink() {
  if (!ctxTarget) return;
  const path = currentPath ? currentPath + '/' + ctxTarget : ctxTarget;
  const url = location.origin + '/api/download?path=' + encodeURIComponent(path);
  navigator.clipboard.writeText(url).then(() => showSnackbar('链接已复制'));
}
let shareTargetPathValue = '';
let createdShareLink = '';
let shareEditId = '';
let shareRecordsCache = [];
let shareManagerMode = false;
let shareLoadSequence = 0;
function openShareManager() {
  openShareModal('');
}
function openShareModal(path) {
  shareManagerMode = !path;
  shareTargetPathValue = path || '';
  createdShareLink = '';
  shareEditId = '';
  shareRecordsCache = [];
  const modal = document.getElementById('shareModal');
  const target = document.getElementById('shareTargetPath');
  const password = document.getElementById('sharePasswordInput');
  const days = document.getElementById('shareDaysInput');
  const maxAccess = document.getElementById('shareMaxAccessInput');
  const result = document.getElementById('shareResult');
  const linkInput = document.getElementById('shareLinkInput');
  if (target) target.textContent = path || '全部文件和目录的分享';
  document.getElementById('shareModalTitle').textContent = shareManagerMode ? '分享管理' : '分享设置';
  document.getElementById('shareSearchInput').value = '';
  document.getElementById('shareSearchInput').style.display = shareManagerMode ? '' : 'none';
  if (result) result.classList.remove('open');
  if (linkInput) linkInput.value = '';
  modal?.classList.add('open');
  resetShareForm();
  loadSharesForTarget(path);
  setTimeout(() => password?.focus(), 100);
}
function closeShareModal() {
  shareLoadSequence++;
  document.getElementById('shareModal')?.classList.remove('open');
}
function resetShareForm() {
  shareEditId = '';
  createdShareLink = '';
  document.getElementById('shareSuffixInput').value = '';
  document.getElementById('shareFormGrid').style.display = shareManagerMode ? 'none' : '';
  document.getElementById('shareCreateBtn').style.display = shareManagerMode ? 'none' : '';
  if (shareManagerMode) {
    shareTargetPathValue = '';
    document.getElementById('shareTargetPath').textContent = '全部文件和目录的分享';
  }
  const password = document.getElementById('sharePasswordInput');
  const days = document.getElementById('shareDaysInput');
  const maxAccess = document.getElementById('shareMaxAccessInput');
  const clearPassword = document.getElementById('shareClearPasswordInput');
  const clearLabel = document.getElementById('shareClearPasswordLabel');
  const hint = document.getElementById('sharePasswordHint');
  const result = document.getElementById('shareResult');
  const linkInput = document.getElementById('shareLinkInput');
  const btn = document.getElementById('shareCreateBtn');
  const newBtn = document.getElementById('shareNewBtn');
  if (password) {
    password.value = '';
    password.placeholder = '留空表示无需密码';
  }
  if (days) days.value = '';
  if (maxAccess) maxAccess.value = '';
  if (clearPassword) clearPassword.checked = false;
  if (clearLabel) clearLabel.style.display = 'none';
  if (hint) hint.textContent = '创建新分享时留空表示无需密码';
  if (result) result.classList.remove('open');
  if (linkInput) linkInput.value = '';
  if (btn) {
    btn.disabled = false;
    btn.innerHTML = '<span class="material-icons-round">ios_share</span> 创建分享';
  }
  if (newBtn) newBtn.style.display = 'none';
  renderShareRecords(shareRecordsCache);
}
function daysFromExpiresAt(expiresAt) {
  if (!expiresAt) return '';
  const diff = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(diff) || diff <= 0) return '0';
  return String(Math.max(1, Math.ceil(diff / 86400000)));
}
async function submitShareForm() {
  if (!shareTargetPathValue) return;
  const password = document.getElementById('sharePasswordInput')?.value || '';
  const daysRaw = document.getElementById('shareDaysInput')?.value || '';
  const maxRaw = document.getElementById('shareMaxAccessInput')?.value || '';
  const clearPassword = !!document.getElementById('shareClearPasswordInput')?.checked;
  const days = Number(String(daysRaw).trim() || 0);
  const maxAccesses = Number(String(maxRaw).trim() || 0);
  if (!Number.isFinite(days) || days < 0) { showSnackbar('有效天数格式不正确'); return; }
  if (!Number.isInteger(maxAccesses) || maxAccesses < 0) { showSnackbar('访问次数格式不正确'); return; }

  const btn = document.getElementById('shareCreateBtn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="material-icons-round">sync</span> ' + (shareEditId ? '保存中...' : '创建中...');
  }
  try {
    const body = {
      path: shareTargetPathValue,
      suffix: document.getElementById('shareSuffixInput').value.trim(),
      ttlSeconds: days > 0 ? Math.round(days * 86400) : 0,
      maxAccesses
    };
    if (shareEditId) {
      const original = shareRecordsCache.find(item => item.id === shareEditId);
      if (original && daysRaw === daysFromExpiresAt(original.expiresAt)) {
        delete body.ttlSeconds;
      }
      body.id = shareEditId;
      body.passwordMode = clearPassword ? 'clear' : (password ? 'set' : 'keep');
      if (password) body.password = password;
    } else {
      body.password = password;
    }
    const res = await fetch(shareEditId ? '/api/shares?id=' + encodeURIComponent(shareEditId) : '/api/shares', {
      method: shareEditId ? 'PUT' : 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.share?.url) throw new Error(data.error || 'share failed');
    createdShareLink = location.origin + data.share.url;
    const linkInput = document.getElementById('shareLinkInput');
    const result = document.getElementById('shareResult');
    if (linkInput) {
      linkInput.value = createdShareLink;
      linkInput.select();
    }
    result?.classList.add('open');
    await navigator.clipboard.writeText(createdShareLink).catch(() => {});
    showSnackbar(shareEditId ? '分享设置已更新' : '分享链接已创建并复制');
    await loadSharesForTarget(shareTargetPathValue, data.share.id);
  } catch (err) {
    showSnackbar((shareEditId ? '更新分享失败：' : '创建分享失败：') + (err.message || '未知错误'));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = shareEditId
        ? '<span class="material-icons-round">save</span> 保存修改'
        : '<span class="material-icons-round">ios_share</span> 创建分享';
    }
  }
}
function copyCreatedShareLink() {
  const link = createdShareLink || document.getElementById('shareLinkInput')?.value || '';
  if (!link) return;
  navigator.clipboard.writeText(link).then(() => showSnackbar('分享链接已复制'));
}
function shareAbsoluteUrl(share) {
  return location.origin + (share?.url || ('/s/' + share?.id));
}
async function copyDownloadLink(url) {
  try {
    await navigator.clipboard.writeText(new URL(url, location.origin).href);
    showSnackbar('下载直链已复制');
  } catch {
    window.prompt('请手动复制下载直链', new URL(url, location.origin).href);
  }
}
function shareMetaText(share) {
  const expires = share.expiresAt ? ('有效期至 ' + formatDate(share.expiresAt)) : '长期有效';
  const limit = share.maxAccesses ? ('访问 ' + (share.accessCount || 0) + ' / ' + share.maxAccesses + ' 次') : ('已访问 ' + (share.accessCount || 0) + ' 次');
  const pwd = share.hasPassword ? '需要密码' : '无需密码';
  const reasons = { expired: '已过期', access_limit: '访问次数已用完', not_found: '分享不存在' };
  const inactive = share.inactiveReason ? (' · 已失效：' + (reasons[share.inactiveReason] || share.inactiveReason)) : '';
  return pwd + ' · ' + expires + ' · ' + limit + inactive;
}
function renderShareRecords(shares = []) {
  const list = document.getElementById('shareRecords');
  if (!list) return;
  if (!list.dataset.delegated) {
    list.dataset.delegated = '1';
    list.addEventListener('click', function(e) {
      const btn = e.target.closest('[data-share-action]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.shareId || '';
      const action = btn.dataset.shareAction || '';
      if (action === 'copy') copyShareRecordLink(id);
      else if (action === 'download') {
        const share = shareRecordsCache.find(item => item.id === id);
        if (share?.downloadUrl) copyDownloadLink(share.downloadUrl);
      } else if (action === 'edit') editShareRecord(id);
      else if (action === 'refresh') refreshShareRecord(id);
      else if (action === 'delete') deleteShareRecord(id);
    });
  }
  const query = document.getElementById('shareSearchInput')?.value.trim().toLowerCase() || '';
  if (shareManagerMode && query) shares = shares.filter(share => (share.path + ' ' + share.id).toLowerCase().includes(query));
  if (!shares.length) {
    list.innerHTML = '<div class="share-record-empty">暂无分享记录</div>';
    return;
  }
  list.innerHTML = '';
  shares.forEach(share => {
    const row = document.createElement('div');
    row.className = 'share-record-row' + (share.id === shareEditId ? ' editing' : '');

    const top = document.createElement('div');
    top.className = 'share-record-top';
    const icon = document.createElement('span');
    icon.className = 'material-icons-round';
    icon.textContent = share.hasPassword ? 'lock' : 'link';
    const url = document.createElement('div');
    url.className = 'share-record-url';
    url.title = shareAbsoluteUrl(share);
    url.textContent = shareAbsoluteUrl(share);
    top.append(icon, url);

    const meta = document.createElement('div');
    meta.className = 'share-record-meta';
    meta.textContent = (share.targetType === 'folder' ? '目录：' : '文件：') + share.path + ' · ' + shareMetaText(share);

    const actions = document.createElement('div');
    actions.className = 'share-record-actions';
    const actionDefs = [
      ['content_copy', '复制', 'copy'],
      ['edit', '编辑', 'edit'],
      ['refresh', '刷新链接', 'refresh'],
      ['link_off', '取消分享', 'delete']
    ];
    if (share.downloadUrl) actionDefs.splice(1, 0, ['download', '复制下载直链', 'download']);
    actionDefs.forEach(([iconName, label, action]) => {
      const btn = document.createElement('button');
      btn.className = 'btn-outlined';
      btn.type = 'button';
      btn.dataset.shareAction = action;
      btn.dataset.shareId = share.id;
      btn.innerHTML = '<span class="material-icons-round">' + iconName + '</span> ' + label;
      actions.appendChild(btn);
    });

    row.append(top, meta, actions);
    list.appendChild(row);
  });
}
async function loadSharesForTarget(path, highlightId = '') {
  const sequence = ++shareLoadSequence;
  const list = document.getElementById('shareRecords');
  if (list) list.innerHTML = '<div class="share-record-empty">正在加载分享记录...</div>';
  try {
    const res = await fetch('/api/shares?path=' + encodeURIComponent(shareManagerMode ? '' : (path || '')));
    if (res.status === 401) throw new Error('登录已过期，请刷新页面重新登录');
    const data = await res.json().catch(() => ({}));
    if (sequence !== shareLoadSequence) return;
    if (!res.ok) throw new Error(data.error || ('服务器错误（HTTP ' + res.status + '）'));
    shareRecordsCache = Array.isArray(data.shares) ? data.shares : [];
    if (highlightId) editShareRecord(highlightId);
    else renderShareRecords(shareRecordsCache);
  } catch (err) {
    if (sequence !== shareLoadSequence) return;
    const reason = err?.message || '网络错误';
    if (list) list.innerHTML = '<div class="share-record-empty">分享记录加载失败：' + escapeHtml(reason) + '</div>';
  }
}
function copyShareRecordLink(id) {
  const share = shareRecordsCache.find(item => item.id === id);
  if (!share) return;
  navigator.clipboard.writeText(shareAbsoluteUrl(share)).then(() => showSnackbar('分享链接已复制'));
}
function editShareRecord(id) {
  const share = shareRecordsCache.find(item => item.id === id);
  if (!share) return;
  shareEditId = id;
  shareTargetPathValue = share.path;
  document.getElementById('shareTargetPath').textContent = share.path;
  document.getElementById('shareSuffixInput').value = share.id;
  document.getElementById('shareFormGrid').style.display = '';
  document.getElementById('shareCreateBtn').style.display = '';
  createdShareLink = shareAbsoluteUrl(share);
  const password = document.getElementById('sharePasswordInput');
  const days = document.getElementById('shareDaysInput');
  const maxAccess = document.getElementById('shareMaxAccessInput');
  const clearPassword = document.getElementById('shareClearPasswordInput');
  const clearLabel = document.getElementById('shareClearPasswordLabel');
  const hint = document.getElementById('sharePasswordHint');
  const linkInput = document.getElementById('shareLinkInput');
  const result = document.getElementById('shareResult');
  const btn = document.getElementById('shareCreateBtn');
  const newBtn = document.getElementById('shareNewBtn');
  if (password) {
    password.value = '';
    password.placeholder = share.hasPassword ? '留空则保留原密码' : '输入新密码';
  }
  if (days) days.value = daysFromExpiresAt(share.expiresAt);
  if (maxAccess) maxAccess.value = share.maxAccesses || '';
  if (clearPassword) clearPassword.checked = false;
  if (clearLabel) clearLabel.style.display = share.hasPassword ? 'flex' : 'none';
  if (hint) hint.textContent = '编辑分享时，密码留空表示保持不变';
  if (linkInput) linkInput.value = createdShareLink;
  result?.classList.add('open');
  if (btn) btn.innerHTML = '<span class="material-icons-round">save</span> 保存修改';
  if (newBtn) {
    newBtn.style.display = '';
    newBtn.textContent = shareManagerMode ? '返回全部分享' : '新建分享';
  }
  renderShareRecords(shareRecordsCache);
}
async function deleteShareRecord(id) {
  const btnShare = shareRecordsCache.find(item => item.id === id);
  if (!btnShare) return;
  try {
    const res = await fetch('/api/shares?id=' + encodeURIComponent(id), { method: 'DELETE', headers: CSRF_HEADER });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'delete failed');
    if (shareEditId === id) resetShareForm();
    showSnackbar('分享已取消');
    await loadSharesForTarget(shareTargetPathValue);
  } catch (err) {
    showSnackbar('取消分享失败：' + (err.message || '未知错误'));
  }
}
async function refreshShareRecord(id) {
  try {
    const res = await fetch('/api/shares/refresh', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ id })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.share?.url) throw new Error(data.error || 'refresh failed');
    createdShareLink = shareAbsoluteUrl(data.share);
    const linkInput = document.getElementById('shareLinkInput');
    const result = document.getElementById('shareResult');
    if (linkInput) linkInput.value = createdShareLink;
    result?.classList.add('open');
    await navigator.clipboard.writeText(createdShareLink).catch(() => {});
    shareEditId = data.share.id;
    showSnackbar('分享链接已刷新并复制');
    await loadSharesForTarget(shareTargetPathValue, data.share.id);
  } catch (err) {
    showSnackbar('刷新链接失败：' + (err.message || '未知错误'));
  }
}
function selectedPathFromName(name) {
  return currentPath ? currentPath + '/' + name : name;
}
async function createShareForPath(path) {
  openShareModal(path);
}
function shareSelected() {
  if (selectedFiles.size !== 1) { showSnackbar('请选择一个文件或目录再分享'); return; }
  createShareForPath(selectedPathFromName([...selectedFiles][0]));
}
function ctxShare() {
  if (!ctxTarget) return;
  createShareForPath(selectedPathFromName(ctxTarget));
}
function ctxDelete() {
  if (!ctxTarget) return;
  if (!confirm('确定删除 "' + ctxTarget + '"？')) return;
  const path = currentPath ? currentPath + '/' + ctxTarget : ctxTarget;
  fetch('/api/delete?path=' + encodeURIComponent(path), { method: 'DELETE', headers: CSRF_HEADER })
    .then(r => r.ok ? (showSnackbar('已删除'), location.reload()) : showSnackbar('删除失败'));
}

// ── Upload ──
function openUpload() { document.getElementById('uploadModal')?.classList.add('open'); }
function closeUpload() { document.getElementById('uploadModal')?.classList.remove('open'); }
function openNewFolder() { document.getElementById('newFolderModal')?.classList.add('open'); setTimeout(() => document.getElementById('folderNameInput')?.focus(), 100); }
function closeNewFolder() { document.getElementById('newFolderModal')?.classList.remove('open'); }

function handleDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  document.querySelector('.upload-zone')?.classList.remove('drag-over');
  uploadFiles(e.dataTransfer.files);
}
function handleDragOver(e) { e.preventDefault(); document.querySelector('.upload-zone')?.classList.add('drag-over'); }
function handleDragLeave() { document.querySelector('.upload-zone')?.classList.remove('drag-over'); }
function handleFileInput(e) {
  const files = e.target.files;
  uploadFiles(files);
  e.target.value = '';
}

const DIRECT_UPLOAD_LIMIT = 512 * 1024; // 512 KB - 小于此大小的文件直传主 R2，大于则走分布式存储
const MULTIPART_DEFAULT_CHUNK = 32 * 1024 * 1024;
const MULTIPART_MAX_CHUNK = 90 * 1024 * 1024;
const MULTIPART_MAX_PARTS = 10000;

function makeUploadAbortError() {
  const err = new Error('upload aborted');
  err.name = 'AbortError';
  return err;
}

function uploadErrorMessage(xhr, fallback = 'upload failed') {
  const text = xhr.responseText || '';
  if (!text) return fallback;
  try {
    const data = JSON.parse(text);
    return data.error || data.message || fallback;
  } catch (_) {
    return text.slice(0, 200) || fallback;
  }
}

async function fetchErrorMessage(res, fallback) {
  const text = await res.text().catch(function() { return ''; });
  if (!text) return fallback;
  try {
    const data = JSON.parse(text);
    return data.error || data.message || fallback;
  } catch (_) {
    return text.slice(0, 200) || fallback;
  }
}

function createUploadRuntime(id, file, path) {
  return {
    id: id,
    file: file,
    path: path,
    running: false,
    paused: false,
    cancelled: false,
    runToken: 0,
    abortController: null,
    currentXhr: null,
    uploadId: '',
    parts: [],
    sessionId: '',
    distParts: null,
    doneDistParts: null,
    uploadedBytes: 0
  };
}

function abortUploadRuntime(rt) {
  if (!rt) return;
  if (rt.abortController) {
    try { rt.abortController.abort(); } catch (_) {}
  }
  if (rt.currentXhr) {
    try { rt.currentXhr.abort(); } catch (_) {}
  }
}

function cleanupUploadSession(rt) {
  if (!rt) return;
  if (rt.uploadId) {
    const uploadId = rt.uploadId;
    rt.uploadId = '';
    rt.parts = [];
    fetch('/api/multipart/abort', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ path: rt.path, uploadId: uploadId })
    }).catch(function() {});
  }
  if (rt.sessionId) {
    const sessionId = rt.sessionId;
    rt.sessionId = '';
    rt.distParts = null;
    rt.doneDistParts = null;
    fetch('/api/distributed/abort', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ sessionId: sessionId })
    }).catch(function() {});
  }
  rt.uploadedBytes = 0;
}

function uploadFiles(files, targetPath) {
  const list = Array.prototype.slice.call(files || []).filter(Boolean);
  if (!list.length) return;
  ensureTransferUI();
  const basePath = targetPath !== undefined ? targetPath : currentPath;
  list.forEach(function(file) {
    const path = basePath ? basePath + '/' + file.name : file.name;
    const task = createTransferTask({
      type: 'upload', name: file.name, path: path, target: '',
      size: file.size, loaded: 0, speed: 0, status: 'queued', error: ''
    });
    uploadRuntime.set(task.id, createUploadRuntime(task.id, file, path));
    uploadQueue.push(task.id);
  });
  saveTransferHistory();
  refreshTransferUI();
  showSnackbar('已添加 ' + list.length + ' 个上传任务', '查看', openTransferPanel);
  closeUpload();
  pumpUploadQueue();
}

function pumpUploadQueue() {
  while (activeUploadCount < MAX_CONCURRENT_UPLOADS && uploadQueue.length) {
    const id = uploadQueue.shift();
    const task = findTransferTask(id);
    const rt = uploadRuntime.get(id);
    if (!task || !rt || !rt.file || rt.running) continue;
    if (task.status === 'canceled' || task.status === 'paused' || task.status === 'error' || task.status === 'done') continue;
    activeUploadCount++;
    rt.running = true;
    runUploadTask(task, rt).catch(function(err) {
      console.error('[upload] unexpected error', err);
    }).then(function() {
      rt.running = false;
      activeUploadCount = Math.max(0, activeUploadCount - 1);
      pumpUploadQueue();
      maybeFinishUploadBatch();
    });
  }
}

function maybeFinishUploadBatch() {
  if (activeUploadCount > 0 || uploadQueue.length > 0) return;
  const pending = transferTasks.some(function(t) {
    return t.type === 'upload' && (t.status === 'queued' || t.status === 'paused' || t.status === 'running' || t.status === 'preparing');
  });
  if (pending) return;
  const stats = uploadBatchStats;
  if (!stats.done && !stats.failed) return;
  uploadBatchStats = { done: 0, failed: 0 };
  if (stats.done > 0) refreshDirectoryView();
  if (stats.failed > 0) {
    showSnackbar('上传结束：成功 ' + stats.done + ' 个，失败 ' + stats.failed + ' 个', '传输中心', openTransferPanel);
  } else {
    showSnackbar('上传完成 ' + stats.done + ' 个文件', '传输中心', openTransferPanel);
  }
}

function pauseUploadTask(id) {
  const task = findTransferTask(id);
  const rt = uploadRuntime.get(id);
  if (!task || !rt) return;
  if (task.status === 'queued') {
    rt.paused = true;
    task.status = 'paused';
    task.speed = 0;
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  if (task.status !== 'running' && task.status !== 'preparing') return;
  rt.paused = true;
  task.status = 'paused';
  task.speed = 0;
  if (rt.uploadedBytes) task.loaded = rt.uploadedBytes;
  task.updatedAt = Date.now();
  abortUploadRuntime(rt);
  saveTransferHistory();
  refreshTransferUI();
}

function resumeUploadTask(id) {
  const task = findTransferTask(id);
  const rt = uploadRuntime.get(id);
  if (!task || !rt || !rt.file) return;
  if (task.status !== 'paused') return;
  rt.paused = false;
  rt.cancelled = false;
  task.status = 'queued';
  task.error = '';
  task.updatedAt = Date.now();
  uploadQueue.unshift(id);
  saveTransferHistory();
  refreshTransferUI();
  pumpUploadQueue();
}

function cancelUploadTask(id) {
  const task = findTransferTask(id);
  const rt = uploadRuntime.get(id);
  if (!task) return;
  if (rt) {
    rt.paused = false;
    rt.cancelled = true;
    rt.runToken = (rt.runToken || 0) + 1;
    abortUploadRuntime(rt);
    cleanupUploadSession(rt);
  }
  task.status = 'canceled';
  task.speed = 0;
  task.updatedAt = Date.now();
  saveTransferHistory();
  refreshTransferUI();
}

function retryUploadTask(id) {
  const task = findTransferTask(id);
  const rt = uploadRuntime.get(id);
  if (!task || !rt || !rt.file) {
    showSnackbar('原文件已不可用，请重新选择文件上传');
    return;
  }
  rt.paused = false;
  rt.cancelled = false;
  task.status = 'queued';
  task.error = '';
  task.speed = 0;
  if (rt.uploadedBytes) task.loaded = rt.uploadedBytes;
  task.updatedAt = Date.now();
  uploadQueue.unshift(id);
  saveTransferHistory();
  refreshTransferUI();
  pumpUploadQueue();
}

function reportUploadProgress(task, rt, loaded, total, speed) {
  task.status = 'running';
  task.loaded = Math.max(0, Math.min(loaded, total));
  task.size = total;
  task.speed = speed > 0 ? speed : 0;
  task.updatedAt = Date.now();
  updateTransferRowDOM(task);
}

function uploadXhr(rt, method, url, headers, body, onProgress, token) {
  return new Promise(function(resolve, reject) {
    if (rt.runToken !== token || rt.paused || rt.cancelled) {
      reject(makeUploadAbortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    Object.keys(headers || {}).forEach(function(key) { xhr.setRequestHeader(key, headers[key]); });
    if (typeof onProgress === 'function') {
      xhr.upload.onprogress = function(e) {
        if (e.lengthComputable && rt.runToken === token && !rt.paused && !rt.cancelled) onProgress(e.loaded, e.total);
      };
    }
    xhr.onload = function() {
      if (rt.currentXhr === xhr) rt.currentXhr = null;
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr);
      else reject(new Error(uploadErrorMessage(xhr, 'upload failed (HTTP ' + xhr.status + ')')));
    };
    xhr.onerror = function() {
      if (rt.currentXhr === xhr) rt.currentXhr = null;
      reject(new Error('网络错误，请检查连接后重试'));
    };
    xhr.onabort = function() {
      if (rt.currentXhr === xhr) rt.currentXhr = null;
      reject(makeUploadAbortError());
    };
    xhr.ontimeout = function() {
      if (rt.currentXhr === xhr) rt.currentXhr = null;
      reject(new Error('请求超时，请重试'));
    };
    rt.currentXhr = xhr;
    try {
      xhr.send(body);
    } catch (err) {
      if (rt.currentXhr === xhr) rt.currentXhr = null;
      reject(err);
    }
  });
}

async function uploadDirectTask(task, rt, file, token) {
  const speedOf = trackTransferSpeed(0);
  await uploadXhr(rt, 'POST', '/api/upload?path=' + encodeURIComponent(rt.path), { 'X-R2Drive-CSRF': 'same-origin' }, file, function(loaded, total) {
    reportUploadProgress(task, rt, loaded, total, speedOf(loaded, loaded >= total));
  }, token);
  rt.uploadedBytes = file.size;
}

async function uploadMultipartTask(task, rt, file, token) {
  const chunkSize = Math.min(MULTIPART_MAX_CHUNK, Math.max(MULTIPART_DEFAULT_CHUNK, Math.ceil(file.size / MULTIPART_MAX_PARTS)));
  const totalParts = Math.ceil(file.size / chunkSize);
  if (totalParts > MULTIPART_MAX_PARTS) throw new Error('文件过大，超过分片上传上限');
  const signal = rt.abortController.signal;

  if (!rt.uploadId) {
    const initRes = await fetch('/api/multipart/init', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ path: rt.path, contentType: file.type || '' }),
      signal: signal
    });
    if (!initRes.ok) throw new Error(await fetchErrorMessage(initRes, '分片上传初始化失败'));
    const initData = await initRes.json();
    if (!initData.uploadId) throw new Error('分片上传初始化失败：缺少 uploadId');
    rt.uploadId = initData.uploadId;
    rt.parts = [];
  }
  if (!Array.isArray(rt.parts)) rt.parts = [];

  let uploadedBytes = Number(rt.uploadedBytes || 0);
  const speedOf = trackTransferSpeed(uploadedBytes);
  let partNumber = Math.min(totalParts, rt.parts.length) + 1;
  for (; partNumber <= totalParts; partNumber++) {
    if (rt.paused || rt.cancelled || rt.runToken !== token) throw makeUploadAbortError();
    const start = (partNumber - 1) * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const chunk = file.slice(start, end);
    let xhr;
    try {
      xhr = await uploadXhr(rt, 'POST', '/api/multipart/part?path=' + encodeURIComponent(rt.path) + '&uploadId=' + encodeURIComponent(rt.uploadId) + '&partNumber=' + partNumber, { 'X-R2Drive-CSRF': 'same-origin' }, chunk, function(loaded) {
        const current = uploadedBytes + loaded;
        reportUploadProgress(task, rt, current, file.size, speedOf(current, current >= file.size));
      }, token);
    } catch (err) {
      if (rt.paused || rt.cancelled || rt.runToken !== token) throw err;
      throw new Error('分片 ' + partNumber + ' 上传失败：' + (err.message || '未知错误'));
    }
    let part;
    try { part = JSON.parse(xhr.responseText); } catch (_) { throw new Error('分片 ' + partNumber + ' 响应格式错误'); }
    rt.parts.push(part);
    rt.uploadedBytes = uploadedBytes + chunk.size;
    uploadedBytes = rt.uploadedBytes;
    reportUploadProgress(task, rt, uploadedBytes, file.size, speedOf(uploadedBytes, uploadedBytes >= file.size));
  }

  if (rt.paused || rt.cancelled || rt.runToken !== token) throw makeUploadAbortError();
  const completeRes = await fetch('/api/multipart/complete', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ path: rt.path, uploadId: rt.uploadId, parts: rt.parts }),
    signal: signal
  });
  if (!completeRes.ok) throw new Error(await fetchErrorMessage(completeRes, '分片上传合并失败'));
  rt.uploadId = '';
  rt.parts = [];
}

async function uploadDistributedTask(task, rt, file, token) {
  const chunkSize = Math.min(MULTIPART_MAX_CHUNK, Math.max(MULTIPART_DEFAULT_CHUNK, Math.ceil(file.size / MULTIPART_MAX_PARTS)));
  const totalParts = Math.ceil(file.size / chunkSize);
  if (totalParts > MULTIPART_MAX_PARTS) throw new Error('文件过大，超过分布式上传上限');
  const signal = rt.abortController.signal;

  if (!rt.sessionId || !Array.isArray(rt.distParts)) {
    let initRes;
    try {
      initRes = await fetch('/api/distributed/init', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({
          path: rt.path,
          size: file.size,
          contentType: file.type || '',
          chunkSize: chunkSize,
          parts: totalParts
        }),
        signal: signal
      });
    } catch (err) {
      if (rt.paused || rt.cancelled || rt.runToken !== token) throw err;
      const netErr = new Error('无法连接服务器，分布式上传初始化失败');
      netErr.distributedInitFailed = true;
      throw netErr;
    }
    if (!initRes.ok) {
      const msg = await fetchErrorMessage(initRes, '分布式存储不可用');
      const distErr = new Error(msg);
      distErr.distributedInitFailed = true;
      throw distErr;
    }
    const session = await initRes.json();
    if (!session.sessionId || !Array.isArray(session.parts)) {
      const badErr = new Error('分布式上传初始化失败：响应格式错误');
      badErr.distributedInitFailed = true;
      throw badErr;
    }
    rt.sessionId = session.sessionId;
    rt.distParts = session.parts;
    rt.doneDistParts = rt.doneDistParts || new Set();
  }

  let uploadedBytes = Number(rt.uploadedBytes || 0);
  const speedOf = trackTransferSpeed(uploadedBytes);
  for (let index = 0; index < rt.distParts.length; index++) {
    if (rt.doneDistParts.has(index)) continue;
    if (rt.paused || rt.cancelled || rt.runToken !== token) throw makeUploadAbortError();
    const partInfo = rt.distParts[index];
    const start = index * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const chunk = file.slice(start, end);
    const headers = {};
    if (String(partInfo.uploadUrl || '').startsWith('/')) headers['X-R2Drive-CSRF'] = 'same-origin';
    if (partInfo.token) headers['Authorization'] = 'Bearer ' + partInfo.token;
    const partLabel = partInfo.partNumber || (index + 1);
    try {
      await uploadXhr(rt, 'PUT', partInfo.uploadUrl, headers, chunk, function(loaded) {
        const current = uploadedBytes + loaded;
        reportUploadProgress(task, rt, current, file.size, speedOf(current, current >= file.size));
      }, token);
    } catch (err) {
      if (rt.paused || rt.cancelled || rt.runToken !== token) throw err;
      throw new Error('分片 ' + partLabel + ' 上传失败：' + (err.message || '未知错误'));
    }
    rt.doneDistParts.add(index);
    rt.uploadedBytes = uploadedBytes + chunk.size;
    uploadedBytes = rt.uploadedBytes;
    reportUploadProgress(task, rt, uploadedBytes, file.size, speedOf(uploadedBytes, uploadedBytes >= file.size));
  }

  if (rt.paused || rt.cancelled || rt.runToken !== token) throw makeUploadAbortError();
  const completeRes = await fetch('/api/distributed/complete', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ sessionId: rt.sessionId }),
    signal: signal
  });
  if (!completeRes.ok) throw new Error(await fetchErrorMessage(completeRes, '分布式上传合并失败'));
  rt.sessionId = '';
  rt.distParts = null;
  rt.doneDistParts = null;
}

async function runUploadTask(task, rt) {
  const file = rt.file;
  if (!file) {
    task.status = 'error';
    task.error = '文件已失效，请重新选择文件上传';
    task.updatedAt = Date.now();
    saveTransferHistory();
    refreshTransferUI();
    return;
  }
  const token = ++rt.runToken;
  rt.paused = false;
  rt.cancelled = false;
  rt.abortController = new AbortController();
  task.status = 'running';
  task.error = '';
  task.speed = 0;
  task.loaded = Number(rt.uploadedBytes || 0);
  task.updatedAt = Date.now();
  refreshTransferUI();

  try {
    if (file.size <= DIRECT_UPLOAD_LIMIT) {
      await uploadDirectTask(task, rt, file, token);
    } else {
      try {
        await uploadDistributedTask(task, rt, file, token);
      } catch (err) {
        if (rt.paused || rt.cancelled || rt.runToken !== token) return;
        if (err && err.distributedInitFailed) {
          console.warn('[分布式上传初始化失败，回退到主 R2 分片上传]', err.message || err);
          showSnackbar('分布式存储不可用，已改用主 R2 分片上传', '', null);
          rt.sessionId = '';
          rt.distParts = null;
          rt.doneDistParts = null;
          await uploadMultipartTask(task, rt, file, token);
        } else {
          throw err;
        }
      }
    }
    if (rt.paused || rt.cancelled || rt.runToken !== token) return;
    task.status = 'done';
    task.loaded = file.size;
    task.size = file.size;
    task.speed = 0;
    task.error = '';
    task.updatedAt = Date.now();
    uploadBatchStats.done++;
    uploadRuntime.delete(task.id);
    saveTransferHistory();
    refreshTransferUI();
  } catch (err) {
    if (rt.paused || rt.cancelled || rt.runToken !== token) return;
    task.status = 'error';
    task.speed = 0;
    task.error = (err && err.message) || '上传失败';
    task.loaded = Number(rt.uploadedBytes || task.loaded || 0);
    task.updatedAt = Date.now();
    uploadBatchStats.failed++;
    saveTransferHistory();
    refreshTransferUI();
  }
}

async function refreshDirectoryView() {
  try {
    const res = await fetch(location.href, { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const newGrid = doc.getElementById('fileGrid');
    const newList = doc.getElementById('fileList');
    const curGrid = document.getElementById('fileGrid');
    const curList = document.getElementById('fileList');
    if (!newGrid || !newList || !curGrid || !curList) {
      location.reload();
      return false;
    }
    curGrid.innerHTML = newGrid.innerHTML;
    curList.innerHTML = newList.innerHTML;
    setView(viewMode);
    syncSelectionDom();
    updateSelectionBar();
    updateActionBar();
    updateStorageInfo();
    applyFileFilter();
    return true;
  } catch (err) {
    console.warn('[refresh] failed, fallback to reload', err && err.message ? err.message : err);
    location.reload();
    return false;
  }
}

// ── Toolbar search (filters the current folder in place) ──
function applyFileFilter() {
  const input = document.getElementById('fileSearchInput');
  const query = input ? input.value.trim().toLowerCase() : '';
  const clearBtn = document.getElementById('fileSearchClear');
  if (clearBtn) clearBtn.hidden = !query;
  let matchCount = 0;
  document.querySelectorAll('#fileGrid .file-card[data-name], #fileList tr[data-name]').forEach(function(el) {
    const match = !query || String(el.dataset.name || '').toLowerCase().includes(query);
    el.style.display = match ? '' : 'none';
    if (match) matchCount++;
  });
  const empty = document.getElementById('searchEmpty');
  if (empty) {
    empty.hidden = !(query && matchCount === 0);
    if (!empty.hidden) {
      empty.innerHTML = '<span class="material-icons-round">search_off</span><div>当前文件夹没有匹配「' + escapeHtml(input.value.trim()) + '」的文件</div>';
    }
  }
}

function ensureToolbarSearch() {
  const toolbar = document.querySelector('.toolbar');
  if (!toolbar || document.getElementById('fileSearchInput')) return;
  const wrap = document.createElement('div');
  wrap.className = 'toolbar-search';
  wrap.innerHTML = '<span class="material-icons-round">search</span>'
    + '<input id="fileSearchInput" type="search" placeholder="搜索当前文件夹（按 / 聚焦）" autocomplete="off" spellcheck="false" aria-label="搜索当前文件夹">'
    + '<button class="icon-btn" id="fileSearchClear" type="button" title="清除搜索" aria-label="清除搜索" hidden><span class="material-icons-round">close</span></button>';
  const right = toolbar.querySelector('.toolbar-right');
  toolbar.insertBefore(wrap, right || null);
  const input = document.getElementById('fileSearchInput');
  const clearBtn = document.getElementById('fileSearchClear');
  input.addEventListener('input', applyFileFilter);
  input.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      input.value = '';
      applyFileFilter();
      input.blur();
    }
  });
  clearBtn.addEventListener('click', function() {
    input.value = '';
    applyFileFilter();
    input.focus();
  });
  const main = document.querySelector('main.main');
  if (main) {
    const empty = document.createElement('div');
    empty.className = 'search-empty';
    empty.id = 'searchEmpty';
    empty.hidden = true;
    main.appendChild(empty);
  }
}

// ── Global drag & drop upload overlay ──
function initGlobalDropUpload() {
  if (!document.getElementById('uploadModal')) return; // management page only
  const overlay = document.createElement('div');
  overlay.className = 'drop-overlay';
  overlay.id = 'dropOverlay';
  overlay.innerHTML = '<div class="drop-overlay-card"><span class="material-icons-round">cloud_upload</span><strong>松开即可上传</strong><span>文件将上传到当前文件夹，并加入传输中心</span></div>';
  document.body.appendChild(overlay);
  let depth = 0;
  function hasFiles(e) {
    const types = e.dataTransfer && e.dataTransfer.types;
    if (!types) return false;
    for (let i = 0; i < types.length; i++) if (types[i] === 'Files') return true;
    return false;
  }
  function hide() { depth = 0; overlay.classList.remove('open'); }
  document.addEventListener('dragenter', function(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    overlay.classList.add('open');
  });
  document.addEventListener('dragover', function(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  document.addEventListener('dragleave', function(e) {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) overlay.classList.remove('open');
  });
  document.addEventListener('drop', function(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    hide();
    const files = e.dataTransfer.files;
    if (files && files.length) uploadFiles(files);
  });
  window.addEventListener('dragend', hide);
  window.addEventListener('blur', hide);
}

function openStorageNodes() {
  document.getElementById('storageNodesModal')?.classList.add('open');
  backToNodeList();
  loadStorageNodes();
}
function closeStorageNodes() {
  document.getElementById('storageNodesModal')?.classList.remove('open');
  // Reset R2 file viewer state
  backToNodeList();
}
async function loadStorageNodes() {
  const list = document.getElementById('storageNodeList');
  if (!list) return;
  list.innerHTML = '<div class="node-row"><div class="node-row-main"><div class="node-row-sub">加载中...</div></div></div>';
  try {
    const res = await fetch('/api/storage-nodes');
    // 尝试解析 JSON，如果响应不是 JSON（如 Worker 崩溃返回的 HTML），则优雅降级
    let data;
    try {
      data = await res.json();
    } catch {
      // 响应不是有效 JSON，可能服务器出错
      if (list) list.innerHTML = '<div class="node-row"><div class="node-row-main"><div class="node-row-sub">服务器响应异常，请刷新页面重试</div></div></div>';
      return;
    }
    if (!res.ok) {
      throw new Error(data?.error || 'HTTP ' + res.status);
    }
    const externalNodes = Array.isArray(data?.nodes) ? data.nodes : [];
    // Always include main account as the first node
    const allNodes = [
      { id: 'main', name: '主控账号', url: '本地 R2 存储桶', enabled: true },
      ...externalNodes
    ];
    renderStorageNodes(allNodes);
  } catch (err) {
    console.warn('loadStorageNodes failed:', err?.message || err);
    if (list) list.innerHTML = '<div class="node-row"><div class="node-row-main"><div class="node-row-sub">加载失败：' + escapeHtml((err?.message || '网络错误').slice(0, 40)) + '</div></div></div>';
  }
}
function renderStorageNodes(nodes) {
  const list = document.getElementById('storageNodeList');
  if (!list) return;
  if (!nodes.length) {
    list.innerHTML = '<div class="node-row"><div class="node-row-main"><div class="node-row-sub">暂无存储节点，大于 512KB 的文件将分布到外部节点</div></div></div>';
    return;
  }
  list.innerHTML = '';
  nodes.forEach(node => {
    const isMain = node.id === 'main';
    const row = document.createElement('div');
    row.className = 'node-row';
    const main = document.createElement('div');
    main.className = 'node-row-main';
    const title = document.createElement('div');
    title.className = 'node-row-title';
    title.textContent = node.name || node.id || '';
    const sub = document.createElement('div');
    sub.className = 'node-row-sub';
    sub.textContent = isMain ? '本地 R2 存储桶' : ((node.url || '') + ' \u00B7 ' + (node.enabled !== false ? '启用' : '停用'));
    main.append(title, sub);

    const viewBtn = document.createElement('button');
    viewBtn.className = 'icon-btn';
    viewBtn.title = '查看R2文件';
    viewBtn.innerHTML = '<span class="material-icons-round">folder_open</span>';
    viewBtn.addEventListener('click', function() {
      viewNodeR2Files(node.id, node.name || node.id);
    });

    row.append(main, viewBtn);

    // Only add test/delete for external nodes
    if (!isMain) {
      const testBtn = document.createElement('button');
      testBtn.className = 'icon-btn';
      testBtn.title = '测试';
      testBtn.innerHTML = '<span class="material-icons-round">network_check</span>';
      testBtn.addEventListener('click', function() {
        testStorageNode(node.id);
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'icon-btn';
      delBtn.title = '删除';
      delBtn.innerHTML = '<span class="material-icons-round">delete_outline</span>';
      delBtn.addEventListener('click', function() {
        deleteStorageNode(node.id);
      });

      row.append(testBtn, delBtn);
    }

    list.appendChild(row);
  });
}
function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
async function saveStorageNode() {
  const name = document.getElementById('nodeNameInput')?.value?.trim();
  const url = document.getElementById('nodeUrlInput')?.value?.trim();
  const token = document.getElementById('nodeTokenInput')?.value?.trim();
  if (!name || !url || !token) { showSnackbar('请填写节点名称、地址和密钥'); return; }
  const res = await fetch('/api/storage-nodes', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ name, url, token })
  });
  if (!res.ok) { showSnackbar('保存节点失败'); return; }
  document.getElementById('nodeNameInput').value = '';
  document.getElementById('nodeUrlInput').value = '';
  document.getElementById('nodeTokenInput').value = '';
  showSnackbar('节点已保存');
  loadStorageNodes();
}
async function deleteStorageNode(id) {
  if (!confirm('确定删除这个存储节点？')) return;
  const res = await fetch('/api/storage-nodes?id=' + encodeURIComponent(id), { method: 'DELETE', headers: CSRF_HEADER });
  showSnackbar(res.ok ? '节点已删除' : '删除节点失败');
  loadStorageNodes();
}
async function testStorageNode(id) {
  const res = await fetch('/api/storage-nodes/test?id=' + encodeURIComponent(id), { method: 'POST', headers: CSRF_HEADER });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    showSnackbar('节点正常，容量 ' + formatSize(data.used || 0) + ' / ' + formatSize(data.total || STORAGE_TOTAL));
  } else if (data.ping && data.storage === false) {
    showSnackbar('节点可连接，但容量接口不可用，请更新节点 Worker');
  } else {
    showSnackbar('节点连接失败');
  }
}

// ── R2 File Viewer ──
let r2fileViewNodeId = '';
let r2fileViewNodeName = '';
let r2fileCursor = null;
let r2fileTruncated = false;
let r2fileAllObjects = [];

function viewNodeR2Files(nodeId, nodeName) {
  r2fileViewNodeId = nodeId;
  r2fileViewNodeName = nodeName;
  r2fileCursor = null;
  r2fileTruncated = false;
  r2fileAllObjects = [];

  // Show R2 file view, hide node list and form
  const nodeList = document.getElementById('storageNodeList');
  const nodeForm = document.querySelector('.node-form-grid');
  const r2fileView = document.getElementById('r2fileView');
  const r2fileTitle = document.getElementById('r2fileTitle');

  if (nodeList) nodeList.style.display = 'none';
  if (nodeForm) nodeForm.style.display = 'none';
  if (r2fileView) r2fileView.classList.add('open');
  if (r2fileTitle) r2fileTitle.textContent = 'R2 文件 — ' + escapeHtml(nodeName);

  document.getElementById('r2fileList').innerHTML = '<div style="padding:16px;color:var(--on-surface-variant);text-align:center">加载中...</div>';
  document.getElementById('r2fileStats').textContent = '';
  document.getElementById('r2fileLoadMore').style.display = 'none';

  loadNodeR2Files();
}

function backToNodeList() {
  const nodeList = document.getElementById('storageNodeList');
  const nodeForm = document.querySelector('.node-form-grid');
  const r2fileView = document.getElementById('r2fileView');

  if (nodeList) nodeList.style.display = '';
  if (nodeForm) nodeForm.style.display = '';
  if (r2fileView) r2fileView.classList.remove('open');

  r2fileViewNodeId = '';
  r2fileViewNodeName = '';
  r2fileCursor = null;
  r2fileAllObjects = [];
}

async function loadNodeR2Files() {
  const list = document.getElementById('r2fileList');
  const stats = document.getElementById('r2fileStats');
  const loadMore = document.getElementById('r2fileLoadMore');
  const loadBtn = document.getElementById('r2fileLoadBtn');
  if (!list) return;

  if (!r2fileCursor) {
    list.innerHTML = '<div style="padding:16px;color:var(--on-surface-variant);text-align:center"><span class="material-icons-round" style="animation:spin 1s linear infinite;display:block;margin:0 auto 8px">sync</span>正在获取文件列表...</div>';
  } else {
    if (loadBtn) { loadBtn.disabled = true; loadBtn.textContent = '加载中...'; }
  }

  try {
    const params = new URLSearchParams();
    params.set('id', r2fileViewNodeId);
    params.set('limit', '100');
    if (r2fileCursor) params.set('cursor', r2fileCursor);
    const res = await fetch('/api/storage-nodes/r2-files?' + params.toString());
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);

    const objects = Array.isArray(data.objects) ? data.objects : [];
    r2fileTruncated = !!data.truncated;
    r2fileCursor = data.cursor || null;

    if (!r2fileAllObjects.length) {
      r2fileAllObjects = objects;
    } else {
      r2fileAllObjects = r2fileAllObjects.concat(objects);
    }

    const totalSize = r2fileAllObjects.reduce((sum, o) => sum + (o.size || 0), 0);
    if (stats) {
      stats.textContent = '共 ' + r2fileAllObjects.length + ' 个对象，总大小 ' + formatSize(totalSize) +
        (r2fileTruncated ? '（还有更多...）' : '');
    }

    renderNodeR2Files(r2fileAllObjects);

    if (loadMore) {
      loadMore.style.display = r2fileTruncated ? '' : 'none';
    }
  } catch (err) {
    if (list) list.innerHTML = '<div style="padding:16px;color:var(--error);text-align:center">加载失败：' + escapeHtml(err.message || '未知错误') + '</div>';
  } finally {
    if (loadBtn) { loadBtn.disabled = false; loadBtn.textContent = '加载更多...'; }
  }
}

function renderNodeR2Files(objects) {
  const list = document.getElementById('r2fileList');
  if (!list) return;

  if (!objects.length) {
    list.innerHTML = '<div style="padding:24px;color:var(--on-surface-variant);text-align:center">此节点暂无 R2 对象</div>';
    return;
  }

  list.innerHTML = objects.map(function(o) {
    return '<div class="r2file-row">' +
      '<span class="r2file-key" title="' + escapeHtml(o.key) + '">' + escapeHtml(o.key) + '</span>' +
      '<span class="r2file-size">' + formatSize(o.size) + '</span>' +
      '</div>';
  }).join('');
}

function createFolder() {
  const name = document.getElementById('folderNameInput')?.value?.trim();
  if (!name) return;
  const path = currentPath ? currentPath + '/' + name : name;
  fetch('/api/mkdir', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({path}) })
    .then(r => r.ok ? (showSnackbar('文件夹已创建'), location.reload()) : showSnackbar('创建失败'));
}

// ── Sort ──
function sortTable(by) {
  if (sortBy === by) sortDir *= -1; else { sortBy = by; sortDir = 1; }
  const tbody = document.querySelector('.file-list tbody');
  if (!tbody) return;
  const rows = [...tbody.querySelectorAll('tr')];
  rows.sort((a, b) => {
    const aVal = a.dataset[by] || ''; const bVal = b.dataset[by] || '';
    if (by === 'size') return (parseInt(aVal) - parseInt(bVal)) * sortDir;
    return aVal.localeCompare(bVal, 'zh-CN') * sortDir;
  });
  rows.forEach(r => tbody.append(r));
}

// ── UI Settings / Custom Background ──
function applyUiTheme(theme) {
  const value = theme === 'hollow' ? 'hollow' : 'default';
  document.body.classList.toggle('theme-hollow', value === 'hollow');
  localStorage.setItem('uiTheme', value);
  const select = document.getElementById('uiThemeSelect');
  if (select) select.value = value;
}
function openSettings() {
  document.getElementById('settingsModal')?.classList.add('open');
  switchSettingsTab('appearance');
  refreshBgPreview();
}
function switchSettingsTab(name) {
  const appearance = document.getElementById('settingsTab-appearance');
  const apikeys = document.getElementById('settingsTab-apikeys');
  if (!appearance || !apikeys) return;
  appearance.style.display = name === 'apikeys' ? 'none' : '';
  apikeys.style.display = name === 'apikeys' ? '' : 'none';
  document.querySelectorAll('#settingsModal .settings-tab').forEach(btn => {
    const on = btn.dataset.tab === name;
    btn.style.background = on ? 'var(--primary)' : '';
    btn.style.color = on ? 'var(--on-primary,#fff)' : '';
    btn.style.borderColor = on ? 'var(--primary)' : '';
  });
  if (name === 'apikeys') loadAgentKeys();
}
function closeSettings() { document.getElementById('settingsModal')?.classList.remove('open'); }

// ── API 密钥（Agent 接入）──
let agentKeysCache = [];
let agentKeyPlainCache = {};
let agentKeyExpandedId = '';
async function loadAgentKeys() {
  const list = document.getElementById('agentKeyList');
  if (!list) return;
  try {
    const res = await fetch('/api/agent-keys');
    const data = await res.json();
    agentKeysCache = Array.isArray(data.keys) ? data.keys : [];
    if (!agentKeyExpandedId) await autoExpandFirstKey();
    renderAgentKeys();
  } catch (err) {
    list.innerHTML = '<div class="share-record-empty">密钥列表加载失败</div>';
  }
}
async function autoExpandFirstKey() {
  const active = agentKeysCache.find(k => !k.revoked && k.revealable);
  if (!active) return;
  const key = await fetchPlainKey(active.id);
  if (key) agentKeyExpandedId = active.id;
}
async function fetchPlainKey(id) {
  if (agentKeyPlainCache[id]) return agentKeyPlainCache[id];
  try {
    const res = await fetch('/api/agent-keys/reveal', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ id: id }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.key) return '';
    agentKeyPlainCache[id] = data.key;
    return data.key;
  } catch (_) { return ''; }
}
async function toggleAgentKeyReveal(id) {
  if (agentKeyExpandedId === id) { agentKeyExpandedId = ''; renderAgentKeys(); return; }
  const key = await fetchPlainKey(id);
  if (!key) { showSnackbar('该密钥无法回显，请点「重新生成」'); return; }
  agentKeyExpandedId = id;
  renderAgentKeys();
}
function keyScopeLabel(k) {
  const scope = k.scope ? '/' + k.scope : '整个云盘';
  const perms = Array.isArray(k.permissions) && k.permissions.length ? k.permissions : ['read', 'write'];
  return scope + ' · ' + (perms.includes('write') ? '读写' : '只读');
}
function buildKeyPrompt(k, key) {
  const lines = [];
  lines.push('安装 R2 云盘 Skill，用我提供的 API Key 连接我的云盘。技能地址：' + location.origin + '/skill.zip');
  lines.push('API Key：' + key);
  lines.push('密钥名称：' + (k.name || 'Agent Key'));
  lines.push('授权范围：' + (k.scope ? '/' + k.scope : '整个云盘'));
  lines.push('操作权限：' + ((Array.isArray(k.permissions) ? k.permissions : ['read', 'write']).includes('write') ? '读写（可浏览、下载、上传、新建、重命名、删除）' : '只读（仅可浏览与下载，不要上传、修改或删除）'));
  lines.push('开始前请先调用 GET /api/v1/key-info 确认范围与权限；超出范围会返回 403 out_of_scope，遇到 403 请停止并告知我。');
  return lines.join('\\n');
}
async function copyKeyPrompt(id) {
  const k = agentKeysCache.find(x => x.id === id);
  const key = agentKeyPlainCache[id];
  if (!k || !key) return;
  const text = buildKeyPrompt(k, key);
  try { await navigator.clipboard.writeText(text); showSnackbar('接入话术已复制'); }
  catch (_) { window.prompt('请手动复制接入话术', text); }
}
async function copyExpandedKey() {
  const value = document.getElementById('agentKeyPlainValue')?.textContent || '';
  if (!value) return;
  try { await navigator.clipboard.writeText(value); showSnackbar('密钥已复制'); }
  catch (_) { window.prompt('请手动复制密钥', value); }
}
async function rotateAgentKeyNow(id) {
  if (!window.confirm('重新生成后旧密钥立即失效，需把新密钥重新交给 AI 助手。继续？')) return;
  try {
    const res = await fetch('/api/agent-keys/rotate', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ id: id }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.key) throw new Error(data.error || ('HTTP ' + res.status));
    agentKeyPlainCache[id] = data.key;
    agentKeyExpandedId = id;
    showSnackbar('已生成新密钥，展开即可看到专属话术');
    await loadAgentKeys();
  } catch (err) { showSnackbar('重新生成失败：' + (err.message || '网络错误')); }
}
function renderAgentKeys() {
  const list = document.getElementById('agentKeyList');
  if (!list) return;
  if (!agentKeysCache.length) {
    list.innerHTML = '<div class="share-record-empty">还没有 API 密钥，创建一枚给 AI 助手使用</div>';
    return;
  }
  const fmt = v => v ? new Date(v).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const row = (k) => {
    const id = escapeHtml(k.id);
    const normal = 'height:28px;padding:0 10px;font-size:12px';
    const dangerStyle = 'height:28px;padding:0 10px;font-size:12px;color:var(--error,#B3261E);border-color:var(--error,#B3261E)';
    const actions = [];
    if (!k.revoked) {
      if (k.revealable) {
        const opened = agentKeyExpandedId === k.id;
        actions.push('<button class="btn-text" style="height:28px;padding:0 8px;font-size:12px" onclick="toggleAgentKeyReveal(\\'' + id + '\\')">' + (opened ? '收起' : '查看密钥') + '</button>');
      } else {
        actions.push('<button class="btn-outlined" style="' + normal + '" onclick="rotateAgentKeyNow(\\'' + id + '\\')">重新生成</button>');
      }
      actions.push('<button class="btn-outlined" style="' + normal + '" onclick="revokeAgentKey(\\'' + id + '\\')">吊销</button>');
    }
    actions.push('<button class="btn-outlined" style="' + dangerStyle + '" onclick="removeAgentKey(\\'' + id + '\\')">删除</button>');
    const meta = (k.revoked ? '已吊销' : '有效') + ' · 创建 ' + fmt(k.createdAt) + ' · ' + (k.lastUsedAt ? '最后使用 ' + fmt(k.lastUsedAt) : '从未使用');
    let extra = '';
    if (!k.revoked && !k.revealable) {
      extra = '<div style="font-size:11px;color:var(--warning,#F29900);margin-top:4px">旧版密钥只存哈希、无法回显，点「重新生成」换一枚可随时查看的</div>';
    }
    if (!k.revoked && agentKeyExpandedId === k.id && agentKeyPlainCache[k.id]) {
      const prompt = buildKeyPrompt(k, agentKeyPlainCache[k.id]);
      extra += '<div style="margin-top:8px;padding:10px;background:var(--primary-light,#E8F0FE);border-radius:8px">'
        + '<div style="font-size:11px;opacity:.65;margin-bottom:3px">API Key</div>'
        + '<div id="agentKeyPlainValue" style="font-family:monospace;font-size:11px;word-break:break-all;color:var(--on-surface)">' + escapeHtml(agentKeyPlainCache[k.id]) + '</div>'
        + '<div style="font-size:11px;opacity:.65;margin:10px 0 3px">专属接入话术（含范围与权限，可直接发给 AI 助手）</div>'
        + '<div style="font-size:11px;line-height:1.6;white-space:pre-wrap;word-break:break-all;max-height:140px;overflow:auto;padding:6px 8px;background:var(--surface,#fff);border-radius:6px;color:var(--on-surface)">' + escapeHtml(prompt) + '</div>'
        + '<div style="display:flex;align-items:center;gap:6px;margin-top:8px;flex-wrap:wrap">'
        + '<button class="btn-outlined" style="height:26px;padding:0 10px;font-size:12px" onclick="copyKeyPrompt(\\'' + id + '\\')">复制话术</button>'
        + '<button class="btn-outlined" style="height:26px;padding:0 10px;font-size:12px" onclick="copyExpandedKey()">只复制密钥</button>'
        + '</div></div>';
    }
    return '<div style="padding:10px 12px;margin-bottom:8px;border:1px solid var(--outline);border-radius:10px;'
      + (k.revoked ? 'opacity:.62;background:var(--background)' : 'background:var(--surface)') + '">'
      + '<div style="display:flex;align-items:flex-start;gap:10px">'
      + '<span class="material-icons-round" style="font-size:20px;flex-shrink:0;color:' + (k.revoked ? 'var(--on-surface-variant)' : 'var(--primary)') + ';margin-top:1px">vpn_key</span>'
      + '<div style="flex:1;min-width:0">'
      + '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">'
      + '<span style="font-weight:500;font-size:14px">' + escapeHtml(k.name) + '</span>'
      + '<code style="font-size:11px;opacity:.65">' + escapeHtml(k.prefix) + '…</code></div>'
      + '<div style="margin-top:4px"><span style="font-size:10px;padding:1px 6px;border-radius:999px;background:var(--primary-light,#E8F0FE);color:var(--primary)">' + escapeHtml(keyScopeLabel(k)) + '</span></div>'
      + '<div style="font-size:11px;opacity:.68;margin-top:3px;display:flex;align-items:center;gap:5px">'
      + '<span style="display:inline-block;width:6px;height:6px;border-radius:50%;flex-shrink:0;background:' + (k.revoked ? 'var(--error,#B3261E)' : '#1E8E3E') + '"></span>'
      + escapeHtml(meta) + '</div>'
      + extra + '</div></div>'
      + '<div style="display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap;margin-top:8px">' + actions.join('') + '</div></div>';
  };
  const active = agentKeysCache.filter(k => !k.revoked);
  const revoked = agentKeysCache.filter(k => k.revoked);
  let html = active.map(row).join('');
  if (!active.length) html = '<div class="share-record-empty" style="padding:6px 0 10px">暂无有效密钥</div>';
  if (revoked.length) {
    html += '<div style="display:flex;align-items:center;justify-content:space-between;margin:12px 0 8px">'
      + '<span style="font-size:12px;opacity:.6">已吊销（' + revoked.length + '）</span>'
      + '<button class="btn-text" style="font-size:12px;height:26px" onclick="purgeRevokedKeys()">一键清理</button></div>'
      + revoked.map(row).join('');
  }
  list.innerHTML = html;
}
async function createAgentKey() {
  const input = document.getElementById('agentKeyName');
  const name = input ? input.value.trim() : '';
  const permEl = document.getElementById('agentKeyPerm');
  const scopeEl = document.getElementById('agentKeyScope');
  const permissions = permEl && permEl.value === 'read' ? ['read'] : ['read', 'write'];
  const scope = scopeEl ? scopeEl.value.trim() : '';
  if (scope && scope.includes('..')) { showSnackbar('文件夹路径不合法'); return; }
  try {
    const res = await fetch('/api/agent-keys', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ name: name, scope: scope, permissions: permissions }) });
    const data = await res.json();
    if (!res.ok || !data.key) { showSnackbar('创建失败：' + (data.error || '未知错误')); return; }
    if (input) input.value = '';
    if (data.record && data.record.id) {
      agentKeyPlainCache[data.record.id] = data.key;
      agentKeyExpandedId = data.record.id;
    }
    showSnackbar('密钥已创建，展开即可复制专属话术');
    await loadAgentKeys();
  } catch (err) { showSnackbar('创建失败：' + (err.message || '网络错误')); }
}
async function revokeAgentKey(id) {
  if (!window.confirm('确定吊销该密钥？使用它的 AI Agent 将立即失去访问权限。')) return;
  try {
    await fetch('/api/agent-keys?id=' + encodeURIComponent(id), { method: 'DELETE', headers: CSRF_HEADER });
    showSnackbar('密钥已吊销');
    await loadAgentKeys();
  } catch (err) { showSnackbar('吊销失败：' + (err.message || '网络错误')); }
}
async function removeAgentKey(id) {
  if (!window.confirm('删除后不可恢复，使用该密钥的 AI Agent 将立即断开。确定删除？')) return;
  try {
    const res = await fetch('/api/agent-keys?id=' + encodeURIComponent(id) + '&hard=1', { method: 'DELETE', headers: CSRF_HEADER });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    showSnackbar('密钥已删除');
    await loadAgentKeys();
  } catch (err) { showSnackbar('删除失败：' + (err.message || '网络错误')); }
}
async function purgeRevokedKeys() {
  if (!window.confirm('清理全部已吊销密钥？此操作不可恢复。')) return;
  try {
    const res = await fetch('/api/agent-keys?revoked=1&hard=1', { method: 'DELETE', headers: CSRF_HEADER });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    showSnackbar('已清理 ' + (data.removed || 0) + ' 条');
    await loadAgentKeys();
  } catch (err) { showSnackbar('清理失败：' + (err.message || '网络错误')); }
}
async function saveUiTheme(theme) {
  applyUiTheme(theme);
  try {
    await fetch('/api/ui-settings', { method: 'PUT', headers: jsonHeaders(), body: JSON.stringify({ theme: theme === 'hollow' ? 'hollow' : 'default' }) });
    showSnackbar('界面风格已切换');
  } catch (_) { showSnackbar('界面风格已本地切换，服务器保存失败'); }
}
function applyDriveBackgroundUrl(url) {
  if (window.__driveBgObjectUrl && window.__driveBgObjectUrl !== url) { URL.revokeObjectURL(window.__driveBgObjectUrl); window.__driveBgObjectUrl = ''; }
  if (!url) {
    document.body.classList.remove('has-custom-bg');
    document.documentElement.style.removeProperty('--drive-bg-image');
    return;
  }
  document.documentElement.style.setProperty('--drive-bg-image', 'url(' + JSON.stringify(url).slice(1, -1) + ')');
  document.body.classList.add('has-custom-bg');
}
async function clearCachedDriveBackground() {
  localStorage.removeItem('driveBgCacheUrl');
  if ('caches' in window) await caches.delete('r2drive-ui-bg').catch(() => {});
}
async function applyCachedDriveBackground(url) {
  if (!url) { await clearCachedDriveBackground(); applyDriveBackgroundUrl(''); return; }
  const cacheName = 'r2drive-ui-bg';
  const cachedUrl = localStorage.getItem('driveBgCacheUrl');
  try {
    if ('caches' in window) {
      const cache = await caches.open(cacheName);
      let res = cachedUrl === url ? await cache.match(url) : null;
      if (!res) {
        await cache.delete(cachedUrl || url).catch(() => {});
        res = await fetch(url, { cache: 'force-cache' });
        if (!res.ok) throw new Error('background fetch failed');
        await cache.put(url, res.clone());
        localStorage.setItem('driveBgCacheUrl', url);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      applyDriveBackgroundUrl(objectUrl);
      window.__driveBgObjectUrl = objectUrl;
      return;
    }
  } catch (_) {}
  localStorage.setItem('driveBgCacheUrl', url);
  applyDriveBackgroundUrl(url);
}
function refreshBgPreview() {
  const preview = document.getElementById('bgPreview');
  if (!preview) return;
  let src = getComputedStyle(document.documentElement).getPropertyValue('--drive-bg-image').trim();
  if (src.toLowerCase().startsWith('url(') && src.endsWith(')')) src = src.slice(4, -1).trim().replace(/^['"]|['"]$/g, '');
  else src = '';
  if (src && document.body.classList.contains('has-custom-bg')) {
    preview.classList.remove('empty'); preview.style.backgroundImage = 'url(' + JSON.stringify(src).slice(1, -1) + ')'; preview.textContent = '';
  } else {
    preview.classList.add('empty'); preview.style.backgroundImage = ''; preview.textContent = '尚未设置自定义壁纸';
  }
}
async function loadUiSettings() {
  applyUiTheme(localStorage.getItem('uiTheme') || 'default');
  try {
    const res = await fetch('/api/ui-settings');
    if (!res.ok) return;
    const data = await res.json();
    if (data.theme) applyUiTheme(data.theme);
    if (data.driveBackgroundUrl) await applyCachedDriveBackground(data.driveBackgroundUrl + (data.driveBackgroundUrl.includes('?') ? '&' : '?') + 'v=' + encodeURIComponent(data.updatedAt || '1'));
    else await applyCachedDriveBackground('');
  } catch (_) {}
}
async function handleBgFileInput(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!String(file.type || '').startsWith('image/')) { showSnackbar('请选择图片文件'); return; }
  if (file.size > 8 * 1024 * 1024) { showSnackbar('图片不能超过 8MB'); return; }
  showSnackbar('正在上传壁纸...');
  try {
    const res = await fetch('/api/ui-background', { method: 'PUT', headers: Object.assign({ 'Content-Type': file.type || 'image/jpeg' }, CSRF_HEADER), body: file });
    if (!res.ok) throw new Error(await fetchErrorMessage(res, '上传失败'));
    const data = await res.json().catch(() => ({}));
    await clearCachedDriveBackground();
    const url = data.url || '/api/ui-background';
    await applyCachedDriveBackground(url + (url.includes('?') ? '&' : '?') + 'v=' + encodeURIComponent(data.updatedAt || Date.now()));
    refreshBgPreview();
    showSnackbar('壁纸已更新');
  } catch (err) { showSnackbar('设置壁纸失败：' + (err.message || '未知错误')); }
}
async function clearDriveBackground() {
  if (!confirm('确定清除自定义壁纸？')) return;
  try {
    const res = await fetch('/api/ui-background', { method: 'DELETE', headers: CSRF_HEADER });
    if (!res.ok) throw new Error(await fetchErrorMessage(res, '清除失败'));
    await clearCachedDriveBackground(); applyDriveBackgroundUrl(''); refreshBgPreview(); showSnackbar('已恢复默认壁纸');
  } catch (err) { showSnackbar('清除壁纸失败：' + (err.message || '未知错误')); }
}

// ── Logout ──
function logout() { fetch('/api/logout', { method: 'POST', headers: CSRF_HEADER }).then(() => location.href = '/login'); }

// ── Version Check ──
const CURRENT_VERSION = '1.3.5';
const CURRENT_VERSION_CODE = 135;
const VERSION_CHECK_INTERVAL = 30 * 60 * 1000; // 30 minutes between auto checks

async function checkVersionUpdate(force = false) {
  const badge = document.getElementById('versionBadge');
  const tooltipBody = document.getElementById('versionTooltipBody');
  if (!badge || !tooltipBody) return;

  // Skip check if we already checked recently (unless forced)
  const lastCheck = sessionStorage.getItem('r2versionLastCheck');
  if (!force && lastCheck && Date.now() - parseInt(lastCheck) < VERSION_CHECK_INTERVAL) {
    const cached = sessionStorage.getItem('r2versionCached');
    if (cached) {
      try { applyVersionResult(JSON.parse(cached), parseInt(lastCheck)); } catch {/* ignore */}
      return;
    }
  }

  if (tooltipBody) tooltipBody.textContent = '正在检查更新...';

  // 走服务端代理（/api/version-check），避免浏览器直连 GitHub 在部分网络下挂起
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch('/api/version-check', { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const payload = await res.json();
    if (!payload.ok || !payload.data) throw new Error(payload.error || 'bad payload');
    const now = Date.now();
    sessionStorage.setItem('r2versionLastCheck', String(now));
    sessionStorage.setItem('r2versionCached', JSON.stringify(payload.data));
    applyVersionResult(payload.data, now);
  } catch (err) {
    console.warn('[versionCheck] failed:', err.message || err);
    if (tooltipBody) tooltipBody.textContent = '无法获取最新版本信息（网络原因或上游不可用）。点击版本号可重试。';
  }
}

function applyVersionResult(data, checkedAt) {
  const badge = document.getElementById('versionBadge');
  const tooltipBody = document.getElementById('versionTooltipBody');
  const tooltipLink = document.getElementById('versionTooltipLink');

  const latestVersion = data.version || '?';
  const latestCode = Number(data.versionCode || 0);
  const releaseDate = data.releaseDate || '';
  const releaseNotes = data.releaseNotes || '暂无更新说明';
  const downloadUrl = data.downloadUrl || 'https://github.com/koljs/R2-Cloud-Drive';

  const agoMin = checkedAt ? Math.max(0, Math.floor((Date.now() - checkedAt) / 60000)) : 0;
  const agoStr = agoMin < 1 ? '刚刚' : (agoMin + ' 分钟前');

  if (latestCode > CURRENT_VERSION_CODE) {
    if (badge) badge.classList.add('show');
    if (tooltipBody) {
      tooltipBody.innerHTML =
        '<span style="color:var(--error);font-weight:600">发现新版本 v' + escapeHtml(latestVersion) + '</span><br>' +
        '当前版本：v' + escapeHtml(CURRENT_VERSION) + '<br>' +
        '发布日期：' + escapeHtml(releaseDate || '未知') + '<br>' +
        '<span style="display:block;margin-top:6px;padding-top:6px;border-top:1px solid var(--outline)">' + escapeHtml(releaseNotes) + '</span>' +
        '<span style="display:block;margin-top:8px;font-size:11px;color:var(--on-surface-variant)">上次检查：' + agoStr + ' · 点击版本号重新检查</span>';
    }
    if (tooltipLink) {
      tooltipLink.href = downloadUrl;
      tooltipLink.textContent = '前往下载最新版本 →';
    }
  } else {
    if (badge) badge.classList.remove('show');
    if (tooltipBody) {
      tooltipBody.innerHTML =
        '<span style="color:var(--success);font-weight:600">已是最新版本</span><br>' +
        '当前版本：v' + escapeHtml(CURRENT_VERSION) + '<br>' +
        '远程版本：v' + escapeHtml(latestVersion) +
        '<span style="display:block;margin-top:6px;font-size:11px;color:var(--on-surface-variant)">上次检查：' + agoStr + ' · 点击版本号重新检查</span>';
    }
    if (tooltipLink) {
      tooltipLink.textContent = '前往 GitHub 查看 →';
    }
  }
}

// ── Init ──
function isTypingTarget(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

document.addEventListener('keydown', function(e) {
  if (!document.querySelector('.app-bar')) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || '').toLowerCase() === 'a') {
    if (isTypingTarget(e.target)) return;
    const preview = document.getElementById('previewOverlay');
    if (preview && preview.classList.contains('open')) return;
    if (!document.querySelector('.file-card[data-name], .file-list tr[data-name]')) return;
    e.preventDefault();
    toggleSelectAll();
    return;
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)) {
    const input = document.getElementById('fileSearchInput');
    if (input) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  }
});

document.addEventListener('DOMContentLoaded', () => {
  setView(viewMode);
  currentPath = new URLSearchParams(location.search).get('path') || '';
  initDarkMode();
  checkClipboardFromStore();
  updateStorageInfo();
  updateActionBar();
  loadUiSettings();
  checkVersionUpdate();
  if (document.querySelector('.app-bar')) {
    loadTransferHistory();
    ensureTransferUI();
    ensureToolbarSearch();
    initGlobalDropUpload();
    initDownloadWorkerMessages();
    registerDownloadServiceWorker();
  }
  // Click version info to force re-check
  document.getElementById('versionInfo')?.addEventListener('click', (e) => {
    e.stopPropagation();
    checkVersionUpdate(true);
  });
});
</script>
</body>
</html>`;
}

function renderLoginPage(error = '', siteTitle = 'R2 云盘', cloudIconUrl = '', loginBackgroundUrl = '') {
  const bgUrl = String(loginBackgroundUrl || '').trim();
  const loginBg = bgUrl
    ? `<img class="login-bg-image" src="${escapeAttr(bgUrl)}" alt="" aria-hidden="true">`
    : '';
  return renderHTML(`
<div class="login-wrap">
  ${loginBg}
  <button class="icon-btn login-theme-toggle" id="darkModeToggle" title="夜间模式" onclick="toggleDarkMode(event)">
    <span class="material-icons-round">dark_mode</span>
  </button>
  <div class="login-card">
    <div class="login-logo">
      ${renderLogoIcon(cloudIconUrl)}
      <h1 class="login-title">${siteTitle}</h1>
      <p class="login-sub">安全访问您的云端文件</p>
    </div>
    <form method="POST" action="/api/login" style="display:contents" onsubmit="this.querySelector('.login-btn').textContent='登录中...'">
      <input type="hidden" name="redirect" value="1">
      <label class="field-label" for="pwd">访问密码</label>
      <input class="text-field" id="pwd" name="password" type="password" placeholder="请输入密码" autofocus autocomplete="current-password">
      <p class="login-error" id="loginError">${error}</p>
      <button class="login-btn" type="submit">登录</button>
    </form>
    <div style="margin-top:24px;font-size:13px;color:var(--on-surface-variant)">
      <a href="/shared" style="color:var(--primary);text-decoration:none;display:flex;align-items:center;justify-content:center;gap:4px">
        <span class="material-icons-round" style="font-size:16px">folder_shared</span> 访问共享文件夹
      </a>
    </div>
  </div>
</div>
`, siteTitle + ' - 登录');
}

// ── Shared Folder Page (public, download only) ──
function renderSharedPage(folders, files, currentPath, siteTitle, cloudIconUrl = '') {
  const pathParts = currentPath ? currentPath.split('/').filter(Boolean) : [];
  const sharedBase = '/shared';
  const sharedPrefix = SHARED_PREFIX;

  const breadcrumb = `<nav class="breadcrumb">
    <div class="breadcrumb-item">
      <a class="breadcrumb-link" href="${sharedBase}">
        <span class="material-icons-round" style="font-size:18px;vertical-align:middle">folder_shared</span> 共享文件夹
      </a>
    </div>
    ${pathParts.map((part, i) => {
      const href = sharedBase + '/?path=' + encodeURIComponent(pathParts.slice(0, i + 1).join('/'));
      const isLast = i === pathParts.length - 1;
      return `<div class="breadcrumb-item">
        <span class="material-icons-round breadcrumb-sep">chevron_right</span>
        ${isLast ? `<span class="breadcrumb-current">${escapeHtml(part)}</span>` : `<a class="breadcrumb-link" href="${escapeAttr(href)}">${escapeHtml(part)}</a>`}
      </div>`;
    }).join('')}
  </nav>`;

  const isEmpty = folders.length === 0 && files.length === 0;

  return renderHTML(`
<header class="app-bar">
  <a class="app-bar-logo" href="${sharedBase}">
    ${renderLogoIcon(cloudIconUrl)}
    <span class="app-bar-title">${siteTitle} - 共享</span>
  </a>
  <div class="app-bar-spacer"></div>
  <div class="app-bar-actions">
    <button class="icon-btn" id="darkModeToggle" title="夜间模式" onclick="toggleDarkMode(event)">
      <span class="material-icons-round">dark_mode</span>
    </button>
    <button class="icon-btn" title="登录管理" onclick="location.href='/'">
      <span class="material-icons-round">login</span>
    </button>
  </div>
</header>

<div class="layout">
  <nav class="sidebar">
    <div class="sidebar-section">
      <a class="sidebar-item active" href="${sharedBase}">
        <span class="material-icons-round">folder_shared</span> 共享文件夹
      </a>
    </div>
    <div class="sidebar-divider"></div>
    <div class="sidebar-section">
      <div class="sidebar-label">提示</div>
      <div class="sidebar-item" style="cursor:default;color:var(--on-surface-variant);font-weight:400;font-size:13px;line-height:1.5;padding:8px 16px;height:auto;border-radius:8px;">
        此文件夹内容公开共享，仅支持下载查看。如需管理文件，请登录账号。
      </div>
    </div>
  </nav>

  <main class="main">
    ${breadcrumb}

        <div class="toolbar">
      <div class="toolbar-right">
        <div class="view-toggle">
          <button class="view-toggle-btn" data-view="grid" onclick="setView('grid')" title="网格视图">
            <span class="material-icons-round">grid_view</span>
          </button>
          <button class="view-toggle-btn" data-view="list" onclick="setView('list')" title="列表视图">
            <span class="material-icons-round">view_list</span>
          </button>
        </div>
      </div>
    </div>

    ${isEmpty ? `
    <div class="empty-state">
      <span class="material-icons-round">folder_shared</span>
      <h3>共享文件夹为空</h3>
      <p>管理员尚未分享任何文件到共享文件夹</p>
    </div>
    ` : `
    <!-- Grid View -->
    <div id="fileGrid" class="file-grid">
      ${folders.map(name => {
        const href = sharedBase + '/?path=' + encodeURIComponent(currentPath ? currentPath + '/' + name : name);
        return `<div class="file-card" onclick="${jsAttr(`location.href=${jsString(href)}`)}">
          <div class="file-card-icon" style="background:#FFF8E1">
            <span class="material-icons-round" style="color:#F9AB00;font-size:32px">folder</span>
          </div>
          <div class="file-card-name">${escapeHtml(name)}</div>
          <div class="file-card-meta"><span>文件夹</span></div>
        </div>`;
      }).join('')}
            ${files.map(file => {
        const { icon, color } = getFileIcon(file.name);
                const dlPath = sharedPrefix + '/' + (currentPath ? currentPath + '/' + file.name : file.name);
        const size = Number(file.size) || 0;
        return `<div class="file-card" onclick="${jsAttr(`startDownload(${jsString(dlPath)}, ${size})`)}">
          <div class="file-card-icon" style="background:${color}18">
            <span class="material-icons-round" style="color:${color};font-size:32px">${icon}</span>
          </div>
          <div class="file-card-name" title="${escapeAttr(file.name)}">${escapeHtml(file.name)}</div>
          <div class="file-card-meta">
            <span>${formatSize(size)}</span>
            <span>${formatDate(file.uploaded)}</span>
          </div>
        </div>`;
      }).join('')}
    </div>

    <!-- List View -->
    <div id="fileList" style="display:none">
      <table class="file-list">
        <thead>
          <tr>
            <th><div class="th-inner">名称</div></th>
            <th><div class="th-inner">大小</div></th>
            <th><div class="th-inner">修改时间</div></th>
            <th style="width:80px"></th>
          </tr>
        </thead>
        <tbody>
          ${folders.map(name => {
            const href = sharedBase + '/?path=' + encodeURIComponent(currentPath ? currentPath + '/' + name : name);
            return `<tr>
              <td><div class="file-row-icon">
                <span class="material-icons-round" style="color:#F9AB00;font-size:22px">folder</span>
                <span class="file-row-name" onclick="${jsAttr(`location.href=${jsString(href)}`)}">${escapeHtml(name)}</span>
              </div></td>
              <td class="file-row-meta">—</td>
              <td class="file-row-meta">—</td>
              <td></td>
            </tr>`;
          }).join('')}
          ${files.map(file => {
            const { icon, color } = getFileIcon(file.name);
                        const dlPath = sharedPrefix + '/' + (currentPath ? currentPath + '/' + file.name : file.name);
            const size = Number(file.size) || 0;
            return `<tr>
              <td><div class="file-row-icon">
                <span class="material-icons-round" style="color:${color};font-size:22px">${icon}</span>
                <span class="file-row-name" onclick="${jsAttr(`startDownload(${jsString(dlPath)}, ${size})`)}">${escapeHtml(file.name)}</span>
              </div></td>
              <td class="file-row-meta">${formatSize(size)}</td>
              <td class="file-row-meta">${formatDate(file.uploaded)}</td>
              <td>
                <button class="icon-btn" title="下载" onclick="${jsAttr(`startDownload(${jsString(dlPath)}, ${size})`)}">
                  <span class="material-icons-round">download</span>
                </button>
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    `}
  </main>
</div>

`, siteTitle + ' - 共享');
}

function renderShareMessagePage(title, message, siteTitle, cloudIconUrl = '') {
  return renderHTML(`
<header class="app-bar">
  <a class="app-bar-logo" href="/shared">
    ${renderLogoIcon(cloudIconUrl)}
    <span class="app-bar-title">${escapeHtml(siteTitle)} - 分享</span>
  </a>
  <div class="app-bar-spacer"></div>
  <div class="app-bar-actions">
    <button class="icon-btn" id="darkModeToggle" title="夜间模式" onclick="toggleDarkMode(event)">
      <span class="material-icons-round">dark_mode</span>
    </button>
  </div>
</header>
<main class="main" style="max-width:720px;margin:0 auto;padding-top:48px">
  <div class="empty-state">
    <span class="material-icons-round">link_off</span>
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(message)}</p>
  </div>
</main>
`, siteTitle + ' - 分享');
}

function renderSharePasswordPage(share, siteTitle, cloudIconUrl = '', error = '') {
  return renderHTML(`
<div class="login-wrap">
  <button class="icon-btn login-theme-toggle" id="darkModeToggle" title="夜间模式" onclick="toggleDarkMode(event)">
    <span class="material-icons-round">dark_mode</span>
  </button>
  <div class="login-card">
    <div class="login-logo">
      ${renderLogoIcon(cloudIconUrl, 'lock')}
      <h1 class="login-title">受保护的分享</h1>
      <p class="login-sub">${escapeHtml(virtualPathName(share.path) || share.path)}</p>
    </div>
    <label class="field-label" for="sharePwd">分享密码</label>
    <input class="text-field" id="sharePwd" type="password" placeholder="请输入分享密码" autofocus
      onkeydown="if(event.key==='Enter')unlockShare()">
    <p class="login-error" id="shareError">${escapeHtml(error)}</p>
    <button class="login-btn" onclick="unlockShare()">访问分享</button>
  </div>
</div>
<script>
function unlockShare() {
  const password = document.getElementById('sharePwd').value;
  fetch('/api/share-access', {
    method: 'POST',
    headers: {'Content-Type':'application/json','X-R2Drive-CSRF':'same-origin'},
    body: JSON.stringify({id:${jsString(share.id)}, password})
  }).then(r => r.json().then(d => ({ok:r.ok, data:d}))).then(({ok, data}) => {
    if (ok && data.ok) location.reload();
    else document.getElementById('shareError').textContent = data.error || '密码错误或分享不可用';
  }).catch(() => {
    document.getElementById('shareError').textContent = '访问失败，请稍后重试';
  });
}
</script>
`, siteTitle + ' - 分享访问');
}

function shareDownloadHref(share, relativePath = '') {
  const params = new URLSearchParams();
  params.set('id', share.id);
  if (relativePath) params.set('path', relativePath);
  return '/api/share-download?' + params.toString();
}

function renderConditionalSharePage(share, options = {}, siteTitle, cloudIconUrl = '') {
  const currentPath = options.currentPath || '';
  const displayName = virtualPathName(share.path) || share.path;
  const expiresText = share.expiresAt ? '有效期至 ' + formatDate(share.expiresAt) : '长期有效';
  const limitText = share.maxAccesses ? ('已访问 ' + share.accessCount + ' / ' + share.maxAccesses + ' 次') : ('已访问 ' + share.accessCount + ' 次');

  if (share.targetType === 'file') {
    const file = options.file;
    const size = Number(file?.size || 0);
    const { icon, color } = getFileIcon(file?.name || displayName);
    const href = shareDownloadHref(share);
    return renderHTML(`
<script>window.__shareId=${jsString(share.id)};window.__shareTargetType=${jsString(share.targetType)};</script>
<header class="app-bar">
  <a class="app-bar-logo" href="/s/${escapeAttr(share.id)}">
    ${renderLogoIcon(cloudIconUrl, 'ios_share')}
    <span class="app-bar-title">${escapeHtml(siteTitle)} - 分享</span>
  </a>
  <div class="app-bar-spacer"></div>
  <div class="app-bar-actions">
    <button class="icon-btn" id="darkModeToggle" title="夜间模式" onclick="toggleDarkMode(event)">
      <span class="material-icons-round">dark_mode</span>
    </button>
  </div>
</header>
<main class="main" style="max-width:760px;margin:0 auto;padding-top:40px">
  <nav class="breadcrumb">
    <div class="breadcrumb-item">
      <a class="breadcrumb-link" href="/s/${escapeAttr(share.id)}">
        <span class="material-icons-round" style="font-size:18px;vertical-align:middle">ios_share</span> 分享文件
      </a>
    </div>
  </nav>
  <div class="file-card" data-name="${escapeAttr(file?.name || displayName)}" data-size="${size}" style="max-width:420px;cursor:pointer" onclick="${jsAttr(`openPreview(${jsString(file?.name || displayName)}, ${jsString(file?.name || displayName)})`)}">
    <div class="file-card-icon" style="background:${color}18">
      <span class="material-icons-round" style="color:${color};font-size:40px">${icon}</span>
    </div>
    <div class="file-card-name" title="${escapeAttr(file?.name || displayName)}">${escapeHtml(file?.name || displayName)}</div>
    <div class="file-card-meta">
      <span>${formatSize(size)}</span>
      <span>${formatDate(file?.uploaded)}</span>
    </div>
    <div class="file-card-actions">
      <button class="icon-btn" title="下载" onclick="${jsAttr(`event.stopPropagation();startDownload(${jsString(file?.name || displayName)}, ${size})`)}">
        <span class="material-icons-round">download</span>
      </button>
    </div>
  </div>
  <p style="margin-top:16px;color:var(--on-surface-variant);font-size:13px">${escapeHtml(expiresText)} · ${escapeHtml(limitText)}</p>
  ${!shareNeedsPassword(share) ? `<button class="btn-outlined" onclick="${jsAttr(`copyDownloadLink(${jsString(href)})`)}"><span class="material-icons-round">content_copy</span> 复制下载直链</button>
  <p class="share-hint">直链无需登录或密码，分享过期、访问次数用完或取消分享后失效。</p>` : ''}
</main>
`, siteTitle + ' - 分享文件');
  }

  const folders = options.folders || [];
  const files = options.files || [];
  const pathParts = currentPath ? currentPath.split('/').filter(Boolean) : [];
  const base = '/s/' + share.id;
  const breadcrumb = `<nav class="breadcrumb">
    <div class="breadcrumb-item">
      <a class="breadcrumb-link" href="${escapeAttr(base)}">
        <span class="material-icons-round" style="font-size:18px;vertical-align:middle">ios_share</span> ${escapeHtml(displayName)}
      </a>
    </div>
    ${pathParts.map((part, i) => {
      const href = base + '/?path=' + encodeURIComponent(pathParts.slice(0, i + 1).join('/'));
      const isLast = i === pathParts.length - 1;
      return `<div class="breadcrumb-item">
        <span class="material-icons-round breadcrumb-sep">chevron_right</span>
        ${isLast ? `<span class="breadcrumb-current">${escapeHtml(part)}</span>` : `<a class="breadcrumb-link" href="${escapeAttr(href)}">${escapeHtml(part)}</a>`}
      </div>`;
    }).join('')}
  </nav>`;
  const isEmpty = folders.length === 0 && files.length === 0;

  return renderHTML(`
<script>window.__shareId=${jsString(share.id)};window.__shareTargetType=${jsString(share.targetType)};</script>
<header class="app-bar">
  <a class="app-bar-logo" href="${escapeAttr(base)}">
    ${renderLogoIcon(cloudIconUrl, 'ios_share')}
    <span class="app-bar-title">${escapeHtml(siteTitle)} - 分享</span>
  </a>
  <div class="app-bar-spacer"></div>
  <div class="app-bar-actions">
    <button class="icon-btn" id="darkModeToggle" title="夜间模式" onclick="toggleDarkMode(event)">
      <span class="material-icons-round">dark_mode</span>
    </button>
  </div>
</header>
<div class="layout">
  <nav class="sidebar">
    <div class="sidebar-section">
      <a class="sidebar-item active" href="${escapeAttr(base)}">
        <span class="material-icons-round">ios_share</span> 分享目录
      </a>
    </div>
    <div class="sidebar-divider"></div>
    <div class="sidebar-section">
      <div class="sidebar-label">分享规则</div>
      <div class="sidebar-item" style="cursor:default;color:var(--on-surface-variant);font-weight:400;font-size:13px;line-height:1.5;padding:8px 16px;height:auto;border-radius:8px;">
        ${escapeHtml(expiresText)}<br>${escapeHtml(limitText)}
      </div>
    </div>
  </nav>
  <main class="main">
    ${breadcrumb}
    <div class="toolbar">
      <div class="toolbar-right">
        <div class="view-toggle">
          <button class="view-toggle-btn" data-view="grid" onclick="setView('grid')" title="网格视图">
            <span class="material-icons-round">grid_view</span>
          </button>
          <button class="view-toggle-btn" data-view="list" onclick="setView('list')" title="列表视图">
            <span class="material-icons-round">view_list</span>
          </button>
        </div>
      </div>
    </div>
    ${isEmpty ? `
    <div class="empty-state">
      <span class="material-icons-round">folder_open</span>
      <h3>目录为空</h3>
      <p>这个分享目录下暂无可访问文件</p>
    </div>
    ` : `
    <div id="fileGrid" class="file-grid">
      ${folders.map(name => {
        const href = base + '/?path=' + encodeURIComponent(currentPath ? currentPath + '/' + name : name);
          return `<div class="file-card" onclick="${jsAttr(`location.href=${jsString(href)}`)}">
          <div class="file-card-icon" style="background:#FFF8E1">
            <span class="material-icons-round" style="color:#F9AB00;font-size:32px">folder</span>
          </div>
          <div class="file-card-name">${escapeHtml(name)}</div>
          <div class="file-card-meta"><span>文件夹</span></div>
        </div>`;
      }).join('')}
      ${files.map(file => {
        const { icon, color } = getFileIcon(file.name);
        const relative = currentPath ? currentPath + '/' + file.name : file.name;
        const href = shareDownloadHref(share, relative);
        const size = Number(file.size) || 0;
        return `<div class="file-card" data-name="${escapeAttr(file.name)}" data-size="${size}" onclick="${jsAttr(`openPreview(${jsString(relative)}, ${jsString(file.name)})`)}">
          <div class="file-card-icon" style="background:${color}18">
            <span class="material-icons-round" style="color:${color};font-size:32px">${icon}</span>
          </div>
          <div class="file-card-name" title="${escapeAttr(file.name)}">${escapeHtml(file.name)}</div>
          <div class="file-card-meta">
            <span>${formatSize(size)}</span>
            <span>${formatDate(file.uploaded)}</span>
          </div>
        </div>`;
      }).join('')}
    </div>
    <div id="fileList" style="display:none">
      <table class="file-list">
        <thead>
          <tr>
            <th><div class="th-inner">名称</div></th>
            <th><div class="th-inner">大小</div></th>
            <th><div class="th-inner">修改时间</div></th>
            <th style="width:80px">操作</th>
          </tr>
        </thead>
        <tbody>
          ${folders.map(name => {
            const href = base + '/?path=' + encodeURIComponent(currentPath ? currentPath + '/' + name : name);
            return `<tr onclick="${jsAttr(`location.href=${jsString(href)}`)}">
              <td><div class="file-row-icon">
                <span class="material-icons-round" style="color:#F9AB00;font-size:22px">folder</span>
                <span class="file-row-name">${escapeHtml(name)}</span>
              </div></td>
              <td class="file-row-meta">-</td>
              <td class="file-row-meta">-</td>
              <td></td>
            </tr>`;
          }).join('')}
          ${files.map(file => {
            const { icon, color } = getFileIcon(file.name);
            const relative = currentPath ? currentPath + '/' + file.name : file.name;
            const href = shareDownloadHref(share, relative);
            const size = Number(file.size) || 0;
            return `<tr data-name="${escapeAttr(file.name)}" data-size="${size}" onclick="${jsAttr(`openPreview(${jsString(relative)}, ${jsString(file.name)})`)}">
              <td><div class="file-row-icon">
                <span class="material-icons-round" style="color:${color};font-size:22px">${icon}</span>
                <span class="file-row-name">${escapeHtml(file.name)}</span>
              </div></td>
              <td class="file-row-meta">${formatSize(size)}</td>
              <td class="file-row-meta">${formatDate(file.uploaded)}</td>
              <td>
                <button class="icon-btn" title="下载" onclick="${jsAttr(`event.stopPropagation();startDownload(${jsString(relative)}, ${size})`)}">
                  <span class="material-icons-round">download</span>
                </button>
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    `}
  </main>
</div>
`, siteTitle + ' - 分享目录');
}

function renderDrivePage(folders, files, currentPath, siteTitle, cloudIconUrl = '') {
  const pathParts = currentPath ? currentPath.split('/').filter(Boolean) : [];

  const breadcrumb = `<nav class="breadcrumb">
    <div class="breadcrumb-item">
      <a class="breadcrumb-link" href="/">
        <span class="material-icons-round" style="font-size:18px;vertical-align:middle">cloud</span> 我的云盘
      </a>
    </div>
    ${pathParts.map((part, i) => {
      const href = '/?path=' + encodeURIComponent(pathParts.slice(0, i + 1).join('/'));
      const isLast = i === pathParts.length - 1;
      return `<div class="breadcrumb-item">
        <span class="material-icons-round breadcrumb-sep">chevron_right</span>
        ${isLast ? `<span class="breadcrumb-current">${escapeHtml(part)}</span>` : `<a class="breadcrumb-link" href="${escapeAttr(href)}">${escapeHtml(part)}</a>`}
      </div>`;
    }).join('')}
  </nav>`;

    const renderFolderCard = (name) => {
    const href = '/?path=' + encodeURIComponent(currentPath ? currentPath + '/' + name : name);
    return `<div class="file-card" data-name="${escapeAttr(name)}" data-size="0" onclick="${jsAttr(`handleFolderClick(event, ${jsString(name)}, ${jsString(href)})`)}"
        oncontextmenu="${jsAttr(`showCtxMenu(event, ${jsString(name)})`)}">
      <div class="file-card-top">
        <button class="row-check" type="button" title="选择" onclick="${jsAttr(`event.stopPropagation();toggleSelect(${jsString(name)})`)}"><span class="material-icons-round">check</span></button>
      </div>
      <div class="file-card-icon" style="background:#FFF8E1">
        <span class="material-icons-round" style="color:#F9AB00;font-size:32px">folder</span>
      </div>
      <div class="file-card-name">${escapeHtml(name)}</div>
      <div class="file-card-meta"><span>文件夹</span></div>
      <div class="file-card-actions">
        <button class="icon-btn" title="更多" onclick="${jsAttr(`event.stopPropagation();showCtxMenu(event, ${jsString(name)})`)}">
          <span class="material-icons-round">more_vert</span>
        </button>
      </div>
    </div>`;
  };

    const renderFileCard = (file) => {
    const { icon, color } = getFileIcon(file.name);
    const path = currentPath ? currentPath + '/' + file.name : file.name;
    const size = Number(file.size) || 0;
    return `<div class="file-card" data-name="${escapeAttr(file.name)}" data-size="${size}" onclick="${jsAttr(`handleFileClick(event, ${jsString(file.name)})`)}"
        oncontextmenu="${jsAttr(`showCtxMenu(event, ${jsString(file.name)})`)}">
      <div class="file-card-top">
        <button class="row-check" type="button" title="选择" onclick="${jsAttr(`event.stopPropagation();toggleSelect(${jsString(file.name)})`)}"><span class="material-icons-round">check</span></button>
      </div>
      <div class="file-card-icon" style="background:${color}18">
        <span class="material-icons-round" style="color:${color};font-size:32px">${icon}</span>
      </div>
      <div class="file-card-name" title="${escapeAttr(file.name)}">${escapeHtml(file.name)}</div>
      <div class="file-card-meta">
        <span>${formatSize(size)}</span>
        <span>${formatDate(file.uploaded)}</span>
      </div>
      <div class="file-card-actions">
        <button class="icon-btn" title="下载" onclick="${jsAttr(`event.stopPropagation();startDownload(${jsString(path)}, ${size})`)}">
          <span class="material-icons-round">download</span>
        </button>
        <button class="icon-btn" title="更多" onclick="${jsAttr(`event.stopPropagation();showCtxMenu(event, ${jsString(file.name)})`)}">
          <span class="material-icons-round">more_vert</span>
        </button>
      </div>
    </div>`;
  };

    const renderFolderRow = (name) => {
    const href = '/?path=' + encodeURIComponent(currentPath ? currentPath + '/' + name : name);
    return `<tr data-name="${escapeAttr(name)}" data-size="0" data-date="" onclick="${jsAttr(`handleFolderClick(event, ${jsString(name)}, ${jsString(href)})`)}">
      <td class="file-row-checkcell"><button class="row-check" type="button" title="选择" onclick="${jsAttr(`event.stopPropagation();toggleSelect(${jsString(name)})`)}"><span class="material-icons-round">check</span></button></td>
      <td><div class="file-row-icon">
        <span class="material-icons-round" style="color:#F9AB00;font-size:22px">folder</span>
        <span class="file-row-name">${escapeHtml(name)}</span>
      </div></td>
      <td class="file-row-meta">—</td>
      <td class="file-row-meta">—</td>
      <td><div class="file-row-actions">
        <button class="icon-btn" title="更多" onclick="${jsAttr(`event.stopPropagation();showCtxMenu(event, ${jsString(name)})`)}">
          <span class="material-icons-round">more_vert</span>
        </button>
      </div></td>
    </tr>`;
  };

    const renderFileRow = (file) => {
    const { icon, color } = getFileIcon(file.name);
    const path = currentPath ? currentPath + '/' + file.name : file.name;
    const size = Number(file.size) || 0;
    return `<tr data-name="${escapeAttr(file.name)}" data-size="${size}" data-date="${escapeAttr(file.uploaded || '')}" onclick="${jsAttr(`handleFileClick(event, ${jsString(file.name)})`)}">
      <td class="file-row-checkcell"><button class="row-check" type="button" title="选择" onclick="${jsAttr(`event.stopPropagation();toggleSelect(${jsString(file.name)})`)}"><span class="material-icons-round">check</span></button></td>
      <td><div class="file-row-icon">
        <span class="material-icons-round" style="color:${color};font-size:22px">${icon}</span>
        <span class="file-row-name">${escapeHtml(file.name)}</span>
      </div></td>
      <td class="file-row-meta">${formatSize(size)}</td>
      <td class="file-row-meta">${formatDate(file.uploaded)}</td>
      <td><div class="file-row-actions">
        <button class="icon-btn" title="下载" onclick="${jsAttr(`event.stopPropagation();startDownload(${jsString(path)}, ${size})`)}">
          <span class="material-icons-round">download</span>
        </button>
        <button class="icon-btn" title="更多" onclick="${jsAttr(`event.stopPropagation();showCtxMenu(event, ${jsString(file.name)})`)}">
          <span class="material-icons-round">more_vert</span>
        </button>
      </div></td>
    </tr>`;
  };

  const isEmpty = folders.length === 0 && files.length === 0;

  return renderHTML(`
<header class="app-bar">
  <a class="app-bar-logo" href="/">
    ${renderLogoIcon(cloudIconUrl)}
    <span class="app-bar-title">${siteTitle}</span>
  </a>
  <div class="app-bar-spacer"></div>
    <div class="app-bar-actions">
    <button class="icon-btn" id="darkModeToggle" title="夜间模式" onclick="toggleDarkMode(event)">
      <span class="material-icons-round">dark_mode</span>
    </button>
    <button class="icon-btn" title="存储节点" onclick="openStorageNodes()">
      <span class="material-icons-round">hub</span>
    </button>
    <button class="icon-btn" title="分享管理" onclick="openShareManager()">
      <span class="material-icons-round">ios_share</span>
    </button>
    <button class="icon-btn" title="设置" onclick="openSettings()">
      <span class="material-icons-round">settings</span>
    </button>
    <button class="icon-btn" title="刷新" onclick="location.reload()">
      <span class="material-icons-round">refresh</span>
    </button>
    <button class="icon-btn" title="退出登录" onclick="logout()">
      <span class="material-icons-round">logout</span>
    </button>
  </div>
</header>

<div class="layout">
  <nav class="sidebar">
    <div class="sidebar-scroll">
        <div class="sidebar-section">
      <a class="sidebar-item active" href="/">
        <span class="material-icons-round">cloud</span> 我的云盘
      </a>
      <button class="sidebar-item" onclick="openUpload()">
        <span class="material-icons-round">cloud_upload</span> 上传文件
      </button>
      <button class="sidebar-item" onclick="openStorageNodes()">
        <span class="material-icons-round">hub</span> 存储节点
      </button>
      <button class="sidebar-item" onclick="openShareManager()">
        <span class="material-icons-round">ios_share</span> 分享管理
      </button>
      <button class="sidebar-item" onclick="openSettings()">
        <span class="material-icons-round">settings</span> 设置
      </button>
    </div>
    <div class="sidebar-divider"></div>
    <div class="sidebar-section">
      <div class="sidebar-label">快速访问</div>
      <a class="sidebar-item" href="/?path=">
        <span class="material-icons-round">home</span> 根目录
      </a>
      <a class="sidebar-item" href="/?path=shared">
        <span class="material-icons-round">folder_shared</span> 共享文件夹
      </a>
      <button class="sidebar-item" onclick="openOrphanCleanup()">
        <span class="material-icons-round">cleaning_services</span> 清理空间
      </button>
    </div>
    </div>
    <button class="storage-info" id="storageInfo" onclick="toggleStorageDetails()" title="查看容量明细">
      <div class="storage-text">
        <span>${files.length} 个文件，${folders.length} 个文件夹</span>
      </div>
      <div class="storage-bar">
        <div class="storage-fill" id="storageFill" style="width:0%"></div>
      </div>
      <div class="storage-text" id="storageText">计算中...</div>
      <div class="storage-details" id="storageDetails"></div>
    </button>
  </nav>

  <main class="main">
    ${breadcrumb}

    <div class="toolbar">
      <button class="fab" onclick="openUpload()">
        <span class="material-icons-round">upload</span> 上传
      </button>
      <button class="btn-outlined" onclick="openNewFolder()">
        <span class="material-icons-round">create_new_folder</span> 新建文件夹
      </button>
      <div class="toolbar-right">
        <div class="view-toggle">
          <button class="view-toggle-btn" data-view="grid" onclick="setView('grid')" title="网格视图">
            <span class="material-icons-round">grid_view</span>
          </button>
          <button class="view-toggle-btn" data-view="list" onclick="setView('list')" title="列表视图">
            <span class="material-icons-round">view_list</span>
          </button>
        </div>
      </div>
        </div>

    <!-- ── Horizontal Action Bar ── -->
    <div class="action-bar" id="actionBar">
      <button class="action-btn" onclick="toggleSelectAll()" title="全选 / 取消全选">
        <span class="material-icons-round">select_all</span><span>全选</span>
      </button>
      <div class="action-bar-divider"></div>
      <span class="action-bar-count" id="actionBarCount">未选中</span>
      <div class="action-bar-divider"></div>
      <button class="action-btn" onclick="copySelected()" title="复制">
        <span class="material-icons-round">content_copy</span><span>复制</span>
      </button>
      <button class="action-btn" onclick="cutSelected()" title="剪切">
        <span class="material-icons-round">content_cut</span><span>剪切</span>
      </button>
      <button class="action-btn" onclick="pasteFiles()" title="粘贴" id="pasteBtn" disabled>
        <span class="material-icons-round">content_paste</span><span>粘贴</span>
      </button>
      <div class="action-bar-divider"></div>
      <button class="action-btn" onclick="previewSelected()" title="预览">
        <span class="material-icons-round">visibility</span><span>预览</span>
      </button>
      <button class="action-btn" onclick="renameSelected()" title="重命名">
        <span class="material-icons-round">drive_file_rename_outline</span><span>重命名</span>
      </button>
      <button class="action-btn" onclick="downloadSelected()" title="下载">
        <span class="material-icons-round">download</span><span>下载</span>
      </button>
      <button class="action-btn danger" onclick="deleteSelected()" title="删除">
        <span class="material-icons-round">delete_outline</span><span>删除</span>
      </button>
    </div>

    ${isEmpty ? `
    <div class="empty-state">
      <span class="material-icons-round">cloud_upload</span>
      <h3>此文件夹为空</h3>
      <p>点击"上传"按钮开始上传文件，或创建新文件夹</p>
      <button class="fab" onclick="openUpload()" style="margin-top:8px">
        <span class="material-icons-round">upload</span> 立即上传
      </button>
    </div>
    ` : `
    <!-- Grid View -->
    <div id="fileGrid" class="file-grid">
      ${folders.map(renderFolderCard).join('')}
      ${files.map(renderFileCard).join('')}
    </div>

    <!-- List View -->
    <div id="fileList" style="display:none">
      <table class="file-list">
        <thead>
          <tr>
            <th class="file-row-checkcell"><button class="row-check all" type="button" title="全选" onclick="event.stopPropagation();toggleSelectAll()"><span class="material-icons-round">check</span></button></th>
            <th onclick="sortTable('name')"><div class="th-inner">名称 <span class="material-icons-round" style="font-size:14px">unfold_more</span></div></th>
            <th onclick="sortTable('size')"><div class="th-inner">大小 <span class="material-icons-round" style="font-size:14px">unfold_more</span></div></th>
            <th onclick="sortTable('date')"><div class="th-inner">修改时间 <span class="material-icons-round" style="font-size:14px">unfold_more</span></div></th>
            <th style="width:80px"></th>
          </tr>
        </thead>
        <tbody>
          ${folders.map(renderFolderRow).join('')}
          ${files.map(renderFileRow).join('')}
        </tbody>
      </table>
    </div>
    `}
  </main>
</div>

<!-- Selection Bar -->
<div class="selection-bar" id="selectionBar">
  <button class="icon-btn" onclick="clearSelection()" title="取消选择">
    <span class="material-icons-round">close</span>
  </button>
  <button class="icon-btn" onclick="toggleSelectAll()" title="全选 / 取消全选">
    <span class="material-icons-round">select_all</span>
  </button>
  <span class="selection-bar-count" id="selectionCount">0 个已选中</span>
  <button class="icon-btn" onclick="copySelected()" title="复制">
    <span class="material-icons-round">content_copy</span>
  </button>
  <button class="icon-btn" onclick="cutSelected()" title="剪切">
    <span class="material-icons-round">content_cut</span>
  </button>
  <button class="icon-btn" onclick="pasteFiles()" title="粘贴" id="pasteBtnIsland" disabled>
    <span class="material-icons-round">content_paste</span>
  </button>
  <button class="icon-btn" onclick="downloadSelected()" title="下载">
    <span class="material-icons-round">download</span>
  </button>
  <button class="icon-btn" onclick="deleteSelected()" title="删除">
    <span class="material-icons-round">delete_outline</span>
  </button>
</div>

<!-- Upload Modal -->
<div class="modal-overlay" id="uploadModal" onclick="if(event.target===this)closeUpload()">
  <div class="modal">
    <div class="modal-header">
      <span class="material-icons-round" style="color:var(--primary)">cloud_upload</span>
      <span class="modal-title">上传文件</span>
    </div>
    <div class="modal-body">
      <div class="upload-zone" onclick="document.getElementById('fileInput').click()"
        ondrop="handleDrop(event)" ondragover="handleDragOver(event)" ondragleave="handleDragLeave()">
        <span class="material-icons-round">upload_file</span>
        <h4>拖放文件到此处</h4>
        <p>或点击选择文件，支持多文件同时上传</p>
      </div>
      <input type="file" id="fileInput" multiple style="display:none" onchange="handleFileInput(event)">
      <div class="upload-tip">
        <span class="material-icons-round">bolt</span>
        <div>
          <strong>后台上传，不打断浏览</strong>
          选择或拖入文件后会自动加入「传输中心」，可暂停、继续、取消或重试；关闭此窗口不会中断上传，完成后文件列表会自动刷新。
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-outlined" onclick="openTransferPanel()"><span class="material-icons-round">swap_vert</span> 传输中心</button>
      <button class="btn-outlined" onclick="closeUpload()">关闭</button>
      <button class="fab" style="box-shadow:none" onclick="document.getElementById('fileInput').click()">
        <span class="material-icons-round">folder_open</span> 选择文件
      </button>
    </div>
  </div>
</div>

<!-- New Folder Modal -->
<div class="modal-overlay" id="newFolderModal" onclick="if(event.target===this)closeNewFolder()">
  <div class="modal">
    <div class="modal-header">
      <span class="material-icons-round" style="color:#F9AB00">create_new_folder</span>
      <span class="modal-title">新建文件夹</span>
    </div>
    <div class="modal-body">
      <label class="field-label" for="folderNameInput">文件夹名称</label>
      <input class="text-field" id="folderNameInput" type="text" placeholder="请输入文件夹名称"
        onkeydown="if(event.key==='Enter')createFolder()">
    </div>
    <div class="modal-footer">
      <button class="btn-outlined" onclick="closeNewFolder()">取消</button>
      <button class="fab" style="box-shadow:none" onclick="createFolder()">
        <span class="material-icons-round">check</span> 创建
      </button>
    </div>
  </div>
</div>

<!-- Share Modal -->
<div class="modal-overlay" id="shareModal" onclick="if(event.target===this)closeShareModal()">
  <div class="modal">
    <div class="modal-header">
      <span class="material-icons-round" style="color:var(--primary)">ios_share</span>
      <span class="modal-title" id="shareModalTitle">分享设置</span>
    </div>
    <div class="modal-body">
      <div class="share-summary">
        <span class="material-icons-round">insert_drive_file</span>
        <div class="share-summary-main">
          <div class="share-summary-label">分享对象</div>
          <div class="share-summary-path" id="shareTargetPath"></div>
        </div>
      </div>
      <input class="text-field" id="shareSearchInput" type="search" placeholder="搜索分享路径或后缀" aria-label="搜索分享" style="display:none;margin-bottom:14px" oninput="renderShareRecords(shareRecordsCache)">
      <div class="share-form-grid" id="shareFormGrid">
        <div class="full">
          <label class="field-label" for="shareSuffixInput">分享链接后缀 /s/</label>
          <input class="text-field" id="shareSuffixInput" type="text" maxlength="64" placeholder="例如 my-file，留空自动生成" autocomplete="off" spellcheck="false">
          <div class="share-hint">1–64 位字母、数字、下划线或短横线，以字母或数字开头，统一转为小写。修改后旧分享链接和直链失效；刷新链接会生成随机后缀。</div>
        </div>
        <div class="full">
          <label class="field-label" for="sharePasswordInput">访问密码</label>
          <input class="text-field" id="sharePasswordInput" type="password" placeholder="留空表示无需密码">
          <div class="share-hint" id="sharePasswordHint">创建新分享时留空表示无需密码</div>
          <label class="share-hint" id="shareClearPasswordLabel" style="display:none;align-items:center;gap:6px">
            <input type="checkbox" id="shareClearPasswordInput"> 移除当前密码
          </label>
        </div>
        <div>
          <label class="field-label" for="shareDaysInput">有效天数</label>
          <input class="text-field" id="shareDaysInput" type="number" min="0" step="1" placeholder="0">
          <div class="share-hint">0 或留空表示长期有效</div>
        </div>
        <div>
          <label class="field-label" for="shareMaxAccessInput">访问次数</label>
          <input class="text-field" id="shareMaxAccessInput" type="number" min="0" step="1" placeholder="0">
          <div class="share-hint">0 或留空表示不限次数</div>
        </div>
      </div>
      <div class="share-result" id="shareResult">
        <div class="share-hint">分享链接已创建</div>
        <div class="share-link-row">
          <input class="text-field" id="shareLinkInput" type="text" readonly>
          <button class="btn-outlined" onclick="copyCreatedShareLink()">
            <span class="material-icons-round">content_copy</span> 复制
          </button>
        </div>
      </div>
      <div class="share-records" id="shareRecords">
        <div class="share-record-empty">正在加载分享记录...</div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-outlined" id="shareNewBtn" onclick="resetShareForm()" style="display:none">新建分享</button>
      <button class="btn-outlined" onclick="closeShareModal()">关闭</button>
      <button class="fab" style="box-shadow:none" id="shareCreateBtn" onclick="submitShareForm()">
        <span class="material-icons-round">ios_share</span> 创建分享
      </button>
    </div>
  </div>
</div>

<!-- Storage Nodes Modal -->
<div class="modal-overlay" id="storageNodesModal" onclick="if(event.target===this)closeStorageNodes()">
  <div class="modal">
    <div class="modal-header">
      <span class="material-icons-round" style="color:var(--primary)">hub</span>
      <span class="modal-title">存储节点</span>
    </div>
    <div class="modal-body">
      <div class="node-list" id="storageNodeList"></div>
      <!-- R2 File Viewer (hidden by default) -->
      <div class="r2file-view" id="r2fileView">
        <div class="r2file-toolbar">
          <button class="icon-btn" title="返回节点列表" onclick="backToNodeList()">
            <span class="material-icons-round">arrow_back</span>
          </button>
          <span class="node-row-title" id="r2fileTitle">R2 文件</span>
        </div>
        <div class="r2file-stats" id="r2fileStats"></div>
        <div class="r2file-list" id="r2fileList"></div>
        <div class="r2file-load-more" id="r2fileLoadMore" style="display:none">
          <button id="r2fileLoadBtn" onclick="loadNodeR2Files()">加载更多...</button>
        </div>
      </div>
      <!-- End R2 File Viewer -->
      <div class="node-form-grid">
        <div>
          <label class="field-label" for="nodeNameInput">节点名称</label>
          <input class="text-field" id="nodeNameInput" type="text" placeholder="账号 A">
        </div>
        <div class="full">
          <label class="field-label" for="nodeUrlInput">节点 Worker 地址</label>
          <input class="text-field" id="nodeUrlInput" type="url" placeholder="https://node.example.workers.dev">
        </div>
        <div class="full">
          <label class="field-label" for="nodeTokenInput">节点密钥</label>
          <input class="text-field" id="nodeTokenInput" type="password" placeholder="STORAGE_NODE_TOKEN">
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-outlined" onclick="closeStorageNodes()">关闭</button>
      <button class="fab" style="box-shadow:none" onclick="saveStorageNode()">
        <span class="material-icons-round">add</span> 添加节点
      </button>
    </div>
  </div>
</div>

<!-- UI Settings Modal -->
<div class="modal-overlay" id="settingsModal" onclick="if(event.target===this)closeSettings()">
  <div class="modal">
    <div class="modal-header">
      <span class="material-icons-round" style="color:var(--primary)">palette</span>
      <span class="modal-title">设置</span>
    </div>
    <div class="modal-body">
      <div class="settings-tabs" style="display:flex;gap:8px;margin-bottom:16px">
        <button type="button" class="btn-outlined settings-tab active" data-tab="appearance" onclick="switchSettingsTab('appearance')" style="flex:1"><span class="material-icons-round" style="font-size:16px;vertical-align:-3px">palette</span> 外观</button>
        <button type="button" class="btn-outlined settings-tab" data-tab="apikeys" onclick="switchSettingsTab('apikeys')" style="flex:1"><span class="material-icons-round" style="font-size:16px;vertical-align:-3px">key</span> API 密钥</button>
      </div>
      <div id="settingsTab-appearance">
        <label class="field-label" for="uiThemeSelect">界面风格</label>
        <select class="text-field" id="uiThemeSelect" onchange="saveUiTheme(this.value)">
          <option value="default">默认</option>
          <option value="hollow">By Hollow_Lie</option>
        </select>
        <div class="share-hint" style="margin-bottom:16px">默认保持原本 Material 风格；By Hollow_Lie 启用 pull.js 的毛玻璃卡片、圆形选择器和悬浮操作岛。</div>
        <label class="field-label">自定义壁纸</label>
        <div class="bg-preview empty" id="bgPreview">尚未设置自定义壁纸</div>
        <input type="file" id="bgFileInput" accept="image/*" style="display:none" onchange="handleBgFileInput(event)">
        <div class="settings-actions">
          <button class="btn-outlined" onclick="document.getElementById('bgFileInput').click()"><span class="material-icons-round">image</span> 选择图片</button>
          <button class="btn-outlined" onclick="clearDriveBackground()"><span class="material-icons-round">hide_image</span> 清除壁纸</button>
        </div>
        <div class="share-hint">图片会保存到当前 R2 桶，最大 8MB。建议使用 16:9 横图。</div>
      </div>
      <div id="settingsTab-apikeys" style="display:none">
        <label class="field-label"><span class="material-icons-round" style="font-size:16px;vertical-align:-3px">key</span> API 密钥（AI Agent 接入）</label>
        <div id="agentKeyList" style="max-height:240px;overflow:auto;margin-bottom:10px"></div>
        <div class="settings-actions" style="flex-wrap:wrap">
          <input class="text-field" id="agentKeyName" type="text" placeholder="密钥名称（如：工作助手）" style="flex:1;min-width:120px">
          <select class="text-field" id="agentKeyPerm" style="width:88px;flex-shrink:0">
            <option value="write">读写</option>
            <option value="read">只读</option>
          </select>
          <button class="btn-outlined" onclick="createAgentKey()"><span class="material-icons-round">add</span> 创建</button>
        </div>
        <input class="text-field" id="agentKeyScope" type="text" placeholder="限定文件夹：如 photos/2026（留空 = 整个云盘）" style="margin-top:8px;width:100%">
        <div class="share-hint" style="margin-top:10px">每枚密钥可限定可访问的文件夹与读写权限。点「查看密钥」展开后，可复制该密钥专属的接入话术（含密钥、范围与权限），直接发给 AI 助手即可。</div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-outlined" onclick="closeSettings()">关闭</button>
    </div>
  </div>
</div>

<!-- Orphan File Cleanup Modal -->
<div class="modal-overlay" id="orphanModal" onclick="if(event.target===this)closeOrphanCleanup()">
  <div class="modal">
    <div class="modal-header">
      <span class="material-icons-round" style="color:var(--warning)">cleaning_services</span>
      <span class="modal-title">清扫孤儿文件</span>
    </div>
    <div class="modal-body">
      <p style="font-size:13px;color:var(--on-surface-variant);margin-bottom:12px">
        扫描 R2 存储桶中未被任何文件映射引用的"孤儿"对象。这些对象通常由删除操作异常中断产生，占用存储空间但不可访问。
      </p>
      <div class="orphan-stats" id="orphanStats"></div>
      <label class="orphan-select-all" id="orphanSelectAllLabel" style="display:none">
        <input type="checkbox" id="orphanCheckAll" onchange="toggleOrphanSelectAll()">
        <span>全选 / 取消全选</span>
      </label>
      <div class="orphan-list" id="orphanList">
        <div style="padding:16px;color:var(--on-surface-variant);text-align:center">点击"扫描"按钮查找未被引用的 R2 对象</div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-outlined" onclick="closeOrphanCleanup()">关闭</button>
      <button class="btn-outlined" id="orphanScanBtn" onclick="scanOrphans()" style="color:var(--warning);border-color:var(--warning)">
        <span class="material-icons-round">search</span> 开始扫描
      </button>
      <button class="fab" style="box-shadow:none;background:var(--error)" id="orphanDeleteBtn" onclick="deleteSelectedOrphans()" disabled>
        <span class="material-icons-round">delete_forever</span> 删除选中
      </button>
    </div>
  </div>
</div>`, siteTitle);
}

// ── Session (Cookie-based) ──
// ── Shared Folder Config ──
const SHARED_PREFIX = 'shared'; // Shared folder name - accessible without login
const STORAGE_TOTAL_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB per account/node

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
const SHARE_LINK_PREFIX = 'share_link:';
const SHARE_AUTH_COOKIE_PREFIX = 'r2drive_share_';
const UI_SETTINGS_KV_KEY = 'ui_settings';
const UI_DRIVE_BG_R2_KEY = 'r2drive_ui_background.jpg';
const MANIFEST_CONTENT_TYPE = 'application/vnd.r2drive.manifest+json';
const MANIFEST_VERSION = 1;
const DOWNLOAD_RANGE_SIZE_BYTES = 32 * 1024 * 1024;
const DOWNLOAD_OUTPUT_CHUNK_BYTES = 256 * 1024;
const DOWNLOAD_NODE_FETCH_RETRIES = 3;
const DISTRIBUTED_UPLOAD_THRESHOLD_BYTES = 512 * 1024; // 512 KB - 超过此大小的文件使用分布式存储
const BACKUP_DIRS_PREFIX = 'backup_dirs:'; // 备份目录同步 - 跨设备保留同步目录

const SESSION_FUTURE_SKEW_MS = 5 * 60 * 1000;

function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a = '', b = '') {
  const left = String(a || '');
  const right = String(b || '');
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret, data) {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(String(secret || '')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', keyMaterial, encoder.encode(String(data || '')));
  return bytesToHex(sig);
}

async function sha256Hex(data) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(data || '')));
  return bytesToHex(digest);
}

async function generateToken(password, secret) {
  const t = Date.now();
  const n = crypto.randomUUID().replace(/-/g, '');
  const s = await hmacHex(secret, `session:v2:${t}:${n}`);
  return btoa(JSON.stringify({ v: 2, t, n, s }));
}

async function verifyToken(token, secret) {
  try {
    if (!token || !secret) return false;
    const { v, t, n, s } = JSON.parse(atob(token));
    const issuedAt = Number(t);
    const now = Date.now();
    if (v !== 2) return false;
    if (!Number.isFinite(issuedAt)) return false;
    if (issuedAt > now + SESSION_FUTURE_SKEW_MS) return false;
    if (now - issuedAt > SESSION_DURATION) return false;
    if (!/^[a-f0-9]{64}$/i.test(String(s || ''))) return false;
    if (!/^[a-f0-9]{32,64}$/i.test(String(n || ''))) return false;
    const expected = await hmacHex(secret, `session:v2:${issuedAt}:${n}`);
    return constantTimeEqual(String(s).toLowerCase(), expected);
  } catch { return false; }
}

function getCookie(request, name) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function isUnsafeMethod(method = '') {
  return !['GET', 'HEAD', 'OPTIONS'].includes(String(method || '').toUpperCase());
}

function isSameOriginRequest(request) {
  const explicit = request.headers.get('X-R2Drive-CSRF') || '';
  if (explicit === 'same-origin') return true;

  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  if (origin) {
    try {
      return new URL(origin).origin === url.origin;
    } catch {
      return false;
    }
  }

  const referer = request.headers.get('Referer') || '';
  if (referer) {
    try {
      return new URL(referer).origin === url.origin;
    } catch {
      return false;
    }
  }

  return false;
}

function csrfErrorResponse() {
  return jsonResponse({ ok: false, error: 'CSRF check failed' }, 403);
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json;charset=UTF-8',
      'Cache-Control': 'no-store'
    }
  });
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function mapWithConcurrency(items, limit, mapper) {
  const list = Array.from(items || []);
  const concurrency = Math.max(1, Math.min(Number(limit) || 1, list.length || 1));
  let next = 0;
  const results = new Array(list.length);
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < list.length) {
      const index = next++;
      results[index] = await mapper(list[index], index);
    }
  }));
  return results;
}

function getDownloadRangeSize(env) {
  const configuredMb = Number(env.DOWNLOAD_RANGE_SIZE_MB || 0);
  const configured = configuredMb > 0 ? configuredMb * 1024 * 1024 : DOWNLOAD_RANGE_SIZE_BYTES;
  return Math.min(32 * 1024 * 1024, Math.max(1024 * 1024, Math.floor(configured)));
}

function normalizeNodeUrl(url = '') {
  return String(url || '').trim().replace(/\/+$/, '');
}

function sanitizeNode(node = {}) {
  return {
    id: String(node.id || '').trim(),
    name: String(node.name || '').trim(),
    url: normalizeNodeUrl(node.url),
    token: String(node.token || '').trim(),
    enabled: node.enabled !== false,
    weight: Math.max(1, parseInt(node.weight || '1', 10) || 1),
    createdAt: String(node.createdAt || '').trim()
  };
}

function publicNode(node) {
  return {
    id: node.id,
    name: node.name,
    url: node.url,
    enabled: node.enabled !== false,
    weight: node.weight || 1,
    createdAt: node.createdAt || ''
  };
}

function mainStorageNode() {
  return {
    id: MAIN_STORAGE_NODE_ID,
    name: '主控账号',
    url: '',
    token: '',
    enabled: true,
    createdAt: '1970-01-01T00:00:00.000Z',
    storageType: 'r2'
  };
}

async function getStorageNodes(env, includeDisabled = false) {
  if (!hasMetadataStore(env)) return [];
  const raw = await requireFsKv(env).get(STORAGE_NODES_KV_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const nodes = parsed.map(sanitizeNode).filter(node => node.id && node.url && node.token);
    return includeDisabled ? nodes : nodes.filter(node => node.enabled !== false);
  } catch {
    return [];
  }
}

async function saveStorageNodes(env, nodes) {
  await requireFsKv(env).put(STORAGE_NODES_KV_KEY, JSON.stringify(nodes.map(sanitizeNode)));
}

async function calculateR2Usage(R2) {
  let totalUsed = 0;
  let cursor;
  let safety = 0;
  do {
    const listed = await R2.list({ cursor, limit: 1000, include: ['customMetadata'] });
    for (const obj of listed.objects) {
      totalUsed += obj.size;
    }
    cursor = listed.cursor;
    safety++;
    if (safety > 100) break;
  } while (cursor);
  return totalUsed;
}

function publicFileEntry(entry) {
  return {
    name: entry.name || virtualPathName(entry.path),
    size: Number(entry.size || 0),
    uploaded: entry.uploaded || entry.updatedAt || '',
    etag: entry.etag || ''
  };
}

const d1SchemaReady = new WeakMap();

function hasMetadataStore(env) {
  return !!(env.DB || env.CLIPBOARD_KV);
}

async function ensureD1KvSchema(DB) {
  if (d1SchemaReady.get(DB)) return;
  await DB.prepare(`
    CREATE TABLE IF NOT EXISTS ${D1_KV_TABLE} (
      "key" TEXT PRIMARY KEY,
      "value" TEXT NOT NULL,
      expires_at INTEGER
    )
  `).run();
  await DB.prepare(`
    CREATE INDEX IF NOT EXISTS idx_${D1_KV_TABLE}_expires_at
      ON ${D1_KV_TABLE} (expires_at)
  `).run();
  d1SchemaReady.set(DB, true);
}

function prefixUpperBound(prefix) {
  return prefix ? prefix + '\uffff' : '\uffff';
}

function d1KvStore(DB) {
  return {
    async get(key) {
      await ensureD1KvSchema(DB);
      const row = await DB.prepare(`SELECT "value", expires_at FROM ${D1_KV_TABLE} WHERE "key" = ?`)
        .bind(key)
        .first();
      if (!row) return null;
      const expiresAt = Number(row.expires_at || 0);
      if (expiresAt && expiresAt <= Math.floor(Date.now() / 1000)) {
        await this.delete(key);
        return null;
      }
      return row.value;
    },
    async put(key, value, options = {}) {
      await ensureD1KvSchema(DB);
      const now = Math.floor(Date.now() / 1000);
      const expiresAt = options.expiration
        ? Number(options.expiration)
        : (options.expirationTtl ? now + Number(options.expirationTtl) : null);
      await DB.prepare(`
        INSERT INTO ${D1_KV_TABLE} ("key", "value", expires_at)
        VALUES (?, ?, ?)
        ON CONFLICT("key") DO UPDATE SET "value" = excluded."value", expires_at = excluded.expires_at
      `).bind(key, String(value), Number.isFinite(expiresAt) ? expiresAt : null).run();
    },
    async delete(key) {
      await ensureD1KvSchema(DB);
      await DB.prepare(`DELETE FROM ${D1_KV_TABLE} WHERE "key" = ?`).bind(key).run();
    },
    async batchDelete(keys) {
      const unique = [...new Set(keys.filter(Boolean))];
      if (!unique.length) return;
      await ensureD1KvSchema(DB);
      const BATCH_SIZE = 100;
      for (let i = 0; i < unique.length; i += BATCH_SIZE) {
        const chunk = unique.slice(i, i + BATCH_SIZE);
        const stmts = chunk.map(k =>
          DB.prepare(`DELETE FROM ${D1_KV_TABLE} WHERE "key" = ?`).bind(k)
        );
        await DB.batch(stmts);
      }
    },
    async batchGetJson(keys) {
      const unique = [...new Set(keys.filter(Boolean))];
      if (!unique.length) return new Map();
      await ensureD1KvSchema(DB);
      const now = Math.floor(Date.now() / 1000);
      const BATCH_SIZE = 100;
      const result = new Map();
      for (let i = 0; i < unique.length; i += BATCH_SIZE) {
        const chunk = unique.slice(i, i + BATCH_SIZE);
        const stmts = chunk.map(k =>
          DB.prepare(`SELECT "value", expires_at FROM ${D1_KV_TABLE} WHERE "key" = ? AND (expires_at IS NULL OR expires_at > ?)`).bind(k, now)
        );
        const results = await DB.batch(stmts);
        results.forEach((res, idx) => {
          if (res.results && res.results.length > 0) {
            try { result.set(chunk[idx], JSON.parse(res.results[0].value)); } catch {}
          }
        });
      }
      return result;
    },
    async list({ prefix = '', cursor = '', limit = 1000 } = {}) {
      await ensureD1KvSchema(DB);
      const pageSize = Math.max(1, Math.min(1000, Number(limit || 1000)));
      const offset = Math.max(0, parseInt(cursor || '0', 10) || 0);
      const now = Math.floor(Date.now() / 1000);
      const result = await DB.prepare(`
        SELECT "key" AS name
        FROM ${D1_KV_TABLE}
        WHERE "key" >= ? AND "key" < ? AND (expires_at IS NULL OR expires_at > ?)
        ORDER BY "key"
        LIMIT ? OFFSET ?
      `).bind(prefix, prefixUpperBound(prefix), now, pageSize + 1, offset).all();
      const rows = result.results || [];
      return {
        keys: rows.slice(0, pageSize).map(row => ({ name: row.name })),
        cursor: rows.length > pageSize ? String(offset + pageSize) : undefined
      };
    }
  };
}

function requireFsKv(env) {
  if (env.DB) return d1KvStore(env.DB);
  if (!env.CLIPBOARD_KV) throw new Error('DB binding is required for file path mapping');
  return env.CLIPBOARD_KV;
}

// ── Backup Directory Sync ──
// 备份目录同步：用户独立客户端的备份目录保存，用于跨设备保留同步目录

/**
 * 获取指定客户端的备份目录列表
 * @param {object} env - Worker 环境变量
 * @param {string} clientId - 客户端唯一标识
 * @returns {Promise<string[]>} 备份目录路径数组
 */
async function getBackupDirs(env, clientId) {
  if (!clientId || !hasMetadataStore(env)) return [];
  const raw = await requireFsKv(env).get(BACKUP_DIRS_PREFIX + clientId);
  if (!raw) return [];
  try {
    const dirs = JSON.parse(raw);
    return Array.isArray(dirs) ? dirs.filter(d => typeof d === 'string' && d.trim()) : [];
  } catch {
    return [];
  }
}

/**
 * 保存客户端备份目录列表（全量替换）
 * @param {object} env - Worker 环境变量
 * @param {string} clientId - 客户端唯一标识
 * @param {string[]} dirs - 备份目录路径数组
 */
async function saveBackupDirs(env, clientId, dirs) {
  if (!clientId || !hasMetadataStore(env)) return;
  const cleanDirs = Array.isArray(dirs)
    ? [...new Set(dirs.map(d => String(d || '').trim()).filter(Boolean))]
    : [];
  await requireFsKv(env).put(BACKUP_DIRS_PREFIX + clientId, JSON.stringify(cleanDirs));
}

/**
 * 添加单个备份目录到客户端列表
 * @param {object} env
 * @param {string} clientId
 * @param {string} dirPath
 * @returns {Promise<string[]>} 更新后的目录列表
 */
async function addBackupDir(env, clientId, dirPath) {
  const cleanPath = String(dirPath || '').trim();
  if (!cleanPath) throw new Error('invalid path');
  const dirs = await getBackupDirs(env, clientId);
  if (!dirs.includes(cleanPath)) {
    dirs.push(cleanPath);
    await saveBackupDirs(env, clientId, dirs);
  }
  return dirs;
}

/**
 * 移除客户端备份目录中的一个路径
 * @param {object} env
 * @param {string} clientId
 * @param {string} dirPath
 * @returns {Promise<string[]>} 更新后的目录列表
 */
async function removeBackupDir(env, clientId, dirPath) {
  const cleanPath = String(dirPath || '').trim();
  const dirs = await getBackupDirs(env, clientId);
  const newDirs = dirs.filter(d => d !== cleanPath);
  if (newDirs.length !== dirs.length) {
    await saveBackupDirs(env, clientId, newDirs);
  }
  return newDirs;
}

/**
 * 清空客户端所有备份目录
 * @param {object} env
 * @param {string} clientId
 */
async function clearBackupDirs(env, clientId) {
  if (!clientId || !hasMetadataStore(env)) return;
  await requireFsKv(env).delete(BACKUP_DIRS_PREFIX + clientId);
}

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

function virtualPathName(path = '') {
  return normalizeVirtualPath(path).split('/').filter(Boolean).pop() || '';
}

function virtualParentPath(path = '') {
  const parts = normalizeVirtualPath(path).split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

function joinVirtualPath(base, name) {
  const cleanBase = normalizeVirtualPath(base);
  const cleanName = normalizeVirtualPath(name);
  if (!cleanBase) return cleanName;
  if (!cleanName) return cleanBase;
  return cleanBase + '/' + cleanName;
}

function isVirtualChildPath(path, parent) {
  const cleanPath = normalizeVirtualPath(path);
  const cleanParent = normalizeVirtualPath(parent);
  return !!cleanParent && cleanPath.startsWith(cleanParent + '/');
}

function fileEntryKey(path = '') {
  return FS_FILE_PREFIX + normalizeVirtualPath(path);
}

function folderEntryKey(path = '') {
  return FS_FOLDER_PREFIX + normalizeVirtualPath(path);
}

function directoryIndexKey(path = '') {
  return FS_DIR_PREFIX + normalizeVirtualPath(path);
}

async function kvGetJson(env, key) {
  const raw = await requireFsKv(env).get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function kvPutJson(env, key, data, options) {
  await requireFsKv(env).put(key, JSON.stringify(data), options);
}

async function kvGetRaw(env, key) {
  return requireFsKv(env).get(key);
}

async function kvPutRaw(env, key, value, options) {
  await requireFsKv(env).put(key, value, options);
}

async function kvDelete(env, key) {
  await requireFsKv(env).delete(key);
}

async function kvListKeys(env, prefix) {
  const keys = [];
  let cursor;
  let safety = 0;
  do {
    const listed = await requireFsKv(env).list({ prefix, cursor, limit: 1000 });
    keys.push(...(listed.keys || []).map(item => item.name));
    cursor = listed.cursor;
    safety++;
    if (safety > 1000) throw new Error('too many metadata list pages');
  } while (cursor);
  return keys;
}

function shareEntryKey(id = '') {
  return SHARE_LINK_PREFIX + String(id || '').trim();
}

function normalizeShareId(id = '') {
  const clean = String(id || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(clean) ? clean : '';
}

function requestedShareId(value) {
  if (!String(value || '').trim()) return crypto.randomUUID().replace(/-/g, '');
  const id = normalizeShareId(value);
  if (!id) throw new Error('分享后缀须为 1–64 位英文字母、数字、下划线或短横线，且以字母或数字开头');
  return id;
}

// D1's primary key makes suffix reservation atomic, including concurrent creates.
async function insertShare(env, share, previousId = '') {
  const normalized = normalizeShareRecord({ ...share, updatedAt: new Date().toISOString() });
  if (!normalized) throw new Error('invalid share');
  if (env.DB) {
    await ensureD1KvSchema(env.DB);
    const insert = env.DB.prepare(`INSERT INTO ${D1_KV_TABLE} ("key", "value", expires_at) VALUES (?, ?, NULL)`)
      .bind(shareEntryKey(normalized.id), JSON.stringify(normalized));
    try {
      if (previousId) {
        await env.DB.batch([insert, env.DB.prepare(`DELETE FROM ${D1_KV_TABLE} WHERE "key" = ?`).bind(shareEntryKey(previousId))]);
      } else {
        await insert.run();
      }
    } catch (err) {
      if (await getShare(env, normalized.id)) throw new Error('分享后缀已被使用，请更换');
      throw err;
    }
  } else {
    if (await getShare(env, normalized.id)) throw new Error('分享后缀已被使用，请更换');
    await saveShare(env, normalized);
    if (previousId) await deleteShare(env, previousId);
  }
}

function shareAuthCookieName(id = '') {
  return SHARE_AUTH_COOKIE_PREFIX + normalizeShareId(id);
}

function shareNeedsPassword(share) {
  return !!share?.passwordHash;
}

function parseShareExpiresAt(value, ttlSeconds) {
  if (value) {
    const ts = Date.parse(value);
    if (!Number.isFinite(ts)) throw new Error('invalid expiresAt');
    return new Date(ts).toISOString();
  }
  const ttl = Number(ttlSeconds || 0);
  if (ttl > 0) return new Date(Date.now() + ttl * 1000).toISOString();
  return '';
}

function parseShareMaxAccesses(value) {
  const max = Number(value || 0);
  if (!max) return 0;
  if (!Number.isInteger(max) || max < 1) throw new Error('invalid maxAccesses');
  return max;
}

function normalizeShareRecord(data) {
  if (!data || data.type !== 'share') return null;
  const id = normalizeShareId(data.id);
  const path = normalizeVirtualPath(data.path || '');
  const targetType = data.targetType === 'folder' ? 'folder' : 'file';
  if (!id || !path) return null;
  return {
    type: 'share',
    id,
    path,
    targetType,
    passwordHash: String(data.passwordHash || ''),
    expiresAt: String(data.expiresAt || ''),
    maxAccesses: Math.max(0, Number(data.maxAccesses || 0) || 0),
    accessCount: Math.max(0, Number(data.accessCount || 0) || 0),
    passwordSalt: String(data.passwordSalt || id),
    createdAt: String(data.createdAt || ''),
    updatedAt: String(data.updatedAt || '')
  };
}

function publicShare(share) {
  const normalized = normalizeShareRecord(share);
  if (!normalized) return null;
  return {
    id: normalized.id,
    path: normalized.path,
    targetType: normalized.targetType,
    hasPassword: shareNeedsPassword(normalized),
    expiresAt: normalized.expiresAt,
    maxAccesses: normalized.maxAccesses,
    accessCount: normalized.accessCount,
    createdAt: normalized.createdAt,
    updatedAt: normalized.updatedAt,
    url: '/s/' + normalized.id,
    downloadUrl: normalized.targetType === 'file' && !shareNeedsPassword(normalized) ? shareDownloadHref(normalized) : '',
    inactiveReason: shareInactiveReason(normalized)
  };
}

async function getShare(env, id) {
  const cleanId = normalizeShareId(id);
  if (!cleanId) return null;
  return normalizeShareRecord(await kvGetJson(env, shareEntryKey(cleanId)));
}

async function saveShare(env, share) {
  const normalized = normalizeShareRecord(share);
  if (!normalized) throw new Error('invalid share');
  await kvPutJson(env, shareEntryKey(normalized.id), {
    ...normalized,
    updatedAt: new Date().toISOString()
  });
}

async function deleteShare(env, id) {
  const cleanId = normalizeShareId(id);
  if (!cleanId) return false;
  await kvDelete(env, shareEntryKey(cleanId));
  return true;
}

async function listShares(env, filterPath = '') {
  const keys = await kvListKeys(env, SHARE_LINK_PREFIX);
  const shares = (await Promise.all(keys.map(key => kvGetJson(env, key))))
    .map(normalizeShareRecord)
    .filter(Boolean);
  const cleanFilter = normalizeVirtualPath(filterPath || '');
  return shares
    .filter(share => !cleanFilter || share.path === cleanFilter)
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

// ── Agent API Keys（AI Agent 接入）──
const AGENT_KEY_PREFIX = 'r2drive:agentkey:';
const AGENT_KEY_ENC_SALT = 'r2drive-agent-key-salt-v1';
const AGENT_KEY_ENC_INFO = 'r2drive agent key secret v1';

function bytesToB64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s);
}

function b64ToBytes(b64) {
  const s = atob(String(b64 || ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// 用环境密钥（优先 AGENT_KEY_SECRET，其次访问密码）HKDF 派生 AES-GCM 密钥，
// 让密钥明文可安全地回显给已登录用户，而不是只存一次性哈希
async function agentKeyCipherKey(env) {
  const material = String(env.AGENT_KEY_SECRET || env.ACCESS_PASSWORD || env.STORAGE_NODE_TOKEN || 'r2drive-agent-key-local');
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(material), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode(AGENT_KEY_ENC_SALT), info: enc.encode(AGENT_KEY_ENC_INFO) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptAgentSecret(env, plaintext) {
  const key = await agentKeyCipherKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(String(plaintext || '')));
  const combined = new Uint8Array(iv.length + ct.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ct), iv.length);
  return bytesToB64(combined);
}

async function decryptAgentSecret(env, payload) {
  try {
    const raw = b64ToBytes(payload);
    if (raw.length < 13) return '';
    const key = await agentKeyCipherKey(env);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12));
    return new TextDecoder().decode(plain);
  } catch (_) {
    return '';
  }
}

function agentKeyPublic(record) {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    scope: normalizeVirtualPath(record.scope || ''),
    permissions: normalizeAgentPermissions(record.permissions),
    createdAt: record.createdAt || '',
    lastUsedAt: record.lastUsedAt || null,
    revoked: !!record.revoked,
    revealable: !!record.enc
  };
}

// 密钥权限模型：scope（文件夹前缀，空=整个云盘）+ permissions（read / write）
function normalizeAgentPermissions(value) {
  const list = Array.isArray(value) ? value.filter(p => p === 'read' || p === 'write') : [];
  const unique = Array.from(new Set(list));
  if (!unique.length) return ['read', 'write'];
  if (unique.includes('write') && !unique.includes('read')) unique.push('read');
  return unique.sort();
}

function normalizeAgentScope(value) {
  const clean = normalizeVirtualPath(value || '');
  return clean;
}

function agentKeyCan(record, action) {
  return normalizeAgentPermissions(record && record.permissions).includes(action);
}

// 路径是否落在密钥授权范围内；scope 为空表示整个云盘
function agentKeyPathAllowed(record, path) {
  const scope = normalizeAgentScope(record && record.scope);
  if (!scope) return true;
  const clean = normalizeVirtualPath(path || '');
  return clean === scope || clean.startsWith(scope + '/');
}

// 请求路径归一化：空路径落到密钥根目录
function agentKeyTargetPath(record, requested) {
  const clean = normalizeVirtualPath(requested || '');
  return clean || normalizeAgentScope(record && record.scope);
}

function agentKeyScopeError(scope) {
  return jsonResponse({
    ok: false,
    error: 'out_of_scope',
    message: '该 API Key 仅允许访问 /' + scope + ' 及其子目录，此路径超出授权范围。请停止操作并告知用户。'
  }, 403);
}

function agentKeyReadOnlyError() {
  return jsonResponse({
    ok: false,
    error: 'read_only',
    message: '该 API Key 为只读权限，只允许浏览与下载，禁止上传、新建、重命名或删除。'
  }, 403);
}

async function listAgentKeys(env) {
  const keys = await kvListKeys(env, AGENT_KEY_PREFIX);
  const records = (await Promise.all(keys.map(key => kvGetJson(env, key)))).filter(Boolean);
  return records.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).map(agentKeyPublic);
}

async function createAgentKey(env, name, options = {}) {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const rawKey = 'rcd_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  const record = {
    id: 'ak-' + crypto.randomUUID(),
    name: String(name || '').trim().slice(0, 40) || 'Agent Key',
    hash: await sha256Hex(rawKey),
    prefix: rawKey.slice(0, 12),
    enc: await encryptAgentSecret(env, rawKey),
    scope: normalizeAgentScope(options.scope),
    permissions: normalizeAgentPermissions(options.permissions),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    revoked: false
  };
  await kvPutJson(env, AGENT_KEY_PREFIX + record.id, record);
  return { record, rawKey };
}

async function getAgentKeyRecord(env, id) {
  if (!id) return null;
  const record = await kvGetJson(env, AGENT_KEY_PREFIX + String(id));
  return record || null;
}

// 为旧版（只存哈希、无密文）密钥重新生成明文并加密保存，id 与名称不变
async function rotateAgentKey(env, id) {
  const key = AGENT_KEY_PREFIX + String(id || '');
  const record = await kvGetJson(env, key);
  if (!record) return null;
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const rawKey = 'rcd_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  record.hash = await sha256Hex(rawKey);
  record.prefix = rawKey.slice(0, 12);
  record.enc = await encryptAgentSecret(env, rawKey);
  record.lastUsedAt = null;
  record.rotatedAt = new Date().toISOString();
  await kvPutJson(env, key, record);
  return { record, rawKey };
}

async function revokeAgentKey(env, id) {
  const key = AGENT_KEY_PREFIX + String(id || '');
  const record = await kvGetJson(env, key);
  if (!record) return false;
  record.revoked = true;
  await kvPutJson(env, key, record);
  return true;
}

async function deleteAgentKey(env, id) {
  const key = AGENT_KEY_PREFIX + String(id || '');
  const record = await kvGetJson(env, key);
  if (!record) return false;
  await kvDelete(env, key);
  return true;
}

async function purgeRevokedAgentKeys(env) {
  const keys = await kvListKeys(env, AGENT_KEY_PREFIX);
  let removed = 0;
  for (const k of keys) {
    const record = await kvGetJson(env, k);
    if (record && record.revoked) { await kvDelete(env, k); removed++; }
  }
  return removed;
}

async function authenticateAgentKey(request, env) {
  let presented = String(request.headers.get('X-API-Key') || '').trim();
  if (!presented) {
    const auth = String(request.headers.get('Authorization') || '');
    if (auth.startsWith('Bearer ')) presented = auth.slice(7).trim();
  }
  if (!presented) return null;
  const hash = await sha256Hex(presented);
  const keys = await kvListKeys(env, AGENT_KEY_PREFIX);
  for (const k of keys) {
    const record = await kvGetJson(env, k);
    if (record && !record.revoked && record.hash === hash) {
      record.lastUsedAt = new Date().toISOString();
      try { await kvPutJson(env, k, record); } catch (_) {}
      return record;
    }
  }
  return null;
}

async function getShareTargetType(env, path) {
  const clean = assertVirtualPath(path);
  if (await getFileEntry(env, clean)) return 'file';
  if (await getFolderEntry(env, clean)) return 'folder';
  throw new Error('not found');
}

async function hashSharePassword(password, id, env) {
  const secret = env.ACCESS_PASSWORD || env.STORAGE_NODE_TOKEN || '';
  const payload = `share-password:v1:${id}:${String(password || '')}`;
  return secret ? hmacHex(secret, payload) : sha256Hex(payload);
}

async function verifySharePassword(share, password, env) {
  if (!shareNeedsPassword(share)) return true;
  const expected = await hashSharePassword(password, share.passwordSalt || share.id, env);
  return constantTimeEqual(expected, share.passwordHash);
}

async function createShare(env, body = {}) {
  const cleanPath = assertVirtualPath(body.path || '');
  const targetType = await getShareTargetType(env, cleanPath);
  const id = requestedShareId(body.suffix);
  const now = new Date().toISOString();
  const password = String(body.password || '');
  const expiresAt = parseShareExpiresAt(body.expiresAt, body.ttlSeconds);
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) throw new Error('expiresAt must be in the future');
  const share = {
    type: 'share',
    id,
    path: cleanPath,
    targetType,
    passwordHash: password ? await hashSharePassword(password, id, env) : '',
    passwordSalt: id,
    expiresAt,
    maxAccesses: parseShareMaxAccesses(body.maxAccesses),
    accessCount: 0,
    createdAt: now,
    updatedAt: now
  };
  await insertShare(env, share);
  return normalizeShareRecord(share);
}

async function updateShare(env, id, body = {}) {
  const share = await getShare(env, id);
  if (!share) throw new Error('not found');
  const updated = { ...share };
  if (Object.prototype.hasOwnProperty.call(body, 'suffix')) {
    updated.id = requestedShareId(body.suffix);
  }

  if (Object.prototype.hasOwnProperty.call(body, 'expiresAt') || Object.prototype.hasOwnProperty.call(body, 'ttlSeconds')) {
    const expiresAt = parseShareExpiresAt(body.expiresAt, body.ttlSeconds);
    if (expiresAt && Date.parse(expiresAt) <= Date.now()) throw new Error('expiresAt must be in the future');
    updated.expiresAt = expiresAt;
  }

  if (Object.prototype.hasOwnProperty.call(body, 'maxAccesses')) {
    updated.maxAccesses = parseShareMaxAccesses(body.maxAccesses);
  }

  if (body.passwordMode === 'clear') {
    updated.passwordHash = '';
  } else if (body.passwordMode === 'set' || String(body.password || '')) {
    const password = String(body.password || '');
    if (!password) throw new Error('missing password');
    updated.passwordSalt = updated.passwordSalt || updated.id;
    updated.passwordHash = await hashSharePassword(password, updated.passwordSalt, env);
  }

  if (body.resetAccessCount === true) updated.accessCount = 0;
  if (updated.id !== share.id) await insertShare(env, updated, share.id);
  else await saveShare(env, updated);
  return getShare(env, updated.id);
}

async function refreshShareLink(env, id) {
  const share = await getShare(env, id);
  if (!share) throw new Error('not found');
  const now = new Date().toISOString();
  const refreshed = {
    ...share,
    id: crypto.randomUUID().replace(/-/g, ''),
    passwordSalt: share.passwordSalt || share.id,
    accessCount: 0,
    createdAt: now,
    updatedAt: now
  };
  await insertShare(env, refreshed, share.id);
  return getShare(env, refreshed.id);
}

function shareInactiveReason(share) {
  if (!share) return 'not_found';
  if (share.expiresAt) {
    const expiresAt = Date.parse(share.expiresAt);
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return 'expired';
  }
  if (share.maxAccesses && share.accessCount >= share.maxAccesses) return 'access_limit';
  return '';
}

async function consumeShareAccess(env, share) {
  const reason = shareInactiveReason(share);
  if (reason) throw new Error(reason);
  const updated = {
    ...share,
    accessCount: Math.max(0, Number(share.accessCount || 0)) + 1,
    updatedAt: new Date().toISOString()
  };
  await saveShare(env, updated);
  return normalizeShareRecord(updated);
}

function shareTokenSecret(env, share) {
  return env.ACCESS_PASSWORD || env.STORAGE_NODE_TOKEN || share.passwordHash || share.id;
}

async function generateShareAccessToken(share, env) {
  const t = Date.now();
  const n = crypto.randomUUID().replace(/-/g, '');
  const version = share.updatedAt || share.createdAt || '';
  const payload = `share-auth:v1:${share.id}:${version}:${t}:${n}`;
  const s = await hmacHex(shareTokenSecret(env, share), payload);
  return btoa(JSON.stringify({ v: 1, id: share.id, t, n, s }));
}

async function verifyShareAccessToken(token, share, env) {
  try {
    if (!token || !shareNeedsPassword(share)) return false;
    const { v, id, t, n, s } = JSON.parse(atob(token));
    const issuedAt = Number(t);
    const now = Date.now();
    if (v !== 1 || id !== share.id) return false;
    if (!Number.isFinite(issuedAt) || issuedAt > now + SESSION_FUTURE_SKEW_MS) return false;
    if (now - issuedAt > SESSION_DURATION) return false;
    if (!/^[a-f0-9]{64}$/i.test(String(s || ''))) return false;
    if (!/^[a-f0-9]{32,64}$/i.test(String(n || ''))) return false;
    const version = share.updatedAt || share.createdAt || '';
    const payload = `share-auth:v1:${share.id}:${version}:${issuedAt}:${n}`;
    const expected = await hmacHex(shareTokenSecret(env, share), payload);
    return constantTimeEqual(String(s).toLowerCase(), expected);
  } catch {
    return false;
  }
}

async function hasShareAccess(request, env, share) {
  if (!shareNeedsPassword(share)) return true;
  return verifyShareAccessToken(getCookie(request, shareAuthCookieName(share.id)), share, env);
}

function shareCookieMaxAge(share) {
  let seconds = Math.floor(SESSION_DURATION / 1000);
  if (share?.expiresAt) {
    const expiresAt = Date.parse(share.expiresAt);
    if (Number.isFinite(expiresAt)) seconds = Math.min(seconds, Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)));
  }
  return Math.max(0, seconds);
}

function shareTargetPath(share, subPath = '') {
  const relative = assertVirtualPath(subPath || '', { allowRoot: true });
  if (share.targetType === 'file') {
    if (relative) throw new Error('invalid share path');
    return share.path;
  }
  return joinVirtualPath(share.path, relative);
}

function normalizeDirectoryIndex(index, path = '') {
  const clean = assertVirtualPath(path, { allowRoot: true });
  const folderNames = new Set(Array.isArray(index?.folders) ? index.folders.map(normalizeVirtualPath).filter(name => name && !name.includes('/')) : []);
  const fileMap = new Map();
  if (Array.isArray(index?.files)) {
    for (const file of index.files) {
      const name = normalizeVirtualPath(file?.name || '');
      if (!name || name.includes('/')) continue;
      fileMap.set(name, {
        name,
        size: Number(file.size || 0),
        uploaded: file.uploaded || '',
        etag: file.etag || ''
      });
    }
  }
  return {
    version: 1,
    path: clean,
    folders: [...folderNames].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    files: [...fileMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
    updatedAt: index?.updatedAt || new Date().toISOString()
  };
}

async function putDirectoryIndex(env, path, index) {
  const clean = assertVirtualPath(path, { allowRoot: true });
  await kvPutJson(env, directoryIndexKey(clean), normalizeDirectoryIndex({
    ...index,
    updatedAt: new Date().toISOString()
  }, clean));
}

async function rebuildDirectoryIndexFromKv(env, path = '') {
  const clean = assertVirtualPath(path, { allowRoot: true });
  const folderPrefix = FS_FOLDER_PREFIX + (clean ? clean + '/' : '');
  const filePrefix = FS_FILE_PREFIX + (clean ? clean + '/' : '');

  const folderNames = new Set();
  for (const key of await kvListKeys(env, folderPrefix)) {
    const relative = key.slice(folderPrefix.length);
    if (relative && !relative.includes('/')) folderNames.add(relative);
  }

  const fileKeys = [];
  for (const key of await kvListKeys(env, filePrefix)) {
    const relative = key.slice(filePrefix.length);
    if (relative && !relative.includes('/')) fileKeys.push(key);
  }

  const files = (await Promise.all(fileKeys.map(key => kvGetJson(env, key))))
    .filter(entry => entry?.type === 'file')
    .map(publicFileEntry);

  const index = normalizeDirectoryIndex({ folders: [...folderNames], files }, clean);
  await putDirectoryIndex(env, clean, index);
  return index;
}

async function getDirectoryIndex(env, path = '') {
  const clean = assertVirtualPath(path, { allowRoot: true });
  const index = await kvGetJson(env, directoryIndexKey(clean));
  if (index?.version === 1) return normalizeDirectoryIndex(index, clean);
  return rebuildDirectoryIndexFromKv(env, clean);
}

async function mutateDirectoryIndex(env, path, mutator) {
  const clean = assertVirtualPath(path, { allowRoot: true });
  const index = await getDirectoryIndex(env, clean);
  mutator(index);
  await putDirectoryIndex(env, clean, index);
}

async function addFolderToDirectoryIndex(env, folderPath) {
  const clean = assertVirtualPath(folderPath);
  const parent = virtualParentPath(clean);
  const name = virtualPathName(clean);
  await mutateDirectoryIndex(env, parent, index => {
    if (!index.folders.includes(name)) index.folders.push(name);
  });
  if (!await kvGetJson(env, directoryIndexKey(clean))) {
    await putDirectoryIndex(env, clean, { folders: [], files: [] });
  }
}

async function removeFolderFromDirectoryIndex(env, folderPath) {
  const clean = assertVirtualPath(folderPath);
  const parent = virtualParentPath(clean);
  const name = virtualPathName(clean);
  await mutateDirectoryIndex(env, parent, index => {
    index.folders = index.folders.filter(item => item !== name);
  });
}

async function addFileToDirectoryIndex(env, entry) {
  const clean = assertVirtualPath(entry.path);
  const parent = virtualParentPath(clean);
  const file = publicFileEntry({ ...entry, path: clean });
  await mutateDirectoryIndex(env, parent, index => {
    index.files = index.files.filter(item => item.name !== file.name);
    index.files.push(file);
  });
}

async function removeFileFromDirectoryIndex(env, filePath) {
  const clean = assertVirtualPath(filePath);
  const parent = virtualParentPath(clean);
  const name = virtualPathName(clean);
  await mutateDirectoryIndex(env, parent, index => {
    index.files = index.files.filter(item => item.name !== name);
  });
}

async function deleteDirectoryIndex(env, path) {
  const clean = assertVirtualPath(path);
  await requireFsKv(env).delete(directoryIndexKey(clean));
}

async function removeDeletedItemsFromParentIndexes(env, filePaths = [], folderPaths = []) {
  const updates = new Map();
  const getUpdate = path => {
    const clean = assertVirtualPath(path, { allowRoot: true });
    if (!updates.has(clean)) updates.set(clean, { files: new Set(), folders: new Set() });
    return updates.get(clean);
  };

  for (const filePath of filePaths) {
    const clean = assertVirtualPath(filePath);
    getUpdate(virtualParentPath(clean)).files.add(virtualPathName(clean));
  }

  const folderSet = new Set(folderPaths.map(path => assertVirtualPath(path)));
  for (const folderPath of folderSet) {
    const parent = virtualParentPath(folderPath);
    if (folderSet.has(parent)) continue;
    getUpdate(parent).folders.add(virtualPathName(folderPath));
  }

  await mapWithConcurrency([...updates.entries()], 8, async ([parent, change]) => {
    await mutateDirectoryIndex(env, parent, index => {
      if (change.files.size) index.files = index.files.filter(item => !change.files.has(item.name));
      if (change.folders.size) index.folders = index.folders.filter(item => !change.folders.has(item));
    });
  });
}

async function getFileEntry(env, path) {
  const clean = assertVirtualPath(path);
  const entry = await kvGetJson(env, fileEntryKey(clean));
  return entry?.type === 'file' && entry.storageKey ? { ...entry, path: clean, name: entry.name || virtualPathName(clean) } : null;
}

async function getFolderEntry(env, path) {
  const clean = assertVirtualPath(path, { allowRoot: true });
  if (!clean) return { type: 'folder', path: '', name: '', createdAt: '' };
  const entry = await kvGetJson(env, folderEntryKey(clean));
  return entry?.type === 'folder' ? { ...entry, path: clean, name: entry.name || virtualPathName(clean) } : null;
}

async function ensureFolderHierarchy(env, folderPath = '') {
  const clean = assertVirtualPath(folderPath, { allowRoot: true });
  if (!clean) return;
  const parts = clean.split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current = current ? current + '/' + part : part;
    if (await getFileEntry(env, current)) throw new Error('parent path is a file');
    const existing = await getFolderEntry(env, current);
    if (!existing) {
      const now = new Date().toISOString();
      await kvPutJson(env, folderEntryKey(current), {
        type: 'folder',
        path: current,
        name: virtualPathName(current),
        createdAt: now,
        updatedAt: now
      });
      await addFolderToDirectoryIndex(env, current);
    }
  }
}

async function putFolderEntry(env, path) {
  const clean = assertVirtualPath(path);
  if (await getFileEntry(env, clean)) throw new Error('path exists as file');
  await ensureFolderHierarchy(env, virtualParentPath(clean));
  const now = new Date().toISOString();
  const existing = await getFolderEntry(env, clean);
  await kvPutJson(env, folderEntryKey(clean), {
    type: 'folder',
    path: clean,
    name: virtualPathName(clean),
    createdAt: existing?.createdAt || now,
    updatedAt: now
  });
  await addFolderToDirectoryIndex(env, clean);
}

function manifestSizeFromMetadata(meta) {
  const manifestSize = meta?.customMetadata?.r2driveSize ? parseInt(meta.customMetadata.r2driveSize, 10) : null;
  return Number.isFinite(manifestSize) ? manifestSize : null;
}

function fileEntryFromR2Meta(path, storageKey, meta, overrides = {}) {
  const clean = assertVirtualPath(path);
  const size = Number.isFinite(Number(overrides.size))
    ? Number(overrides.size)
    : (manifestSizeFromMetadata(meta) ?? Number(meta?.size || 0));
  const uploaded = overrides.uploaded || (meta?.uploaded ? new Date(meta.uploaded).toISOString() : new Date().toISOString());
  return {
    type: 'file',
    path: clean,
    name: virtualPathName(clean),
    storageKey,
    size,
    uploaded,
    contentType: overrides.contentType || meta?.httpMetadata?.contentType || getMimeType(clean),
    etag: overrides.etag || meta?.etag || '',
    storageType: overrides.storageType || (hasManifestMetadata(meta) ? 'distributed' : 'r2'),
    createdAt: overrides.createdAt || uploaded,
    updatedAt: new Date().toISOString()
  };
}

async function putFileEntry(env, entry) {
  const clean = assertVirtualPath(entry.path);
  if (await getFolderEntry(env, clean)) throw new Error('path exists as folder');
  await ensureFolderHierarchy(env, virtualParentPath(clean));
  const stored = {
    ...entry,
    type: 'file',
    path: clean,
    name: virtualPathName(clean),
    updatedAt: new Date().toISOString()
  };
  await kvPutJson(env, fileEntryKey(clean), stored);
  await addFileToDirectoryIndex(env, stored);
}

function safeStorageName(name = 'file') {
  const clean = String(name || 'file')
    .replace(/[\/\\\u0000-\u001F]/g, '_')
    .replace(/^\.{1,2}$/, '_')
    .trim();
  return (clean || 'file').slice(0, 160);
}

async function hasStorageReference(env, storageKey, excludingPaths = new Set()) {
  if (!storageKey) return false;
  const DB = env.DB;
  if (DB) {
    await ensureD1KvSchema(DB);
    const now = Math.floor(Date.now() / 1000);
    const bound = prefixUpperBound(FS_FILE_PREFIX);
    if (excludingPaths.size === 0) {
      const row = await DB.prepare(
        `SELECT 1 FROM ${D1_KV_TABLE} WHERE "key" >= ? AND "key" < ? AND json_extract("value", '$.storageKey') = ? AND (expires_at IS NULL OR expires_at > ?) LIMIT 1`
      ).bind(FS_FILE_PREFIX, bound, storageKey, now).first();
      return !!row;
    }
    const result = await DB.prepare(
      `SELECT "key" FROM ${D1_KV_TABLE} WHERE "key" >= ? AND "key" < ? AND json_extract("value", '$.storageKey') = ? AND (expires_at IS NULL OR expires_at > ?)`
    ).bind(FS_FILE_PREFIX, bound, storageKey, now).all();
    for (const row of (result.results || [])) {
      const path = row.key.startsWith(FS_FILE_PREFIX) ? row.key.slice(FS_FILE_PREFIX.length) : '';
      if (path && !excludingPaths.has(normalizeVirtualPath(path))) return true;
    }
    return false;
  }
  const entries = await listAllFileEntries(env, '');
  for (const entry of entries) {
    if (entry?.storageKey === storageKey && !excludingPaths.has(normalizeVirtualPath(entry.path))) {
      return true;
    }
  }
  return false;
}

async function findReferencedStorageKeysD1(env, storageKeys) {
  if (!storageKeys.length) return new Set();
  const DB = env.DB;
  if (!DB) {
    const allEntries = await listAllFileEntries(env, '');
    const referenced = new Set();
    const keySet = new Set(storageKeys);
    for (const entry of allEntries) {
      if (entry?.storageKey && keySet.has(entry.storageKey)) referenced.add(entry.storageKey);
    }
    return referenced;
  }
  await ensureD1KvSchema(DB);
  const now = Math.floor(Date.now() / 1000);
  const bound = prefixUpperBound(FS_FILE_PREFIX);
  const referenced = new Set();
  const BATCH_SIZE = 50;
  for (let i = 0; i < storageKeys.length; i += BATCH_SIZE) {
    const chunk = storageKeys.slice(i, i + BATCH_SIZE);
    const statements = chunk.map(sk =>
      DB.prepare(
        `SELECT 1 FROM ${D1_KV_TABLE} WHERE "key" >= ? AND "key" < ? AND json_extract("value", '$.storageKey') = ? AND (expires_at IS NULL OR expires_at > ?) LIMIT 1`
      ).bind(FS_FILE_PREFIX, bound, sk, now)
    );
    const results = await DB.batch(statements);
    results.forEach((result, idx) => {
      if (result.results && result.results.length > 0) referenced.add(chunk[idx]);
    });
  }
  return referenced;
}

async function createStorageKeyForPath(env, R2, logicalPath, prefix = 'file') {
  const baseName = safeStorageName(virtualPathName(logicalPath) || prefix);
  if (!await R2.head(baseName) && !await hasStorageReference(env, baseName)) return baseName;

  for (let i = 0; i < 10; i++) {
    const id = crypto.randomUUID().replace(/-/g, '');
    const key = safeStorageName(prefix + '_' + id + '_' + baseName);
    if (!await R2.head(key) && !await hasStorageReference(env, key)) return key;
  }
  return safeStorageName(prefix + '_' + Date.now() + '_' + baseName);
}

async function cleanupUnreferencedStorage(env, R2, entry) {
  if (!entry?.storageKey) return;
  if (await hasStorageReference(env, entry.storageKey)) return;
  await cleanupStorageEntry(env, R2, entry);
}

async function cleanupStorageEntry(env, R2, entry) {
  if (!entry?.storageKey) return;
  const obj = await R2.get(entry.storageKey);
  const manifest = await readManifestObject(obj);
  if (isManifestFile(manifest)) await deleteManifestParts(manifest, env);
  await R2.delete(entry.storageKey);
}

async function replaceFileEntry(env, R2, entry) {
  const clean = assertVirtualPath(entry.path);
  const existing = await getFileEntry(env, clean);
  await putFileEntry(env, entry);
  if (existing && existing.storageKey !== entry.storageKey) {
    await cleanupUnreferencedStorage(env, R2, existing);
  }
}

async function listDirectory(env, path = '') {
  const clean = assertVirtualPath(path, { allowRoot: true });
  const index = await getDirectoryIndex(env, clean);
  return {
    folders: index.folders,
    files: index.files
  };
}

async function listAllFileEntries(env, folderPath = '') {
  const clean = assertVirtualPath(folderPath, { allowRoot: true });
  const index = await getDirectoryIndex(env, clean);
  const directFiles = await Promise.all(index.files.map(file => getFileEntry(env, joinVirtualPath(clean, file.name))));
  const nestedGroups = await mapWithConcurrency(index.folders, 8, folder => listAllFileEntries(env, joinVirtualPath(clean, folder)));
  const nestedFiles = nestedGroups.flat();
  return [
    ...directFiles.filter(Boolean),
    ...nestedFiles
  ].map(entry => ({ ...entry, path: normalizeVirtualPath(entry.path), name: entry.name || virtualPathName(entry.path) }));
}

async function listFolderPaths(env, folderPath = '') {
  const clean = assertVirtualPath(folderPath, { allowRoot: true });
  const index = await getDirectoryIndex(env, clean);
  const folderGroups = await mapWithConcurrency(index.folders, 8, async folder => {
    const childPath = joinVirtualPath(clean, folder);
    return [childPath, ...await listFolderPaths(env, childPath)];
  });
  return folderGroups.flat();
}

async function getVirtualPathSource(env, path, allowMissing = false) {
  const clean = assertVirtualPath(path, { allowRoot: true });
  if (!clean) {
    if (allowMissing) return { type: 'missing', path: '', files: [], folders: [] };
    throw new Error('invalid path');
  }

  const file = await getFileEntry(env, clean);
  if (file) return { type: 'file', path: clean, file, files: [file], folders: [] };

  const folder = await getFolderEntry(env, clean);
  const files = await listAllFileEntries(env, clean);
  const childFolders = await listFolderPaths(env, clean);
  if (folder || files.length || childFolders.length) {
    return { type: 'folder', path: clean, folders: [clean, ...childFolders], files };
  }

  if (allowMissing) return { type: 'missing', path: clean, files: [], folders: [] };
  throw new Error('not found');
}

function assertVirtualOperationAllowed(source, to) {
  const cleanTo = assertVirtualPath(to);
  if (cleanTo === source.path) throw new Error('source and destination are the same');
  if (source.type === 'folder' && isVirtualChildPath(cleanTo, source.path)) {
    throw new Error('cannot copy or move a folder into itself');
  }
  return cleanTo;
}

function rebaseVirtualPath(path, fromRoot, toRoot) {
  const cleanPath = normalizeVirtualPath(path);
  const cleanFrom = normalizeVirtualPath(fromRoot);
  const cleanTo = normalizeVirtualPath(toRoot);
  const relative = cleanPath === cleanFrom ? '' : cleanPath.slice(cleanFrom.length + 1);
  return joinVirtualPath(cleanTo, relative);
}

async function copyVirtualPath(env, R2, from, to) {
  const source = await getVirtualPathSource(env, from);
  const target = assertVirtualOperationAllowed(source, to);

  if (source.type === 'file') {
    if (await getFolderEntry(env, target)) throw new Error('destination is a folder');
    await replaceFileEntry(env, R2, {
      ...source.file,
      path: target,
      name: virtualPathName(target),
      copiedAt: new Date().toISOString()
    });
    return { type: 'file', copied: 1 };
  }

  if (await getFileEntry(env, target)) throw new Error('destination is a file');
  await putFolderEntry(env, target);

  const folders = source.folders
    .map(folder => rebaseVirtualPath(folder, source.path, target))
    .filter(folder => folder !== target)
    .sort((a, b) => a.length - b.length);
  for (const folder of folders) await putFolderEntry(env, folder);

  for (const file of source.files) {
    const targetPath = rebaseVirtualPath(file.path, source.path, target);
    if (await getFolderEntry(env, targetPath)) throw new Error('destination is a folder');
    await replaceFileEntry(env, R2, {
      ...file,
      path: targetPath,
      name: virtualPathName(targetPath),
      copiedAt: new Date().toISOString()
    });
  }

  return { type: 'folder', copied: source.files.length };
}

async function moveVirtualPath(env, R2, from, to) {
  const source = await getVirtualPathSource(env, from);
  const target = assertVirtualOperationAllowed(source, to);

  if (source.type === 'file') {
    if (await getFolderEntry(env, target)) throw new Error('destination is a folder');
    const overwritten = await getFileEntry(env, target);
    await putFileEntry(env, {
      ...source.file,
      path: target,
      name: virtualPathName(target),
      movedAt: new Date().toISOString()
    });
    await requireFsKv(env).delete(fileEntryKey(source.path));
    await removeFileFromDirectoryIndex(env, source.path);
    if (overwritten && overwritten.storageKey !== source.file.storageKey) {
      await cleanupUnreferencedStorage(env, R2, overwritten);
    }
    return { type: 'file', moved: 1 };
  }

  if (await getFileEntry(env, target)) throw new Error('destination is a file');

  const overwritten = [];
  await putFolderEntry(env, target);
  const folders = source.folders
    .map(folder => rebaseVirtualPath(folder, source.path, target))
    .filter(folder => folder !== target)
    .sort((a, b) => a.length - b.length);
  for (const folder of folders) await putFolderEntry(env, folder);

  for (const file of source.files) {
    const targetPath = rebaseVirtualPath(file.path, source.path, target);
    if (await getFolderEntry(env, targetPath)) throw new Error('destination is a folder');
    const existing = await getFileEntry(env, targetPath);
    if (existing) overwritten.push(existing);
    await putFileEntry(env, {
      ...file,
      path: targetPath,
      name: virtualPathName(targetPath),
      movedAt: new Date().toISOString()
    });
  }

  for (const file of source.files) {
    await requireFsKv(env).delete(fileEntryKey(file.path));
    await removeFileFromDirectoryIndex(env, file.path);
  }
  for (const folder of source.folders.sort((a, b) => b.length - a.length)) {
    await requireFsKv(env).delete(folderEntryKey(folder));
    await removeFolderFromDirectoryIndex(env, folder);
    await deleteDirectoryIndex(env, folder);
  }
  for (const entry of overwritten) await cleanupUnreferencedStorage(env, R2, entry);

  return { type: 'folder', moved: source.files.length };
}

/**
 * Lightweight path collection: traverses directory indexes without reading
 * individual file entries from KV. Much faster than getVirtualPathSource for
 * large folders when only paths (not storage keys) are needed.
 */
async function collectVirtualPathPaths(env, folderPath) {
  const clean = assertVirtualPath(folderPath, { allowRoot: true });
  const index = await getDirectoryIndex(env, clean);

  const filePaths = [];
  const folderPaths = [clean];

  // Collect files from this directory
  for (const file of index.files) {
    filePaths.push(joinVirtualPath(clean, file.name));
  }

  // Recurse into subdirectories
  const subGroups = await mapWithConcurrency(index.folders, 8, async folder => {
    const child = joinVirtualPath(clean, folder);
    const result = await collectVirtualPathPaths(env, child);
    return result;
  });

  for (const sub of subGroups) {
    filePaths.push(...sub.filePaths);
    folderPaths.push(...sub.folderPaths);
  }

  return { filePaths, folderPaths };
}

// Deferred storage cleanup: uses ctx.waitUntil() to keep the worker alive
// until all R2 object deletions complete. Falls back to fire-and-forget
// if ctx is not available (but cleanup may be unreliable in that case).
function scheduleStorageCleanup(env, R2, entries, ctx) {
  if (!entries || !entries.length) return;
  // Clone the data we need so the caller can move on
  const tasks = entries.filter(e => e?.storageKey).map(e => ({ storageKey: e.storageKey, path: e.path }));
  if (!tasks.length) return;
  if (!ctx) {
    console.warn('[scheduleStorageCleanup] called without ctx — cleanup may be killed before completion');
  }
  const cleanupPromise = (async () => {
    try {
      const storageKeys = [...new Set(tasks.map(t => t.storageKey))];
      const referenced = await findReferencedStorageKeysD1(env, storageKeys);
      const toClean = tasks.filter(t => !referenced.has(t.storageKey));
      for (const entry of toClean) {
        try {
          await cleanupStorageEntry(env, R2, entry);
        } catch (e) {
          console.error('[scheduleStorageCleanup] cleanupStorageEntry failed for', entry?.storageKey, ':', e?.message || e);
        }
      }
    } catch (e) {
      console.error('[scheduleStorageCleanup] batch cleanup failed:', e?.message || e);
    }
  })();
  if (ctx) {
    ctx.waitUntil(cleanupPromise);
  }
}

async function batchDeleteKvKeys(env, keys) {
  const kv = requireFsKv(env);
  const unique = [...new Set(keys.filter(Boolean))];
  if (!unique.length) return;
  if (typeof kv.batchDelete === 'function') {
    await kv.batchDelete(unique);
  } else {
    // Fallback for plain KV namespace
    await mapWithConcurrency(unique, 16, key => kv.delete(key));
  }
}

async function batchGetKvJson(env, keys) {
  const kv = requireFsKv(env);
  const unique = [...new Set(keys.filter(Boolean))];
  if (!unique.length) return new Map();
  if (typeof kv.batchGetJson === 'function') {
    return kv.batchGetJson(unique);
  }
  // Fallback for plain KV namespace: read individually
  const result = new Map();
  await mapWithConcurrency(unique, 16, async key => {
    const val = await kvGetJson(env, key);
    if (val !== null) result.set(key, val);
  });
  return result;
}

async function deleteVirtualPath(env, R2, path, ctx) {
  const clean = assertVirtualPath(path);
  if (!clean) return { deleted: 0 };

  // Fast path: check if it's a single file
  const fileEntry = await getFileEntry(env, clean);
  if (fileEntry) {
    await requireFsKv(env).delete(fileEntryKey(clean));
    await removeFileFromDirectoryIndex(env, clean);
    scheduleStorageCleanup(env, R2, [fileEntry], ctx);
    return { deleted: 1 };
  }

  // Check if it's a folder
  const folderEntry = await getFolderEntry(env, clean);
  if (!folderEntry && clean) {
    // Doesn't exist
    return { deleted: 0 };
  }

  // Folder: use lightweight path collection to avoid N+1 KV reads
  const { filePaths, folderPaths } = await collectVirtualPathPaths(env, clean);

  if (!filePaths.length && folderPaths.length <= 1) {
    // Empty folder: just delete the folder entry and directory index
    await batchDeleteKvKeys(env, [folderEntryKey(clean), directoryIndexKey(clean)]);
    await removeFolderFromDirectoryIndex(env, clean);
    return { deleted: 1 };
  }

  // 1. Batch-read all file entries to collect storage keys (before deletion)
  const fileEntryKeys = filePaths.map(p => fileEntryKey(p));
  const fileEntryMap = await batchGetKvJson(env, fileEntryKeys);

  const storageEntries = [];
  for (const [key, entry] of fileEntryMap) {
    if (entry?.storageKey) {
      const filePath = key.startsWith(FS_FILE_PREFIX) ? key.slice(FS_FILE_PREFIX.length) : '';
      storageEntries.push({ storageKey: entry.storageKey, path: filePath, ...entry });
    }
  }

  // 2. Update parent directory indexes
  const sortedFolders = folderPaths.sort((a, b) => b.length - a.length);
  await removeDeletedItemsFromParentIndexes(env, filePaths, sortedFolders);

  // 3. Batch-delete all metadata (file entries + folder entries + directory indexes)
  const allKeys = [
    ...fileEntryKeys,
    ...sortedFolders.flatMap(f => [folderEntryKey(f), directoryIndexKey(f)])
  ];
  await batchDeleteKvKeys(env, allKeys);

  // 4. Storage cleanup: deferred via ctx.waitUntil()
  scheduleStorageCleanup(env, R2, storageEntries, ctx);

  return { deleted: filePaths.length + sortedFolders.length };
}

async function deleteMultipleVirtualPaths(env, R2, paths, ctx) {
  const cleanPaths = [...new Set(paths.map(p => normalizeVirtualPath(p)).filter(Boolean))];
  if (!cleanPaths.length) return { deleted: 0, cleanupFailed: 0 };

  // Separate files and folders, collecting paths using lightweight index traversal
  const allFilePaths = [];
  const allFolderPaths = [];
  const allStorageEntries = [];

  for (const p of cleanPaths) {
    // Fast check: is it a file?
    const fileEntry = await getFileEntry(env, p);
    if (fileEntry) {
      allFilePaths.push(p);
      if (fileEntry.storageKey) allStorageEntries.push({ storageKey: fileEntry.storageKey, path: p, ...fileEntry });
      continue;
    }

    // Is it a folder?
    const folderEntry = await getFolderEntry(env, p);
    if (!folderEntry) continue; // Doesn't exist, skip

    // Collect paths from folder (lightweight, index-only)
    const { filePaths, folderPaths } = await collectVirtualPathPaths(env, p);
    allFilePaths.push(...filePaths);
    allFolderPaths.push(...folderPaths);
  }

  if (!allFilePaths.length && !allFolderPaths.length) return { deleted: 0, cleanupFailed: 0 };

  const uniqueFiles = [...new Set(allFilePaths)];
  const uniqueFolders = [...new Set(allFolderPaths)].sort((a, b) => b.length - a.length);

  // 1. Batch-read all file entries to collect storage keys (before deletion)
  if (uniqueFiles.length) {
    const fileEntryKeys = uniqueFiles.map(p => fileEntryKey(p));
    const fileEntryMap = await batchGetKvJson(env, fileEntryKeys);
    for (const [key, entry] of fileEntryMap) {
      if (entry?.storageKey) {
        const filePath = key.startsWith(FS_FILE_PREFIX) ? key.slice(FS_FILE_PREFIX.length) : '';
        // Avoid duplicates
        if (!allStorageEntries.some(e => e.storageKey === entry.storageKey)) {
          allStorageEntries.push({ storageKey: entry.storageKey, path: filePath, ...entry });
        }
      }
    }
  }

  // 2. Update parent directory indexes
  if (uniqueFiles.length || uniqueFolders.length) {
    await removeDeletedItemsFromParentIndexes(env, uniqueFiles, uniqueFolders);
  }

  // 3. Batch-delete all metadata
  const allKeys = [
    ...uniqueFiles.map(p => fileEntryKey(p)),
    ...uniqueFolders.flatMap(f => [folderEntryKey(f), directoryIndexKey(f)])
  ];
  await batchDeleteKvKeys(env, allKeys);

  // 4. Storage cleanup: deferred via ctx.waitUntil()
  scheduleStorageCleanup(env, R2, allStorageEntries, ctx);

  return {
    deleted: uniqueFiles.length + uniqueFolders.length,
    cleanupFailed: 0
  };
}

// ── Orphan File Cleanup ──
// Scans R2 for objects that have no corresponding D1 file entry or manifest part reference.

async function findAllReferencedStorageKeys(env) {
  const DB = env.DB;
  const referenced = new Set();

  if (DB) {
    // D1 path: query all file entries efficiently
    await ensureD1KvSchema(DB);
    const now = Math.floor(Date.now() / 1000);
    const prefix = FS_FILE_PREFIX;
    const bound = prefixUpperBound(prefix);

    let offset = 0;
    const PAGE = 200;
    let safety = 0;
    while (safety < 500) {
      const result = await DB.prepare(
        `SELECT "value" FROM ${D1_KV_TABLE} WHERE "key" >= ? AND "key" < ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY "key" LIMIT ? OFFSET ?`
      ).bind(prefix, bound, now, PAGE, offset).all();
      const rows = result.results || [];
      if (!rows.length) break;

      for (const row of rows) {
        try {
          const entry = JSON.parse(row.value);
          if (entry?.storageKey) {
            referenced.add(entry.storageKey);
            // For distributed files, also collect manifest part keys
            if (entry.storageType === 'distributed') {
              // We'll collect part keys in a separate pass via R2
            }
          }
        } catch { /* skip malformed JSON */ }
      }

      if (rows.length < PAGE) break;
      offset += PAGE;
      safety++;
    }
  } else {
    // Fallback: use listAllFileEntries
    const allEntries = await listAllFileEntries(env, '');
    for (const entry of allEntries) {
      if (entry?.storageKey) referenced.add(entry.storageKey);
    }
  }

  return referenced;
}

async function collectManifestPartKeys(env, R2, storageKeys, ctx) {
  const partKeys = new Set();
  if (!storageKeys.size) return partKeys;

  // For each storageKey, try to read it as a manifest
  // Only process keys that might be manifests — we check R2 metadata
  const keys = [...storageKeys];
  const BATCH = 10;

  for (let i = 0; i < keys.length; i += BATCH) {
    const chunk = keys.slice(i, i + BATCH);
    const results = await Promise.all(chunk.map(async (key) => {
      try {
        const meta = await R2.head(key);
        if (!meta || !hasManifestMetadata(meta)) return [];
        const obj = await R2.get(key);
        const manifest = await readManifestObject(obj);
        if (!isManifestFile(manifest)) return [];
        return (manifest.parts || []).map(p => p.key).filter(Boolean);
      } catch {
        return [];
      }
    }));
    for (const keys of results) {
      for (const k of keys) partKeys.add(k);
    }
  }

  return partKeys;
}

async function findOrphanStorageKeys(env, R2, ctx) {
  // 1. Collect all R2 object keys with sizes
  const r2Objects = [];
  let cursor;
  let safety = 0;
  do {
    const listed = await R2.list({ cursor, limit: 500, include: ['customMetadata'] });
    for (const obj of listed.objects) {
      r2Objects.push({ key: obj.key, size: obj.size });
    }
    cursor = listed.cursor;
    safety++;
    if (safety > 200) break; // safety limit: max ~100k objects
  } while (cursor);

  if (!r2Objects.length) return { orphans: [], totalSize: 0, totalObjects: 0 };

  // 2. Collect all referenced storage keys from D1 file entries
  const referenced = await findAllReferencedStorageKeys(env);

  // 3. Collect manifest part keys (keys referenced inside distributed file manifests)
  const partKeys = await collectManifestPartKeys(env, R2, referenced, ctx);
  for (const key of partKeys) referenced.add(key);
  referenced.add(UI_DRIVE_BG_R2_KEY);

  // 4. Also reference multipart/r2multipart session keys?
  // Skip temporary session data for now; session keys have TTL and auto-expire

  // 5. Find orphans: R2 objects not in the referenced set
  const orphans = r2Objects.filter(obj => !referenced.has(obj.key));
  const totalSize = orphans.reduce((sum, o) => sum + o.size, 0);

  return {
    orphans: orphans.map(o => ({ key: o.key, size: o.size })),
    totalSize,
    totalObjects: r2Objects.length
  };
}

async function deleteOrphanStorageKeys(env, R2, keys, ctx) {
  if (!keys || !keys.length) return { deleted: 0, failed: 0, freedBytes: 0 };

  const keysToDelete = [...new Set(keys.filter(Boolean))];
  let deleted = 0;
  let failed = 0;
  let freedBytes = 0;

  // Get sizes before deletion (for reporting)
  const sizes = new Map();
  const BATCH_SIZE = 5;
  for (let i = 0; i < keysToDelete.length; i += BATCH_SIZE) {
    const chunk = keysToDelete.slice(i, i + BATCH_SIZE);
    const metas = await Promise.all(chunk.map(k => R2.head(k).catch(() => null)));
    metas.forEach((meta, idx) => {
      if (meta) sizes.set(chunk[idx], meta.size || 0);
    });
  }

  // Delete in manageable batches — always await for accurate API response
  const DELETE_BATCH = 10;
  for (let i = 0; i < keysToDelete.length; i += DELETE_BATCH) {
    const chunk = keysToDelete.slice(i, i + DELETE_BATCH);
    const results = await Promise.allSettled(chunk.map(k => R2.delete(k)));
    results.forEach((result, idx) => {
      if (result.status === 'fulfilled') {
        deleted++;
        freedBytes += sizes.get(chunk[idx]) || 0;
      } else {
        failed++;
        console.error('[deleteOrphanStorageKeys] failed to delete', chunk[idx], ':', result.reason?.message || result.reason);
      }
    });
  }

  return { deleted, failed, freedBytes };
}

function storageNodeUsageKey(nodeId) {
  return STORAGE_NODE_USAGE_PREFIX + String(nodeId || '').trim();
}

async function getStoredNodeUsage(env, nodeId) {
  const data = await kvGetJson(env, storageNodeUsageKey(nodeId));
  const used = Number(data?.used || 0);
  return Number.isFinite(used) && used > 0 ? used : 0;
}

async function adjustStoredNodeUsages(env, deltas) {
  await Promise.all([...deltas.entries()].map(async ([nodeId, delta]) => {
    if (!nodeId || !Number.isFinite(delta) || delta === 0) return;
    const current = await getStoredNodeUsage(env, nodeId);
    await kvPutJson(env, storageNodeUsageKey(nodeId), {
      used: Math.max(0, current + delta),
      updatedAt: new Date().toISOString()
    });
  }));
}

function manifestNodeUsageDeltas(parts, sign = 1, preservedPartIds = new Set()) {
  const deltas = new Map();
  for (const part of parts || []) {
    if (preservedPartIds.has(manifestPartId(part))) continue;
    const nodeId = part.nodeId || '';
    const size = Math.max(0, Number(part.size || 0));
    if (!nodeId || !size) continue;
    deltas.set(nodeId, (deltas.get(nodeId) || 0) + sign * size);
  }
  return deltas;
}

async function getStorageNodeUsages(env, nodes) {
  const usages = await Promise.all(nodes.map(async (node, index) => {
    try {
      if (node.id === MAIN_STORAGE_NODE_ID || node.storageType === 'r2') {
        // 主节点始终可达
        const estimatedUsed = await getStoredNodeUsage(env, MAIN_STORAGE_NODE_ID).catch(() => 0);
        let r2Used = 0;
        try {
          r2Used = await calculateR2Usage(env.R2_BUCKET);
        } catch {
          // R2 遍历失败时使用估算值
        }
        const used = Math.max(r2Used, estimatedUsed);
        return {
          node: { ...node, id: MAIN_STORAGE_NODE_ID, name: node.name || '主控账号', storageType: 'r2' },
          index,
          used,
          total: STORAGE_TOTAL_BYTES,
          assigned: 0,
          reachable: true
        };
      }

      let nodeUsed = 0;
      let nodeTotal = STORAGE_TOTAL_BYTES;
      let reachable = false;
      try {
        // 先 ping 测试连通性和认证
        const pingRes = await fetch(node.url + '/api/node/ping?key=ping', {
          headers: getNodeAuthHeaders(node)
        });
        if (pingRes.ok) {
          // ping 通过后再获取存储用量
          try {
            const storageRes = await fetch(node.url + '/api/node/storage?key=storage', {
              headers: getNodeAuthHeaders(node)
            });
            if (storageRes.ok) {
              const data = await storageRes.json();
              nodeUsed = Math.max(0, Number(data.used || 0));
              nodeTotal = Math.max(1, Number(data.total || STORAGE_TOTAL_BYTES));
            }
          } catch {
            // storage 接口失败但 ping 通过了，节点仍标记为可达
          }
          reachable = true;
        }
      } catch {
        // 节点完全不可达
      }

      // 用 KV 中记录的估算用量与实时查询取最大值
      const estimatedUsed = await getStoredNodeUsage(env, node.id).catch(() => 0);
      const used = reachable ? Math.max(nodeUsed, estimatedUsed) : estimatedUsed;
      return {
        node,
        index,
        used,
        total: nodeTotal,
        assigned: 0,
        reachable
      };
    } catch {
      const estimatedUsed = await getStoredNodeUsage(env, node.id).catch(() => 0);
      return {
        node,
        index,
        used: estimatedUsed,
        total: STORAGE_TOTAL_BYTES,
        assigned: 0,
        reachable: false
      };
    }
  }));
  return usages;
}

function nearlyEqualNumber(a, b) {
  return Math.abs(a - b) < 0.000001;
}

function chooseBalancedNode(usages) {
  return [...usages].sort((a, b) => {
    const aRatio = (a.used + a.assigned) / a.total;
    const bRatio = (b.used + b.assigned) / b.total;
    if (!nearlyEqualNumber(aRatio, bRatio)) return aRatio - bRatio;
    const aBytes = a.used + a.assigned;
    const bBytes = b.used + b.assigned;
    if (aBytes !== bBytes) return aBytes - bBytes;
    const aCreated = Date.parse(a.node.createdAt || '') || 0;
    const bCreated = Date.parse(b.node.createdAt || '') || 0;
    if (aCreated !== bCreated) return bCreated - aCreated;
    return a.index - b.index;
  })[0];
}

async function allocateDistributedParts(env, nodes, partSizes) {
  const usages = await getStorageNodeUsages(env, nodes);
  if (!usages.length) throw new Error('no available storage nodes');

  // 过滤：只使用可达的节点（主节点始终可达，外部节点需通过 ping 验证）
  const reachable = usages.filter(u => u.reachable !== false);
  // 如果所有外部节点都不可达，至少保留主节点
  const candidates = reachable.length > 0 ? reachable : usages.filter(u => u.node.id === MAIN_STORAGE_NODE_ID || u.node.storageType === 'r2');
  if (!candidates.length) throw new Error('no available storage nodes');

  // 按使用率从低到高排序
  const sorted = [...candidates].sort((a, b) => {
    const aRatio = (a.used + a.assigned) / a.total;
    const bRatio = (b.used + b.assigned) / b.total;
    if (!nearlyEqualNumber(aRatio, bRatio)) return aRatio - bRatio;
    const aBytes = a.used + a.assigned;
    const bBytes = b.used + b.assigned;
    if (aBytes !== bBytes) return aBytes - bBytes;
    return a.index - b.index;
  });

  // 计算每个节点的剩余容量，用于加权轮询分配
  // 使用平方加权：剩余容量的平方作为权重，使空余容量大的节点（如新增节点）获得指数级优先分配
  const capacities = sorted.map(u => Math.max(1, u.total - u.used - u.assigned));
  const totalCapacity = capacities.reduce((s, c) => s + c, 0);

  const result = [];
  for (let i = 0; i < partSizes.length; i++) {
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let j = 0; j < sorted.length; j++) {
      const remaining = Math.max(1, sorted[j].total - sorted[j].used - sorted[j].assigned);
      const assignedCount = result.filter(r => r === sorted[j].node).length;
      // 平方加权：remaining² / totalCapacity，使剩余空间2倍的节点获得4倍权重
      const score = (remaining * remaining / totalCapacity) / (assignedCount + 1);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = j;
      }
    }
    sorted[bestIdx].assigned += partSizes[i];
    result.push(sorted[bestIdx].node);
  }

  return result;
}

function getNodeAuthHeaders(node, extra = {}) {
  return {
    ...extra,
    'Authorization': 'Bearer ' + node.token
  };
}

function isNodeRequestAuthorized(request, env) {
  const expected = env.STORAGE_NODE_TOKEN || env.ACCESS_PASSWORD;
  if (!expected) return false;
  const header = request.headers.get('Authorization') || '';
  return header === 'Bearer ' + expected;
}

function nodeCorsHeaders(extra = {}) {
  return {
    ...extra,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    'Access-Control-Max-Age': '86400'
  };
}

function hasManifestMetadata(obj) {
  if (!obj) return false;
  const contentType = obj.httpMetadata?.contentType || '';
  return contentType === MANIFEST_CONTENT_TYPE || obj.customMetadata?.r2driveManifest === '1';
}

async function readManifestObject(obj) {
  if (!obj) return null;
  if (!hasManifestMetadata(obj) || !obj.body) return null;
  try {
    return await new Response(obj.body).json();
  } catch {
    return null;
  }
}

function isManifestFile(manifest) {
  return manifest && manifest.type === 'distributed-file' && Array.isArray(manifest.parts);
}

function manifestPartsSize(manifest) {
  return (manifest?.parts || []).reduce((sum, part) => sum + Math.max(0, Number(part.size) || 0), 0);
}

function manifestSize(manifest) {
  if (Array.isArray(manifest?.parts)) return manifestPartsSize(manifest);
  const size = Number(manifest?.size);
  if (Number.isFinite(size) && size >= 0) return size;
  return 0;
}

function manifestPartId(part) {
  return [part?.storageType || '', part?.nodeId || '', part?.nodeUrl || '', part?.key || ''].join('\x1f');
}

function manifestPartIds(manifest) {
  if (!isManifestFile(manifest)) return [];
  return manifest.parts.map(manifestPartId).filter(Boolean);
}

function parseByteRange(rangeHeader, size) {
  if (!rangeHeader) return null;
  const match = String(rangeHeader).trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!match || match[1] === '' && match[2] === '') return { invalid: true };

  let start;
  let end;
  if (match[1] === '') {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0 || size <= 0) return { invalid: true };
    start = Math.max(size - suffixLength, 0);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
      return { invalid: true };
    }
    end = Math.min(end, size - 1);
  }

  return { start, end, length: end - start + 1 };
}

function rangeNotSatisfiableResponse(size, baseHeaders = {}) {
  const headers = new Headers(baseHeaders);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Range', `bytes */${size}`);
  headers.set('Content-Type', 'text/plain;charset=UTF-8');
  headers.set('Content-Length', '21');
  return new Response('Range Not Satisfiable', { status: 416, headers });
}

function normalizeEtag(value) {
  return String(value || '').trim().replace(/^W\//i, '');
}

// RFC 7233 If-Range: only honor a Range request when the validator still matches.
// Date-form validators are not supported (we do not emit Last-Modified), so they fall back to a full 200.
function ifRangeAllowsRange(request, etag) {
  const ifRange = request.headers.get('If-Range');
  if (!ifRange) return true;
  if (!etag) return false;
  return normalizeEtag(ifRange) === normalizeEtag(etag);
}

function fileResponseHeaders({ baseHeaders = {}, contentType, filename, size, etag, range }) {
  const headers = new Headers(baseHeaders);
  headers.set('Content-Type', contentType || 'application/octet-stream');
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Length', String(range ? range.length : size));
  headers.set('Cache-Control', 'no-transform');
  headers.set('Content-Encoding', 'identity');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (range) headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
  if (filename) headers.set('Content-Disposition', contentDispositionAttachment(filename));
  if (etag) headers.set('ETag', etag);
  return headers;
}

function r2RangeOptions(range) {
  return range ? { range: { offset: range.start, length: range.length } } : undefined;
}

async function r2ObjectResponse(request, R2, key, meta, options = {}) {
  const size = Math.max(0, Number(meta?.size) || 0);
  const etag = meta?.etag || '';
  let range = parseByteRange(request.headers.get('Range'), size);
  if (range?.invalid) return rangeNotSatisfiableResponse(size, options.baseHeaders);
  if (range && !ifRangeAllowsRange(request, etag)) range = null;
  const obj = request.method === 'HEAD' ? null : await R2.get(key, r2RangeOptions(range));
  if (request.method !== 'HEAD' && !obj) return new Response('File not found', { status: 404 });
  const headers = fileResponseHeaders({
    baseHeaders: options.baseHeaders,
    contentType: options.contentType || meta?.httpMetadata?.contentType || getMimeType(key),
    filename: options.filename,
    size,
    etag,
    range
  });
  return new Response(request.method === 'HEAD' ? null : obj.body, {
    status: range ? 206 : 200,
    headers
  });
}

async function manifestResponse(request, manifest, env, options = {}) {
  const size = manifestSize(manifest);
  const declaredSize = Number(manifest?.size);
  if (Number.isFinite(declaredSize) && declaredSize >= 0 && declaredSize !== size) {
    const headers = new Headers(options.baseHeaders);
    headers.set('Content-Type', 'text/plain;charset=UTF-8');
    headers.set('Content-Length', '22');
    return new Response('Manifest size mismatch', { status: 500, headers });
  }
  const etag = options.etag || '';
  let range = parseByteRange(request.headers.get('Range'), size);
  if (range?.invalid) return rangeNotSatisfiableResponse(size, options.baseHeaders);
  if (range && !ifRangeAllowsRange(request, etag)) range = null;
  const headers = fileResponseHeaders({
    baseHeaders: options.baseHeaders,
    contentType: manifest.contentType || options.contentType,
    filename: options.filename,
    size,
    etag,
    range
  });
  if (Array.isArray(manifest.parts)) headers.set('X-R2-Parts', String(manifest.parts.length));
  const body = request.method === 'HEAD' ? null : await streamManifestFile(manifest, env, options.R2, range);
  return new Response(body, {
    status: range ? 206 : 200,
    headers
  });
}

async function storedFileResponse(request, R2, key, env, options = {}) {
  const meta = await R2.head(key);
  if (!meta) return new Response(options.notFoundText || 'File not found', { status: 404 });

  if (hasManifestMetadata(meta)) {
    const obj = await R2.get(key);
    const manifest = await readManifestObject(obj);
    if (isManifestFile(manifest)) {
      return manifestResponse(request, manifest, env, {
        ...options,
        R2,
        etag: meta.etag || '',
        contentType: manifest.contentType || options.contentType || getMimeType(key)
      });
    }
  }

  return r2ObjectResponse(request, R2, key, meta, {
    ...options,
    contentType: options.contentType || getMimeType(key)
  });
}

async function storedVirtualFileResponse(request, R2, path, env, options = {}) {
  const clean = assertVirtualPath(path);
  const entry = await getFileEntry(env, clean);
  if (!entry) return new Response(options.notFoundText || 'File not found', { status: 404 });
  return storedFileResponse(request, R2, entry.storageKey, env, {
    ...options,
    filename: options.filename || entry.name || virtualPathName(clean),
    contentType: options.contentType || entry.contentType || getMimeType(clean)
  });
}

// ── Streaming ZIP (STORE mode) for folder / batch download ──
const ZIP_CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c;
  }
  return table;
})();

function crc32Push(crc, bytes) {
  let c = crc;
  for (let i = 0; i < bytes.length; i++) {
    c = (c >>> 8) ^ ZIP_CRC_TABLE[(c ^ bytes[i]) & 0xFF];
  }
  return c;
}

function zipDosDateTime(date = new Date()) {
  const time = ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | ((Math.floor(date.getSeconds() / 2)) & 31);
  const d = (((date.getFullYear() - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31);
  return { time, date: d };
}

function buildAgentSkillMarkdown(origin) {
  return [
    '---',
    'name: r2-cloud-drive',
    'description: 管理用户的 R2 云盘文件。支持列出目录、递归查看文件树、上传、下载、重命名/移动、创建文件夹、删除文件或文件夹。适用于文件整理、归档、批量清理、备份汇总等任务。所有接口通过 X-API-Key 请求头认证。',
    '---',
    '',
    '# R2 云盘 Agent 接入',
    '',
    '## 连接信息',
    '',
    '- API 地址（Base URL）：' + origin,
    '- 认证方式：所有 /api/v1/* 请求必须携带请求头 `X-API-Key: <用户的 API Key>`（也接受 `Authorization: Bearer <key>`）',
    '- API Key 由用户在云盘"设置 → API 密钥"中创建后提供给你（通常已在对话中给出）。若还没有，请提示用户去创建并向你提供。',
    '',
    '## 权限范围（重要）',
    '',
    '每枚 API Key 可能被限制在某个文件夹内，且可能是只读的。开始任何写操作前先用 `GET /api/v1/key-info` 确认自己的范围与权限：',
    '',
    '- 返回 `scope`（如 `/photos`，`/` 表示整个云盘）与 `permissions`（`["read"]` 或 `["read","write"]`）。',
    '- 超出 scope 的路径会返回 HTTP 403 与 `error: "out_of_scope"`；只读密钥做写操作会返回 HTTP 403 与 `error: "read_only"`。',
    '- 遇到 403 不要反复重试，也不要尝试用其它路径绕过，直接告知用户该操作超出密钥授权范围。',
    '',
    '## 接口列表',
    '',
    '| 方法 | 路径 | 说明 |',
    '|---|---|---|',
    '| GET | /api/v1/key-info | 查看当前密钥的名称、可访问范围与读写权限，开工前先调用 |',
    '| GET | /api/v1/list?path= | 列出某目录的单层内容（folders + files） |',
    '| GET | /api/v1/tree?path=&limit=500 | 递归列出目录下所有文件（含完整路径与大小），整理文件前先用它摸清结构 |',
    '| GET | /api/v1/download?path= | 下载文件；如果路径是文件夹则返回 ZIP 压缩包 |',
    '| PUT | /api/v1/upload?path= | 上传文件，请求体为原始文件字节流 |',
    '| POST | /api/v1/mkdir | 创建文件夹，JSON 请求体 {"path": "/新目录"} |',
    '| POST | /api/v1/rename | 重命名或移动，JSON 请求体 {"from": "/旧路径", "to": "/新路径"} |',
    '| DELETE | /api/v1/delete?path= | 删除文件或文件夹（文件夹递归删除，不可恢复） |',
    '| POST | /api/v1/delete-batch | 批量删除，JSON 请求体 {"paths": ["/a", "/b"]} |',
    '',
    '## 使用示例',
    '',
    '```bash',
    '# 列出根目录',
    'curl -H "X-API-Key: <KEY>" "' + origin + '/api/v1/list?path="',
    '',
    '# 递归查看 /docs 下所有文件',
    'curl -H "X-API-Key: <KEY>" "' + origin + '/api/v1/tree?path=/docs"',
    '',
    '# 下载文件',
    'curl -H "X-API-Key: <KEY>" -o readme.txt "' + origin + '/api/v1/download?path=/docs/readme.txt"',
    '',
    '# 上传文件',
    'curl -X PUT -H "X-API-Key: <KEY>" --data-binary @local.txt "' + origin + '/api/v1/upload?path=/backup/local.txt"',
    '',
    '# 重命名（也可用于移动）',
    'curl -X POST -H "X-API-Key: <KEY>" -H "Content-Type: application/json" \\',
    '  -d \'{"from":"/draft.txt","to":"/archive/2026/draft.txt"}\' "' + origin + '/api/v1/rename"',
    '',
    '# 删除文件',
    'curl -X DELETE -H "X-API-Key: <KEY>" "' + origin + '/api/v1/delete?path=/tmp/old.txt"',
    '```',
    '',
    '## 工作规范',
    '',
    '1. 整理文件前先用 tree 接口获取完整文件清单，向用户汇报现状并确认整理方案后再执行删除/移动操作。',
    '2. 删除操作不可恢复，执行删除前必须逐项列出待删路径并征得用户确认。',
    '3. 路径均为以 / 开头的虚拟路径，根目录用空字符串表示。',
    '4. 接口统一返回 JSON：成功 {ok:true,...}，失败 {ok:false,error:"..."}（HTTP 4xx/5xx）。',
    '5. 大文件（接近或超过 100MB）请优先使用下载直链方式处理，或提示用户走网页端。',
    ''
  ].join('\n');
}

function buildSkillZipResponse(origin) {
  const encoder = new TextEncoder();
  const data = encoder.encode(buildAgentSkillMarkdown(origin));
  const nameBytes = encoder.encode('SKILL.md');
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
  const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
  const crc = (crc32Push(0xFFFFFFFF, data) ^ 0xFFFFFFFF) >>> 0;

  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(6, 0x800, true); // UTF-8 文件名
  lv.setUint16(8, 0, true);     // STORE
  lv.setUint16(10, dosTime, true);
  lv.setUint16(12, dosDate, true);
  lv.setUint32(14, crc, true);
  lv.setUint32(18, data.length, true);
  lv.setUint32(22, data.length, true);
  lv.setUint16(26, nameBytes.length, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);

  const central = new Uint8Array(46 + nameBytes.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(8, 0x800, true);
  cv.setUint16(12, dosTime, true);
  cv.setUint16(14, dosDate, true);
  cv.setUint32(16, crc, true);
  cv.setUint32(20, data.length, true);
  cv.setUint32(24, data.length, true);
  cv.setUint16(28, nameBytes.length, true);
  cv.setUint32(42, 0, true); // local header offset
  central.set(nameBytes, 46);

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length, true);

  const out = new Uint8Array(local.length + central.length + eocd.length);
  out.set(local, 0);
  out.set(central, local.length);
  out.set(eocd, local.length + central.length);
  return new Response(out, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="r2-cloud-drive-skill.zip"'
    }
  });
}

const MAX_ZIP_FILES = 1000;
// 版本检查上游（服务端 /api/version-check 代理用）
const UPSTREAM_VERSION_URL = 'https://raw.githubusercontent.com/koljs/R2-Cloud-Drive/refs/heads/main/version.json';

function openVirtualFileContent(env, R2, entry) {
  return (async () => {
    const meta = await R2.head(entry.storageKey);
    if (!meta) throw new Error('文件不存在：' + (entry.name || entry.path));
    if (hasManifestMetadata(meta)) {
      const obj = await R2.get(entry.storageKey);
      const manifest = await readManifestObject(obj);
      if (isManifestFile(manifest)) {
        return { stream: await streamManifestFile(manifest, env, R2), size: manifestSize(manifest) };
      }
    }
    const obj = await R2.get(entry.storageKey);
    if (!obj) throw new Error('文件不存在：' + (entry.name || entry.path));
    return { stream: obj.body, size: meta.size };
  })();
}

function collectZipEntries(env, paths) {
  return (async () => {
    const entries = [];
    const usedNames = new Set();
    const uniqueName = base => {
      let name = base || 'item';
      let i = 1;
      while (usedNames.has(name.toLowerCase())) name = base + '(' + (i++) + ')';
      usedNames.add(name.toLowerCase());
      return name;
    };
    let fileCount = 0;
    for (const rawPath of paths) {
      const clean = assertVirtualPath(String(rawPath || ''));
      const file = await getFileEntry(env, clean);
      if (file) {
        if (++fileCount > MAX_ZIP_FILES) throw new Error('打包文件数超过上限（' + MAX_ZIP_FILES + '）');
        entries.push({ name: uniqueName(virtualPathName(clean)), entry: file });
        continue;
      }
      const folder = await getFolderEntry(env, clean);
      if (!folder && !(clean === '')) throw new Error('路径不存在：' + clean);
      const rootName = uniqueName(virtualPathName(clean) || 'folder');
      const files = await listAllFileEntries(env, clean);
      if (fileCount + files.length > MAX_ZIP_FILES) throw new Error('打包文件数超过上限（' + MAX_ZIP_FILES + '）');
      fileCount += files.length;
      if (!files.length) {
        entries.push({ name: rootName + '/', dirOnly: true });
        continue;
      }
      // 保留目录结构（含空文件夹）
      const childFolders = await listFolderPaths(env, clean);
      for (const child of childFolders) {
        const rel = child.startsWith(clean + '/') ? child.slice(clean.length + 1) : virtualPathName(child);
        entries.push({ name: rootName + '/' + rel + '/', dirOnly: true });
      }
      for (const f of files) {
        const rel = f.path.startsWith(clean + '/') ? f.path.slice(clean.length + 1) : (f.name || virtualPathName(f.path));
        entries.push({ name: rootName + '/' + rel, entry: f });
      }
    }
    return entries;
  })();
}

function zipReadableStream(entries, env, R2) {
  const encoder = new TextEncoder();
  async function* generate() {
    const central = [];
    let offset = 0;
    const { time: dosTime, date: dosDate } = zipDosDateTime(new Date());
    for (const item of entries) {
      const nameBytes = encoder.encode(item.name);
      const isDir = !!item.dirOnly;
      const localOffset = offset;
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, isDir ? 0x800 : 0x808, true); // bit11 UTF-8, bit3 data descriptor
      lv.setUint16(8, 0, true); // STORE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint16(26, nameBytes.length, true);
      localHeader.set(nameBytes, 30);
      yield localHeader;
      offset += localHeader.length;

      if (isDir) {
        central.push({ nameBytes, crc: 0, size: 0, dosTime, dosDate, offset: localOffset, isDir: true });
        continue;
      }

      let crcState = 0xFFFFFFFF;
      let bytesWritten = 0;
      const { stream } = await openVirtualFileContent(env, R2, item.entry);
      const reader = stream.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.length) {
            crcState = crc32Push(crcState, value);
            bytesWritten += value.length;
            yield value;
          }
        }
      } finally {
        try { reader.releaseLock(); } catch (_) {}
      }
      const crc = (crcState ^ 0xFFFFFFFF) >>> 0;
      const descriptor = new Uint8Array(16);
      const dv = new DataView(descriptor.buffer);
      dv.setUint32(0, 0x08074b50, true);
      dv.setUint32(4, crc, true);
      dv.setUint32(8, bytesWritten, true);
      dv.setUint32(12, bytesWritten, true);
      yield descriptor;
      offset += bytesWritten + 16;
      central.push({ nameBytes, crc, size: bytesWritten, dosTime, dosDate, offset: localOffset, isDir: false });
    }

    const cdStart = offset;
    let cdSize = 0;
    for (const c of central) {
      const rec = new Uint8Array(46 + c.nameBytes.length);
      const rv = new DataView(rec.buffer);
      rv.setUint32(0, 0x02014b50, true);
      rv.setUint16(4, 20, true);
      rv.setUint16(6, 20, true);
      rv.setUint16(8, c.isDir ? 0x800 : 0x808, true);
      rv.setUint16(10, 0, true);
      rv.setUint16(12, c.dosTime ?? 0, true);
      rv.setUint16(14, c.dosDate ?? 0, true);
      rv.setUint32(16, c.crc, true);
      rv.setUint32(20, c.size, true);
      rv.setUint32(24, c.size, true);
      rv.setUint16(28, c.nameBytes.length, true);
      rv.setUint32(38, c.isDir ? 0x10 : 0x20, true);
      rv.setUint32(42, c.offset, true);
      rec.set(c.nameBytes, 46);
      yield rec;
      cdSize += rec.length;
    }

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, central.length, true);
    ev.setUint16(10, central.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdStart, true);
    yield eocd;
  }

  const gen = generate();
  return new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await gen.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    cancel() {
      try { gen.return(undefined); } catch (_) {}
    }
  });
}

async function zipDownloadResponse(env, R2, paths, zipName = 'download.zip') {
  const entries = await collectZipEntries(env, paths);
  const safeName = String(zipName || 'download').replace(/[\\/:*?"<>|]/g, '_');
  const stream = zipReadableStream(entries, env, R2);
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': contentDispositionAttachment(safeName.endsWith('.zip') ? safeName : safeName + '.zip'),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function zipDownloadHeadResponse(zipName = 'download.zip') {
  const safeName = String(zipName || 'download').replace(/[\\/:*?"<>|]/g, '_');
  return new Response(null, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': contentDispositionAttachment(safeName.endsWith('.zip') ? safeName : safeName + '.zip'),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

// ── Download Accelerator Service Worker ──
// Served from /sw.js. It lets the browser's native download manager own a large file while the
// Worker only relays bounded 64 MiB Range requests, keeping every invocation well under the
// Workers free-tier subrequest limit (a 4.7 GB / 32 MB-part file needs ~150 part reads in total).
function r2DriveDownloadWorker() {
  var SW_PREFIX = '/__r2dl';
  // 32 MiB per upstream range keeps each Worker invocation well below the Workers free plan CPU
  // and subrequest limits even when the file is stored in small manifest parts.
  var CHUNK_SIZE = 32 * 1024 * 1024;
  var MAX_RANGE_RETRIES = 4;
  var ALLOWED_TARGETS = ['/api/download', '/api/share-download'];
  // Active relay controls keyed by download task id (page generated), used by pause / resume / cancel.
  var controls = Object.create(null);

  self.addEventListener('install', function () {
    self.skipWaiting();
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(self.clients.claim());
  });

  self.addEventListener('message', function (event) {
    var data = event.data || {};
    if (data.type === 'PING' && event.ports && event.ports[0]) {
      event.ports[0].postMessage({ type: 'PONG' });
      return;
    }
    if (data.type === 'r2dl-control' && data.id) {
      var ctrl = controls[data.id];
      if (!ctrl) return;
      if (data.rid && ctrl.rid && data.rid !== ctrl.rid) return;
      if (data.action === 'pause') {
        ctrl.paused = true;
        if (ctrl.abortActive) { try { ctrl.abortActive(); } catch (_) {} }
      } else if (data.action === 'resume') {
        ctrl.paused = false;
        ctrl.wake();
      } else if (data.action === 'cancel') {
        ctrl.cancelled = true;
        ctrl.paused = false;
        ctrl.wake();
      }
    }
  });

  function notifyClient(dlId, rid, payload) {
    if (!dlId) return;
    var msg = payload || {};
    msg.id = dlId;
    msg.rid = rid || '';
    try {
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
        for (var i = 0; i < list.length; i++) {
          try { list[i].postMessage(msg); } catch (_) {}
        }
      }).catch(function () {});
    } catch (_) {}
  }

  function parseTarget(raw) {
    try {
      var url = new URL(String(raw || ''), self.location.origin);
      if (url.origin !== self.location.origin) return null;
      if (ALLOWED_TARGETS.indexOf(url.pathname) === -1) return null;
      return url;
    } catch (_) {
      return null;
    }
  }

  function parseRange(header, total) {
    var raw = String(header || '').trim();
    if (!raw) return { start: 0, end: total - 1, partial: false };
    var match = /^bytes=(\d*)-(\d*)$/i.exec(raw);
    if (!match || (match[1] === '' && match[2] === '')) return { invalid: true };
    var start;
    var end;
    if (match[1] === '') {
      var suffix = Number(match[2]);
      if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
      start = Math.max(0, total - suffix);
      end = total - 1;
    } else {
      start = Number(match[1]);
      end = match[2] === '' ? total - 1 : Math.min(Number(match[2]), total - 1);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) return { invalid: true };
    }
    return { start: start, end: end, partial: true };
  }

  function normalizeEtag(value) {
    return String(value || '').trim().replace(/^W\//i, '');
  }

  async function handleDownload(request) {
    var reqUrl = new URL(request.url);
    var dlId = reqUrl.searchParams.get('id') || '';
    var rid = reqUrl.searchParams.get('rid') || '';
    var target = parseTarget(reqUrl.searchParams.get('u'));
    if (!target) return new Response('Bad download request', { status: 400, headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });

    var head;
    try {
      head = await fetch(target.href, { method: 'HEAD', credentials: 'same-origin', cache: 'no-store' });
    } catch (_) {
      notifyClient(dlId, rid, { type: 'r2dl-error', error: '无法连接下载源' });
      return new Response('Download source unreachable', { status: 502, headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
    }
    if (!head.ok) {
      notifyClient(dlId, rid, { type: 'r2dl-error', error: '下载源不可用（HTTP ' + head.status + '）' });
      return new Response('Download unavailable (' + head.status + ')', {
        status: head.status,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8', 'Cache-Control': 'no-store' }
      });
    }

    var total = Number(head.headers.get('Content-Length') || 0);
    var supportsRange = String(head.headers.get('Accept-Ranges') || '').toLowerCase() === 'bytes';
    // Unknown length (e.g. streamed ZIP archives): relay the single response as-is.
    if (!(total > 0) || !supportsRange) {
      notifyClient(dlId, rid, { type: 'r2dl-detached' });
      return await fetch(target.href, { method: 'GET', credentials: 'same-origin', cache: 'no-store' });
    }

    var etag = head.headers.get('ETag') || '';
    var rangeHeader = request.headers.get('Range') || '';
    var ifRange = request.headers.get('If-Range') || '';
    if (rangeHeader && ifRange && normalizeEtag(ifRange) !== normalizeEtag(etag)) rangeHeader = '';

    var range = parseRange(rangeHeader, total);
    if (range.invalid) {
      notifyClient(dlId, rid, { type: 'r2dl-error', error: '下载范围无效' });
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': 'bytes */' + total, 'Content-Type': 'text/plain;charset=UTF-8' }
      });
    }

    var headers = new Headers();
    headers.set('Content-Type', head.headers.get('Content-Type') || 'application/octet-stream');
    var disposition = head.headers.get('Content-Disposition');
    if (disposition) headers.set('Content-Disposition', disposition);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Length', String(range.end - range.start + 1));
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    if (etag) headers.set('ETag', etag);
    if (range.partial) headers.set('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + total);
    var status = range.partial ? 206 : 200;

    if (request.method === 'HEAD') return new Response(null, { status: status, headers: headers });

    var start = range.start;
    var end = range.end;
    var nextOffset = start;
    var sent = 0;
    var cancelled = false;
    var activeReader = null;
    var activeAbort = null;
    var chunkRemaining = 0;
    var lastReportAt = 0;
    var rangeRetries = 0;

    var ctrl = {
      rid: rid,
      paused: false,
      cancelled: false,
      waiters: [],
      wake: function () {
        var list = ctrl.waiters;
        ctrl.waiters = [];
        for (var i = 0; i < list.length; i++) { try { list[i](); } catch (_) {} }
      }
    };
    if (dlId) controls[dlId] = ctrl;

    function cleanupControl() {
      if (dlId && controls[dlId] === ctrl) {
        try { delete controls[dlId]; } catch (_) { controls[dlId] = undefined; }
      }
    }

    function report(force) {
      if (!dlId) return;
      var now = Date.now();
      if (!force && now - lastReportAt < 250) return;
      lastReportAt = now;
      notifyClient(dlId, rid, { type: 'r2dl-progress', loaded: start + sent, total: total });
    }

    function closeActive() {
      var reader = activeReader;
      var abort = activeAbort;
      activeReader = null;
      activeAbort = null;
      if (abort) { try { abort.abort(); } catch (_) {} }
      if (reader) { try { reader.cancel().catch(function () {}); } catch (_) {} }
    }
    ctrl.abortActive = closeActive;

    function isFatalRangeStatus(status) {
      return status === 400 || status === 401 || status === 403 || status === 404 ||
        status === 410 || status === 413 || status === 416;
    }

    var stream = new ReadableStream({
      async pull(controller) {
        while (!cancelled) {
          try {
            while (!cancelled) {
              if (ctrl.cancelled) {
                closeActive();
                throw new Error('download canceled');
              }
              if (ctrl.paused) {
                // Drop the in-flight upstream range request so the pause does not hold a Worker
                // stream open, keep the exact byte offset in chunkRemaining, and wait for resume.
                closeActive();
                report(true);
                await new Promise(function (resolve) { ctrl.waiters.push(resolve); });
                continue;
              }
              if (!activeReader) {
                if (chunkRemaining <= 0 && nextOffset > end) {
                  cleanupControl();
                  notifyClient(dlId, rid, { type: 'r2dl-done', loaded: start + sent, total: total });
                  controller.close();
                  return;
                }
                var chunkStart;
                var chunkEnd;
                if (chunkRemaining > 0) {
                  // Resuming a paused or failed chunk: ask only for the bytes not delivered yet.
                  chunkEnd = nextOffset - 1;
                  chunkStart = chunkEnd - chunkRemaining + 1;
                } else {
                  chunkStart = nextOffset;
                  chunkEnd = Math.min(end, chunkStart + CHUNK_SIZE - 1);
                  nextOffset = chunkEnd + 1;
                  chunkRemaining = chunkEnd - chunkStart + 1;
                }
                activeAbort = new AbortController();
                var res = await fetch(target.href, {
                  method: 'GET',
                  credentials: 'same-origin',
                  cache: 'no-store',
                  headers: { 'Range': 'bytes=' + chunkStart + '-' + chunkEnd },
                  signal: activeAbort.signal
                });
                if (cancelled) { closeActive(); return; }
                if (res.status !== 206 || !res.body) {
                  if (res.body) { try { res.body.cancel().catch(function () {}); } catch (_) {} }
                  var rangeErr = new Error('download range request failed: HTTP ' + res.status);
                  rangeErr.fatal = isFatalRangeStatus(res.status);
                  throw rangeErr;
                }
                activeReader = res.body.getReader();
              }

              var result = await activeReader.read();
              if (cancelled) { closeActive(); return; }
              if (ctrl.paused) { closeActive(); return; }
              if (result.done) {
                var missing = chunkRemaining;
                closeActive();
                if (missing > 0) throw new Error('download chunk ended early (' + missing + ' bytes missing)');
                continue;
              }
              var value = result.value;
              if (!value || !value.byteLength) continue;
              var out = value;
              if (out.byteLength >= chunkRemaining) {
                if (out.byteLength > chunkRemaining) out = out.subarray(0, chunkRemaining);
                chunkRemaining = 0;
                var finished = activeReader;
                var finishedAbort = activeAbort;
                activeReader = null;
                activeAbort = null;
                controller.enqueue(out);
                sent += out.byteLength;
                rangeRetries = 0;
                report(false);
                if (finishedAbort) { try { finishedAbort.abort(); } catch (_) {} }
                if (finished) { try { finished.cancel().catch(function () {}); } catch (_) {} }
                return;
              }
              chunkRemaining -= out.byteLength;
              controller.enqueue(out);
              sent += out.byteLength;
              rangeRetries = 0;
              report(false);
              return;
            }
          } catch (err) {
            closeActive();
            if (cancelled) return;
            if (ctrl.cancelled) {
              cleanupControl();
              notifyClient(dlId, rid, { type: 'r2dl-error', error: 'download canceled' });
              try { controller.error(err); } catch (_) {}
              return;
            }
            if (ctrl.paused) continue;
            if ((err && err.fatal) || rangeRetries >= MAX_RANGE_RETRIES) {
              cleanupControl();
              notifyClient(dlId, rid, { type: 'r2dl-error', error: String((err && err.message) || err || 'download failed') });
              try { controller.error(err); } catch (_) {}
              return;
            }
            rangeRetries++;
            report(true);
            await new Promise(function (resolve) {
              setTimeout(resolve, Math.min(2500, 300 * Math.pow(2, rangeRetries - 1)));
            });
          }
        }
      },
      cancel() {
        cancelled = true;
        cleanupControl();
        closeActive();
        notifyClient(dlId, rid, { type: 'r2dl-error', error: '浏览器已取消下载' });
      }
    });

    return new Response(stream, { status: status, headers: headers });
  }

  self.addEventListener('fetch', function (event) {
    var request = event.request;
    if (request.method !== 'GET' && request.method !== 'HEAD') return;
    var url;
    try { url = new URL(request.url); } catch (_) { return; }
    if (url.origin !== self.location.origin || url.pathname !== SW_PREFIX) return;
    event.respondWith(handleDownload(request));
  });
}

function serviceWorkerSource() {
  return '(' + r2DriveDownloadWorker.toString() + ')();\n';
}

function isEditableTextFile(path = '') {
  const name = virtualPathName(path).toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop() : name;
  return ['txt','md','markdown','log','csv','json','jsonl','xml','html','css','js','ts','jsx','tsx','mjs','cjs','py','java','c','cpp','h','hpp','go','rs','rb','php','sh','bash','zsh','ps1','sql','yaml','yml','toml','ini','cfg','conf','env','gitignore','dockerfile','makefile'].includes(ext);
}

async function textFileResponse(request, env, R2, path) {
  const clean = assertVirtualPath(path);
  if (!isEditableTextFile(clean)) return jsonResponse({ ok: false, error: 'not an editable text file' }, 400);
  const entry = await getFileEntry(env, clean);
  if (!entry) return jsonResponse({ ok: false, error: 'file not found' }, 404);
  const meta = await R2.head(entry.storageKey);
  if (!meta) return jsonResponse({ ok: false, error: 'storage object not found' }, 404);
  if (request.method === 'GET') {
    const obj = await R2.get(entry.storageKey);
    if (!obj) return jsonResponse({ ok: false, error: 'storage object not found' }, 404);
    return new Response(obj.body, {
      headers: {
        'Content-Type': (entry.contentType && entry.contentType.startsWith('text/')) ? entry.contentType : 'text/plain;charset=UTF-8',
        'Cache-Control': 'no-store',
        'ETag': meta.etag || ''
      }
    });
  }
  const expected = request.headers.get('If-Match') || '';
  if (expected && meta.etag && expected !== meta.etag) {
    return jsonResponse({ ok: false, error: '文件已被其他操作修改，请刷新后再保存' }, 409);
  }
  const text = await request.text();
  const bytes = new TextEncoder().encode(text);
  if (bytes.byteLength > 2 * 1024 * 1024) return jsonResponse({ ok: false, error: 'text file too large (max 2MB)' }, 413);
  const mime = getMimeType(clean);
  const contentType = mime === 'application/octet-stream' ? 'text/plain;charset=UTF-8' : mime;
  const object = await R2.put(entry.storageKey, bytes, { httpMetadata: { contentType } });
  await putFileEntry(env, {
    ...entry,
    size: bytes.byteLength,
    contentType,
    etag: object?.etag || '',
    storageType: 'r2',
    uploaded: new Date().toISOString()
  });
  return jsonResponse({ ok: true, size: bytes.byteLength, etag: object?.etag || '' });
}

async function resolveManifestParts(manifest, env) {
  const nodes = await getStorageNodes(env, true);
  const nodeMap = new Map(nodes.map(node => [node.id, node]));
  return [...manifest.parts].sort((a, b) => a.partNumber - b.partNumber).map(part => {
    if (part.storageType === 'r2' || part.nodeId === MAIN_STORAGE_NODE_ID) {
      return {
        ...part,
        storageType: 'r2',
        nodeId: MAIN_STORAGE_NODE_ID,
        nodeName: part.nodeName || '主控账号'
      };
    }
    const node = nodeMap.get(part.nodeId);
    return {
      ...part,
      storageType: 'node',
      nodeUrl: part.nodeUrl || node?.url,
      token: part.token || node?.token
    };
  });
}

async function openR2PartBody(R2, part, range) {
  if (!R2) throw new Error('missing R2 binding');
  const obj = await R2.get(part.key, r2RangeOptions(range));
  if (!obj || !obj.body) throw new Error('main part not found');
  return {
    body: obj.body,
    abort: null
  };
}

// Opens a ranged body for one manifest segment on an external storage node.
// Retries only happen before the first byte is handed to the client, so a retry can never duplicate data.
async function openNodePartBody(part, range) {
  if (!part.nodeUrl || !part.token) throw new Error('missing node credentials');
  let lastError;
  for (let attempt = 0; attempt < DOWNLOAD_NODE_FETCH_RETRIES; attempt++) {
    const controller = new AbortController();
    try {
      const res = await fetch(part.nodeUrl.replace(/\/+$/, '') + '/api/node/part?key=' + encodeURIComponent(part.key), {
        headers: {
          'Authorization': 'Bearer ' + part.token,
          'Range': `bytes=${range.start}-${range.end}`
        },
        signal: controller.signal
      });
      if (!res.ok || !res.body) throw new Error(`failed to fetch node part: ${res.status}`);
      if (res.status !== 206) {
        try { await res.body.cancel(); } catch (_) {}
        throw new Error('storage node does not support ranged downloads');
      }
      const declaredLength = Number(res.headers.get('Content-Length') || 0);
      if (declaredLength > 0 && declaredLength !== range.length) {
        try { await res.body.cancel(); } catch (_) {}
        throw new Error(`node part range length mismatch: ${declaredLength}/${range.length}`);
      }
      return {
        body: res.body,
        abort: () => controller.abort()
      };
    } catch (err) {
      try { controller.abort(); } catch (_) {}
      lastError = err;
      if (attempt < DOWNLOAD_NODE_FETCH_RETRIES - 1) await delay(250 * (attempt + 1));
    }
  }
  throw lastError;
}

function buildManifestSegments(parts, byteRange, segmentSize) {
  const segments = [];
  let offset = 0;
  for (const part of parts) {
    const partSize = Math.max(0, Number(part.size) || 0);
    const partStart = offset;
    const partEnd = partStart + partSize - 1;
    offset += partSize;
    if (partSize <= 0) continue;

    const targetStart = byteRange ? byteRange.start : partStart;
    const targetEnd = byteRange ? byteRange.end : partEnd;
    if (partEnd < targetStart || partStart > targetEnd) continue;

    let relativeStart = Math.max(0, targetStart - partStart);
    const relativeEnd = Math.min(partSize - 1, targetEnd - partStart);
    while (relativeStart <= relativeEnd) {
      const end = Math.min(relativeEnd, relativeStart + segmentSize - 1);
      segments.push({
        part,
        range: {
          start: relativeStart,
          end,
          length: end - relativeStart + 1
        }
      });
      relativeStart = end + 1;
    }
  }
  return segments;
}

async function openManifestSegmentBody(R2, part, range) {
  if (part.storageType === 'r2' || part.nodeId === MAIN_STORAGE_NODE_ID) {
    return openR2PartBody(R2, part, range);
  }
  return openNodePartBody(part, range);
}

// Native byte bridge for concatenating manifest parts. On Workers, `new TransformStream()` with no
// transformer is JS-backed and touches every chunk, while FixedLengthStream / IdentityTransformStream
// are native: piping R2 / fetch bodies into them moves bytes in native code and costs ~no CPU.
// This matters on the Workers free plan (10 ms CPU per invocation): a per-chunk JS loop silently
// truncates a multi-GB download after roughly 10 MB when the isolate is killed mid-stream.
// FixedLengthStream additionally enforces the exact expected byte count, so a short part / missing
// segment errors the stream instead of ending as a seemingly complete download.
function createDownloadBridge(expectedBytes) {
  if (expectedBytes > 0 && typeof FixedLengthStream === 'function') {
    return new FixedLengthStream(expectedBytes);
  }
  if (typeof IdentityTransformStream === 'function') {
    return new IdentityTransformStream();
  }
  return new TransformStream();
}

// Streams manifest parts straight through without buffering a whole segment in Worker memory:
// each part range is piped natively into the bridge and only one part is open at a time.
function concatManifestPartStreams(parts, R2, byteRange = null, segmentSize = DOWNLOAD_RANGE_SIZE_BYTES) {
  const segments = buildManifestSegments(parts, byteRange, segmentSize);
  const expectedBytes = segments.reduce((sum, segment) => sum + segment.range.length, 0);
  const { readable, writable } = createDownloadBridge(expectedBytes);
  let activeAbort = null;

  (async () => {
    try {
      if (!segments.length) {
        await writable.close();
        return;
      }
      for (let index = 0; index < segments.length; index++) {
        const segment = segments[index];
        const last = index === segments.length - 1;
        const source = await openManifestSegmentBody(R2, segment.part, segment.range);
        activeAbort = source.abort || null;
        try {
          // preventClose keeps the bridge open between parts; the last part closes it (and lets
          // FixedLengthStream validate the byte count) automatically.
          await source.body.pipeTo(writable, { preventClose: !last });
        } finally {
          activeAbort = null;
        }
      }
    } catch (err) {
      try { if (activeAbort) activeAbort(); } catch (_) {}
      try { await writable.abort(err); } catch (_) {}
    }
  })();

  return readable;
}

async function streamManifestFile(manifest, env, R2, byteRange = null) {
  const parts = await resolveManifestParts(manifest, env);
  return concatManifestPartStreams(parts, R2, byteRange, getDownloadRangeSize(env));
}

async function deleteManifestParts(manifest, env, preservedPartIds = new Set(), options = {}) {
  if (!isManifestFile(manifest)) return;
  const parts = await resolveManifestParts(manifest, env);
  await mapWithConcurrency(parts.filter(part => (
    (part.storageType === 'r2' || part.nodeId === MAIN_STORAGE_NODE_ID) && !preservedPartIds.has(manifestPartId(part))
  )), 16, part => env.R2_BUCKET.delete(part.key).catch(err => {
    console.error('delete R2 manifest part failed:', part.key, err?.message || err);
  }));
  await mapWithConcurrency(parts.filter(part => (
    part.storageType !== 'r2' && part.nodeId !== MAIN_STORAGE_NODE_ID && part.nodeUrl && part.token && !preservedPartIds.has(manifestPartId(part))
  )), 8, async part => {
    const res = await fetch(
      part.nodeUrl.replace(/\/+$/, '') + '/api/node/part?key=' + encodeURIComponent(part.key),
      { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + part.token } }
    ).catch(err => ({ ok: false, status: 502, text: async () => err?.message || 'node delete failed' }));
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('delete node manifest part failed:', part.nodeId, part.key, res.status, detail.slice(0, 120));
    }
  });
  if (options.adjustUsage !== false) {
    await adjustStoredNodeUsages(env, manifestNodeUsageDeltas(parts, -1, preservedPartIds));
  }
}

async function handleStorageNodeApi(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: nodeCorsHeaders({ 'Content-Length': '0' }) });
  }
  if (!isNodeRequestAuthorized(request, env)) {
    return new Response('Unauthorized', { status: 401, headers: nodeCorsHeaders() });
  }
  const R2 = env.R2_BUCKET;
  const url = new URL(request.url);

  if (url.pathname === '/api/node/ping') {
    return new Response(JSON.stringify({ ok: true, name: env.SITE_TITLE || 'R2 Storage Node' }), {
      headers: nodeCorsHeaders({ 'Content-Type': 'application/json;charset=UTF-8' })
    });
  }

  if (url.pathname === '/api/node/storage') {
    const used = await calculateR2Usage(R2);
    return new Response(JSON.stringify({ ok: true, used, total: STORAGE_TOTAL_BYTES }), {
      headers: nodeCorsHeaders({ 'Content-Type': 'application/json;charset=UTF-8' })
    });
  }

  if (url.pathname === '/api/node/r2-list' && request.method === 'GET') {
    const cursor = url.searchParams.get('cursor') || undefined;
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10) || 100));
    const listed = await R2.list({ cursor, limit, include: ['customMetadata'] });
    const objects = (listed.objects || []).map(obj => ({
      key: obj.key,
      size: obj.size || 0,
      uploaded: obj.uploaded ? new Date(obj.uploaded).toISOString() : ''
    }));
    return new Response(JSON.stringify({
      objects,
      cursor: listed.cursor || null,
      truncated: listed.truncated || false
    }), {
      headers: nodeCorsHeaders({ 'Content-Type': 'application/json;charset=UTF-8' })
    });
  }

  const key = url.searchParams.get('key');
  if (!key || key.includes('..')) return new Response('Missing key', { status: 400, headers: nodeCorsHeaders() });

  if (url.pathname === '/api/node/part' && request.method === 'PUT') {
    const expectedSize = Number(url.searchParams.get('size') || 0);
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (expectedSize > 0 && contentLength > 0 && contentLength !== expectedSize) {
      return new Response(JSON.stringify({ ok: false, error: 'part size mismatch' }), {
        status: 400,
        headers: nodeCorsHeaders({ 'Content-Type': 'application/json;charset=UTF-8' })
      });
    }
    await R2.put(key, request.body, { httpMetadata: { contentType: 'application/octet-stream' } });
    if (expectedSize > 0) {
      const meta = await R2.head(key);
      if (!meta || meta.size !== expectedSize) {
        await R2.delete(key);
        return new Response(JSON.stringify({ ok: false, error: 'stored part size mismatch' }), {
          status: 500,
          headers: nodeCorsHeaders({ 'Content-Type': 'application/json;charset=UTF-8' })
        });
      }
    }
    return new Response(JSON.stringify({ ok: true, key }), {
      headers: nodeCorsHeaders({ 'Content-Type': 'application/json;charset=UTF-8' })
    });
  }

  if (url.pathname === '/api/node/part' && (request.method === 'GET' || request.method === 'HEAD')) {
    const meta = await R2.head(key);
    if (!meta) return new Response('Not Found', { status: 404, headers: nodeCorsHeaders() });
    const range = parseByteRange(request.headers.get('Range'), meta.size || 0);
    if (range?.invalid) return rangeNotSatisfiableResponse(meta.size || 0, nodeCorsHeaders());
    const obj = request.method === 'HEAD' ? null : await R2.get(key, r2RangeOptions(range));
    if (request.method !== 'HEAD' && !obj) return new Response('Not Found', { status: 404, headers: nodeCorsHeaders() });
    return new Response(request.method === 'HEAD' ? null : obj.body, {
      status: range ? 206 : 200,
      headers: fileResponseHeaders({
        baseHeaders: nodeCorsHeaders(),
        contentType: 'application/octet-stream',
        size: meta.size || 0,
        range
      })
    });
  }

  if (url.pathname === '/api/node/part' && request.method === 'DELETE') {
    await R2.delete(key);
    return new Response(JSON.stringify({ ok: true }), {
      headers: nodeCorsHeaders({ 'Content-Type': 'application/json;charset=UTF-8' })
    });
  }

  return new Response('Not Found', { status: 404, headers: nodeCorsHeaders() });
}

async function isAuthenticated(request, env) {
  if (!env.ACCESS_PASSWORD) return true; // no password set = public
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return false;
  return verifyToken(token, env.ACCESS_PASSWORD);
}

function workerErrorResponse(request, err) {
  const url = new URL(request.url);
  const message = err?.message || 'Internal Server Error';
  const status = message === 'invalid path' || message.includes('mismatch') || message.includes('Missing') ? 400 : 500;
  console.error('Worker request failed', {
    method: request.method,
    path: url.pathname,
    error: message,
    stack: err?.stack || ''
  });
  if (url.pathname.startsWith('/api/')) {
    return jsonResponse({ ok: false, error: message }, status);
  }
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' }
  });
}

// ── Main Handler ──
export default {
  async fetch(request, env, ctx) {
    try {
    const url = new URL(request.url);
    const path = url.pathname;
    const R2 = env.R2_BUCKET;
    const siteTitle = env.SITE_TITLE || 'R2 云盘';
    const cloudIconUrl = env.CLOUD_ICON_URL || '';
    const loginBackgroundUrl = env.LOGIN_BACKGROUND_URL || '';

    if (!R2) {
      return new Response('未配置 R2 存储桶。请在 wrangler.toml 中绑定 R2_BUCKET。', { status: 500 });
    }

    if (path.startsWith('/api/node/')) {
      return handleStorageNodeApi(request, env);
    }

    if (!hasMetadataStore(env)) {
      return new Response('未配置 D1 数据库。文件路径映射需要绑定 DB。', { status: 500 });
    }

        // ── Auth endpoints ──
    if (path === '/login') {
      if (request.method === 'GET') {
        const loginError = url.searchParams.get('error') === 'wrong' ? '密码错误，请重试' : '';
        return new Response(renderLoginPage(loginError, siteTitle, cloudIconUrl, loginBackgroundUrl), { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
      }
    }

    if (path === '/api/login' && request.method === 'POST') {
      if (!env.ACCESS_PASSWORD) return Response.json({ ok: true });
      const contentType = request.headers.get('Content-Type') || '';
      const isForm = contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data');
      let password = '';
      if (isForm) {
        const form = await request.formData().catch(() => null);
        password = String((form && form.get('password')) || '');
      } else {
        const body = await request.json().catch(() => ({}));
        password = String(body.password || '');
      }
      const token = await generateToken(password, env.ACCESS_PASSWORD);
      if (password !== env.ACCESS_PASSWORD) {
        if (isForm) return new Response(null, { status: 303, headers: { 'Location': '/login?error=wrong' } });
        return Response.json({ ok: false });
      }
      const setCookie = `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DURATION / 1000}`;
      if (isForm) {
        // 原生表单导航 + 303 重定向：Set-Cookie 保存率远高于 fetch（兼容国产浏览器内核）
        return new Response(null, { status: 303, headers: { 'Location': '/', 'Set-Cookie': setCookie } });
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': setCookie
        }
      });
    }

    if (path === '/api/logout' && request.method === 'POST') {
      if (!isSameOriginRequest(request)) return csrfErrorResponse();
      return new Response('{}', {
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`
        }
      });
    }

    // ── Shared Folder Route (public, no auth required) ──
    if (path === '/shared' || path === '/shared/') {
      const subPath = url.searchParams.get('path') || '';
      const sharedPath = joinVirtualPath(SHARED_PREFIX, subPath);
      const { folders, files } = await listDirectory(env, sharedPath);
      const html = renderSharedPage(folders, files, subPath, siteTitle, cloudIconUrl);
      return new Response(html, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
    }

    // ── Shared API: List (public) ──
    if (path === '/api/shared-list') {
      const subPath = url.searchParams.get('path') || '';
      const sharedPath = joinVirtualPath(SHARED_PREFIX, subPath);
      const { folders, files } = await listDirectory(env, sharedPath);
      return Response.json({ folders, files });
    }

        // ── Clipboard API (metadata-backed, no auth required for clipboard operations) ──
    if (path.startsWith('/s/') && request.method === 'GET') {
      const shareId = normalizeShareId(path.slice(3).split('/')[0] || '');
      const share = await getShare(env, shareId);
      if (!share) {
        return new Response(renderShareMessagePage('分享不存在', '这个分享链接不存在或已被删除。', siteTitle, cloudIconUrl), {
          status: 404,
          headers: { 'Content-Type': 'text/html;charset=UTF-8' }
        });
      }

      const hasAccess = await hasShareAccess(request, env, share);
      const reason = shareInactiveReason(share);
      if (reason === 'expired' || (reason && !(shareNeedsPassword(share) && hasAccess))) {
        const message = reason === 'access_limit' ? '这个分享链接的访问次数已用完。' : '这个分享链接已过期。';
        return new Response(renderShareMessagePage('分享不可用', message, siteTitle, cloudIconUrl), {
          status: 410,
          headers: { 'Content-Type': 'text/html;charset=UTF-8' }
        });
      }

      if (shareNeedsPassword(share) && !hasAccess) {
        return new Response(renderSharePasswordPage(share, siteTitle, cloudIconUrl), {
          headers: { 'Content-Type': 'text/html;charset=UTF-8' }
        });
      }

      const activeShare = shareNeedsPassword(share) ? share : await consumeShareAccess(env, share);
      if (activeShare.targetType === 'file') {
        const file = await getFileEntry(env, activeShare.path);
        if (!file) {
          return new Response(renderShareMessagePage('文件不存在', '分享的文件已被移动或删除。', siteTitle, cloudIconUrl), {
            status: 404,
            headers: { 'Content-Type': 'text/html;charset=UTF-8' }
          });
        }
        const html = renderConditionalSharePage(activeShare, { file }, siteTitle, cloudIconUrl);
        return new Response(html, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
      }

      const subPath = assertVirtualPath(url.searchParams.get('path') || '', { allowRoot: true });
      const folderPath = shareTargetPath(activeShare, subPath);
      const { folders, files } = await listDirectory(env, folderPath);
      const html = renderConditionalSharePage(activeShare, { folders, files, currentPath: subPath }, siteTitle, cloudIconUrl);
      return new Response(html, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
    }

    if (path === '/api/share-access' && request.method === 'POST') {
      if (!isSameOriginRequest(request)) return csrfErrorResponse();
      const body = await request.json().catch(() => ({}));
      const share = await getShare(env, body.id);
      if (!share) return jsonResponse({ ok: false, error: 'share not found' }, 404);
      const reason = shareInactiveReason(share);
      if (reason) return jsonResponse({ ok: false, error: reason === 'access_limit' ? 'access limit reached' : 'share expired' }, 410);
      if (!shareNeedsPassword(share)) return jsonResponse({ ok: true, url: '/s/' + share.id });
      if (!await verifySharePassword(share, body.password || '', env)) {
        return jsonResponse({ ok: false, error: 'password incorrect' }, 403);
      }
      const updatedShare = await consumeShareAccess(env, share);
      const token = await generateShareAccessToken(updatedShare, env);
      return new Response(JSON.stringify({ ok: true, url: '/s/' + updatedShare.id }), {
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
          'Cache-Control': 'no-store',
          'Set-Cookie': `${shareAuthCookieName(updatedShare.id)}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${shareCookieMaxAge(updatedShare)}`
        }
      });
    }

    if (path === '/api/share-download' && (request.method === 'GET' || request.method === 'HEAD')) {
      const share = await getShare(env, url.searchParams.get('id') || '');
      if (!share) return new Response('Share not found', { status: 404 });
      const hasAccess = await hasShareAccess(request, env, share);
      const reason = shareInactiveReason(share);
      if (reason === 'expired' || (reason && !(shareNeedsPassword(share) && hasAccess))) {
        return new Response(reason === 'access_limit' ? 'Share access limit reached' : 'Share expired', { status: 410 });
      }
      if (shareNeedsPassword(share) && !hasAccess) return new Response('Share password required', { status: 403 });
      const filePath = shareTargetPath(share, url.searchParams.get('path') || '');
      return storedVirtualFileResponse(request, R2, filePath, env, {
        filename: virtualPathName(filePath),
        contentType: getMimeType(filePath)
      });
    }

    // ── Agent Skill download（公开，内容不含任何密钥）──
    if (path === '/skill.zip') {
      return buildSkillZipResponse(url.origin);
    }

    // ── Download accelerator Service Worker（公开，不含任何密钥；仅代理同源下载接口）──
    if (path === '/sw.js' && (request.method === 'GET' || request.method === 'HEAD')) {
      return new Response(request.method === 'HEAD' ? null : serviceWorkerSource(), {
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Service-Worker-Allowed': '/',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    // ── Agent API v1（X-API-Key 认证 + 范围/权限校验）──
    if (path.startsWith('/api/v1/')) {
      const keyRecord = await authenticateAgentKey(request, env);
      if (!keyRecord) {
        return jsonResponse({ ok: false, error: 'invalid or missing API key. Use header: X-API-Key: <key>（在云盘"设置 → API 密钥"中创建）' }, 401);
      }
      const keyScope = normalizeAgentScope(keyRecord.scope);
      const denyWrite = () => agentKeyReadOnlyError();
      const denyScope = (p) => agentKeyScopeError(keyScope || '/');

      if (path === '/api/v1/key-info') {
        return jsonResponse({
          ok: true,
          name: keyRecord.name,
          scope: keyScope ? '/' + keyScope : '/',
          permissions: normalizeAgentPermissions(keyRecord.permissions)
        });
      }
      if (path === '/api/v1/list') {
        if (!agentKeyCan(keyRecord, 'read')) return agentKeyReadOnlyError();
        const target = agentKeyTargetPath(keyRecord, url.searchParams.get('path') || '');
        if (!agentKeyPathAllowed(keyRecord, target)) return denyScope(target);
        const { folders, files } = await listDirectory(env, target);
        return jsonResponse({ ok: true, path: '/' + target, scope: keyScope ? '/' + keyScope : '/', folders, files });
      }
      if (path === '/api/v1/tree') {
        if (!agentKeyCan(keyRecord, 'read')) return agentKeyReadOnlyError();
        const target = agentKeyTargetPath(keyRecord, url.searchParams.get('path') || '');
        if (!agentKeyPathAllowed(keyRecord, target)) return denyScope(target);
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 500, 1), 2000);
        const entries = await listAllFileEntries(env, target);
        return jsonResponse({
          ok: true,
          path: '/' + target,
          scope: keyScope ? '/' + keyScope : '/',
          total: entries.length,
          truncated: entries.length > limit,
          files: entries.slice(0, limit).map(e => ({ path: e.path, name: e.name, size: e.size, uploaded: e.uploaded || null }))
        });
      }
      if (path === '/api/v1/download') {
        if (!agentKeyCan(keyRecord, 'read')) return agentKeyReadOnlyError();
        const p = url.searchParams.get('path');
        if (!p) return jsonResponse({ ok: false, error: 'missing path' }, 400);
        const clean = assertVirtualPath(p);
        if (!agentKeyPathAllowed(keyRecord, clean)) return denyScope(clean);
        if (await getFolderEntry(env, clean)) {
          return zipDownloadResponse(env, R2, [clean], virtualPathName(clean) || 'folder');
        }
        return storedVirtualFileResponse(request, R2, p, env);
      }
      if (path === '/api/v1/upload' && request.method === 'PUT') {
        if (!agentKeyCan(keyRecord, 'write')) return denyWrite();
        const p = url.searchParams.get('path');
        if (!p) return jsonResponse({ ok: false, error: 'missing path' }, 400);
        const cleanPath = assertVirtualPath(p);
        if (!agentKeyPathAllowed(keyRecord, cleanPath)) return denyScope(cleanPath);
        const mime = getMimeType(p);
        const storageKey = await createStorageKeyForPath(env, R2, cleanPath, 'file');
        const object = await R2.put(storageKey, request.body, { httpMetadata: { contentType: mime } });
        await replaceFileEntry(env, R2, fileEntryFromR2Meta(cleanPath, storageKey, object, {
          contentType: mime,
          storageType: 'r2'
        }));
        return jsonResponse({ ok: true, path: cleanPath });
      }
      if (path === '/api/v1/mkdir' && request.method === 'POST') {
        if (!agentKeyCan(keyRecord, 'write')) return denyWrite();
        const body = await request.json().catch(() => ({}));
        if (!body.path) return jsonResponse({ ok: false, error: 'missing path' }, 400);
        const cleanDir = assertVirtualPath(body.path);
        if (!agentKeyPathAllowed(keyRecord, cleanDir)) return denyScope(cleanDir);
        await putFolderEntry(env, cleanDir);
        return jsonResponse({ ok: true, path: cleanDir });
      }
      if (path === '/api/v1/rename' && request.method === 'POST') {
        if (!agentKeyCan(keyRecord, 'write')) return denyWrite();
        const body = await request.json().catch(() => ({}));
        if (!body.from || !body.to) return jsonResponse({ ok: false, error: 'missing from/to' }, 400);
        const fromPath = assertVirtualPath(body.from);
        const toPath = assertVirtualPath(body.to);
        if (!agentKeyPathAllowed(keyRecord, fromPath)) return denyScope(fromPath);
        if (!agentKeyPathAllowed(keyRecord, toPath)) return denyScope(toPath);
        try {
          await moveVirtualPath(env, R2, fromPath, toPath);
          return jsonResponse({ ok: true });
        } catch (err) {
          const message = err?.message || 'rename failed';
          return jsonResponse({ ok: false, error: message }, message === 'not found' ? 404 : 400);
        }
      }
      if (path === '/api/v1/delete' && request.method === 'DELETE') {
        if (!agentKeyCan(keyRecord, 'write')) return denyWrite();
        const p = url.searchParams.get('path');
        if (!p) return jsonResponse({ ok: false, error: 'missing path' }, 400);
        const clean = assertVirtualPath(p);
        if (!agentKeyPathAllowed(keyRecord, clean)) return denyScope(clean);
        await deleteVirtualPath(env, R2, clean, ctx);
        return jsonResponse({ ok: true, path: clean });
      }
      if (path === '/api/v1/delete-batch' && request.method === 'POST') {
        if (!agentKeyCan(keyRecord, 'write')) return denyWrite();
        const body = await request.json().catch(() => ({}));
        const paths = Array.isArray(body.paths) ? body.paths.filter(Boolean) : [];
        if (!paths.length) return jsonResponse({ ok: false, error: 'missing paths' }, 400);
        const cleaned = paths.map(p => assertVirtualPath(p));
        const outOfScope = cleaned.filter(p => !agentKeyPathAllowed(keyRecord, p));
        if (outOfScope.length) return denyScope(outOfScope[0]);
        const result = await deleteMultipleVirtualPaths(env, R2, cleaned, ctx);
        return jsonResponse({ ok: true, ...result });
      }
      return jsonResponse({ ok: false, error: 'unknown endpoint: ' + path }, 404);
    }

    if (path === '/api/clipboard' && request.method === 'POST') {
      if (!await isAuthenticated(request, env)) return new Response('Unauthorized', { status: 401 });
      if (!isSameOriginRequest(request)) return csrfErrorResponse();
      // Save clipboard to metadata store
      const clipboardId = url.searchParams.get('id') || 'default';
      const body = await request.json().catch(() => ({}));
      if (body.items && Array.isArray(body.items)) {
        await kvPutRaw(env, 'clipboard_' + clipboardId, JSON.stringify({
          items: body.items,
          action: body.action || 'copy',
          sourcePath: body.sourcePath || ''
        }), { expirationTtl: 86400 }); // 24 hours expiry
        return Response.json({ ok: true });
      }
      return Response.json({ ok: false, error: 'invalid data' }, { status: 400 });
    }
    if (path === '/api/clipboard' && request.method === 'GET') {
      if (!await isAuthenticated(request, env)) return new Response('Unauthorized', { status: 401 });
      // Get clipboard from metadata store
      const clipboardId = url.searchParams.get('id') || 'default';
      const data = await kvGetRaw(env, 'clipboard_' + clipboardId);
      if (data) {
        return new Response(data, { headers: { 'Content-Type': 'application/json' } });
      }
      return Response.json({ items: [], action: null, sourcePath: '' });
    }
    if (path === '/api/clipboard' && request.method === 'DELETE') {
      if (!await isAuthenticated(request, env)) return new Response('Unauthorized', { status: 401 });
      if (!isSameOriginRequest(request)) return csrfErrorResponse();
      // Clear clipboard from metadata store
      const clipboardId = url.searchParams.get('id') || 'default';
      await kvDelete(env, 'clipboard_' + clipboardId);
      return Response.json({ ok: true });
    }

    if (path === '/api/ui-settings' && request.method === 'GET') {
      const settings = await kvGetJson(env, UI_SETTINGS_KV_KEY) || {};
      return jsonResponse({
        theme: settings.theme === 'hollow' ? 'hollow' : 'default',
        driveBackgroundUrl: settings.driveBackground ? '/api/ui-background' : '',
        updatedAt: settings.updatedAt || ''
      });
    }

    if (path === '/api/ui-background' && request.method === 'GET') {
      const settings = await kvGetJson(env, UI_SETTINGS_KV_KEY) || {};
      if (!settings.driveBackground) return new Response('Not found', { status: 404 });
      const obj = await R2.get(UI_DRIVE_BG_R2_KEY);
      if (!obj) return new Response('Not found', { status: 404 });
      return new Response(obj.body, {
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
          'Cache-Control': 'private, max-age=31536000, immutable'
        }
      });
    }

    // ── Auth check ──
    const authed = await isAuthenticated(request, env);
    if (!authed) {
      if (path.startsWith('/api/')) {
        // Allow public download from shared folder
        if (path === '/api/download') {
          const filePath = url.searchParams.get('path') || '';
          if (filePath.startsWith(SHARED_PREFIX + '/')) {
            return storedVirtualFileResponse(request, R2, filePath, env, {
              filename: virtualPathName(filePath),
              contentType: getMimeType(filePath)
            });
          }
        }
        return new Response('Unauthorized', { status: 401 });
      }
      return Response.redirect(new URL('/login', request.url), 302);
    }

    // ── API Routes ──

    if (path.startsWith('/api/') && isUnsafeMethod(request.method) && !isSameOriginRequest(request)) {
      return csrfErrorResponse();
    }

    if (path === '/api/ui-settings' && request.method === 'GET') {
      const settings = await kvGetJson(env, UI_SETTINGS_KV_KEY) || {};
      return jsonResponse({
        theme: settings.theme === 'hollow' ? 'hollow' : 'default',
        driveBackgroundUrl: settings.driveBackground ? '/api/ui-background' : '',
        updatedAt: settings.updatedAt || ''
      });
    }

    if (path === '/api/ui-settings' && request.method === 'PUT') {
      const body = await request.json().catch(() => ({}));
      const current = await kvGetJson(env, UI_SETTINGS_KV_KEY) || {};
      const theme = body.theme === 'hollow' ? 'hollow' : 'default';
      await kvPutJson(env, UI_SETTINGS_KV_KEY, { ...current, theme, updatedAt: new Date().toISOString() });
      return jsonResponse({ ok: true, theme });
    }

    if (path === '/api/ui-background' && request.method === 'GET') {
      const settings = await kvGetJson(env, UI_SETTINGS_KV_KEY) || {};
      if (!settings.driveBackground) return new Response('Not found', { status: 404 });
      const obj = await R2.get(UI_DRIVE_BG_R2_KEY);
      if (!obj) return new Response('Not found', { status: 404 });
      return new Response(obj.body, {
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
          'Cache-Control': 'private, max-age=31536000, immutable'
        }
      });
    }

    if (path === '/api/ui-background' && request.method === 'PUT') {
      const contentType = request.headers.get('Content-Type') || 'image/jpeg';
      if (!String(contentType).startsWith('image/')) return jsonResponse({ ok: false, error: 'only image uploads allowed' }, 400);
      const buf = await request.arrayBuffer();
      if (!buf.byteLength) return jsonResponse({ ok: false, error: 'empty body' }, 400);
      if (buf.byteLength > 8 * 1024 * 1024) return jsonResponse({ ok: false, error: 'image too large (max 8MB)' }, 413);
      await R2.put(UI_DRIVE_BG_R2_KEY, buf, { httpMetadata: { contentType: contentType.split(';')[0].trim() || 'image/jpeg' } });
      const current = await kvGetJson(env, UI_SETTINGS_KV_KEY) || {};
      const updatedAt = new Date().toISOString();
      await kvPutJson(env, UI_SETTINGS_KV_KEY, { ...current, driveBackground: true, updatedAt });
      return jsonResponse({ ok: true, url: '/api/ui-background', updatedAt });
    }

    if (path === '/api/ui-background' && request.method === 'DELETE') {
      await R2.delete(UI_DRIVE_BG_R2_KEY).catch(() => {});
      const current = await kvGetJson(env, UI_SETTINGS_KV_KEY) || {};
      await kvPutJson(env, UI_SETTINGS_KV_KEY, { ...current, driveBackground: false, updatedAt: new Date().toISOString() });
      return jsonResponse({ ok: true });
    }

    if (path === '/api/text-file' && (request.method === 'GET' || request.method === 'PUT')) {
      return textFileResponse(request, env, R2, url.searchParams.get('path') || '');
    }

    if (path === '/api/shares' && request.method === 'GET') {
      try {
        const shares = await listShares(env, url.searchParams.get('path') || '');
        return jsonResponse({ shares: shares.map(publicShare).filter(Boolean) });
      } catch (err) {
        console.error('list shares failed:', err);
        return jsonResponse({ ok: false, error: err?.message || 'list shares failed' }, 500);
      }
    }

    if (path === '/api/shares/refresh' && request.method === 'POST') {
      try {
        const body = await request.json().catch(() => ({}));
        const id = body.id || url.searchParams.get('id') || '';
        const share = await refreshShareLink(env, id);
        return jsonResponse({ ok: true, share: publicShare(share) });
      } catch (err) {
        const message = err?.message || 'refresh failed';
        return jsonResponse({ ok: false, error: message }, message === 'not found' ? 404 : 400);
      }
    }

    if (path === '/api/shares' && request.method === 'POST') {
      try {
        const body = await request.json().catch(() => ({}));
        const share = await createShare(env, body);
        return jsonResponse({ ok: true, share: publicShare(share) });
      } catch (err) {
        const message = err?.message || 'share create failed';
        return jsonResponse({ ok: false, error: message }, message === 'not found' ? 404 : 400);
      }
    }

    if (path === '/api/shares' && request.method === 'PUT') {
      try {
        const body = await request.json().catch(() => ({}));
        const id = body.id || url.searchParams.get('id') || '';
        const share = await updateShare(env, id, body);
        return jsonResponse({ ok: true, share: publicShare(share) });
      } catch (err) {
        const message = err?.message || 'share update failed';
        return jsonResponse({ ok: false, error: message }, message === 'not found' ? 404 : 400);
      }
    }

    if (path === '/api/shares' && request.method === 'DELETE') {
      const id = url.searchParams.get('id') || '';
      if (!normalizeShareId(id)) return jsonResponse({ ok: false, error: 'missing id' }, 400);
      await deleteShare(env, id);
      return jsonResponse({ ok: true });
    }

    // ── API 密钥管理（Agent 接入，会话鉴权）──
    if (path === '/api/version-check' && request.method === 'GET') {
      // 服务端代理版本检查：浏览器直连 raw.githubusercontent.com 在部分网络下会永久挂起
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6000);
        const res = await fetch(UPSTREAM_VERSION_URL, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) return jsonResponse({ ok: false, error: 'upstream HTTP ' + res.status }, 502);
        const data = await res.json();
        return jsonResponse({ ok: true, data });
      } catch (err) {
        return jsonResponse({ ok: false, error: 'upstream fetch failed' }, 502);
      }
    }
    if (path === '/api/agent-keys' && request.method === 'GET') {
      return jsonResponse({ ok: true, keys: await listAgentKeys(env) });
    }
    if (path === '/api/agent-keys' && request.method === 'POST') {
      if (!isSameOriginRequest(request)) return csrfErrorResponse();
      const body = await request.json().catch(() => ({}));
      let scope = '';
      try {
        scope = assertVirtualPath(body.scope || '', { allowRoot: true });
      } catch (_) {
        return jsonResponse({ ok: false, error: 'invalid scope' }, 400);
      }
      const created = await createAgentKey(env, body.name, { scope: scope, permissions: body.permissions });
      return jsonResponse({ ok: true, key: created.rawKey, record: agentKeyPublic(created.record) });
    }
    if (path === '/api/agent-keys' && request.method === 'DELETE') {
      if (!isSameOriginRequest(request)) return csrfErrorResponse();
      if (url.searchParams.get('revoked') === '1') {
        const removed = await purgeRevokedAgentKeys(env);
        return jsonResponse({ ok: true, removed });
      }
      const id = url.searchParams.get('id') || '';
      if (!id) return jsonResponse({ ok: false, error: 'missing id' }, 400);
      if (url.searchParams.get('hard') === '1') {
        const ok = await deleteAgentKey(env, id);
        return jsonResponse({ ok }, ok ? 200 : 404);
      }
      const ok = await revokeAgentKey(env, id);
      return jsonResponse({ ok }, ok ? 200 : 404);
    }
    if (path === '/api/agent-keys/reveal' && request.method === 'POST') {
      if (!isSameOriginRequest(request)) return csrfErrorResponse();
      const body = await request.json().catch(() => ({}));
      const record = await getAgentKeyRecord(env, body.id);
      if (!record) return jsonResponse({ ok: false, error: 'not found' }, 404);
      if (record.revoked) return jsonResponse({ ok: false, error: 'revoked' }, 410);
      if (!record.enc) return jsonResponse({ ok: false, error: 'legacy' }, 409);
      const key = await decryptAgentSecret(env, record.enc);
      if (!key) return jsonResponse({ ok: false, error: 'decrypt_failed' }, 409);
      return jsonResponse({ ok: true, key });
    }
    if (path === '/api/agent-keys/rotate' && request.method === 'POST') {
      if (!isSameOriginRequest(request)) return csrfErrorResponse();
      const body = await request.json().catch(() => ({}));
      const rotated = await rotateAgentKey(env, body.id);
      if (!rotated) return jsonResponse({ ok: false, error: 'not found' }, 404);
      return jsonResponse({ ok: true, key: rotated.rawKey, record: agentKeyPublic(rotated.record) });
    }

    if (path === '/api/storage-nodes' && request.method === 'GET') {
      try {
        const nodes = await getStorageNodes(env, true);
        const safeNodes = Array.isArray(nodes) ? nodes : [];
        return jsonResponse({ nodes: safeNodes.map(n => publicNode(n || {})) });
      } catch (err) {
        console.error('getStorageNodes failed:', err?.message || err);
        return jsonResponse({ nodes: [], error: 'storage nodes unavailable' });
      }
    }

    if (path === '/api/storage-nodes' && request.method === 'POST') {
      try {
        const body = await request.json().catch(() => ({}));
        const nodes = await getStorageNodes(env, true);
        const existing = body.id ? nodes.find(item => item.id === body.id) : null;
        const node = sanitizeNode({
          id: body.id || crypto.randomUUID(),
          name: body.name,
          url: body.url,
          token: body.token,
          enabled: body.enabled !== false,
          weight: body.weight,
          createdAt: existing?.createdAt || new Date().toISOString()
        });
        if (!node.name || !node.url || !node.token) return jsonResponse({ ok: false, error: 'missing fields' }, 400);
        const index = nodes.findIndex(item => item.id === node.id);
        if (index >= 0) nodes[index] = node;
        else nodes.push(node);
        await saveStorageNodes(env, nodes);
        return jsonResponse({ ok: true, node: publicNode(node) });
      } catch (err) {
        console.error('saveStorageNode failed:', err?.message || err);
        return jsonResponse({ ok: false, error: 'save failed: ' + (err?.message || 'unknown error') }, 500);
      }
    }

    if (path === '/api/storage-nodes' && request.method === 'DELETE') {
      try {
        const id = url.searchParams.get('id');
        if (!id) return jsonResponse({ ok: false, error: 'missing id' }, 400);
        const nodes = await getStorageNodes(env, true);
        await saveStorageNodes(env, nodes.filter(node => node.id !== id));
        return jsonResponse({ ok: true });
      } catch (err) {
        console.error('deleteStorageNode failed:', err?.message || err);
        return jsonResponse({ ok: false, error: 'delete failed: ' + (err?.message || 'unknown error') }, 500);
      }
    }

    if (path === '/api/storage-nodes/test' && request.method === 'POST') {
      const id = url.searchParams.get('id');
      const nodes = await getStorageNodes(env, true);
      const node = nodes.find(item => item.id === id);
      if (!node) return jsonResponse({ ok: false, error: 'not found' }, 404);
      const ping = await fetch(node.url + '/api/node/ping?key=ping', {
        headers: getNodeAuthHeaders(node)
      }).catch(() => null);
      if (!ping?.ok) return jsonResponse({ ok: false, error: 'ping failed' }, 502);
      const storage = await fetch(node.url + '/api/node/storage?key=storage', {
        headers: getNodeAuthHeaders(node)
      }).catch(() => null);
      if (!storage?.ok) {
        return jsonResponse({ ok: false, ping: true, storage: false, error: 'storage unavailable' }, 502);
      }
      const storageData = await storage.json().catch(() => ({}));
      return jsonResponse({
        ok: true,
        ping: true,
        storage: true,
        used: storageData.used || 0,
        total: storageData.total || STORAGE_TOTAL_BYTES
      });
    }

    // R2 file viewer — list objects for main or external storage node
    if (path === '/api/storage-nodes/r2-files' && request.method === 'GET') {
      try {
        const id = url.searchParams.get('id') || 'main';
        const cursor = url.searchParams.get('cursor') || undefined;
        const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10) || 100));

        if (id === 'main') {
          // List R2 objects directly for the main account
          const listed = await R2.list({ cursor, limit, include: ['customMetadata'] });
          const objects = (listed.objects || []).map(obj => ({
            key: obj.key,
            size: obj.size || 0,
            uploaded: obj.uploaded ? new Date(obj.uploaded).toISOString() : ''
          }));
          return jsonResponse({
            objects,
            cursor: listed.cursor || null,
            truncated: listed.truncated || false
          });
        }

        // Proxy to external node
        const nodes = await getStorageNodes(env, true);
        const node = nodes.find(item => item.id === id);
        if (!node) return jsonResponse({ ok: false, error: 'node not found' }, 404);

        const params = new URLSearchParams();
        params.set('limit', String(limit));
        if (cursor) params.set('cursor', cursor);
        const nodeRes = await fetch(node.url + '/api/node/r2-list?' + params.toString(), {
          headers: getNodeAuthHeaders(node)
        });
        if (!nodeRes.ok) {
          return jsonResponse({ ok: false, error: 'node r2-list failed: ' + nodeRes.status }, 502);
        }
        const data = await nodeRes.json();
        return jsonResponse(data);
      } catch (err) {
        console.error('r2-files failed:', err?.message || err);
        return jsonResponse({ ok: false, error: 'r2-files failed: ' + (err?.message || 'unknown error') }, 500);
      }
    }

    // List files
    if (path === '/api/list') {
      const prefix = url.searchParams.get('path') || '';
      const { folders, files } = await listDirectory(env, prefix);
      return Response.json({ folders, files });
    }

        // Storage usage (for capacity display)
        if (path === '/api/storage') {
          const nodes = await getStorageNodes(env);
          const mainUsed = await calculateR2Usage(R2);
          const usageNodes = [{
            id: 'main',
            name: '主控账号',
            used: mainUsed,
            total: STORAGE_TOTAL_BYTES,
            online: true
          }];

          const nodeUsages = await Promise.all(nodes.map(async node => {
            try {
              const res = await fetch(node.url + '/api/node/storage?key=storage', {
                headers: getNodeAuthHeaders(node)
              });
              if (!res.ok) throw new Error('storage unavailable');
              const data = await res.json();
              return {
                id: node.id,
                name: node.name,
                used: data.used || 0,
                total: data.total || STORAGE_TOTAL_BYTES,
                online: true,
                storageAvailable: true
              };
            } catch {
              const ping = await fetch(node.url + '/api/node/ping?key=ping', {
                headers: getNodeAuthHeaders(node)
              }).catch(() => null);
              return {
                id: node.id,
                name: node.name,
                used: 0,
                total: STORAGE_TOTAL_BYTES,
                online: !!ping?.ok,
                storageAvailable: false
              };
            }
          }));

          usageNodes.push(...nodeUsages);
          const used = usageNodes.reduce((sum, node) => sum + (node.used || 0), 0);
          const total = usageNodes.reduce((sum, node) => sum + (node.total || STORAGE_TOTAL_BYTES), 0);
          return Response.json({ used, total, nodes: usageNodes });
        }

    // Download / serve file
    if (path === '/api/download') {
      const filePath = url.searchParams.get('path');
      if (!filePath) return new Response('Missing path', { status: 400 });
      const clean = assertVirtualPath(filePath);
      if (await getFolderEntry(env, clean)) {
        // Folder download: stream as ZIP archive (HEAD only reports attachment headers)
        const zipName = virtualPathName(clean) || 'download';
        if (request.method === 'HEAD') return zipDownloadHeadResponse(zipName);
        return zipDownloadResponse(env, R2, [clean], zipName);
      }
      return storedVirtualFileResponse(request, R2, filePath, env);
    }

    // Batch download (multi-selection): POST form-urlencoded `paths` (repeatable), streamed as ZIP
    if (path === '/api/batch-download' && request.method === 'POST') {
      const form = await request.formData().catch(() => null);
      const paths = form ? form.getAll('paths').map(item => String(item)).filter(Boolean) : [];
      if (!paths.length) return jsonResponse({ ok: false, error: 'no paths provided' }, 400);
      const zipName = (form.get('name') || 'download').toString() || 'download';
      try {
        return await zipDownloadResponse(env, R2, paths, zipName);
      } catch (err) {
        return jsonResponse({ ok: false, error: err?.message || 'batch download failed' }, 400);
      }
    }

    // Upload file
    if (path === '/api/upload' && request.method === 'POST') {
      const filePath = url.searchParams.get('path');
      if (!filePath) return new Response('Missing path', { status: 400 });
      const cleanPath = assertVirtualPath(filePath);
      const mime = getMimeType(filePath);
      const storageKey = await createStorageKeyForPath(env, R2, cleanPath, 'file');
      const object = await R2.put(storageKey, request.body, { httpMetadata: { contentType: mime } });
      await replaceFileEntry(env, R2, fileEntryFromR2Meta(cleanPath, storageKey, object, {
        contentType: mime,
        storageType: 'r2'
      }));
      return Response.json({ ok: true });
    }

    // Multipart upload for files larger than the Worker request body limit.
    if (path === '/api/multipart/init' && request.method === 'POST') {
      const { path: filePath, contentType } = await request.json().catch(() => ({}));
      if (!filePath) return new Response('Missing path', { status: 400 });
      const cleanPath = assertVirtualPath(filePath);
      const mime = contentType || getMimeType(filePath);
      const storageKey = await createStorageKeyForPath(env, R2, cleanPath, 'multipart');
      const upload = await R2.createMultipartUpload(storageKey, { httpMetadata: { contentType: mime } });
      await kvPutRaw(env, R2_MULTIPART_SESSION_PREFIX + upload.uploadId, JSON.stringify({
        path: cleanPath,
        storageKey,
        contentType: mime,
        createdAt: new Date().toISOString()
      }), { expirationTtl: 86400 });
      return Response.json({ key: upload.key, uploadId: upload.uploadId });
    }

    if (path === '/api/multipart/part' && request.method === 'POST') {
      const filePath = url.searchParams.get('path');
      const uploadId = url.searchParams.get('uploadId');
      const partNumber = parseInt(url.searchParams.get('partNumber') || '', 10);
      if (!filePath || !uploadId || !Number.isInteger(partNumber) || partNumber < 1) {
        return new Response('Missing multipart fields', { status: 400 });
      }
      const raw = await kvGetRaw(env, R2_MULTIPART_SESSION_PREFIX + uploadId);
      if (!raw) return new Response('Multipart session expired', { status: 404 });
      const session = JSON.parse(raw);
      if (assertVirtualPath(filePath) !== session.path) return new Response('Multipart path mismatch', { status: 400 });
      const upload = R2.resumeMultipartUpload(session.storageKey, uploadId);
      const part = await upload.uploadPart(partNumber, request.body);
      return Response.json(part);
    }

    if (path === '/api/multipart/complete' && request.method === 'POST') {
      const { path: filePath, uploadId, parts } = await request.json().catch(() => ({}));
      if (!filePath || !uploadId || !Array.isArray(parts) || parts.length === 0) {
        return new Response('Missing multipart fields', { status: 400 });
      }
      const raw = await kvGetRaw(env, R2_MULTIPART_SESSION_PREFIX + uploadId);
      if (!raw) return new Response('Multipart session expired', { status: 404 });
      const session = JSON.parse(raw);
      if (assertVirtualPath(filePath) !== session.path) return new Response('Multipart path mismatch', { status: 400 });
      const upload = R2.resumeMultipartUpload(session.storageKey, uploadId);
      const object = await upload.complete(parts);
      await replaceFileEntry(env, R2, fileEntryFromR2Meta(session.path, session.storageKey, object, {
        contentType: session.contentType,
        storageType: 'r2',
        createdAt: session.createdAt
      }));
      await kvDelete(env, R2_MULTIPART_SESSION_PREFIX + uploadId);
      return Response.json({ ok: true, key: object.key, etag: object.etag });
    }

    if (path === '/api/multipart/abort' && request.method === 'POST') {
      const { path: filePath, uploadId } = await request.json().catch(() => ({}));
      if (!filePath || !uploadId) return new Response('Missing multipart fields', { status: 400 });
      const raw = await kvGetRaw(env, R2_MULTIPART_SESSION_PREFIX + uploadId);
      if (raw) {
        const session = JSON.parse(raw);
        const upload = R2.resumeMultipartUpload(session.storageKey, uploadId);
        await upload.abort();
        await kvDelete(env, R2_MULTIPART_SESSION_PREFIX + uploadId);
      }
      return Response.json({ ok: true });
    }

    if (path === '/api/distributed/main-part' && request.method === 'PUT') {
      const sessionId = url.searchParams.get('sessionId') || '';
      const token = url.searchParams.get('token') || '';
      const partNumber = parseInt(url.searchParams.get('partNumber') || '', 10);
      if (!sessionId || !token || !Number.isInteger(partNumber) || partNumber < 1) {
        return jsonResponse({ ok: false, error: 'missing fields' }, 400);
      }
      const raw = await kvGetRaw(env, MULTIPART_SESSION_PREFIX + sessionId);
      if (!raw) return jsonResponse({ ok: false, error: 'session expired' }, 404);
      const session = JSON.parse(raw);
      const part = (session.parts || []).find(item => item.partNumber === partNumber);
      if (!part || part.storageType !== 'r2' || part.uploadToken !== token) {
        return jsonResponse({ ok: false, error: 'invalid part token' }, 401);
      }
      const expectedSize = Math.max(0, Number(part.size || 0));
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (expectedSize > 0 && contentLength > 0 && contentLength !== expectedSize) {
        return jsonResponse({ ok: false, error: 'part size mismatch' }, 400);
      }
      await R2.put(part.key, request.body, { httpMetadata: { contentType: 'application/octet-stream' } });
      if (expectedSize > 0) {
        const meta = await R2.head(part.key);
        if (!meta || meta.size !== expectedSize) {
          await R2.delete(part.key);
          return jsonResponse({ ok: false, error: 'stored part size mismatch' }, 500);
        }
      }
      return jsonResponse({ ok: true, key: part.key });
    }

    if (path === '/api/distributed/node-part' && request.method === 'PUT') {
      const sessionId = url.searchParams.get('sessionId') || '';
      const token = url.searchParams.get('token') || '';
      const partNumber = parseInt(url.searchParams.get('partNumber') || '', 10);
      if (!sessionId || !token || !Number.isInteger(partNumber) || partNumber < 1) {
        return jsonResponse({ ok: false, error: 'missing fields' }, 400);
      }
      const raw = await kvGetRaw(env, MULTIPART_SESSION_PREFIX + sessionId);
      if (!raw) return jsonResponse({ ok: false, error: 'session expired' }, 404);
      const session = JSON.parse(raw);
      const part = (session.parts || []).find(item => item.partNumber === partNumber);
      if (!part || part.storageType !== 'node' || part.uploadToken !== token) {
        return jsonResponse({ ok: false, error: 'invalid part token' }, 401);
      }
      if (!part.nodeUrl || !part.token || !part.key) {
        return jsonResponse({ ok: false, error: 'invalid node part config' }, 500);
      }

      const expectedSize = Math.max(0, Number(part.size || 0));
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (expectedSize > 0 && contentLength > 0 && contentLength !== expectedSize) {
        return jsonResponse({ ok: false, error: 'part size mismatch' }, 400);
      }

      const nodeUrl = part.nodeUrl.replace(/\/+$/, '') + '/api/node/part?key='
        + encodeURIComponent(part.key) + '&size=' + expectedSize;
      const nodeRes = await fetch(nodeUrl, {
        method: 'PUT',
        headers: getNodeAuthHeaders({ token: part.token }),
        body: request.body
      }).catch(err => ({ ok: false, status: 502, text: async () => err?.message || 'node fetch failed' }));

      if (!nodeRes.ok) {
        const text = await nodeRes.text().catch(() => '');
        return jsonResponse({
          ok: false,
          error: 'node upload failed',
          nodeId: part.nodeId,
          status: nodeRes.status || 502,
          detail: text.slice(0, 200)
        }, 502);
      }
      return jsonResponse({ ok: true, key: part.key, nodeId: part.nodeId });
    }

    if (path === '/api/distributed/init' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const filePath = String(body.path || '').trim();
      const fileSize = Number(body.size || 0);
      const chunkSize = Number(body.chunkSize || 0);
      const totalParts = Number(body.parts || 0);
      if (!filePath || fileSize <= 0 || chunkSize <= 0 || totalParts <= 0) {
        return jsonResponse({ ok: false, error: 'missing fields' }, 400);
      }
      if (fileSize <= DISTRIBUTED_UPLOAD_THRESHOLD_BYTES) {
        return jsonResponse({ ok: false, error: 'file below distributed threshold' }, 409);
      }
      const cleanPath = assertVirtualPath(filePath);
      const nodes = [mainStorageNode(), ...await getStorageNodes(env)];

      const sessionId = crypto.randomUUID();
      const now = new Date().toISOString();
      const storageKey = await createStorageKeyForPath(env, R2, cleanPath, 'manifest');
      const partSizes = [];
      for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
        partSizes.push(Math.min(chunkSize, fileSize - (partNumber - 1) * chunkSize));
      }
      const allocatedNodes = await allocateDistributedParts(env, nodes, partSizes);
      const parts = [];

      for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
        const node = allocatedNodes[partNumber - 1];
        const partKey = NODE_PART_PREFIX + sessionId + '_' + String(partNumber).padStart(6, '0');
        const partSize = partSizes[partNumber - 1];
        const isMain = node.id === MAIN_STORAGE_NODE_ID || node.storageType === 'r2';
        const uploadToken = crypto.randomUUID().replace(/-/g, '');
        parts.push({
          partNumber,
          size: partSize,
          key: partKey,
          storageType: isMain ? 'r2' : 'node',
          nodeId: isMain ? MAIN_STORAGE_NODE_ID : node.id,
          nodeName: isMain ? '主控账号' : node.name,
          nodeUrl: isMain ? '' : node.url,
          token: isMain ? '' : node.token,
          uploadToken,
          uploadUrl: isMain
            ? '/api/distributed/main-part?sessionId=' + encodeURIComponent(sessionId) + '&partNumber=' + partNumber + '&token=' + encodeURIComponent(uploadToken)
            : '/api/distributed/node-part?sessionId=' + encodeURIComponent(sessionId) + '&partNumber=' + partNumber + '&token=' + encodeURIComponent(uploadToken),
          directUploadUrl: isMain
            ? ''
            : node.url + '/api/node/part?key=' + encodeURIComponent(partKey) + '&size=' + partSize
        });
      }

      const session = {
        version: MANIFEST_VERSION,
        sessionId,
        path: cleanPath,
        storageKey,
        size: fileSize,
        contentType: body.contentType || getMimeType(cleanPath),
        chunkSize,
        createdAt: now,
        parts
      };
      await kvPutRaw(env, MULTIPART_SESSION_PREFIX + sessionId, JSON.stringify(session), { expirationTtl: 86400 });

      // 统计分片分布情况
      const nodeSummary = new Map();
      for (const part of parts) {
        const label = part.nodeName || part.nodeId;
        const entry = nodeSummary.get(label) || { nodeName: label, nodeId: part.nodeId, parts: 0, bytes: 0 };
        entry.parts++;
        entry.bytes += part.size;
        nodeSummary.set(label, entry);
      }

      return jsonResponse({
        ok: true,
        sessionId,
        distribution: [...nodeSummary.values()],
        parts: parts.map(part => ({
          partNumber: part.partNumber,
          size: part.size,
          uploadUrl: part.uploadUrl,
          directUploadUrl: part.directUploadUrl || '',
          token: ''
        }))
      });
    }

    if (path === '/api/distributed/complete' && request.method === 'POST') {
      const { sessionId } = await request.json().catch(() => ({}));
      if (!sessionId) return jsonResponse({ ok: false, error: 'missing sessionId' }, 400);
      const raw = await kvGetRaw(env, MULTIPART_SESSION_PREFIX + sessionId);
      if (!raw) return jsonResponse({ ok: false, error: 'session expired' }, 404);
      const session = JSON.parse(raw);
      const manifest = {
        type: 'distributed-file',
        version: MANIFEST_VERSION,
        path: session.path,
        size: session.size,
        contentType: session.contentType,
        createdAt: session.createdAt,
        completedAt: new Date().toISOString(),
        parts: session.parts.map(part => ({
          partNumber: part.partNumber,
          size: part.size,
          key: part.key,
          storageType: part.storageType || 'node',
          nodeId: part.nodeId,
          nodeName: part.nodeName,
          nodeUrl: part.nodeUrl
        }))
      };
      const object = await R2.put(session.storageKey, JSON.stringify(manifest), {
        httpMetadata: { contentType: MANIFEST_CONTENT_TYPE },
        customMetadata: {
          r2driveManifest: '1',
          r2driveSize: String(session.size)
        }
      });
      await replaceFileEntry(env, R2, fileEntryFromR2Meta(session.path, session.storageKey, object, {
        size: session.size,
        contentType: session.contentType,
        storageType: 'distributed',
        uploaded: manifest.completedAt,
        createdAt: session.createdAt
      }));
      await adjustStoredNodeUsages(env, manifestNodeUsageDeltas(session.parts, 1));
      await kvDelete(env, MULTIPART_SESSION_PREFIX + sessionId);
      return jsonResponse({ ok: true });
    }

    if (path === '/api/distributed/abort' && request.method === 'POST') {
      const { sessionId } = await request.json().catch(() => ({}));
      if (!sessionId) return jsonResponse({ ok: false, error: 'missing sessionId' }, 400);
      const raw = await kvGetRaw(env, MULTIPART_SESSION_PREFIX + sessionId);
      if (raw) {
        const session = JSON.parse(raw);
        await deleteManifestParts({ type: 'distributed-file', parts: session.parts }, env, new Set(), { adjustUsage: false });
        await kvDelete(env, MULTIPART_SESSION_PREFIX + sessionId);
      }
      return jsonResponse({ ok: true });
    }

    // Server-side paste for clipboard copy/cut. Data stays inside R2/Workers.
    if (path === '/api/clipboard/paste' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const action = body.action;
      if (action !== 'copy' && action !== 'cut') {
        return jsonResponse({ ok: false, error: 'invalid action' }, 400);
      }

      const items = Array.isArray(body.items) ? body.items.map(item => String(item ?? '')) : [];
      if (!items.length) return jsonResponse({ ok: false, error: 'missing items' }, 400);

      const sourcePath = assertVirtualPath(body.sourcePath || '', { allowRoot: true });
      const targetPath = assertVirtualPath(body.targetPath || '', { allowRoot: true });
      const results = [];

      for (const rawName of items) {
        const name = normalizeVirtualPath(rawName);
        if (!name || name.includes('/')) {
          results.push({ name: rawName, ok: false, error: 'invalid item' });
          continue;
        }

        const from = joinVirtualPath(sourcePath, name);
        const to = joinVirtualPath(targetPath, name);
        if (from === to) {
          results.push({ name, from, to, ok: true, skipped: true, reason: 'same path' });
          continue;
        }

        try {
          const result = action === 'cut'
            ? await moveVirtualPath(env, R2, from, to)
            : await copyVirtualPath(env, R2, from, to);
          results.push({ name, from, to, ok: true, ...result });
        } catch (err) {
          results.push({ name, from, to, ok: false, error: err?.message || 'operation failed' });
        }
      }

      const failed = results.filter(item => !item.ok);
      return jsonResponse({
        ok: failed.length === 0,
        action,
        sourcePath,
        targetPath,
        results
      }, failed.length ? 207 : 200);
    }

    // Delete file/folder
    if (path === '/api/delete' && request.method === 'DELETE') {
      const filePath = url.searchParams.get('path');
      if (!filePath) return new Response('Missing path', { status: 400 });
      await deleteVirtualPath(env, R2, filePath, ctx);
      return Response.json({ ok: true });
    }

    // Batch delete
    if (path === '/api/delete-batch' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const paths = Array.isArray(body.paths) ? body.paths.filter(Boolean) : [];
      if (!paths.length) return new Response('Missing paths', { status: 400 });
      const result = await deleteMultipleVirtualPaths(env, R2, paths, ctx);
      return Response.json({ ok: true, ...result });
    }

    // Orphan file cleanup — scan & clean R2 objects not referenced by D1
    if (path === '/api/orphan-cleanup' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const action = body.action;

      if (action === 'scan') {
        const result = await findOrphanStorageKeys(env, R2, ctx);
        return jsonResponse({
          ok: true,
          action: 'scan',
          orphans: result.orphans,
          totalSize: result.totalSize,
          totalObjects: result.totalObjects
        });
      }

      if (action === 'clean') {
        const keys = Array.isArray(body.keys) ? body.keys.filter(Boolean) : [];
        if (!keys.length) return jsonResponse({ ok: false, error: 'no keys provided' }, 400);
        const result = await deleteOrphanStorageKeys(env, R2, keys, ctx);
        return jsonResponse({
          ok: true,
          action: 'clean',
          deleted: result.deleted,
          failed: result.failed,
          freedBytes: result.freedBytes
        });
      }

      return jsonResponse({ ok: false, error: 'unknown action: ' + (action || 'none') }, 400);
    }

    // Rename (copy + delete)
    if (path === '/api/rename' && request.method === 'POST') {
      const { from, to } = await request.json().catch(() => ({}));
      if (!from || !to) return new Response('Missing fields', { status: 400 });
      try {
        await moveVirtualPath(env, R2, from, to);
        return Response.json({ ok: true });
      } catch (err) {
        const message = err?.message || 'rename failed';
        return jsonResponse({ ok: false, error: message }, message === 'not found' ? 404 : 400);
      }
    }

    // Create folder in the metadata-backed virtual path table.
    if (path === '/api/mkdir' && request.method === 'POST') {
      const { path: folderPath } = await request.json().catch(() => ({}));
      if (!folderPath) return new Response('Missing path', { status: 400 });
      await putFolderEntry(env, folderPath);
      return Response.json({ ok: true });
    }

    // ── Backup Directory Sync API ──
    // 备份目录同步：用户独立客户端的备份目录保存，用于跨设备保留同步目录

    // 获取客户端备份目录列表
    if (path === '/api/backup-dirs' && request.method === 'GET') {
      const clientId = (url.searchParams.get('clientId') || '').trim();
      if (!clientId) return jsonResponse({ ok: false, error: 'missing clientId' }, 400);
      const dirs = await getBackupDirs(env, clientId);
      return jsonResponse({ ok: true, clientId, dirs, count: dirs.length });
    }

    // 批量替换客户端备份目录（用于全量同步）
    if (path === '/api/backup-dirs' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const clientId = String(body.clientId || '').trim();
      if (!clientId) return jsonResponse({ ok: false, error: 'missing clientId' }, 400);
      const dirs = Array.isArray(body.dirs) ? body.dirs : [];
      await saveBackupDirs(env, clientId, dirs);
      const saved = await getBackupDirs(env, clientId);
      return jsonResponse({ ok: true, clientId, dirs: saved, count: saved.length });
    }

    // 添加单个备份目录
    if (path === '/api/backup-dirs/add' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const clientId = String(body.clientId || '').trim();
      const dirPath = String(body.path || '').trim();
      if (!clientId) return jsonResponse({ ok: false, error: 'missing clientId' }, 400);
      if (!dirPath) return jsonResponse({ ok: false, error: 'missing path' }, 400);
      try {
        const dirs = await addBackupDir(env, clientId, dirPath);
        return jsonResponse({ ok: true, clientId, dirs, count: dirs.length });
      } catch (err) {
        return jsonResponse({ ok: false, error: err?.message || 'add failed' }, 400);
      }
    }

    // 删除备份目录（可指定 path 删除单个，不指定则清空全部）
    if (path === '/api/backup-dirs' && request.method === 'DELETE') {
      const clientId = (url.searchParams.get('clientId') || '').trim();
      const dirPath = (url.searchParams.get('path') || '').trim();
      if (!clientId) return jsonResponse({ ok: false, error: 'missing clientId' }, 400);
      if (dirPath) {
        const dirs = await removeBackupDir(env, clientId, dirPath);
        return jsonResponse({ ok: true, clientId, dirs, count: dirs.length, removed: dirPath });
      } else {
        await clearBackupDirs(env, clientId);
        return jsonResponse({ ok: true, clientId, dirs: [], count: 0, cleared: true });
      }
    }

    // ── UI Route ──
    if (path === '/' || path === '') {
      const prefix = url.searchParams.get('path') || '';
      const cleanPrefix = assertVirtualPath(prefix, { allowRoot: true });
      const { folders, files } = await listDirectory(env, cleanPrefix);
      const html = renderDrivePage(folders, files, cleanPrefix, siteTitle, cloudIconUrl);
      return new Response(html, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
    }

    return new Response('Not Found', { status: 404 });
    } catch (err) {
      return workerErrorResponse(request, err);
    }
  }
};
