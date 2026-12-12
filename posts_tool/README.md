# 博客维护工具（posts_tool）

一个本地网页小工具，针对本 Hexo 博客，提供两个功能：

1. **站点配置编辑**：把博客里常用的可编辑项（标题、副标题、作者、URL/root、favicon、头像、页脚、公告等）列成表单，改完点保存即写回原配置文件（`_config.yml` / `_config.butterfly.yml`），**只替换对应行，保留注释和其它配置不变**。
2. **投稿**：浏览并选择一个 `.md` 文件，填写 `title / date / tags / categories / description`，工具会生成 `hexo new` 风格的 front-matter 头部（若原文件已有头部会替换），并把文件**移动**到 `source/_posts/`。

## 运行方式

- 双击 `start-tool.bat`，或命令行：

```
cd posts_tool
node server.js
```

- 浏览器自动打开 `http://127.0.0.1:4321`（未自动打开就手动访问）。

> 仅用 Node 内置模块，无需 `npm install`。需本机已安装 Node.js。

## 文件说明

| 文件 | 作用 |
| --- | --- |
| `server.js` | 本地 HTTP 服务与全部 API（配置读写、目录浏览、投稿移动） |
| `fields.js` | 精选可编辑字段定义（字段 → 文件 + key 路径） |
| `yaml-edit.js` | 轻量 YAML 路径读写器（按缩进栈定位键行，保留 CRLF/注释） |
| `public/index.html` | 前端界面（两个标签页） |
| `start-tool.bat` | 一键启动 |

## 配置项与端口

- 默认端口 `4321`，可用环境变量覆盖：`set PORT=5000 && node server.js`。
- 只监听 `127.0.0.1`，不对外网开放。

## 使用建议

- 改完配置 / 投完稿后，运行根目录的 `deploy-blog.bat` 提交并发布。
- `url` / `root` 两项务必和实际访问路径一致（根域名→`root: /`；子路径→`root: /仓库名/`），否则页面会丢样式。

## 注意

- 「投稿」是**移动**操作：成功后源 `.md` 文件会被删除（`fs.unlink` 永久删除，不进回收站）。若担心误删，投稿前先自行备份源文件。
- 字段是精选的常用项，未覆盖 butterfly 全部上百个配置。需要新增可编辑项：编辑 `fields.js`，加一条 `{id, group, file, path, label, type}` 即可。
