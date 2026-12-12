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

const ROOT = path.resolve(__dirname, '..');           // 博客根目录
const MAIN = path.join(ROOT, CONFIG_MAIN);
const THEME = path.join(ROOT, CONFIG_THEME);
const POSTS_DIR = path.join(ROOT, 'source', '_posts');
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

function submitPost({ srcPath, title, date, tags, categories, description }) {
  if (!srcPath || !fs.existsSync(srcPath)) throw new Error('源文件不存在: ' + srcPath);
  if (!fs.statSync(srcPath).isFile()) throw new Error('源不是文件: ' + srcPath);
  if (!fs.existsSync(POSTS_DIR)) fs.mkdirSync(POSTS_DIR, { recursive: true });

  const raw = fs.readFileSync(srcPath, 'utf8');
  const { hasFm, body } = splitFrontMatter(raw);
  const finalTitle = (title && title.trim()) || path.basename(srcPath, path.extname(srcPath));
  const fm = buildFrontMatter({ title: finalTitle, date, tags, categories, description });
  const newContent = fm + '\n\n' + body.replace(/^\s*\n/, '');

  const slug = slugify(finalTitle);
  let target = path.join(POSTS_DIR, slug + '.md');
  let i = 1;
  while (fs.existsSync(target)) { target = path.join(POSTS_DIR, slug + '-' + (i++) + '.md'); }

  fs.writeFileSync(target, newContent, 'utf8');
  // 移动：删除原文件（若与目标不是同一文件）
  let removed = false;
  if (path.resolve(srcPath) !== path.resolve(target)) {
    fs.unlinkSync(srcPath);
    removed = true;
  }
  return { target, title: finalTitle, hadFrontMatter: hasFm, removedSource: removed };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 5e6) reject(new Error('body too large')); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
      return send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8' });
    }
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, { fields: readConfig(), root: ROOT });
    if (req.method === 'POST' && url.pathname === '/api/config') {
      const b = await readBody(req);
      return send(res, 200, { results: writeConfig(b.values || {}) });
    }
    if (req.method === 'GET' && url.pathname === '/api/browse') return send(res, 200, browse(url.searchParams.get('dir') || ''));
    if (req.method === 'POST' && url.pathname === '/api/submit') {
      const b = await readBody(req);
      return send(res, 200, submitPost(b));
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 400, { error: e.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log('博客维护工具已启动: http://' + HOST + ':' + PORT);
  console.log('博客根目录: ' + ROOT);
});
