'use strict';
/* 精选可编辑字段定义：每项映射到某个配置文件里的 key 路径。 */

const CONFIG_MAIN = '_config.yml';
const CONFIG_THEME = '_config.butterfly.yml';

// type: text | url | list（list 用逗号分隔编辑，存回原样字符串）
const FIELDS = [
  { id: 'title',        group: '站点信息', file: CONFIG_MAIN,  path: ['title'],        label: '网站标题',        type: 'text', placeholder: '东海小筑' },
  { id: 'subtitle',     group: '站点信息', file: CONFIG_MAIN,  path: ['subtitle'],     label: '副标题',          type: 'text', placeholder: '海辺の小さな家' },
  { id: 'description',  group: '站点信息', file: CONFIG_MAIN,  path: ['description'],  label: '网站描述(SEO)',   type: 'text' },
  { id: 'keywords',     group: '站点信息', file: CONFIG_MAIN,  path: ['keywords'],     label: '关键词(SEO)',     type: 'text', hint: '逗号分隔' },
  { id: 'author',       group: '站点信息', file: CONFIG_MAIN,  path: ['author'],       label: '作者',            type: 'text' },
  { id: 'language',     group: '站点信息', file: CONFIG_MAIN,  path: ['language'],     label: '语言',            type: 'text', placeholder: 'zh-CN' },
  { id: 'timezone',     group: '站点信息', file: CONFIG_MAIN,  path: ['timezone'],     label: '时区',            type: 'text', placeholder: 'Asia/Shanghai' },
  { id: 'url',          group: '站点信息', file: CONFIG_MAIN,  path: ['url'],          label: '站点 URL',        type: 'url', hint: '对外访问根地址，如 https://cuidaniel.cn' },
  { id: 'root',         group: '站点信息', file: CONFIG_MAIN,  path: ['root'],         label: '站点 root',       type: 'text', hint: '根域名访问填 /；子路径访问填 /仓库名/' },

  { id: 'favicon',      group: '主题外观', file: CONFIG_THEME, path: ['favicon'],                 label: '网站图标 favicon', type: 'image', placeholder: '/img/favicon.png' },
  { id: 'avatar_img',   group: '主题外观', file: CONFIG_THEME, path: ['avatar', 'img'],           label: '头像图片',         type: 'image', placeholder: '/img/butterfly-icon.png' },
  { id: 'footer_since', group: '主题外观', file: CONFIG_THEME, path: ['footer', 'owner', 'since'],label: '版权起始年份',     type: 'text', placeholder: '2025' },
  { id: 'footer_custom',group: '主题外观', file: CONFIG_THEME, path: ['footer', 'custom_text'],   label: '页脚自定义文字',   type: 'text', hint: '留空则不显示' },
  { id: 'announcement', group: '主题外观', file: CONFIG_THEME, path: ['aside', 'card_announcement', 'content'], label: '侧栏公告内容', type: 'text' },
];

module.exports = { FIELDS, CONFIG_MAIN, CONFIG_THEME };
