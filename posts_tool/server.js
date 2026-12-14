'use strict';
/*
 * 博客维护工具 - 本地服务
 * 运行：node server.js   然后浏览器打开 http://127.0.0.1:4321
 * 无第三方依赖，仅用 Node 内置模块。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const { FIELDS, CONFIG_MAIN, CONFIG_THEME } = require('./fields');
const yaml = require('./yaml-edit');
const { parseLinks, serializeLinks } = require('./links');
const music = require('./music');

const ROOT = path.resolve(__dirname, '..');           // 博客根目录
const MAIN = path.join(ROOT, CONFIG_MAIN);
const THEME = path.join(ROOT, CONFIG_THEME);
const POSTS_DIR = path.join(ROOT, 'source', '_posts');
const LINK_FILE = path.join(ROOT, 'source', '_data', 'link.yml');
const UPLOAD_IMG_DIR = path.join(ROOT, 'source', 'img');
const MUSIC_DIR = path.join(ROOT, 'source', 'music');
const MUSIC_FILE = path.join(ROOT, 'source', 'js', 'music.js');
// 预览时按顺序在这些目录里找 /img/xxx 对应的真实文件
const IMG_ROOTS = [
  path.join(ROOT, 'source', 'img'),
  path.join(ROOT, 'themes', 'butterfly', 'source', 'img'),
  path.join(ROOT, 'public', 'img'),
];
const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.bmp']);
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.bmp': 'image/bmp' };
const PORT = Number(process.env.PORT || 4321);
const HOST = '127.0.0.1';

function readText(file) { return fs.readFileSync(file, 'utf8'); }

function send(res, code, obj, headers) {
  const body = typeof obj === 'string' ? obj : JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
  res.end(body);
}

function readConfig() {
  let main = '', theme = '';
  try { main = readText(MAIN); } catch (e) {}
  try { theme = readText(THEME); } catch (e) {}
  const out = [];
  for (const f of FIELDS) {
    const text = f.file === CONFIG_MAIN ? main : theme;
    let value = null;
    try { value = yaml.readValue(text, f.path); } catch (e) { value = null; }
    out.push({ id: f.id, group: f.group, label: f.label, type: f.type, hint: f.hint || '', placeholder: f.placeholder || '', file: f.file, path: f.path.join('.'), value: value == null ? '' : value });
  }
  return out;
}

function writeConfig(values) {
  const results = [];
  const files = { [CONFIG_MAIN]: { path: MAIN, text: null }, [CONFIG_THEME]: { path: THEME, text: null } };
  for (const f of FIELDS) {
    if (!(f.id in values)) continue;
    const slot = files[f.file];
    if (slot.text === null) { try { slot.text = readText(slot.path); } catch (e) { slot.text = ''; } }
    const r = yaml.writeValue(slot.text, f.path, values[f.id]);
    if (r.error) { results.push({ id: f.id, ok: false, error: r.error }); continue; }
    slot.text = r.text;
    results.push({ id: f.id, ok: true, changed: !!r.changed });
  }
  for (const name of Object.keys(files)) {
    const slot = files[name];
    if (slot.text !== null && results.some(x => x.ok)) {
      fs.writeFileSync(slot.path, slot.text, 'utf8');
    }
  }
  return results;
}

// 目录浏览：返回该目录下的子目录与 .md 文件
function browse(dir) {
  let target = dir ? path.resolve(dir) : ROOT;
  if (!fs.existsSync(target)) target = ROOT;
  const st = fs.statSync(target);
  if (!st.isDirectory()) throw new Error('不是目录: ' + target);
  const entries = fs.readdirSync(target, { withFileTypes: true });
  const dirs = [], mds = [];
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    if (e.isDirectory()) dirs.push(e.name);
    else if (/\.mdx?$/i.test(e.name)) mds.push({ name: e.name, full: path.join(target, e.name) });
  }
  dirs.sort((a, b) => a.localeCompare(b, 'zh'));
  mds.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  return { dir: target, parent: path.dirname(target), dirs, mds };
}

function nowStamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function slugify(title) {
  let s = String(title).trim()
    .replace(/[\\/:*?"<>|]/g, '')   // Windows 非法字符
    .replace(/\s+/g, '-');
  if (!s) s = 'post-' + Date.now();
  return s;
}

// 解析已有 front-matter，返回 {hasFm, fmLines, body}
function splitFrontMatter(text) {
  const nl = text.indexOf('\n');
  if (nl < 0) return { hasFm: false, fm: '', body: text };
  const first = text.slice(0, nl).replace(/\r$/, '');
  if (first.trim() !== '---') return { hasFm: false, fm: '', body: text };
  const rest = text.slice(nl + 1);
  const end = rest.search(/^---\s*$/m);
  if (end < 0) return { hasFm: false, fm: '', body: text };
  const fm = rest.slice(0, end);
  let body = rest.slice(end);
  body = body.replace(/^---[^\n]*\n?/, '');
  return { hasFm: true, fm, body };
}

function buildFrontMatter({ title, date, tags, categories, description }) {
  const lines = ['---'];
  lines.push('title: ' + yaml.formatValue(title));
  lines.push('date: ' + (date || nowStamp()));
  const arr = v => String(v || '').split(/[,，]/).map(x => x.trim()).filter(Boolean);
  const tg = arr(tags), ct = arr(categories);
  if (tg.length) lines.push('tags: [' + tg.map(x => yaml.formatValue(x)).join(', ') + ']');
  if (ct.length) lines.push('categories: [' + ct.map(x => yaml.formatValue(x)).join(', ') + ']');
  if (description && String(description).trim()) lines.push('description: ' + yaml.formatValue(description.trim()));
  lines.push('---');
  return lines.join('\n');
}

// ---------- 投稿：正文内本地图片处理 ----------

function decodeUri(s) {
  try { return decodeURIComponent(s); } catch (e) { return s; }
}
function encodeUri(s) {
  return String(s).split('/').map(seg => encodeURIComponent(seg)).join('/');
}
// 把图片引用 token 规整为本地相对/绝对路径；外链/锚点/data/已在站内的图返回 null
function localImgToken(target) {
  let t = String(target || '').trim();
  if (t.startsWith('<') && t.endsWith('>')) t = t.slice(1, -1).trim();
  if (!t) return null;
  if (/^(https?:)?\/\//i.test(t)) return null;       // http(s) 或协议相对外链
  if (/^(data|mailto|tel|javascript):/i.test(t)) return null;
  if (t.startsWith('#')) return null;                 // 页内锚点
  return t;
}

function processImages(body, mdDir, slug) {
  const IMG_DIR = UPLOAD_IMG_DIR;
  if (!fs.existsSync(IMG_DIR)) fs.mkdirSync(IMG_DIR, { recursive: true });
  const used = new Set(fs.readdirSync(IMG_DIR).map(x => x.toLowerCase()));
  const copied = new Map();   // 绝对源路径 -> { name, rel }
  const skipped = new Map();  // 原始 token -> 原因
  const missing = new Map();  // 原始 token -> 解析后的路径

  // 纯 ASCII 化（站点里图片名全用 ASCII，避免 CJK/百分号编码路径在预览或托管上 404）：
  // 保留字母数字与 . _ -，其余（含中文、空格、路径分隔）一律转 '-'，再收拢、去首尾。
  function asciiSlug(s) {
    return String(s || '')
      .replace(/[^\w.~-]+/g, '-')
      .replace(/~+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .toLowerCase();
  }

  function uniqueName(origBase) {
    const ext = path.extname(origBase).toLowerCase();
    const rawStem = path.basename(origBase, path.extname(origBase));
    const base = asciiSlug(rawStem) || 'img';
    const prefix = asciiSlug(slug);
    const stem = prefix ? (prefix + '-' + base) : base;
    let cand = (candExt(stem, ext));
    let i = 1;
    while (used.has(cand.toLowerCase())) { cand = stem + '-' + (i++) + ext; }
    used.add(cand.toLowerCase());
    return cand;
  }
  function candExt(stem, ext) {
    return IMG_EXT.has(ext) ? (stem + ext) : (stem + '.png');
  }

  function ensure(absSrc, origToken) {
    const key = path.resolve(absSrc);
    if (copied.has(key)) return copied.get(key);
    // 图片本来就在 source/img 里（作者按站点习惯直接引用了它）：复用现有文件名，不再拷贝副本。
    if (path.dirname(key) === path.resolve(IMG_DIR)) {
      const nm = path.basename(key);
      const info = { from: origToken, name: nm, rel: '/img/' + encodeUri(nm), saved: path.relative(ROOT, key) };
      copied.set(key, info);
      return info;
    }
    const cand = uniqueName(path.basename(key));
    const dest = path.join(IMG_DIR, cand);
    fs.copyFileSync(key, dest);
    const info = { from: origToken, name: cand, rel: '/img/' + encodeUri(cand), saved: path.relative(ROOT, dest) };
    copied.set(key, info);
    return info;
  }

  // 解析引用 → 绝对路径；命中已有本地文件返回绝对路径，否则返回 null 并记录原因
  function resolveLocal(token) {
    const t = localImgToken(token);
    if (t === null) { skipped.set(token, '外链/锚点，未处理'); return null; }
    let clean = t.replace(/\s+["'(].*$/, '').trim();  // 去掉行内 title 部分
    clean = decodeUri(clean);
    if (clean.startsWith('<') && clean.endsWith('>')) clean = clean.slice(1, -1);
    const abs = path.isAbsolute(clean) ? path.resolve(clean) : path.resolve(mdDir, clean);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile() && IMG_EXT.has(path.extname(abs).toLowerCase())) {
      return abs;
    }
    // 兜底：作者可能已按站点习惯写成 `img/xxx` 或 `/img/xxx`（图片其实已在 source/img 里），
    // 但相对草稿目录没找到。此时按文件名在 source/img 里查一次。
    const inImg = path.join(IMG_DIR, path.basename(clean));
    if (fs.existsSync(inImg) && fs.statSync(inImg).isFile() && IMG_EXT.has(path.extname(inImg).toLowerCase())) {
      return inImg;
    }
    missing.set(token, abs);
    return null;
  }

  function rewriteToken(token, kind) {
    const abs = resolveLocal(token);
    if (!abs) return null;
    return ensure(abs, token);
  }

  // 1) 行内图片：![alt](target "title")
  body = body.replace(
    /(!\[[^\]]*\]\(\s*)(<[^>]*>|[^)\s]+)((?:\s+(?:"[^"]*"|'[^']*'))?\s*\))/g,
    (m, head, target, tail) => {
      const info = rewriteToken(target, 'md');
      return info ? head + info.rel + tail : m;
    }
  );

  // 2) HTML <img src="...">
  body = body.replace(/<img\b[^>]*>/gi, (tag) => {
    return tag.replace(/(\bsrc\s*=\s*)(["'])([^"']*)\2/i, (mm, pre, q, val) => {
      const info = rewriteToken(val, 'html');
      return info ? pre + q + info.rel + q : mm;
    });
  });

  // 3) 引用式定义：[label]: target "title"
  body = body.replace(
    /^([ \t]*\[[^\]]+\]:[ \t]*)(<[^>]*>|[^\s]+)(.*)$/gm,
    (m, head, target, tail) => {
      const info = rewriteToken(target, 'ref');
      return info ? head + info.rel + tail : m;
    }
  );

  return {
    body,
    images: {
      copied: Array.from(copied.values()).map(x => ({ from: x.from, saved: x.saved, rel: x.rel })),
      missing: Array.from(missing.entries()).map(([token, abs]) => ({ token, tried: path.relative(ROOT, abs) || abs })),
      skipped: Array.from(skipped.entries()).map(([token, reason]) => ({ token, reason })),
    },
  };
}

function submitPost({ srcPath, title, date, tags, categories, description }) {
  if (!srcPath || !fs.existsSync(srcPath)) throw new Error('源文件不存在: ' + srcPath);
  if (!fs.statSync(srcPath).isFile()) throw new Error('源不是文件: ' + srcPath);
  if (!fs.existsSync(POSTS_DIR)) fs.mkdirSync(POSTS_DIR, { recursive: true });

  const raw = fs.readFileSync(srcPath, 'utf8');
  const parts = splitFrontMatter(raw);
  const hasFm = parts.hasFm;
  let body = parts.body;
  const finalTitle = (title && title.trim()) || path.basename(srcPath, path.extname(srcPath));
  const slug = slugify(finalTitle);

  // 正文里的本地图片：拷入 source/img、去重命名、回填引用路径
  const imgRes = processImages(body, path.dirname(srcPath), slug);
  body = imgRes.body;

  const fm = buildFrontMatter({ title: finalTitle, date, tags, categories, description });
  const newContent = fm + '\n\n' + body.replace(/^\s*\n/, '');

  let target = path.join(POSTS_DIR, slug + '.md');
  let i = 1;
  while (fs.existsSync(target)) { target = path.join(POSTS_DIR, slug + '-' + (i++) + '.md'); }

  fs.writeFileSync(target, newContent, 'utf8');
  // 复制：保留原文件，不删除（投稿仅在 _posts 生成一份，源草稿留在原处）
  const removed = false;
  return { target, title: finalTitle, hadFrontMatter: hasFm, removedSource: removed, sameFile: path.resolve(srcPath) === path.resolve(target), images: imgRes.images };
}

function readBody(req, maxBytes) {
  const limit = maxBytes || 5e7;
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > limit) reject(new Error('body too large')); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function safeImgName(name) {
  let n = String(name || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '-').toLowerCase();
  if (!/\.([a-z0-9]+)$/.test(n)) n += '.png';
  const ext = path.extname(n).toLowerCase();
  if (!IMG_EXT.has(ext)) n += '.png';
  return n;
}

// 上传：{ name, dataBase64 } -> 存到 source/img，返回站点内路径 /img/name
function uploadImage({ name, dataBase64 }) {
  if (!dataBase64) throw new Error('缺少图片数据');
  const fname = safeImgName(name);
  if (!fs.existsSync(UPLOAD_IMG_DIR)) fs.mkdirSync(UPLOAD_IMG_DIR, { recursive: true });
  const buf = Buffer.from(String(dataBase64).replace(/^data:[^,]+,/, ''), 'base64');
  if (!buf.length) throw new Error('图片数据为空');
  let target = path.join(UPLOAD_IMG_DIR, fname);
  let i = 1;
  while (fs.existsSync(target)) { target = path.join(UPLOAD_IMG_DIR, path.basename(fname, path.extname(fname)) + '-' + (i++) + path.extname(fname)); }
  fs.writeFileSync(target, buf);
  return { path: '/img/' + path.basename(target), saved: path.relative(ROOT, target) };
}

// 预览：把站点内路径 /img/xxx 解析到真实文件（限定在 IMG_ROOTS 内，防目录穿越）
function resolveImg(relPath) {
  let rel = String(relPath || '');
  rel = rel.replace(/^https?:\/\/[^/]+/, '');
  rel = rel.replace(/^\/+/, '');
  rel = rel.replace(/^img\//, '');
  if (!rel) return null;
  const ext = path.extname(rel).toLowerCase();
  if (!IMG_EXT.has(ext)) return null;
  for (const root of IMG_ROOTS) {
    const cand = path.resolve(root, rel);
    if (cand.startsWith(path.resolve(root)) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return { file: cand, mime: MIME[ext] || 'application/octet-stream' };
    }
  }
  return null;
}

// 把 /music/xxx 解析为 source/music 下的真实文件（限定目录内，防目录穿越）
function musicFile(relPath) {
  let rel = String(relPath || '');
  rel = rel.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '');
  rel = rel.replace(/^music\//, '');
  if (!rel) return null;
  const cand = path.resolve(MUSIC_DIR, rel);
  if (cand.startsWith(path.resolve(MUSIC_DIR) + path.sep) && fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
      return send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8' });
    }
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, { fields: readConfig(), root: ROOT });
    if (req.method === 'POST' && url.pathname === '/api/config') {
      const b = await readBody(req);
      return send(res, 200, { results: writeConfig(b.values || {}) });
    }
    if (req.method === 'GET' && url.pathname === '/api/browse') return send(res, 200, browse(url.searchParams.get('dir') || ''));
    if (req.method === 'GET' && url.pathname === '/api/links') {
      let groups = [];
      if (fs.existsSync(LINK_FILE)) { try { groups = parseLinks(fs.readFileSync(LINK_FILE, 'utf8')); } catch (e) { groups = []; } }
      return send(res, 200, { groups, file: path.relative(ROOT, LINK_FILE) });
    }
    if (req.method === 'POST' && url.pathname === '/api/links') {
      const b = await readBody(req);
      const groups = Array.isArray(b.groups) ? b.groups : [];
      const dir = path.dirname(LINK_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(LINK_FILE, serializeLinks(groups), 'utf8');
      return send(res, 200, { ok: true, count: groups.length, file: path.relative(ROOT, LINK_FILE) });
    }
    if (req.method === 'POST' && url.pathname === '/api/submit') {
      const b = await readBody(req);
      return send(res, 200, submitPost(b));
    }
    if (req.method === 'POST' && url.pathname === '/api/upload') {
      const b = await readBody(req);
      return send(res, 200, uploadImage(b));
    }
    if (req.method === 'GET' && url.pathname === '/api/img') {
      const hit = resolveImg(url.searchParams.get('path'));
      if (!hit) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('image not found'); }
      const buf = fs.readFileSync(hit.file);
      res.writeHead(200, { 'Content-Type': hit.mime, 'Cache-Control': 'no-cache' });
      return res.end(buf);
    }

    // ---------- 音乐维护 ----------
    if (req.method === 'GET' && url.pathname === '/api/music/browse') {
      return send(res, 200, music.browse(MUSIC_DIR, url.searchParams.get('dir') || MUSIC_DIR));
    }
    if (req.method === 'GET' && url.pathname === '/api/music/list') {
      return send(res, 200, music.listSongs({ ROOT, MUSIC_DIR, MUSIC_FILE }));
    }
    if (req.method === 'POST' && url.pathname === '/api/music/add') {
      const b = await readBody(req, 5e7);
      return send(res, 200, music.addSongs({ ROOT, MUSIC_DIR, MUSIC_FILE, uploadImage }, b.paths || []));
    }
    if (req.method === 'POST' && url.pathname === '/api/music/save') {
      const b = await readBody(req, 5e7);
      return send(res, 200, music.saveSongs({ ROOT, MUSIC_DIR, MUSIC_FILE }, b.items || []));
    }
    if (req.method === 'GET' && url.pathname === '/api/music/img') {
      const f = musicFile(url.searchParams.get('path'));
      if (!f || !music.IMG_EXT.has(path.extname(f).toLowerCase())) { res.writeHead(404); return res.end('not found'); }
      const buf = fs.readFileSync(f);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return res.end(buf);
    }
    if (req.method === 'GET' && url.pathname === '/api/music/audio') {
      const f = musicFile(url.searchParams.get('path'));
      if (!f) { res.writeHead(404); return res.end('not found'); }
      const mime = music.resolveAudio(url.searchParams.get('path')) || 'application/octet-stream';
      const stat = fs.statSync(f);
      res.writeHead(200, { 'Content-Type': mime, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(f).pipe(res);
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 400, { error: e.message });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log('博客维护工具已启动: http://' + HOST + ':' + PORT);
    console.log('博客根目录: ' + ROOT);
  });
}

module.exports = { processImages, submitPost, splitFrontMatter, buildFrontMatter, slugify };
