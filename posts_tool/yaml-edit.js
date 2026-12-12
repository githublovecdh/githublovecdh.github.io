'use strict';
/*
 * 轻量 YAML 路径编辑器（无第三方依赖）
 * 目标：只替换指定 key 路径所在那一行的“值”，完整保留注释、空行、缩进和其余结构。
 * 适用于 _config.yml / _config.butterfly.yml 这类缩进规整的映射结构。
 */

// 匹配一行“映射键”：  <缩进>key:<冒号后的内容>
// 排除：注释行、列表项(- )、块标量等。
const KEY_RE = /^(\s*)([A-Za-z0-9_.\-]+):(.*)$/;

function indentOf(space) {
  // 制表符按 2 空格折算（butterfly 用空格，这里保守处理）
  return space.replace(/\t/g, '  ').length;
}

// 解析一行的值部分：去掉行尾注释（仅在值以引号包裹时保护引号内的 #）
function parseValue(raw) {
  let v = raw;
  const t = v.trim();
  if (t === '') return { value: '', comment: '' };
  // 双引号 / 单引号包裹
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    // 找到闭合引号位置，后面可能还有注释
    const q = t[0];
    const close = t.lastIndexOf(q);
    const inner = t.slice(1, close);
    const rest = t.slice(close + 1);
    const ci = rest.indexOf('#');
    const comment = ci >= 0 ? rest.slice(ci) : '';
    return { value: unquote(inner, q), comment };
  }
  // 裸值：# 之前是值（前面需有空格才算注释），之后是注释
  let cut = -1;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '#' && (i === 0 || /\s/.test(t[i - 1]))) { cut = i; break; }
  }
  if (cut >= 0) return { value: t.slice(0, cut).trim(), comment: t.slice(cut) };
  return { value: t, comment: '' };
}

function unquote(s, q) {
  if (q === '"') return s.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  if (q === "'") return s.replace(/''/g, "'");
  return s;
}

// 根据值内容决定如何序列化（必要时加引号）
function formatValue(val) {
  if (val === null || val === undefined) return '';
  let s = String(val);
  if (s === '') return '';
  const needsQuote =
    /[:#]/.test(s) ||
    /^[\s>|&*!%@`'"]/.test(s) ||
    /[\s]$/.test(s) ||
    /^(true|false|null|~|yes|no|on|off)$/i.test(s) ||
    /^-?\d+(\.\d+)?$/.test(s) === false && /^-?\d/.test(s);
  // 布尔/数字尽量裸写；含特殊字符或首尾空格则用双引号
  if (/^-?(true|false|null|~|\d+(\.\d+)?)$/i.test(s)) return s;
  if (needsQuote) return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  return s;
}

// 在文本中定位 path 对应的键行索引（基于缩进栈维护当前键链）
function eolOf(text) { return text.indexOf('\r\n') >= 0 ? '\r\n' : '\n'; }

function locate(text, path) {
  const lines = text.split(/\r?\n/);
  const stack = []; // {indent, key}
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*#/.test(line) || line.trim() === '') continue;
    const m = line.match(KEY_RE);
    if (!m) continue;
    const indent = indentOf(m[1]);
    const key = m[2];
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    stack.push({ indent, key });
    const chain = stack.map(s => s.key);
    if (chain.length === path.length && path.every((k, idx) => k === chain[idx])) {
      return { index: i, indent, rawValue: m[3], line };
    }
  }
  return null;
}

// 读取指定路径的值（字符串）。找不到返回 null。
function readValue(text, path) {
  const loc = locate(text, path);
  if (!loc) return null;
  return parseValue(loc.rawValue).value;
}

// 写入指定路径的值，返回新的完整文本。找不到路径返回 {error}。
function writeValue(text, path, newValue) {
  const loc = locate(text, path);
  if (!loc) return { error: '未找到配置项: ' + path.join('.') };
  const lines = text.split(/\r?\n/);
  const m = lines[loc.index].match(KEY_RE);
  const indent = m[1];
  const key = m[2];
  const parsed = parseValue(m[3]);
  const commentPart = parsed.comment ? (parsed.comment ? ' ' + parsed.comment.trimStart() : '') : '';
  const valStr = formatValue(newValue);
  const newLine = indent + key + ':' + (valStr ? ' ' + valStr : '') + commentPart;
  lines[loc.index] = newLine;
  return { text: lines.join(eolOf(text)), changed: newLine !== loc.line };
}

module.exports = { readValue, writeValue, locate, formatValue };
