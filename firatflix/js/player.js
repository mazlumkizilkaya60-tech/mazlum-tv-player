/* FıratFlix — tam ekran oynatıcı (özgün kod; hls.js + TV yerleşik oynatıcı) */
(function () {
  'use strict';
  // Bulut proxy için tek değişiklik noktası.
  // Boş = doğrudan bağlantı. Doluysa: PROXY_PREFIX + encodeURIComponent(yayınAdresi)
  var PROXY_PREFIX = '';
  var ICONS = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6l-9 6 9 6zM7 6v12" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l9 6-9 6zM17 6v12" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>',
    rew: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 7L5 12l6 5zM19 7l-6 5 6 5z" fill="currentColor"/></svg>',
    fwd: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 7l6 5-6 5zM5 7l6 5-6 5z" fill="currentColor"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    vol: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
  };
  var els = {};
  var hooks = {};
  var st = {
    open: false, item: null, kind: 'live', list: [], idx: -1,
    engine: null, tried: {}, hls: null, token: 0,
    startTimer: 0, hideTimer: 0, osdTimer: 0, numBuf: '', numTimer: 0,
    ctrlFocus: 1, ctrlVisible: true, started: false, error: false, blocked: false,
    errBtns: [], errFocus: 0
  };
  function $(id) { return document.getElementById(id); }
  function configure(h) { hooks = h || {}; }
  function isTv() {
    return /VIDAA|Hisense|SmartTV|Smart-TV|HbbTV|Tizen|Web0S|NETTV|BRAVIA|Android TV/i.test(navigator.userAgent || '');
  }
  function isHlsCandidate(url) {
    return !/\.(mp4|mkv|webm|mov|m4v|avi)(\?|#|$)/i.test(url || '');
  }
  function hlsSupported() {
    return !!(window.Hls && window.Hls.isSupported && window.Hls.isSupported());
  }
  function isMixedBlocked(url) {
    return location.protocol === 'https:' && /^http:\/\//i.test(url || '');
  }
  function settings() {
    return (hooks.getSettings && hooks.getSettings()) || { engine: 'auto', allowHttp: false };
  }
  function targetUrl(url) {
    return PROXY_PREFIX ? PROXY_PREFIX + encodeURIComponent(url) : url;
  }
  function chooseEngine(item, pref) {
    if (!isHlsCandidate(item.url)) return 'native';
    if (pref === 'hls') return hlsSupported() ? 'hls' : 'native';
    if (pref === 'tv') return 'native';
    if (isTv()) return 'native';
    return hlsSupported() ? 'hls' : 'native';
  }
  function otherEngine(item, cur) {
    if (!isHlsCandidate(item.url)) return null;
    if (cur === 'hls') return 'native';
    return hlsSupported() ? 'hls' : null;
  }
  function engineName(e) { return e === 'hls' ? 'HLS.js' : 'TV oynatıcısı'; }
  function fmtTime(s) {
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    var mm = (h ? (m < 10 ? '0' : '') + m : m);
    return (h ? h + ':' : '') + mm + ':' + (sec < 10 ? '0' : '') + sec;
  }
  /* ---------- init ---------- */
  function init() {
    els.player = $('player');
    if (!els.player) return;
    els.video = $('video');
    els.top = $('pTop');
    els.name = $('pName');
    els.group = $('pGroup');
    els.center = $('pCenter');
    els.spinner = $('pSpinner');
    els.status = $('pStatus');
    els.osd = $('pOsd');
    els.err = $('pError');
    els.errTitle = $('pErrorTitle');
    els.errMsg = $('pErrorMsg');
    els.errBtns = $('pErrorBtns');
    els.controls = $('pControls');
    els.progress = $('pProgress');
    els.fill = $('pFill');
    els.time = $('pTime');
    els.btns = $('pBtns');
    els.bar = $('pBar');
    var v = els.video;
    v.addEventListener('playing', function () {
      if (!st.open) return;
      if (v.videoWidth > 0 && v.videoHeight > 0) markStarted();
      else if (st.started) hideLoading();
      updateButtons();
    });
    v.addEventListener('timeupdate', function () {
      if (!st.open) return;
      if (!st.started && v.videoWidth > 0 && v.currentTime > 0) markStarted();
      updateProgress();
    });
    v.addEventListener('loadeddata', function () {
      if (st.open && v.videoWidth > 0 && !v.paused) markStarted();
    });
    v.addEventListener('waiting', function () {
      if (!st.open || st.error || st.blocked) return;
      if (st.started) showLoading('Tamponlanıyor…');
    });
    v.addEventListener('canplay', function () {
      if (st.open && st.started) hideLoading();
    });
    v.addEventListener('play', function () { updateButtons(); });
    v.addEventListener('pause', function () { updateButtons(); });
    v.addEventListener('volumechange', function () { updateButtons(); });
    v.addEventListener('durationchange', function () { updateProgress(); });
    v.addEventListener('seeked', function () { updateProgress(); });
    v.addEventListener('ended', function () {
      if (!st.open) return;
      if (st.kind === 'live') fail('network');
      else { showControls(); updateButtons(); }
    });
    v.addEventListener('error', function () {
      if (!st.open || st.error || st.blocked) return;
      if (v.error && v.error.code === 1) return;
      fail('network');
    });
    els.btns.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.p-btn') : null;
      if (!b) return;
      var i = parseInt(b.getAttribute('data-i'), 10);
      st.ctrlFocus = i;
      focusCtrl(i);
      activateAction(b.getAttribute('data-a'));
      resetHideTimer();
    });
    els.errBtns.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      activateErrorBtn(b.getAttribute('data-a'));
    });
    els.bar.addEventListener('click', function (e) {
      var vv = els.video;
      if (!isFinite(vv.duration) || vv.duration <= 0) return;
      var r = els.bar.getBoundingClientRect();
      var ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      vv.currentTime = ratio * vv.duration;
      updateProgress();
    });
    els.video.addEventListener('click', function () {
      if (!st.open) return;
      if (st.ctrlVisible) setControls(false);
      else showControls();
    });
  }
  /* ---------- open / close ---------- */
  function open(item, opts) {
    opts = opts || {};
    st.open = true;
    st.item = item;
    st.kind = item.kind === 'vod' ? 'vod' : 'live';
    st.list = opts.live || [];
    st.idx = -1;
    for (var i = 0; i < st.list.length; i++) {
      if (st.list[i].id === item.id) { st.idx = i; break; }
    }
    st.tried = {};
    st.error = false;
    st.blocked = false;
    st.started = false;
    st.numBuf = '';
    st.ctrlFocus = 1;
    els.player.classList.remove('hidden');
    els.name.textContent = item.name;
    els.group.textContent = item.group || (st.kind === 'vod' ? 'VOD' : 'Canlı TV');
    hideOsd();
    hideError();
    buildControls();
    updateButtons();
    setControls(true);
    showLoading('Bağlanıyor…');
    start(null);
  }
  function close() {
    if (!st.open) return;
    st.open = false;
    st.token++;
    clearTimeout(st.startTimer);
    clearTimeout(st.hideTimer);
    clearTimeout(st.osdTimer);
    clearTimeout(st.numTimer);
    destroyHls();
    var v = els.video;
    try { v.pause(); } catch (e) {}
    try { v.removeAttribute('src'); v.load(); } catch (e) {}
    els.player.classList.add('hidden');
    hideLoading();
    hideError();
    if (hooks.onClose) hooks.onClose();
  }
  function destroyHls() {
    if (st.hls) {
      try { st.hls.destroy(); } catch (e) {}
      st.hls = null;
    }
  }
  /* ---------- playback ---------- */
  function start(forceEngine) {
    if (!st.open || !st.item) return;
    clearTimeout(st.startTimer);
    destroyHls();
    var my = ++st.token;
    var url = st.item.url;
    if (isMixedBlocked(url) && !settings().allowHttp) {
      st.blocked = true;
      destroyHls();
      var v0 = els.video;
      try { v0.pause(); v0.removeAttribute('src'); v0.load(); } catch (e) {}
      showBlocked();
      return;
    }
    st.blocked = false;
    st.error = false;
    hideError();
    hideOsd();
    st.started = false;
    var pref = settings().engine || 'auto';
    var eng = forceEngine || chooseEngine(st.item, pref);
    if (eng === 'hls' && !hlsSupported()) eng = 'native';
    st.engine = eng;
    st.tried[eng] = true;
    var v = els.video;
    try { v.pause(); } catch (e) {}
    try { v.removeAttribute('src'); v.load(); } catch (e) {}
    showLoading('Bağlanıyor…');
    var finalUrl = targetUrl(url);
    if (eng === 'hls') {
      try {
        var HlsRef = window.Hls;
        var hls = new HlsRef({
          enableWorker: false,
          lowLatencyMode: false,
          backBufferLength: 30,
          maxBufferLength: 20,
          maxMaxBufferLength: 40,
          capLevelToPlayerSize: true
        });
        st.hls = hls;
        hls.on(HlsRef.Events.ERROR, function (ev, data) {
          if (my !== st.token || !st.open) return;
          if (!data || !data.fatal) return;
          fail(data.type === 'networkError' ? 'network' : 'playback');
        });
        hls.on(HlsRef.Events.MANIFEST_PARSED, function () {
          if (my !== st.token || !st.open) return;
          var p = v.play();
          if (p && p.catch) p.catch(function () {});
        });
        hls.loadSource(finalUrl);
        hls.attachMedia(v);
      } catch (e) {
        fail('playback');
        return;
      }
    } else {
      v.src = finalUrl;
      v.load();
      var pr = v.play();
      if (pr && pr.catch) pr.catch(function () {});
    }
    var wait = isTv() ? 12000 : 8000;
    st.startTimer = setTimeout(function () {
      if (my !== st.token || !st.open || st.started || st.error || st.blocked) return;
      fail('noframe');
    }, wait);
  }
  function markStarted() {
    if (st.started) return;
    st.started = true;
    clearTimeout(st.startTimer);
    hideLoading();
    hideError();
    updateProgress();
    updateButtons();
    resetHideTimer();
  }
  function fail(reason) {
    if (!st.open || st.blocked) return;
    clearTimeout(st.startTimer);
    destroyHls();
    st.started = false;
    try { els.video.pause(); } catch (e) {}
    var alt = otherEngine(st.item, st.engine);
    if (alt && !st.tried[alt]) {
      start(alt);
      return;
    }
    showError(reason);
  }
  /* ---------- loading / error UI ---------- */
  function showLoading(text) {
    els.spinner.classList.remove('hidden');
    els.status.classList.remove('hidden');
    els.status.textContent = text || 'Bağlanıyor…';
  }
  function hideLoading() {
    els.spinner.classList.add('hidden');
    els.status.classList.add('hidden');
  }
  var MSG = {
    network: 'Yayına bağlanılamadı. İnternet bağlantınızı veya yayın adresini kontrol edin. Kaynak geçici olarak kapalı olabilir.',
    noframe: 'Görüntü gelmedi. Bu yayın tarayıcıda oynatılamıyor olabilir.',
    playback: 'Yayın oynatılamadı. Kaynak geçici olarak kapalı olabilir.'
  };
  function showError(reason) {
    st.error = true;
    hideLoading();
    showOsdOff();
    els.errTitle.textContent = 'Yayın açılamadı';
    els.errMsg.textContent = MSG[reason] || MSG.playback;
    var buttons = [];
    buttons.push({ a: 'retry', t: 'Tekrar dene' });
    var alt = otherEngine(st.item, st.engine);
    if (alt) buttons.push({ a: 'alt', t: engineName(alt) + ' ile dene' });
    els.errBtns.innerHTML = buttons.map(function (b, i) {
      return '<button type="button" data-a="' + b.a + '" data-i="' + i + '">' + b.t + '</button>';
    }).join('');
    st.errBtns = Array.prototype.slice.call(els.errBtns.querySelectorAll('button'));
    st.errFocus = 0;
    focusErr(0);
    els.err.classList.remove('hidden');
    setControls(true);
    clearTimeout(st.hideTimer);
  }
  function showBlocked() {
    st.error = true;
    st.blocked = true;
    hideLoading();
    els.errTitle.textContent = 'Yayın engellendi';
    els.errMsg.textContent = 'Bu yayın HTTP (şifresiz) bir adres kullanıyor. Sayfa HTTPS olduğu için tarayıcı bağlantıyı engeller. Ayarlar\'dan "HTTP yayınlara izin ver" seçeneğini açabilirsiniz. Tarayıcı yine de engellerse yayın açılmaz.';
    els.errBtns.innerHTML =
      '<button type="button" data-a="settings" data-i="0">Ayarlara git</button>' +
      '<button type="button" data-a="close" data-i="1">Kapat</button>';
    st.errBtns = Array.prototype.slice.call(els.errBtns.querySelectorAll('button'));
    st.errFocus = 0;
    focusErr(0);
    els.err.classList.remove('hidden');
    setControls(true);
    clearTimeout(st.hideTimer);
  }
  function showOsdOff() {}
  function hideError() {
    st.error = false;
    els.err.classList.add('hidden');
  }
  function focusErr(i) {
    st.errFocus = i;
    for (var j = 0; j < st.errBtns.length; j++) {
      st.errBtns[j].classList.toggle('focused', j === i);
    }
  }
  function activateErrorBtn(act) {
    if (!act) {
      var b = st.errBtns[st.errFocus];
      if (!b) return;
      act = b.getAttribute('data-a');
    }
    if (act === 'retry') {
      st.tried = {};
      hideError();
      start(null);
    } else if (act === 'alt') {
      var alt = otherEngine(st.item, st.engine);
      if (alt) {
        st.tried = {};
        hideError();
        start(alt);
      }
    } else if (act === 'settings') {
      if (hooks.onSettingsRequest) hooks.onSettingsRequest();
    } else if (act === 'close') {
      close();
    }
  }
  /* ---------- controls ---------- */
  function buildControls() {
    var live = st.kind === 'live';
    els.progress.classList.toggle('hidden', live);
    var defs = live ? [
      ['prev', 'Kanal −', 'prev'],
      ['play', 'Oynat', 'play'],
      ['next', 'Kanal +', 'next'],
      ['fav', 'Favori', 'star'],
      ['mute', 'Sessiz', 'mute']
    ] : [
      ['rew', '−10 sn', 'rew'],
      ['play', 'Oynat', 'play'],
      ['fwd', '+10 sn', 'fwd'],
      ['mute', 'Sessiz', 'mute'],
      ['fav', 'Favori', 'star']
    ];
    els.btns.innerHTML = defs.map(function (d, i) {
      return '<button type="button" class="p-btn" data-i="' + i + '" data-a="' + d[0] + '">' + ICONS[d[2]] + '<span>' + d[1] + '</span></button>';
    }).join('');
    focusCtrl(st.ctrlFocus);
  }
  function updateButtons() {
    if (!els.btns) return;
    var v = els.video;
    var fav = hooks.isFavorite ? hooks.isFavorite(st.item) : false;
    var list = els.btns.querySelectorAll('.p-btn');
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      var a = b.getAttribute('data-a');
      var span = b.querySelector('span');
      if (!span) continue;
      if (a === 'play') {
        var paused = v.paused;
        span.textContent = paused ? 'Oynat' : 'Duraklat';
        var svg = b.querySelector('svg');
        if (svg) svg.outerHTML = paused ? ICONS.play : ICONS.pause;
      } else if (a === 'fav') {
        span.textContent = fav ? 'Favoride' : 'Favori';
        b.classList.toggle('on', !!fav);
      } else if (a === 'mute') {
        span.textContent = v.muted ? 'Sesi aç' : 'Sessiz';
        var svg2 = b.querySelector('svg');
        if (svg2) svg2.outerHTML = v.muted ? ICONS.mute : ICONS.vol;
      }
    }
    focusCtrl(st.ctrlFocus);
  }
  function focusCtrl(i) {
    if (!els.btns) return;
    var list = els.btns.querySelectorAll('.p-btn');
    if (!list.length) return;
    if (i < 0) i = list.length - 1;
    if (i >= list.length) i = 0;
    st.ctrlFocus = i;
    for (var j = 0; j < list.length; j++) {
      list[j].classList.toggle('focused', j === i && st.ctrlVisible);
    }
  }
  function moveCtrl(d) {
    var n = els.btns.querySelectorAll('.p-btn').length;
    if (!n) return;
    focusCtrl((st.ctrlFocus + d + n) % n);
  }
  function activateAction(a) {
    if (a === 'play') togglePlay();
    else if (a === 'prev') zap(-1);
    else if (a === 'next') zap(1);
    else if (a === 'rew') seek(-10);
    else if (a === 'fwd') seek(10);
    else if (a === 'mute') toggleMute();
    else if (a === 'fav') toggleFav();
    updateButtons();
  }
  function setControls(v) {
    st.ctrlVisible = v;
    els.top.classList.toggle('hide', !v);
    els.controls.classList.toggle('hide', !v);
    if (v) {
      focusCtrl(st.ctrlFocus);
      resetHideTimer();
    } else {
      clearTimeout(st.hideTimer);
      focusCtrl(-999);
      els.btns.classList.remove('focused');
    }
  }
  function showControls() {
    if (!st.open) return;
    setControls(true);
  }
  function resetHideTimer() {
    clearTimeout(st.hideTimer);
    if (!st.open) return;
    st.hideTimer = setTimeout(function () {
      if (st.open && !st.error && !st.blocked) setControls(false);
    }, 4500);
  }
  /* ---------- actions ---------- */
  function togglePlay() {
    var v = els.video;
    if (v.paused) {
      var p = v.play();
      if (p && p.catch) p.catch(function () {});
    } else {
      try { v.pause(); } catch (e) {}
    }
    setTimeout(updateButtons, 50);
  }
  function toggleMute() {
    els.video.muted = !els.video.muted;
    updateButtons();
  }
  function seek(sec) {
    var v = els.video;
    if (st.kind !== 'vod' || !isFinite(v.duration) || v.duration <= 0) return;
    v.currentTime = Math.max(0, Math.min(v.duration - 0.2, v.currentTime + sec));
    updateProgress();
  }
  function toggleFav() {
    if (hooks.toggleFavorite && st.item) {
      hooks.toggleFavorite(st.item);
      updateButtons();
    }
  }
  function updateProgress() {
    if (st.kind !== 'vod') return;
    var v = els.video;
    var d = v.duration;
    var cur = v.currentTime || 0;
    var ratio = (isFinite(d) && d > 0) ? Math.max(0, Math.min(1, cur / d)) : 0;
    els.fill.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
    els.time.textContent = fmtTime(cur) + ' / ' + (isFinite(d) && d > 0 ? fmtTime(d) : '--:--');
  }
  /* ---------- channel switching ---------- */
  function zap(dir) {
    if (st.kind !== 'live' || !st.list.length) return;
    if (st.idx < 0) st.idx = 0;
    var n = st.list.length;
    var idx = (st.idx + dir + n) % n;
    selectChannel(idx);
  }
  function selectChannel(idx) {
    if (idx < 0 || idx >= st.list.length) return;
    st.item = st.list[idx];
    st.idx = idx;
    st.tried = {};
    els.name.textContent = st.item.name;
    els.group.textContent = st.item.group || 'Canlı TV';
    hideError();
    st.error = false;
    st.blocked = false;
    updateButtons();
    showOsd((idx + 1) + '. ' + st.item.name);
    setControls(true);
    resetHideTimer();
    if (hooks.onChannel) hooks.onChannel(st.item);
    start(null);
  }
  function commitNum() {
    var num = parseInt(st.numBuf, 10);
    st.numBuf = '';
    if (!num || num < 1 || num > st.list.length) {
      showOsd('Kanal bulunamadı');
      return;
    }
    var idx = num - 1;
    if (idx === st.idx) start(null);
    else selectChannel(idx);
  }
  function showOsd(text) {
    els.osd.textContent = text;
    els.osd.classList.add('show');
    clearTimeout(st.osdTimer);
    st.osdTimer = setTimeout(hideOsd, 2000);
  }
  function hideOsd() {
    els.osd.classList.remove('show');
  }
  /* ---------- keys ---------- */
  function normKey(e) {
    var k = e.key || '';
    var c = e.keyCode || e.which || 0;
    if (k === 'ArrowLeft' || c === 37) return 'left';
    if (k === 'ArrowRight' || c === 39) return 'right';
    if (k === 'ArrowUp' || c === 38) return 'up';
    if (k === 'ArrowDown' || c === 40) return 'down';
    if (k === 'Enter' || k === 'Select' || k === 'Accept' || c === 13) return 'ok';
    if (k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || k === 'GoBack' || k === 'XF86Back' || c === 8 || c === 27 || c === 461) return 'back';
    if (k === 'PageUp' || c === 33 || c === 427) return 'chup';
    if (k === 'PageDown' || c === 34 || c === 428) return 'chdown';
    if (k === 'MediaPlayPause' || c === 179) return 'playpause';
    if (k === 'm' || k === 'M') return 'm';
    if (k === 'f' || k === 'F') return 'f';
    if (/^[0-9]$/.test(k) || (c >= 48 && c <= 57) || (c >= 96 && c <= 105)) return 'digit';
    return '';
  }
  function digitOf(e) {
    var k = e.key || '';
    if (/^[0-9]$/.test(k)) return k;
    var c = e.keyCode || e.which || 0;
    if (c >= 48 && c <= 57) return String(c - 48);
    if (c >= 96 && c <= 105) return String(c - 96);
    return '';
  }
  function handleKey(e) {
    if (!st.open) return false;
    var k = normKey(e);
    if (st.error) {
      if (k === 'back') { activateErrorBtn('close'); return true; }
      if (k === 'left' || k === 'up') { focusErr((st.errFocus - 1 + st.errBtns.length) % st.errBtns.length); return true; }
      if (k === 'right' || k === 'down') { focusErr((st.errFocus + 1) % st.errBtns.length); return true; }
      if (k === 'ok') { activateErrorBtn(); return true; }
      return true;
    }
    if (k === 'back') { close(); return true; }
    if (k === 'digit' && st.kind === 'live') {
      var d = digitOf(e);
      if (d) {
        if (st.numBuf.length >= 4) st.numBuf = '';
        st.numBuf += d;
        showOsd('Kanal ' + st.numBuf);
        clearTimeout(st.numTimer);
        st.numTimer = setTimeout(commitNum, 1300);
      }
      return true;
    }
    if (k === 'ok') {
      if (!st.ctrlVisible) {
        showControls();
      } else {
        var b = els.btns.querySelectorAll('.p-btn')[st.ctrlFocus];
        if (b) activateAction(b.getAttribute('data-a'));
      }
      resetHideTimer();
      return true;
    }
    if (k === 'up' || k === 'down' || k === 'chup' || k === 'chdown') {
      if (st.kind === 'live' && st.list.length > 1) {
        zap((k === 'up' || k === 'chup') ? -1 : 1);
      }
      resetHideTimer();
      return true;
    }
    if (k === 'left' || k === 'right') {
      if (!st.ctrlVisible) {
        if (st.kind === 'vod') {
          seek(k === 'left' ? -10 : 10);
          showOsd(k === 'left' ? '−10 sn' : '+10 sn');
        }
        showControls();
        resetHideTimer();
      } else {
        moveCtrl(k === 'left' ? -1 : 1);
        resetHideTimer();
      }
      return true;
    }
    if (k === 'playpause') { togglePlay(); return true; }
    if (k === 'm') { toggleMute(); return true; }
    if (k === 'f') { toggleFav(); return true; }
    resetHideTimer();
    return true;
  }
  function isOpen() { return st.open; }
  window.FFPlayer = {
    init: init,
    configure: configure,
    open: open,
    close: close,
    handleKey: handleKey,
    isOpen: isOpen,
    isTv: isTv
  };
})();
