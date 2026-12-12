'use strict';
/*
 * source/_data/link.yml 的解析与序列化（针对友链固定结构，无第三方依赖）
 * 结构：分组列表，每组 class_name / class_desc / link_list[{name,link,avatar,descr}]
 */

function stripQuote(s) {
  s = s.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const q = s[0];
    let inner = s.slice(1, -1);
    if (q === '"') inner = inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    else inner = inner.replace(/''/g, "'");
    return inner;
  }
  return s;
}

// 取一行 "key: value" 或 "- key: value" 的 [key, value]
function kv(line) {
  let l = line.replace(/^\s*-\s+/, ''); // 去掉列表项前导 "- "
  const idx = l.indexOf(':');
  if (idx < 0) return null;
  return [l.slice(0, idx).trim(), stripQuote(l.slice(idx + 1))];
}

function parseLinks(text) {
  const lines = String(text).split(/\r?\n/);
  const groups = [];
  let cur = null, item = null;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^\s*/)[0].length;
    const isItem = /^\s*-\s/.test(line);
    const p = kv(line);

    if (indent === 0 && isItem) {                 // 新分组开始
      cur = { class_name: '', class_desc: '', link_list: [] };
      groups.push(cur); item = null;
      if (p) cur[p[0]] = p[1];
    } else if (cur && indent === 4 && isItem) {   // link_list 里的新卡片
      item = { name: '', link: '', avatar: '', descr: '' };
      cur.link_list.push(item);
      if (p) item[p[0]] = p[1];
    } else if (cur && item && indent >= 6) {      // 卡片字段
      if (p) item[p[0]] = p[1];
    } else if (cur && indent >= 2 && !isItem) {   // 分组字段（含 link_list: 头，值为空则忽略）
      item = null;
      if (p && !(p[0] === 'link_list' && p[1] === '')) cur[p[0]] = p[1];
    }
  }
  return groups;
}

function fmt(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (s === '') return '';
  const needQuote = /: /.test(s) || / #/.test(s) || /^[\s>|&*!%@`'"\[\]{}]/.test(s) || /[^\S\r\n]$/.test(s) || s.includes('"');
  if (needQuote) return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  return s;
}

function serializeLinks(groups) {
  const out = [
    '# 转载文章链接数据（由 posts_tool「转载链接」页可视化编辑生成）',
    '# 结构：分组 class_name/class_desc + link_list[{name,link,avatar,descr}]',
    '# 修改后需重新 hexo generate / 运行 deploy-blog.bat 才会生效。',
    '',
  ];
  for (const g of groups) {
    out.push('- class_name: ' + fmt(g.class_name));
    out.push('  class_desc: ' + fmt(g.class_desc));
    out.push('  link_list:');
    for (const it of (g.link_list || [])) {
      out.push('    - name: ' + fmt(it.name));
      out.push('      link: ' + fmt(it.link));
      out.push('      avatar: ' + fmt(it.avatar));
      out.push('      descr: ' + fmt(it.descr));
    }
    out.push('');
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

module.exports = { parseLinks, serializeLinks };
