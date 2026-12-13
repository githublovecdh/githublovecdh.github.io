背景音乐（本地自托管）使用说明
================================

1. 把音频文件放进本目录 source/music/，例如：
   song1.mp3、song2.mp3
   封面（可选）：cover1.jpg、cover2.jpg

   支持格式：mp3 最通用，m4a / flac / ogg 也可以。
   注意：B 站音频原始是 .m4s 且带防盗链，必须先转成 mp3/m4a 再放进来，
   不能直接外链 B 站地址（会被 403 拦截）。

2. 打开 source/js/music.js，找到顶部的 PLAYLIST 数组，逐条填写：
   {
     name:   '歌名',
     artist: '歌手',
     url:    '/music/song1.mp3',   // 路径以 / 开头，对应 source/ 目录
     cover:  '/music/cover1.jpg'   // 可省略
   }

3. 重新生成并部署：
   hexo clean && hexo generate && hexo d

体积提示：每个 mp3 都会算进站点体积，建议用 128kbps 左右、单曲几 MB，
列表太长会拖慢首屏，控制在 5~10 首较合适。
