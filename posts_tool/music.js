'use strict';
/*
 * 音乐维护后端：把选中的本地音频导入 source/music/，自动抽取内嵌封面（无则留空由用户设置），
 * 并把播放列表写回 source/js/music.js 里被标记包裹的 PLAYLIST 块；保存时对该文件夹做增删改查。
 * 删除一律走“回收站优先 → 失败降级永久删除”，与投稿的永久删除不同，更稳妥。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const id3 = require('./id3');

const START = '// <PLAYLIST>';
const END = '// </PLAYLIST>';
const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wav', '.wma']);
const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);
// 内嵌封面转码：把抽取到的图片 Buffer 转成站点可访问路径（走上传函数）
const MIME_BY_FMT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };

// ---- 名称清洗 ----
function baseName(name, ext) {
  let n = String(name || '').replace(/\.[^.]+$/, '');       // 去扩展名
  n = n.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim();
  if (!n) n = 'song-' + Date.now();
  return n + (ext || '');
}
function safeFile(name, ext, taken) {
  const set = taken || new Set();
  let n = baseName(name, ext);
  let i = 1, cand = n;
  while (set.has(cand.toLowerCase())) { cand = baseName(n.replace(/\.[^.]+$/, '') + ' (' + i++ + ')', ext); }
  set.add(cand.toLowerCase());
  return cand;
}
function isUnder(base, target) { return path.resolve(target).startsWith(path.resolve(base) + path.sep); }

// ---- 播放列表读写（解析被标记包裹的数组字面量，兼容尾逗号/行注释，但不误伤 URL 里的 //） ----
function extractPlaylist(text) {
  const s = text.indexOf(START), e = text.indexOf(END);
  if (s < 0 || e < 0 || e < s) throw new Error('未找到 PLAYLIST 标记，请确认 source/js/music.js 未被改坏');
  let region = text.slice(s + START.length, e);
  const eq = region.indexOf('=');
  if (eq < 0) throw new Error('PLAYLIST 块格式错误（缺少 =）');
  region = region.slice(eq + 1).replace(/;?\s*$/, '');
  try { return JSON.parse(region); }
  catch (err) {
    const noTrail = region.replace(/,(\s*[}\]])/g, '$1'); // 兜底：去掉尾逗号
    return JSON.parse(noTrail);
  }
}
function injectPlaylist(text, items) {
  const s = text.indexOf(START), e = text.indexOf(END);
  if (s < 0 || e < 0 || e < s) throw new Error('未找到 PLAYLIST 标记，写入中止');
  const json = JSON.stringify(items, null, 2);
  return text.slice(0, s + START.length) + '\nvar PLAYLIST = ' + json + ';\n' + text.slice(e);
}

// ---- 安全删除：回收站优先，失败降级永久删除 ----
function trash(absPath) {
  let recycled = false;
  try {
    if (process.platform === 'win32') {
      const ps = "Add-Type -AssemblyName Microsoft.VisualBasic;" +
        "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile(" +
        "'" + absPath.replace(/'/g, "''") + "'," +
        "OnlyErrorDialogs,'SendToRecycleBin')";
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', windowsHide: true });
      recycled = !fs.existsSync(absPath);
    } else if (process.platform === 'darwin') {
      execFileSync('osascript', ['-e', 'tell application "Finder" to delete (POSIX file ' +
        JSON.stringify(absPath) + ' as alias)'], { stdio: 'ignore' });
      recycled = !fs.existsSync(absPath);
    } else {
      const trashDir = path.join(os.homedir(), '.local', 'share', 'Trash', 'files');
      fs.mkdirSync(trashDir, { recursive: true });
      let dest = path.join(trashDir, path.basename(absPath)), k = 1;
      while (fs.existsSync(dest)) dest = path.join(trashDir, k++ + '-' + path.basename(absPath));
      fs.renameSync(absPath, dest);
      recycled = true;
    }
  } catch (e) { recycled = false; }
  if (!recycled && fs.existsSync(absPath)) { try { fs.unlinkSync(absPath); } catch (e) {} }
  return !fs.existsSync(absPath);
}

// ---- 主要操作 ----
// 浏览：列目录下的子目录 + 音频文件（含大小），用于选择本地歌曲
function browse(MUSIC_ROOT, dir) {
  let target = dir ? path.resolve(dir) : (fs.existsSync(dir) ? dir : MUSIC_ROOT);
  if (!fs.existsSync(target)) target = MUSIC_ROOT;
  const st = fs.statSync(target);
  if (!st.isDirectory()) throw new Error('不是目录: ' + target);
  const entries = fs.readdirSync(target, { withFileTypes: true });
  const dirs = [], audios = [];
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(target, e.name);
    if (e.isDirectory()) dirs.push(e.name);
    else if (AUDIO_EXT.has(path.extname(e.name).toLowerCase())) {
      let size = 0; try { size = fs.statSync(full).size; } catch (err) {}
      audios.push({ name: e.name, full, size });
    }
  }
  dirs.sort((a, b) => a.localeCompare(b, 'zh'));
  audios.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  return { dir: target, parent: path.dirname(target), dirs, audios };
}

// 导入一批音频（服务器本地绝对路径）：拷贝到 music 目录、抽内嵌封面、返回可编辑条目
// 不做持久删除/写入以外的破坏：仅 copy 音频 + copy 封面到 music 目录，写回留给 save。
function addSongs(deps, paths) {
  const { ROOT, MUSIC_DIR, MUSIC_FILE, uploadImage } = deps;
  if (!Array.isArray(paths) || !paths.length) throw new Error('未选择音频文件');
  if (!fs.existsSync(MUSIC_DIR)) fs.mkdirSync(MUSIC_DIR, { recursive: true });

  const listText = fs.readFileSync(MUSIC_FILE, 'utf8');
  const items = extractPlaylist(listText);
  const taken = new Set();
  for (const x of items) {
    if (x.url) taken.add(path.basename(String(x.url)).toLowerCase());
    if (x.cover && String(x.cover).startsWith('/music/')) taken.add(path.basename(String(x.cover)).toLowerCase());
  }
  const results = [];

  for (const raw of paths) {
    try {
      if (!raw || !fs.existsSync(raw) || !fs.statSync(raw).isFile()) throw new Error('文件不存在: ' + raw);
      const ext = path.extname(raw).toLowerCase();
      if (!AUDIO_EXT.has(ext)) throw new Error('不支持的音频格式: ' + ext);

      const buf = fs.readFileSync(raw);
      const meta = id3.parse(buf);
      const stem = path.basename(raw, ext);

      // 拷贝音频
      const audioName = safeFile(stem, ext, taken);
      fs.writeFileSync(path.join(MUSIC_DIR, audioName), buf);

      // 抽取内嵌封面
      let cover = '';
      if (meta.picture && meta.picture.data && meta.picture.data.length) {
        const coverName = safeFile(stem + '-cover', '.' + meta.picture.format, taken);
        fs.writeFileSync(path.join(MUSIC_DIR, coverName), meta.picture.data);
        cover = '/music/' + coverName;
      }

      results.push({
        name: (meta.title || stem).trim(),
        artist: (meta.artist || '').trim(),
        url: '/music/' + audioName,
        cover,
        embedded: !!cover
      });
    } catch (e) {
      results.push({ error: e.message, source: raw });
    }
  }
  return { items: results };
}

// 保存：写回 PLAYLIST + 对 music 目录做增删改查（删除未被引用的音频/封面）
function saveSongs(deps, items) {
  const { ROOT, MUSIC_DIR, MUSIC_FILE } = deps;
  if (!Array.isArray(items)) throw new Error('播放列表数据格式错误');

  const clean = items.map(x => ({
    name: String(x.name || '').trim() || '未命名',
    artist: String(x.artist || '').trim(),
    url: String(x.url || '').trim(),
    cover: String(x.cover || '').trim()
  })).filter(x => x.url);

  if (!fs.existsSync(MUSIC_FILE)) throw new Error('找不到 source/js/music.js');
  const text = fs.readFileSync(MUSIC_FILE, 'utf8');
  fs.writeFileSync(MUSIC_FILE, injectPlaylist(text, clean), 'utf8');

  // 归口统计：被引用的 music 目录文件
  const ref = new Set();
  for (const x of clean) {
    for (const p of [x.url, x.cover]) {
      if (p && p.startsWith('/music/')) ref.add(path.basename(decodeURIComponent(p)).toLowerCase());
    }
  }
  const removed = [];
  if (fs.existsSync(MUSIC_DIR)) {
    for (const f of fs.readdirSync(MUSIC_DIR)) {
      if (f.startsWith('.') || f.startsWith('_')) continue;
      const ext = path.extname(f).toLowerCase();
      if (!AUDIO_EXT.has(ext) && !IMG_EXT.has(ext)) continue;
      const full = path.join(MUSIC_DIR, f);
      if (!fs.statSync(full).isFile()) continue;
      if (!isUnder(MUSIC_DIR, full)) continue;
      if (!ref.has(f.toLowerCase())) { if (trash(full)) removed.push(f); }
    }
  }
  return { ok: true, count: clean.length, removed, file: path.relative(ROOT, MUSIC_FILE) };
}

// 列出现有播放列表
function listSongs(deps) {
  const { MUSIC_DIR, MUSIC_FILE } = deps;
  const text = fs.readFileSync(MUSIC_FILE, 'utf8');
  return { items: extractPlaylist(text), musicDir: path.basename(MUSIC_DIR) };
}

// 音乐文件预览（限定 music / img 目录内，防穿越）
function resolveAudio(relPath) {
  const ext = path.extname(String(relPath || '')).toLowerCase();
  const mime = MIME_BY_FMT[ext.replace('.', '')] ||
    ({ '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
       '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.wma': 'audio/x-ms-wma' })[ext];
  return mime || null;
}

module.exports = {
  AUDIO_EXT, IMG_EXT,
  browse, addSongs, saveSongs, listSongs, resolveAudio,
  extractPlaylist, injectPlaylist, safeFile,
  START, END,
};
