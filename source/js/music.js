// 东海小筑 - 背景音乐：APlayer + 本地自托管音频
// 右下角常驻(fixed) + 记住播放状态 + 首次交互后自动续播 + pjax 翻页重建
// 用法：把 mp3 / 封面放进 source/music/ 目录，然后在下面 PLAYLIST 里逐条填写。
(function () {
  var KEY = 'dfxz_player_playing'; // 记住：用户上次是不是在播放

  // 播放列表由「博客维护工具 → 音乐」自动维护，请勿手动改动下面标记内的内容。
  // <PLAYLIST>
var PLAYLIST = [
  {
    "name": "君に1日1回「好き」と言う",
    "artist": "Seamo",
    "url": "/music/Seamo - 君に1日1回「好き」と言う.mp3",
    "cover": "/music/Seamo - 君に1日1回「好き」と言う-cover.jpg"
  },
  {
    "name": "乾布摩擦 (干布摩擦)",
    "artist": "Seamo",
    "url": "/music/Seamo - 乾布摩擦 (干布摩擦).mp3",
    "cover": "/music/Seamo - 乾布摩擦 (干布摩擦)-cover.jpg"
  },
  {
    "name": "終わりと始まり",
    "artist": "Seamo",
    "url": "/music/Seamo - 終わりと始まり.mp3",
    "cover": "/music/Seamo - 終わりと始まり-cover.jpg"
  },
  {
    "name": "MOTHER",
    "artist": "Seamo",
    "url": "/music/Seamo - MOTHER.mp3",
    "cover": "/music/Seamo - MOTHER-cover.jpg"
  },
  {
    "name": "My ANSWER",
    "artist": "Seamo",
    "url": "/music/Seamo - My ANSWER.mp3",
    "cover": "/music/Seamo - My ANSWER-cover.jpg"
  },
  {
    "name": "花、ゆらり",
    "artist": "SoulJa",
    "url": "/music/SoulJa - 花、ゆらり.mp3",
    "cover": "/music/SoulJa - 花、ゆらり-cover.jpg"
  },
  {
    "name": "记念日",
    "artist": "SoulJa",
    "url": "/music/SoulJa - 记念日 (1).mp3",
    "cover": "/music/SoulJa - 记念日-cover (1).jpg"
  },
  {
    "name": "月光 ～GOD'S CHILD～",
    "artist": "SoulJa",
    "url": "/music/SoulJa - 月光 ～GOD'S CHILD～.mp3",
    "cover": "/music/SoulJa - 月光 ～GOD'S CHILD～-cover.jpg"
  },
  {
    "name": "What's your name_ collaboration with 壇蜜",
    "artist": "SoulJa",
    "url": "/music/SoulJa - What's your name_ collaboration with 壇蜜.mp3",
    "cover": "/music/SoulJa - What's your name_ collaboration with 壇蜜-cover.jpg"
  }
];
// </PLAYLIST>

  var ap = null;

  function ensureContainer() {
    var el = document.getElementById('dfxz-aplayer');
    if (!el) {
      el = document.createElement('div');
      el.id = 'dfxz-aplayer';
      document.body.appendChild(el);
    }
    return el;
  }

  function bindState(player) {
    // 1) 记录播放 / 暂停状态
    player.on('play', function () {
      try { localStorage.setItem(KEY, '1'); } catch (e) {}
    });
    player.on('pause', function () {
      try { localStorage.setItem(KEY, '0'); } catch (e) {}
    });

    // 2) 浏览器禁止带声自动播放：若上次是播放状态，用户首次操作页面后自动续播
    var wantPlay = false;
    try { wantPlay = localStorage.getItem(KEY) === '1'; } catch (e) {}
    if (!wantPlay) return;

    var resumed = false;
    function resumeOnce() {
      if (resumed) return;
      resumed = true;
      try { player.play(); } catch (e) {}
      document.removeEventListener('pointerdown', resumeOnce, true);
      document.removeEventListener('keydown', resumeOnce, true);
    }
    document.addEventListener('pointerdown', resumeOnce, true);
    document.addEventListener('keydown', resumeOnce, true);
  }

  function build() {
    if (typeof APlayer === 'undefined') {
      // APlayer 脚本可能还没加载好，稍后重试
      setTimeout(build, 300);
      return;
    }
    if (!PLAYLIST || !PLAYLIST.length) return;

    // 已存在实例先销毁，避免 pjax 重建时叠加
    if (ap) {
      try { ap.destroy(); } catch (e) {}
      ap = null;
    }
    var el = ensureContainer();

    try {
      ap = new APlayer({
        container: el,
        fixed: true,        // 右下角常驻
        mini: false,
        autoplay: true,     // 尝试自动播放，被拦截则由下面的续播逻辑处理
        loop: 'all',
        order: 'list',
        preload: 'auto',
        volume: 0.6,
        mutex: true,
        lrcType: 0,
        listFolded: true,
        listMaxHeight: '30vh',
        audio: PLAYLIST
      });
    } catch (e) {
      return;
    }
    if (ap) bindState(ap);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }

  // pjax 翻页后重建播放器
  document.addEventListener('pjax:complete', function () {
    var el = document.getElementById('dfxz-aplayer');
    if (el) el.remove();
    ap = null;
    build();
  });
})();
