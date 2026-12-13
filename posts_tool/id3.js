'use strict';
/*
 * 轻量 ID3v2 解析（纯 Node，无第三方依赖）
 * 目标：从 mp3 里读出内嵌封面(APIC/PIC)与标题(TIT2)、歌手(TPE1)。
 * 覆盖 ID3v2.2 / 2.3 / 2.4 常见写法；带 unsynchronisation 的极少数文件可能失败，
 * 失败时返回 picture=null，交由用户手动设置封面即可。
 */

function readSynchsafe(buf, off) {
  return ((buf[off] & 0x7f) << 21) | ((buf[off + 1] & 0x7f) << 14) |
         ((buf[off + 2] & 0x7f) << 7) | (buf[off + 3] & 0x7f);
}
function readUInt24(buf, off) {
  return (buf[off] << 16) | (buf[off + 1] << 8) | buf[off + 2];
}
function swapUtf16(buf) { // UTF-16BE -> LE 以便 toString('utf16le')
  const o = Buffer.from(buf);
  for (let i = 0; i + 1 < o.length; i += 2) { const t = o[i]; o[i] = o[i + 1]; o[i + 1] = t; }
  return o;
}
// 按 ID3 文本编码(0=latin1,1=utf16,2=utf16be,3=utf8)解码，遇到首个 null 终止符截断
function decodeText(buf, enc) {
  if (!buf || !buf.length) return '';
  if (enc === 1) return buf.toString('utf16le').replace(/^\uFEFF/, '').split('\u0000')[0];
  if (enc === 2) return swapUtf16(buf).toString('utf16le').replace(/^\uFEFF/, '').split('\u0000')[0];
  if (enc === 3) return buf.toString('utf8').split('\u0000')[0];
  return buf.toString('latin1').split('\u0000')[0];
}

// 用魔术字节判断图片真实格式（比 mime 字符串更可靠）
function sniffFormat(buf) {
  if (buf.length >= 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'png';
  if (buf.length >= 3 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'gif';
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4D) return 'bmp';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function parseID3v2(buf) {
  const out = { title: '', artist: '', album: '', picture: null };
  if (buf.length < 10 || buf.toString('ascii', 0, 3) !== 'ID3') return out;
  const ver = buf[3];
  const flags = buf[5];
  const tagSize = readSynchsafe(buf, 6);
  const end = Math.min(buf.length, 10 + tagSize);

  // v2.4 的整个 tag 若标了 unsync flag(bit7)，帧内 0xFF00 需还原为 0xFF；此处不做全局还原，
  // 极少数文件会因此解析失败，降级为“手动设置封面”。
  const globalUnsync = (flags & 0x80) !== 0;

  let off = 10;
  if (ver === 2) {
    // v2.2：帧 ID 3 字节，长度 3 字节，无 flags
    while (off + 6 <= end) {
      const id = buf.toString('ascii', off, off + 3);
      if (!/^[A-Z0-9]{3}$/.test(id)) break;
      const size = readUInt24(buf, off + 3);
      off += 6;
      const frame = buf.slice(off, off + size);
      off += size;
      if (id === 'PIC') parsePicV22(frame, out);
      else if (id === 'TT2') out.title = decodeText(frame.slice(1), frame[0]);
      else if (id === 'TP1') out.artist = decodeText(frame.slice(1), frame[0]);
      else if (id === 'TAL') out.album = decodeText(frame.slice(1), frame[0]);
    }
    return out;
  }

  // v2.3 / v2.4：帧 ID 4 字节，长度 4 字节，flags 2 字节
  while (off + 10 <= end) {
    const id = buf.toString('ascii', off, off + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break; // 进入 padding
    let size;
    if (ver === 4) size = readSynchsafe(buf, off + 4);
    else size = buf.readUInt32BE(off + 4);
    const fFlags = buf.readUInt16BE(off + 8);
    off += 10;
    if (size <= 0 || off + size > end) break;
    let frame = buf.slice(off, off + size);
    off += size;

    // 帧级 unsync(v2.4 flag bit1) 或全局 unsync：还原 0xFF 0x00 -> 0xFF
    if ((ver === 4 && (fFlags & 0x02)) || globalUnsync) frame = reverseUnsync(frame);

    if (id === 'APIC') parseApic(frame, out);
    else if (id === 'TIT2') out.title = decodeText(frame.slice(1), frame[0]);
    else if (id === 'TPE1') out.artist = decodeText(frame.slice(1), frame[0]);
    else if (id === 'TALB') out.album = decodeText(frame.slice(1), frame[0]);
  }
  return out;
}

function reverseUnsync(frame) {
  const chunks = [];
  for (let i = 0; i < frame.length;) {
    if (frame[i] === 0xFF && frame[i + 1] === 0x00) { chunks.push(Buffer.from([0xFF])); i += 2; }
    else { chunks.push(frame.slice(i, i + 1)); i += 1; }
  }
  return Buffer.concat(chunks);
}

// APIC 帧(v2.3/2.4)：编码字节 | mime(latin1,\0) | 图片类型字节 | 描述(按编码,\0\0) | 图片数据
function parseApic(frame, out) {
  if (out.picture || frame.length < 4) return;
  const enc = frame[0];
  const mimeEnd = frame.indexOf(0x00, 1);
  if (mimeEnd < 0) return;
  const mime = frame.toString('latin1', 1, mimeEnd);
  const picType = frame[mimeEnd + 1];
  let p = mimeEnd + 2;
  p = skipText(frame, p, enc); // 跳过描述
  const data = frame.slice(p);
  applyPicture(data, mime, picType, out);
}

// PIC 帧(v2.2)：编码字节 | 3 字母格式 | 图片类型字节 | 描述(按编码,\0\0) | 图片数据
function parsePicV22(frame, out) {
  if (out.picture || frame.length < 5) return;
  const enc = frame[0];
  const format = frame.toString('latin1', 1, 4).toLowerCase();
  const picType = frame[4];
  let p = 5;
  p = skipText(frame, p, enc);
  const data = frame.slice(p);
  applyPicture(data, 'image/' + format, picType, out);
}

// 跳过一段以 null 终止的文本，返回数据起点
function skipText(frame, p, enc) {
  if (enc === 1 || enc === 2) { // UTF-16：双 null 终止
    for (; p + 1 < frame.length; p += 2) { if (frame[p] === 0 && frame[p + 1] === 0) return p + 2; }
    return frame.length;
  }
  const idx = frame.indexOf(0x00, p); // 单 null
  return idx < 0 ? frame.length : idx + 1;
}

function applyPicture(data, mime, picType, out) {
  if (!data || data.length < 100) return;
  const fmt = sniffFormat(data);
  if (!fmt) return;
  // 已有一张则保留“封面(3)”优先
  if (out.picture && out.picture.picType !== 3 && picType === 3) out.picture = null;
  else if (out.picture) return;
  out.picture = { format: fmt, mime, picType: picType == null ? 3 : picType, data };
}

// 主入口：传入整个 mp3 Buffer，返回 {title, artist, album, picture}
function parse(buf) {
  try { return parseID3v2(buf); }
  catch (e) { return { title: '', artist: '', album: '', picture: null, error: e.message }; }
}

module.exports = { parse };
