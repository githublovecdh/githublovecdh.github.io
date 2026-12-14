# 博客维护工具（posts_tool）

一个本地网页小工具，针对本 Hexo 博客，提供两个功能：

1. **站点配置编辑**：把博客里常用的可编辑项（标题、副标题、作者、URL/root、favicon、头像、页脚、公告等）列成表单，改完点保存即写回原配置文件（`_config.yml` / `_config.butterfly.yml`），**只替换对应行，保留注释和其它配置不变**。
   - 其中 **favicon、头像** 是图片字段：带**预览图**和**「选择图片并上传」按钮**。选一张本地图后，工具会存到 `source/img/`（站点级，主题更新不会被覆盖），自动把路径填进输入框并刷新预览，最后仍需点「保存全部修改」写回配置。
2. **投稿**：浏览并选择一个 `.md` 文件，填写 `title / date / tags / categories / description`，工具会生成 `hexo new` 风格的 front-matter 头部（若原文件已有头部会替换），并把内容**复制**一份到 `source/_posts/`（**原文件保留、不删除**）。
   - **正文图片自动导入**：投稿时会扫描正文里的本地图片引用（`![alt](路径)`、`<img src="路径">`、`[标签]: 路径` 三种写法），把命中的图片**拷贝**到 `source/img/`，为避免重名自动重命名并**统一转成纯 ASCII 文件名**（以文章 slug 的 ASCII 部分为前缀，如标题 `AS400DBHelper-开发经验总结`、原图 `01-main.png` → `as400dbhelper-01-main.png`；slug 无 ASCII 或仍冲突则追加 `-1`、`-2`），并把正文里的引用**回填**成站点绝对路径 `/img/新文件名`。用 ASCII 名是刻意为之：本仓库 `source/img` 里原有图片全是 ASCII，中文/百分号编码的图片 URL 在 `hexo server` 预览或部分静态托管上容易 404、导致图片不显示。外链（http/https、`data:`、页内 `#` 锚点）不处理；按相对路径找不到文件的引用会先按文件名在 `source/img` 里兜底查一次（命中则复用原文件名、不重复拷贝），仍找不到才原样保留并在结果里提示「未找到」。同一张图被多处引用只拷一份、引用统一指向同一新名。
3. **转载链接**：可视化编辑 `source/_data/link.yml`（butterfly 友链数据）。可增删分组、增删链接卡片，每项含 标题/链接/头像/简介，保存即写回 YAML。页面通过 butterfly 的 `type: link` 友链机制渲染成卡片网格。
4. **音乐**：维护右下角 APlayer 背景音乐（本地自托管）。左侧浏览本机目录、**多选**音频（mp3/m4a/flac/ogg…）；点“导入”后工具用纯 Node 解析 **ID3 内嵌封面**，有封面就自动抽取并设成该歌封面，没有则标记“需设置封面”、让你自行上传图片。右侧编辑歌名/歌手、试听、删除，点“保存并同步”即：把音频与封面拷贝进 `source/music/`、把播放列表写回 `source/js/music.js` 的 PLAYLIST 块、并把**未被引用**的旧音频/封面移入回收站（回收站失败才永久删除）。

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
| `server.js` | 本地 HTTP 服务与全部 API（配置读写、目录浏览、投稿复制、图片导入、音乐维护） |
| `fields.js` | 精选可编辑字段定义（字段 → 文件 + key 路径） |
| `links.js` | `source/_data/link.yml` 的解析与序列化（转载链接数据） |
| `music.js` | 音乐维护后端：浏览/导入/抽封面/写回 PLAYLIST/回收站清理 |
| `id3.js` | 纯 Node 的 ID3v2 解析（读内嵌封面 APIC 与标题/歌手） |
| `yaml-edit.js` | 轻量 YAML 路径读写器（按缩进栈定位键行，保留 CRLF/注释） |
| `web/index.html` | 前端界面（四个标签页） |
| `start-tool.bat` | 一键启动 |

> 前端目录叫 `web/` 而非 `public/`：因为仓库根 `.gitignore` 里有 `public/` 规则（用于忽略 Hexo 构建产物），会把 `posts_tool/public` 一并忽略、无法提交。改名 `web` 即可正常纳入 git。

## 配置项与端口

- 默认端口 `4321`，可用环境变量覆盖：`set PORT=5000 && node server.js`。
- 只监听 `127.0.0.1`，不对外网开放。

## 关于投稿头部（front-matter）

Hexo 的头部是 `hexo new` 创建文章时由 `scaffolds/post.md` 模板生成的，**不是 `hexo generate`（build）时自动添加**。build 阶段只读取每篇已有的 front-matter，不写入、不补全。本工具的「投稿」功能等同于替你执行 `hexo new` 那一步：生成头部 + 落到 `_posts`。

## 使用建议

- 改完配置 / 投完稿后，运行根目录的 `deploy-blog.bat` 提交并发布。
- `url` / `root` 两项务必和实际访问路径一致（根域名→`root: /`；子路径→`root: /仓库名/`），否则页面会丢样式。

## 注意

- 「投稿」是**复制**操作：成功后仅在 `source/_posts/` 生成一份，源 `.md` 文件**保留不动**（不删除）。正文里的本地图片**拷贝**到 `source/img/`，原图片文件也保留不动。
- 字段是精选的常用项，未覆盖 butterfly 全部上百个配置。需要新增可编辑项：编辑 `fields.js`，加一条 `{id, group, file, path, label, type}` 即可。
- 「音乐」依赖 `source/js/music.js` 里的 `// <PLAYLIST>` / `// </PLAYLIST>` 标记定位读写，**请不要删除或改动这两行标记**（标记之间的内容由工具接管，手写无效）。
- B 站音频是 `.m4s` 带防盗链，不能直接外链；需先转成 mp3（如 `yt-dlp -x --audio-format mp3 <链接>`）再导入。自托管他人音乐用于公开站点有版权风险，请自行把握。
