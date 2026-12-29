/* Mazlum TV Player — uygulama mantığı (statik, bağımlılıksız) */
(function () {
  'use strict';

  var DATA = window.MAZLUM_DATA, EPG = window.MAZLUM_EPG || { prog: {} };
  var CH = DATA.channels;
  var BY_N = new Map(CH.map(function (c) { return [c.n, c]; }));
  var GROUPS = DATA.groups;
  var PROG = EPG.prog || {};
  var TZ = 180 * 60000;
  var MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  var DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  var GUIDE_SPAN = 3 * 3600;
  /* Opsiyonel bulut proxy adresi: ileride örn. 'https://proxy.ornek/?url=' yazılır. Boşsa yayına doğrudan bağlanılır. */
  var PROXY_PREFIX = '';
  function viaProxy(u) { return PROXY_PREFIX ? PROXY_PREFIX + encodeURIComponent(u) : u; }

  function $(s) { return document.querySelector(s); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function norm(s) {
    return String(s).toLocaleLowerCase('tr-TR')
      .replace(/[çğıöşüâîû]/g, function (c) { return { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' }[c]; })
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function nowSec() { return Math.floor(Date.now() / 1000); }
  function istDate(sec) { return new Date(sec * 1000 + TZ); }
  function fmtHM(sec) { var d = istDate(sec); return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()); }
  function dayLong(sec) { var d = istDate(sec); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ', ' + DAYS[d.getUTCDay()]; }
  function dayShort(ms) { var d = new Date(ms + TZ); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()].slice(0, 3) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()); }
  function isSecure() { return location.protocol === 'https:'; }

  /* ---------------- Oynatıcı motoru (TV yerleşik HLS / HLS.js) ---------------- */
  function isTvEnv() {
    var ua = navigator.userAgent || '';
    return /VIDAA|Hisense|SmartTV|Smart-TV|Smart_TV|HbbTV|Tizen|Web0S|NetCast|BRAVIA|Android TV|AFT[A-Z0-9]{2,}|PHILIPS|TPVision|Vestel|Telefunken|webOS/i.test(ua);
  }
  function nativeSupported() {
    try {
      var v = videoEl();
      return !!(v.canPlayType('application/vnd.apple.mpegurl') || v.canPlayType('application/x-mpegURL'));
    } catch (e) { return false; }
  }
  function hlsAvailable() { return !!(window.Hls && window.Hls.isSupported()); }
  function engineLabel(e) { return e === 'tv' ? 'TV (yerleşik)' : 'HLS.js'; }
  function prefLabel(active) {
    if (store.engine === 'auto') return 'Oynatıcı: Oto (' + engineLabel(active || 'tv') + ')';
    if (active && active !== store.engine) return 'Oynatıcı: ' + engineLabel(active) + ' (yedek)';
    return 'Oynatıcı: ' + engineLabel(store.engine);
  }
  function buildPlan() {
    var pref = store.engine;
    if (pref === 'tv') return ['tv', 'hls'];
    if (pref === 'hls') return ['hls', 'tv'];
    /* Otomatik: TV ortamında (VIDAA/Hisense vb.) önce yerleşik oynatıcı, masaüstünde önce HLS.js */
    if (isTvEnv()) return ['tv', 'hls'];
    if (hlsAvailable()) return ['hls', 'tv'];
    return ['tv', 'hls'];
  }

  /* ---------------- Durum ---------------- */
  var state = {
    screen: 'home',
    home: { group: 'g:' + GROUPS[0], query: '', side: 0, list: 0, focus: 'sidebar', arr: [] },
    kb: { open: false, idx: 0 },
    num: { buf: '', timer: null },
    osd: { mode: 'none', focus: -1, timer: null, tick: null, sel: 0 },
    guide: { list: [], row: 0, pi: 0, win: 0, from: 'home' },
    err: null,
    loading: null,
    toastTimer: null,
    bufTimer: null,
    settings: { row: 0 }
  };

  var player = {
    ch: null, hls: null, native: false, attempt: 0, maxAttempts: 2, retryTimer: null,
    watchdog: null, url: '', usingAlt: false, list: [], started: false, mediaRecovered: false,
    plan: [], engineIdx: 0, engine: null, tried: {}, frameArmed: false, frames: 0,
    frameToken: 0, noFrameTimer: null, altUrl: '', httpTried: false
  };

  /* ---------------- Depolama ---------------- */
  function loadJSON(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* depolama kapalıysa sessizce geç */ } }
  var store = {
    favs: new Set((loadJSON('mazlum.favs', []) || []).map(Number).filter(function (n) { return BY_N.has(n); })),
    recent: (loadJSON('mazlum.recent', []) || []).filter(function (r) { return r && BY_N.has(r.n); }),
    engine: (function () { var v = loadJSON('mazlum.engine', 'auto'); return (v === 'tv' || v === 'hls' || v === 'auto') ? v : 'auto'; })(),
    allowHttp: loadJSON('mazlum.allowHttp', false) === true
  };
  function saveFavs() { saveJSON('mazlum.favs', Array.from(store.favs)); }
  function saveRecent() { saveJSON('mazlum.recent', store.recent); }
  function saveEngine() { saveJSON('mazlum.engine', store.engine); }
  function saveAllowHttp() { saveJSON('mazlum.allowHttp', store.allowHttp); }
  function addRecent(n) {
    store.recent = [{ n: n, t: Date.now() }].concat(store.recent.filter(function (r) { return r.n !== n; })).slice(0, 30);
    saveRecent();
  }
  function toggleFav(n) {
    var c = BY_N.get(n); if (!c) return;
    if (store.favs.has(n)) { store.favs.delete(n); toast('Favorilerden çıkarıldı: ' + c.name); }
    else { store.favs.add(n); toast('Favorilere eklendi: ' + c.name); }
    saveFavs();
  }

  /* ---------------- EPG ---------------- */
  function progInfo(ch, t) {
    var arr = ch && ch.epg ? PROG[ch.epg] : null;
    if (!arr || !arr.length) return null;
    var lo = 0, hi = arr.length - 1, cur = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (arr[mid][1] <= t) { cur = mid; lo = mid + 1; } else hi = mid - 1; }
    if (cur >= 0 && t < arr[cur][2]) return { now: arr[cur], next: arr[cur + 1] || null, idx: cur };
    return { now: null, next: arr[cur + 1] || null, idx: -1 };
  }
  function progProgress(p, t) { return clamp(((t - p[1]) / (p[2] - p[1])) * 100, 0, 100); }

  /* ---------------- Bildirim katmanı ---------------- */
  function toast(msg) {
    var el = $('#toast'); el.textContent = msg; el.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2400);
  }

  function showScreen(name) {
    state.screen = name;
    document.body.dataset.screen = name;
    $('#screen-home').classList.toggle('hidden', name !== 'home');
    $('#screen-player').classList.toggle('hidden', name !== 'player');
    $('#screen-guide').classList.toggle('hidden', name !== 'guide');
    $('#screen-settings').classList.toggle('hidden', name !== 'settings');
  }

  /* ==================== ANA EKRAN ==================== */
  function sidebarItems() {
    var items = [{ key: 'all', label: 'Tümü', kind: 'special', count: CH.length }];
    GROUPS.forEach(function (g) {
      items.push({ key: 'g:' + g, label: g, kind: 'group', count: CH.filter(function (c) { return c.grp === g; }).length });
    });
    items.push({ key: 'fav', label: 'Favoriler', kind: 'special', star: true, count: store.favs.size });
    items.push({ key: 'recent', label: 'Son İzlenenler', kind: 'special', count: store.recent.length });
    items.push({ key: 'guide', label: 'Yayın Akışı', kind: 'action', sub: 'Rehber' });
    items.push({ key: 'search', label: 'Kanal Ara', kind: 'action', sub: 'Klavye' });
    items.push({ key: 'settings', label: 'Ayarlar', kind: 'action', sub: 'HTTP · Oynatıcı' });
    return items;
  }
  function sideIndexForGroup(key) {
    var items = sidebarItems();
    for (var i = 0; i < items.length; i++) if (items[i].key === key) return i;
    return 0;
  }
  function titleForGroup(key) {
    if (key === 'all') return 'Tümü';
    if (key === 'fav') return 'Favoriler';
    if (key === 'recent') return 'Son İzlenenler';
    return key.indexOf('g:') === 0 ? key.slice(2) : 'Kanallar';
  }
  function filteredChannels() {
    var g = state.home.group, arr;
    if (g === 'fav') arr = CH.filter(function (c) { return store.favs.has(c.n); });
    else if (g === 'recent') arr = store.recent.map(function (r) { return BY_N.get(r.n); }).filter(Boolean);
    else if (g.indexOf('g:') === 0) { var gg = g.slice(2); arr = CH.filter(function (c) { return c.grp === gg; }); }
    else arr = CH.slice();
    var q = norm(state.home.query);
    if (q) arr = arr.filter(function (c) { return norm(c.name).indexOf(q) >= 0; });
    return arr;
  }

  function renderSidebar() {
    var items = sidebarItems(), h = state.home, html = '';
    var heads = {};
    heads[0] = 'Kategoriler'; heads[1] = 'Gruplar'; heads[GROUPS.length + 1] = 'Kişisel'; heads[GROUPS.length + 3] = 'Araçlar';
    items.forEach(function (it, i) {
      if (heads[i]) html += '<div class="side-head">' + heads[i] + '</div>';
      var cls = 'side-item' + (it.key === h.group ? ' active' : '') + (i === h.side && h.focus === 'sidebar' && !state.kb.open ? ' focused' : '');
      html += '<button type="button" tabindex="-1" class="' + cls + '" data-side="' + i + '">' +
        (it.star ? '<span class="side-star">★</span>' : '') +
        '<span class="side-label">' + esc(it.label) + '</span>' +
        (it.kind === 'action' ? '<span class="side-sub">' + esc(it.sub) + '</span>' : '<span class="side-count">' + it.count + '</span>') +
        '</button>';
    });
    $('#sidebar').innerHTML = html;
  }

  function renderSearchBox() {
    var b = $('#searchBtn'), q = state.home.query;
    b.classList.toggle('active', !!q);
    $('#searchText').textContent = q || 'Kanal ara…';
  }

  function renderClock() {
    var t = nowSec(), d = istDate(t);
    $('#clockTime').textContent = pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
    $('#clockDate').textContent = dayLong(t);
  }

  function channelCard(c, i, focused, t, isRecent) {
    var info = progInfo(c, t), fav = store.favs.has(c.n), g = state.home.group;
    var showGrp = !(g.indexOf('g:') === 0) && !state.home.query;
    var badges = '';
    if (isRecent) {
      var r = store.recent.filter(function (x) { return x.n === c.n; })[0];
      if (r) badges += '<span class="badge badge-grp">Son: ' + dayShort(r.t) + '</span>';
    } else if (showGrp) badges += '<span class="badge badge-grp">' + esc(c.grp) + '</span>';
    if (c.http) badges += '<span class="badge badge-http" title="HTTP yayın: HTTPS sayfada engellenebilir">HTTP</span>';

    var body;
    if (info && info.now) {
      var p = info.now, pct = progProgress(p, t).toFixed(1);
      body = '<div class="ch-now"><span class="ch-now-title">' + esc(p[0]) + '</span><span class="ch-time">' + fmtHM(p[1]) + ' – ' + fmtHM(p[2]) + '</span></div>' +
        '<div class="ch-bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="ch-next">' + (info.next ? 'Sıradaki: ' + esc(info.next[0]) + ' · ' + fmtHM(info.next[1]) : 'Sıradaki program bilgisi yok') + '</div>';
    } else if (info && info.next) {
      body = '<div class="ch-now muted">Şu an program bilgisi yok</div><div class="ch-next">Sıradaki: ' + esc(info.next[0]) + ' · ' + fmtHM(info.next[1]) + '</div>';
    } else {
      body = '<div class="ch-now muted">Program bilgisi yok</div>';
    }
    return '<div class="ch-card' + (focused ? ' focused' : '') + (c.http ? ' is-http' : '') + '" data-i="' + i + '" role="button">' +
      '<div class="ch-num">' + c.n + '</div>' +
      '<div class="ch-main"><div class="ch-head"><span class="ch-name">' + esc(c.name) + '</span>' + badges +
      '<span class="ch-fav' + (fav ? ' on' : '') + '" data-fav="' + c.n + '" title="Favori">★</span></div>' + body + '</div></div>';
  }

  function emptyText() {
    var g = state.home.group;
    if (state.home.query) return '“' + state.home.query + '” için kanal bulunamadı.';
    if (g === 'fav') return 'Henüz favori kanal yok. Bir kanal seçip KIRMIZI tuşa (veya ★ simgesine) bas.';
    if (g === 'recent') return 'Henüz kanal izlemedin. Bir kanal aç, burada listelenecek.';
    return 'Bu grupta kanal yok.';
  }

  function renderList() {
    var arr = filteredChannels(), h = state.home, t = nowSec(), box = $('#channelList');
    h.arr = arr.map(function (c) { return c.n; });
    h.list = arr.length ? clamp(h.list, 0, arr.length - 1) : 0;
    box.innerHTML = arr.map(function (c, i) { return channelCard(c, i, i === h.list && h.focus === 'list' && !state.kb.open, t, h.group === 'recent'); }).join('');
    $('#listTitle').textContent = titleForGroup(h.group) + (h.query ? ' — “' + h.query + '”' : '');
    $('#listCount').textContent = arr.length + ' kanal';
    var empty = $('#listEmpty');
    if (!arr.length) { empty.textContent = emptyText(); empty.classList.remove('hidden'); box.classList.add('hidden'); }
    else { empty.classList.add('hidden'); box.classList.remove('hidden'); }
    var f = box.querySelector('.ch-card.focused');
    if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest' });
    $('#footInfo').textContent = CH.length + ' kanal · EPG: EPGshare TR1';
  }

  function updateListFocus() {
    var cards = document.querySelectorAll('#channelList .ch-card'), f = null;
    for (var i = 0; i < cards.length; i++) {
      var on = +cards[i].dataset.i === state.home.list && state.home.focus === 'list' && !state.kb.open;
      cards[i].classList.toggle('focused', on);
      if (on) f = cards[i];
    }
    if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest' });
  }
  function updateSidebarFocus() {
    var items = document.querySelectorAll('#sidebar .side-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('focused', +items[i].dataset.side === state.home.side && state.home.focus === 'sidebar' && !state.kb.open);
    }
  }

  function renderHome() { renderSidebar(); renderList(); renderSearchBox(); renderClock(); }

  function setGroup(key) {
    state.home.group = key; state.home.list = 0; state.home.focus = 'list';
    renderHome();
  }

  function onSideClick(i) {
    var items = sidebarItems(), it = items[i]; if (!it) return;
    state.home.side = i;
    if (it.key === 'guide') { openGuide(null, 'home'); return; }
    if (it.key === 'search') { openKeyboard(); return; }
    if (it.key === 'settings') { openSettings(); return; }
    setGroup(it.key);
  }

  function playFromHome(i) {
    var arr = state.home.arr || [];
    if (!arr[i]) return;
    playChannel(arr[i], arr);
  }

  function homeKey(code) {
    var h = state.home, items = sidebarItems(), arr = h.arr || [];
    if (code === 37) { // sol
      if (h.focus === 'list') {
        if (h.list % 2 === 0) { h.focus = 'sidebar'; h.side = sideIndexForGroup(h.group); }
        else h.list -= 1;
      }
    } else if (code === 39) { // sağ
      if (h.focus === 'sidebar') {
        var it = items[h.side];
        if (!it) return;
        if (it.kind === 'action') { if (it.key === 'guide') { openGuide(null, 'home'); return; } if (it.key === 'search') { openKeyboard(); return; } if (it.key === 'settings') { openSettings(); return; } }
        else setGroup(it.key);
        return;
      } else if (h.focus === 'list') {
        if (h.list % 2 === 0 && h.list + 1 < arr.length) h.list += 1;
      }
    } else if (code === 38 || code === 40) { // yukarı / aşağı
      var d = code === 38 ? -1 : 1;
      if (h.focus === 'sidebar') h.side = (h.side + d + items.length) % items.length;
      else if (arr.length) {
        var nl = h.list + d * 2;
        if (nl < 0) nl = h.list > 0 ? h.list - 1 : 0;
        if (nl > arr.length - 1) nl = arr.length - 1;
        h.list = clamp(nl, 0, arr.length - 1);
      }
    } else if (code === 13) { // OK
      if (h.focus === 'sidebar') {
        var it2 = items[h.side]; if (!it2) return;
        if (it2.key === 'guide') { openGuide(null, 'home'); return; }
        if (it2.key === 'search') { openKeyboard(); return; }
        if (it2.key === 'settings') { openSettings(); return; }
        setGroup(it2.key); return;
      }
      if (h.focus === 'list' && arr.length) { playFromHome(h.list); return; }
    } else if (code === 33 || code === 34) { // PageUp / PageDown
      var d2 = code === 33 ? -1 : 1;
      if (h.focus === 'sidebar') h.side = clamp(h.side + d2 * 4, 0, items.length - 1);
      else h.list = clamp(h.list + d2 * 8, 0, Math.max(0, arr.length - 1));
    } else if (code === 403) { // kırmızı: favori
      if (h.focus === 'list' && arr.length) toggleFav(arr[h.list]);
    } else if (code === 404) { // yeşil: rehber
      openGuide(null, 'home'); return;
    } else if (code === 405) { // sarı: arama klavyesi
      openKeyboard(); return;
    } else return;
    updateSidebarFocus(); updateListFocus();
  }

  /* ==================== ARAMA KLAVYESİ ==================== */
  var KB_KEYS = 'ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ'.split('').concat('0123456789'.split(''), ['Boşluk', 'Sil', 'Temizle', 'Kapat']);

  function openKeyboard() {
    state.kb.open = true; state.kb.idx = 0; state.home.focus = 'keyboard';
    renderKeyboard(); renderSidebar(); updateListFocus();
  }
  function closeKeyboard() {
    if (!state.kb.open) return;
    state.kb.open = false; state.home.focus = 'list';
    $('#keyboard').classList.add('hidden');
    renderSidebar(); updateListFocus();
  }
  function renderKeyboard() {
    var kb = $('#keyboard');
    if (!state.kb.open) { kb.classList.add('hidden'); return; }
    kb.classList.remove('hidden');
    kb.innerHTML = '<div class="kb-panel"><div class="kb-head"><span class="kb-title">Kanal Ara</span>' +
      '<span class="kb-query">' + (state.home.query ? esc(state.home.query) : '<span class="muted">Harf seç veya klavyeden yaz</span>') + '</span></div>' +
      '<div class="kb-grid">' + KB_KEYS.map(function (k, i) {
        return '<button type="button" tabindex="-1" class="kb-key' + (i === state.kb.idx ? ' focused' : '') + (k.length > 1 ? ' wide' : '') + '" data-k="' + i + '">' + esc(k) + '</button>';
      }).join('') + '</div>' +
      '<div class="kb-hint">Yön tuşları: gez · OK: seç · BACK: son harfi sil · Klavyeden de yazabilirsin</div></div>';
    var f = kb.querySelector('.kb-key.focused'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest' });
  }
  function kbPress(k) {
    var q = state.home.query;
    if (k === 'Boşluk') state.home.query = (q + ' ').replace(/\s+/g, ' ').slice(0, 40);
    else if (k === 'Sil') state.home.query = q.slice(0, -1);
    else if (k === 'Temizle') state.home.query = '';
    else if (k === 'Kapat') { closeKeyboard(); return; }
    else state.home.query = (q + k).slice(0, 40);
    state.home.list = 0;
    renderKeyboard(); renderList(); renderSearchBox();
  }
  function kbKey(code) {
    var n = KB_KEYS.length, cols = 10, i = state.kb.idx;
    if (code === 37) state.kb.idx = i % cols === 0 ? i : i - 1;
    else if (code === 39) state.kb.idx = (i % cols === cols - 1 || i === n - 1) ? i : i + 1;
    else if (code === 38) state.kb.idx = i - cols >= 0 ? i - cols : i;
    else if (code === 40) state.kb.idx = i + cols >= n ? n - 1 : i + cols;
    else if (code === 13) { kbPress(KB_KEYS[i]); return; }
    renderKeyboard();
  }
  function isSearchChar(key) { return key.length === 1 && /[A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû0-9 ]/.test(key); }

  /* ==================== SAYISAL KANAL GİRİŞİ ==================== */
  function isDigitCode(code) { return (code >= 48 && code <= 57) || (code >= 96 && code <= 105); }
  function digitOf(code, key) { if (/^[0-9]$/.test(key || '')) return key; return String(code >= 96 ? code - 96 : code - 48); }
  function startNum(d) {
    state.num.buf = d; clearTimeout(state.num.timer);
    state.num.timer = setTimeout(commitNum, 1800);
    renderNum();
  }
  function renderNum() {
    var el = $('#numOsd');
    if (!state.num.buf) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    el.classList.remove('hidden');
    el.innerHTML = '<div class="num-box"><span class="num-label">KANAL</span><span class="num-digits">' + esc(state.num.buf) + '</span><span class="num-hint">OK: Geç · BACK: İptal</span></div>';
  }
  function cancelNum() { clearTimeout(state.num.timer); state.num.buf = ''; renderNum(); }
  function commitNum() {
    clearTimeout(state.num.timer);
    var buf = state.num.buf; state.num.buf = ''; renderNum();
    if (!buf) return;
    var n = parseInt(buf, 10), ch = BY_N.get(n);
    if (!ch) { toast('Kanal bulunamadı: ' + n); return; }
    if (state.screen === 'home') {
      var arr = state.home.arr || [], idx = arr.indexOf(n);
      if (idx < 0) {
        state.home.group = 'all'; state.home.query = ''; state.home.focus = 'list';
        renderHome();
        arr = state.home.arr.slice(); idx = arr.indexOf(n);
      }
      state.home.list = idx;
      playChannel(n, arr);
    } else if (state.screen === 'player') {
      playChannel(n, null);
    } else if (state.screen === 'guide') {
      var gi = guide.list.indexOf(n);
      playChannel(n, gi >= 0 ? guide.list : null);
    }
  }

  /* ==================== AYARLAR ==================== */
  function enginePrefName(e) { return e === 'auto' ? 'Otomatik' : engineLabel(e); }
  function openSettings() {
    hideOsd(); closeOsdList(); cancelNum();
    state.settings.row = 0;
    showScreen('settings');
    renderSettings();
  }
  function renderSettings() {
    var rows = [
      { label: 'HTTP yayınlara izin ver', desc: 'Açıkken http:// ile başlayan kanallar doğrudan denenir; olmazsa HTTPS alternatifi aranır. TV tarayıcısı engellerse Türkçe uyarı çıkar.', value: store.allowHttp ? 'Açık' : 'Kapalı' },
      { label: 'Oynatıcı motoru', desc: 'Otomatik: TV’de önce TV’nin kendi oynatıcısı, masaüstünde önce HLS.js. İzlerken E tuşu da motoru değiştirir.', value: enginePrefName(store.engine) }
    ];
    var html = '<div class="set-card"><div class="set-title">Ayarlar</div>';
    rows.forEach(function (r, i) {
      html += '<div class="set-row' + (i === state.settings.row ? ' focused' : '') + '" data-row="' + i + '">' +
        '<div class="set-info"><div class="set-label">' + r.label + '</div><div class="set-desc">' + r.desc + '</div></div>' +
        '<div class="set-value">' + r.value + '</div></div>';
    });
    html += '<div class="set-help"><span><b>▲▼</b>Seç</span><span><b>◀▶ / OK</b>Değiştir</span><span><b>BACK</b>Ana ekran</span></div></div>';
    $('#screen-settings').innerHTML = html;
  }
  function settingsKey(code) {
    var r = state.settings.row;
    if (code === 38 || code === 40) { state.settings.row = (r + (code === 38 ? -1 : 1) + 2) % 2; renderSettings(); return true; }
    if (code === 37 || code === 39 || code === 13) {
      if (r === 0) {
        store.allowHttp = !store.allowHttp; saveAllowHttp();
        toast('HTTP yayınlar: ' + (store.allowHttp ? 'izin verildi' : 'kapalı'));
      } else {
        var order = ['auto', 'tv', 'hls'];
        store.engine = order[(order.indexOf(store.engine) + 1) % order.length];
        saveEngine();
        toast('Oynatıcı tercihi: ' + enginePrefName(store.engine));
      }
      renderSettings(); return true;
    }
    if (code === 8 || code === 27) { goHome(); return true; }
    return true;
  }

  /* ==================== OYNATICI ==================== */
  var OSD_BTNS = [
    { id: 'list', label: 'Kanallar' },
    { id: 'guide', label: 'Yayın Akışı' },
    { id: 'fav', label: '' },
    { id: 'volup', label: 'Ses +' },
    { id: 'voldown', label: 'Ses −' },
    { id: 'mute', label: 'Sessiz' },
    { id: 'engine', label: 'Oynatıcı' },
    { id: 'reload', label: 'Yeniden Bağlan' }
  ];

  function videoEl() { return $('#videoPlayer'); }

  function requestFS() {
    var el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      try { var p = el.requestFullscreen(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* tam ekran yoksa sorun değil */ }
    }
  }

  function playChannel(n, list) {
    var ch = BY_N.get(n); if (!ch) return;
    if (state.kb.open) closeKeyboard();
    cancelNum();
    if (list && list.length) player.list = list.slice();
    else if (player.list.indexOf(n) < 0) player.list = CH.map(function (c) { return c.n; });
    player.ch = ch;
    addRecent(n);
    showScreen('player');
    requestFS();
    hideOsd(); closeOsdList();
    state.err = null; hideError();
    loadStream(ch);
    state.osd.sel = Math.max(0, player.list.indexOf(n));
    showInfoOsd();
  }

  function stopFrameWatch() {
    clearTimeout(player.noFrameTimer);
    player.frameToken = (player.frameToken || 0) + 1;
    player.frameArmed = false; player.frames = 0;
  }

  function teardownStream() {
    clearTimeout(player.retryTimer); clearTimeout(player.watchdog);
    stopFrameWatch();
    if (player.hls) { try { player.hls.destroy(); } catch (e) {} player.hls = null; }
    var v = videoEl();
    try { v.pause(); } catch (e) {}
    try { v.removeAttribute('src'); v.load(); } catch (e) {}
  }

  function loadStream(ch) {
    teardownStream();
    hideError();
    state.loading = 'Bağlanıyor…'; setLoading(true);
    player.native = false; player.attempt = 0; player.started = false; player.mediaRecovered = false; player.usingAlt = false;
    var url = ch.url;
    player.altUrl = ''; player.httpTried = false;
    if (isSecure() && /^http:\/\//i.test(url)) {
      if (store.allowHttp) {
        /* Ayarlar → HTTP'ye izin ver açık: önce doğrudan dene, olmazsa HTTPS alternatifi */
        player.httpTried = true;
        if (ch.alt) player.altUrl = ch.alt;
      } else if (ch.alt) { url = ch.alt; player.usingAlt = true; }
      else {
        state.loading = null; setLoading(false);
        state.err = { kind: 'https-blocked', engine: player.engine };
        showError('https-blocked'); // OSD'yi kapatır, durumu sıfırlar
        return;
      }
    }
    player.url = url;
    player.plan = buildPlan();
    player.engineIdx = 0;
    player.engine = player.plan[0];
    player.tried = {}; player.tried[player.engine] = true;
    startAttempt();
    if (state.osd.mode === 'info') renderOsd();
  }

  /* Sıradaki denenmemiş motora geç (ör. TV → HLS.js). Geçiş yapıldıysa true döner. */
  function tryNextEngine(reason) {
    for (var i = player.engineIdx + 1; i < player.plan.length; i++) {
      var e = player.plan[i];
      if (player.tried[e]) continue;
      player.engineIdx = i; player.engine = e; player.tried[e] = true;
      player.attempt = 0; player.started = false; player.mediaRecovered = false; player.native = false;
      clearTimeout(player.retryTimer); clearTimeout(player.watchdog); clearTimeout(state.bufTimer);
      stopFrameWatch();
      if (player.hls) { var h = player.hls; player.hls = null; try { h.destroy(); } catch (x) {} }
      try { videoEl().pause(); } catch (x) {}
      var pre = reason === 'nopicture' ? 'Görüntü yok. ' : 'Bağlantı kurulamadı. ';
      toast(pre + 'Oynatıcı değiştiriliyor: ' + engineLabel(e));
      state.loading = pre + 'Başka oynatıcı deneniyor: ' + engineLabel(e) + '…';
      setLoading(true);
      if (state.osd.mode === 'info') { $('#osd').classList.remove('hidden'); renderOsd(); }
      player.retryTimer = setTimeout(function () { if (player.ch) startAttempt(); }, 500);
      return true;
    }
    /* HTTP doğrudan denendi ve olmadı: HTTPS alternatifi varsa onu dene */
    if (player.altUrl && !player.usingAlt) {
      player.usingAlt = true; player.url = player.altUrl; player.altUrl = '';
      player.engineIdx = 0; player.engine = player.plan[0]; player.tried = {}; player.tried[player.engine] = true;
      player.attempt = 0; player.started = false; player.mediaRecovered = false; player.native = false;
      clearTimeout(player.retryTimer); clearTimeout(player.watchdog); clearTimeout(state.bufTimer);
      stopFrameWatch();
      if (player.hls) { var h2 = player.hls; player.hls = null; try { h2.destroy(); } catch (x2) {} }
      try { videoEl().pause(); } catch (x3) {}
      toast('HTTP yayın olmadı. HTTPS alternatifi deneniyor.');
      state.loading = 'HTTPS alternatifi deneniyor…'; setLoading(true);
      if (state.osd.mode === 'info') { $('#osd').classList.remove('hidden'); renderOsd(); }
      player.retryTimer = setTimeout(function () { if (player.ch) startAttempt(); }, 500);
      return true;
    }
    return false;
  }

  /* Elle motor değiştirme: Oto → diğer motor → tekrar → Oto */
  function cycleEngine() {
    if (!player.ch) return;
    var active = player.engine || 'tv', pref = store.engine, next;
    if (pref === 'auto') next = active === 'tv' ? 'hls' : 'tv';
    else if (pref === 'tv') next = 'hls';
    else next = 'auto';
    store.engine = next; saveEngine();
    toast('Oynatıcı tercihi: ' + (next === 'auto' ? 'Otomatik' : engineLabel(next)));
    loadStream(player.ch);
    showInfoOsd();
  }

  function startAttempt() {
    var video = videoEl(), attempt = player.attempt, engine = player.engine;
    player.started = false; player.frameArmed = false; player.frames = 0;
    clearTimeout(player.watchdog); clearTimeout(player.noFrameTimer);
    player.watchdog = setTimeout(function () { if (!player.started && player.ch) onStreamFail('timeout'); }, attempt === 0 ? 12000 : 9000);
    var HlsLib = window.Hls;
    if (engine === 'tv') {
      /* TV'nin yerleşik HLS oynatıcısı: doğrudan video.src */
      player.native = true; player.hls = null;
      if (video.getAttribute('src') !== viaProxy(player.url)) video.src = viaProxy(player.url);
      try { video.load(); } catch (e) {}
      tryPlay();
    } else if (HlsLib && HlsLib.isSupported()) {
      var hls = new HlsLib({
        enableWorker: !isTvEnv(), lowLatencyMode: false, backBufferLength: 30, maxBufferLength: 20,
        manifestLoadingTimeOut: 9000, manifestLoadingMaxRetry: 1, manifestLoadingRetryDelay: 500,
        levelLoadingTimeOut: 9000, fragLoadingTimeOut: 15000, startLevel: -1, capLevelToPlayerSize: true
      });
      player.hls = hls; player.native = false;
      hls.on(HlsLib.Events.MEDIA_ATTACHED, function () { if (player.hls === hls) hls.loadSource(viaProxy(player.url)); });
      hls.on(HlsLib.Events.MANIFEST_PARSED, function () { if (player.hls === hls) tryPlay(); });
      hls.on(HlsLib.Events.ERROR, function (ev, data) {
        if (player.hls !== hls || !data.fatal) return;
        if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR && !player.mediaRecovered) {
          player.mediaRecovered = true;
          try { hls.recoverMediaError(); } catch (e) { onStreamFail('media'); }
          return;
        }
        onStreamFail(data.type === HlsLib.ErrorTypes.NETWORK_ERROR ? 'network' : data.type === HlsLib.ErrorTypes.MEDIA_ERROR ? 'media' : 'other');
      });
      hls.attachMedia(video);
    } else {
      clearTimeout(player.watchdog);
      onStreamFail('unsupported');
    }
  }

  /* Oynatma başladıktan sonra kare gelip gelmediğini izle. Gelmezse "görüntü yok" say. */
  function armFrameWatch() {
    var v = videoEl();
    clearTimeout(player.noFrameTimer);
    player.frames = 0;
    var tok = player.frameToken = (player.frameToken || 0) + 1;
    if (typeof v.requestVideoFrameCallback === 'function') {
      var cb = function () {
        if (player.frameToken !== tok || !player.ch) return;
        player.frames++;
        try { v.requestVideoFrameCallback(cb); } catch (e) {}
      };
      try { v.requestVideoFrameCallback(cb); } catch (e) {}
    }
    player.noFrameTimer = setTimeout(function () {
      if (!player.ch || !player.started || player.frameToken !== tok) return;
      var w = v.videoWidth || 0, h = v.videoHeight || 0;
      var visible = document.visibilityState !== 'hidden';
      var noPic = (w === 0 || h === 0) || (visible && player.frames === 0 && typeof v.requestVideoFrameCallback === 'function');
      if (noPic) onNoPicture();
    }, 5000);
  }

  function onNoPicture() {
    if (!player.ch || !player.started) return;
    clearTimeout(player.noFrameTimer);
    player.started = false;
    if (tryNextEngine('nopicture')) return;
    if (player.hls) { var h = player.hls; player.hls = null; try { h.destroy(); } catch (e) {} }
    try { videoEl().pause(); } catch (e) {}
    state.loading = null; setLoading(false);
    state.err = { kind: 'nopicture', engine: player.engine };
    showError('nopicture');
  }

  function tryPlay() {
    var v = videoEl();
    var p;
    try { p = v.play(); } catch (e) { return; }
    if (p && p.catch) p.catch(function (err) {
      var name = err && err.name;
      if (name === 'NotAllowedError') {
        v.muted = true;
        try { v.play().catch(function () {}); } catch (e) {}
        toast('Ses kapalı başladı. Açmak için MAVİ tuş ya da Ses +.');
      } else if (name === 'NotSupportedError' && player.ch) {
        onStreamFail('media');
      }
    });
  }

  function retryStream() {
    if (!player.ch) return;
    hideError();
    state.loading = 'Bağlanıyor…'; setLoading(true);
    loadStream(player.ch);
    showInfoOsd();
  }

  function onStreamFail(reason) {
    if (!player.ch) return;
    clearTimeout(player.watchdog); clearTimeout(player.retryTimer); clearTimeout(state.bufTimer);
    stopFrameWatch();
    if (player.hls) { var h = player.hls; player.hls = null; try { h.destroy(); } catch (e) {} }
    try { videoEl().pause(); } catch (e) {}
    player.started = false;
    if (reason === 'unsupported') {
      if (tryNextEngine('unsupported')) return;
      state.loading = null; setLoading(false);
      state.err = { kind: 'unsupported', engine: player.engine }; showError('unsupported');
      return;
    }
    if (player.attempt < player.maxAttempts) {
      player.attempt++;
      state.loading = 'Bağlantı kurulamadı. Yeniden deneniyor… (' + player.attempt + '/' + player.maxAttempts + ') · ' + engineLabel(player.engine);
      setLoading(true);
      if (state.osd.mode === 'info') renderOsd();
      player.retryTimer = setTimeout(function () { if (player.ch) startAttempt(); }, 700 + player.attempt * 400);
    } else {
      if (tryNextEngine(reason)) return;
      state.loading = null; setLoading(false);
      state.err = { kind: reason, engine: player.engine }; showError(reason);
    }
  }

  function setLoading(show) {
    $('#playerLoading').classList.toggle('hidden', !show);
    if (show) $('#playerLoadingText').textContent = state.loading || 'Bağlanıyor…';
  }

  function hideError() {
    state.err = null;
    var box = $('#playerError'); box.classList.add('hidden'); box.innerHTML = '';
  }

  function showError(kind) {
    var ch = player.ch; if (!ch) return;
    var box = $('#playerError'), title, desc, extra = '';
    if (kind === 'https-blocked') {
      title = 'Bu kanal HTTPS sayfada açılamıyor';
      desc = 'Yayın adresi http:// ile başlıyor ve bu kanalın HTTPS alternatifi yok. Ayarlar → “HTTP yayınlara izin ver” seçeneğini açıp yeniden deneyebilirsiniz. TV tarayıcısı izin verirse yayın açılır.';
    } else if (kind === 'unsupported') {
      title = 'Yayın oynatılamıyor';
      desc = 'Bu tarayıcı HLS yayınlarını oynatamıyor (HLS/MediaSource desteği yok).';
    } else if (kind === 'media') {
      title = 'Yayın açılamadı';
      desc = 'Yayına bağlandık ama görüntü çözülemedi. Yayın biçimi bu cihazda desteklenmiyor olabilir.';
    } else if (kind === 'timeout') {
      title = 'Yayın açılamadı';
      desc = 'Yayın kısa süre içinde başlamadı. Sunucu yanıt vermiyor olabilir.';
    } else if (kind === 'nopicture') {
      title = 'Görüntü gelmedi';
      desc = 'Ses geliyor ama görüntü çizilmedi. İki oynatıcı da denendi. Oynatıcıyı elle değiştirmeyi deneyin.';
    } else {
      title = 'Yayın açılamadı';
      desc = 'Yayın sunucusuna ulaşılamadı. Birkaç kez denedik, bağlantı kurulamadı.';
    }
    if (player.httpTried && !player.usingAlt && kind !== 'https-blocked') extra = 'HTTP yayını doğrudan denendi. TV tarayıcısı güvenli olmayan yayını engelliyor olabilir. Ayarlar → HTTP yayınlara izin ver seçeneğine bakın.';
    else if (player.usingAlt) extra = 'Bu kanal için HTTPS alternatifi kullanılıyor.';
    else if (ch.http && !isSecure()) extra = 'Bu kanalın yayını HTTP (güvenli değil); HTTPS sayfada engellenebilir.';
    else if (ch.alt) extra = 'HTTP yayın yerine HTTPS alternatifi kullanılıyor.';
    box.innerHTML = '<div class="err-card"><div class="err-ch"><span class="err-num">' + ch.n + '</span><span class="err-name">' + esc(ch.name) + '</span></div>' +
      '<div class="err-icon">!</div><div class="err-title">' + title + '</div><div class="err-desc">' + desc + '</div>' +
      (extra ? '<div class="err-extra">' + extra + '</div>' : '') +
      '<div class="err-engine">Etkin oynatıcı: <b>' + engineLabel(player.engine || 'tv') + '</b> · Tercih: ' + (store.engine === 'auto' ? 'Otomatik' : engineLabel(store.engine)) + '</div>' +
      (kind === 'nopicture' || kind === 'network' || kind === 'media' || kind === 'timeout' ? '<button type="button" tabindex="-1" class="err-btn" data-engine="1">Oynatıcıyı değiştir: TV ↔ HLS.js</button>' : '') +
      '<div class="err-actions"><span><b>OK / ENTER</b>Yeniden dene</span><span><b>E</b>Oynatıcı değiştir</span><span><b>▲▼</b>Başka kanal</span><span><b>SARI</b>Kanal listesi</span><span><b>BACK</b>Ana ekran</span></div></div>';
    box.classList.remove('hidden');
    hideOsd();
  }

  /* ---------------- OSD ---------------- */
  function resetOsdTimer() {
    clearTimeout(state.osd.timer);
    if (state.osd.mode !== 'info') return;
    state.osd.timer = setTimeout(function () { if (state.osd.mode === 'info') hideOsd(); }, 8000);
  }
  function hideOsd() {
    state.osd.mode = 'none'; state.osd.focus = -1;
    clearTimeout(state.osd.timer);
    if (state.osd.tick) { clearInterval(state.osd.tick); state.osd.tick = null; }
    $('#osd').classList.add('hidden');
  }
  function showInfoOsd() {
    if (!player.ch) return;
    closeOsdList();
    state.osd.mode = 'info'; state.osd.focus = -1;
    $('#osd').classList.remove('hidden');
    renderOsd();
    resetOsdTimer();
    if (!state.osd.tick) {
      state.osd.tick = setInterval(function () {
        if (state.osd.mode !== 'info' || !player.ch) { clearInterval(state.osd.tick); state.osd.tick = null; return; }
        renderOsd();
      }, 1000);
    }
  }

  function renderOsd() {
    var ch = player.ch; if (!ch) return;
    var t = nowSec(), info = progInfo(ch, t), fav = store.favs.has(ch.n);
    var html = '<div class="osd-card"><div class="osd-top"><span class="osd-num">' + ch.n + '</span><span class="osd-name">' + esc(ch.name) + '</span>' +
      '<span class="osd-grp">' + esc(ch.grp) + '</span>' + (ch.http ? '<span class="osd-badge http">HTTP YAYIN</span>' : '') +
      '<span class="osd-engine">' + esc(prefLabel(player.engine)) + '</span>' +
      '<span class="osd-fav' + (fav ? ' on' : '') + '">★</span><span class="osd-clock">' + fmtHM(t) + '</span></div>';
    if (info && info.now) {
      var p = info.now, pct = progProgress(p, t).toFixed(1);
      html += '<div class="osd-row"><span class="osd-label">ŞİMDİ</span><span class="osd-title">' + esc(p[0]) + '</span><span class="osd-range">' + fmtHM(p[1]) + ' – ' + fmtHM(p[2]) + '</span></div>' +
        '<div class="osd-bar"><i style="width:' + pct + '%"></i><b class="osd-dot" style="left:' + pct + '%"></b></div>';
    } else {
      html += '<div class="osd-row"><span class="osd-label">ŞİMDİ</span><span class="osd-title muted">Program bilgisi yok</span></div>';
    }
    if (info && info.next) {
      html += '<div class="osd-row"><span class="osd-label next">SIRADAKİ</span><span class="osd-next-title">' + esc(info.next[0]) + '</span><span class="osd-range">' + fmtHM(info.next[1]) + ' – ' + fmtHM(info.next[2]) + '</span></div>';
    } else if (info && info.now) {
      html += '<div class="osd-row"><span class="osd-label next">SIRADAKİ</span><span class="osd-next-title muted">Program bilgisi yok</span></div>';
    }
    var msg = '';
    if (state.loading) msg = '<span class="spinner"></span><span>' + esc(state.loading) + '</span>';
    else if (ch.http && !player.usingAlt && isSecure()) msg = 'Dikkat: Bu kanal HTTP yayını kullanıyor; HTTPS sayfada engellenebilir.';
    else if (player.usingAlt) msg = 'Not: Bu kanalın HTTPS alternatifi kullanılıyor.';
    if (msg) html += '<div class="osd-msg">' + msg + '</div>';
    html += '<div class="osd-controls">' + OSD_BTNS.map(function (b, i) {
      var label = b.id === 'fav' ? (fav ? 'Favoriden Çıkar' : 'Favori Ekle') : b.id === 'engine' ? prefLabel(player.engine) : b.label;
      var on = (b.id === 'fav' && fav) || (b.id === 'mute' && videoEl().muted) || (b.id === 'engine' && store.engine !== 'auto');
      return '<button type="button" tabindex="-1" class="osd-btn' + (i === state.osd.focus ? ' focused' : '') + (on ? ' on' : '') + '" data-btn="' + b.id + '">' + esc(label) + '</button>';
    }).join('') + '</div>' +
      '<div class="osd-help"><span><b>▲▼</b>Kanal değiştir</span><span><b>OK</b>Kanal listesi</span><span><b>◀▶</b>Düğmeler</span><span><b>KIRMIZI</b>Favori</span><span><b>YEŞİL</b>Rehber</span><span><b>MAVİ</b>Sessiz</span><span><b>BACK</b>Liste</span></div></div>';
    $('#osd').innerHTML = html;
  }

  function openOsdList() {
    if (!player.ch) return;
    if (!player.list.length) player.list = CH.map(function (c) { return c.n; });
    state.osd.sel = clamp(player.list.indexOf(player.ch.n), 0, player.list.length - 1);
    state.osd.mode = 'list'; state.osd.focus = -1;
    clearTimeout(state.osd.timer);
    $('#osd').classList.add('hidden');
    renderOsdList();
  }
  function closeOsdList() {
    if (state.osd.mode === 'list') state.osd.mode = 'none';
    state.osd.focus = -1;
    $('#osdList').classList.add('hidden');
  }
  function renderOsdList() {
    var el = $('#osdList'), t = nowSec(), list = player.list;
    el.classList.remove('hidden');
    el.innerHTML = '<div class="osdl-head"><span class="osdl-title">Kanallar</span><span class="osdl-count">' + (state.osd.sel + 1) + ' / ' + list.length + '</span></div>' +
      '<div class="osdl-rows">' + list.map(function (n, i) {
        var c = BY_N.get(n), info = progInfo(c, t);
        return '<div class="osdl-row' + (i === state.osd.sel ? ' focused' : '') + (player.ch && c.n === player.ch.n ? ' current' : '') + '" data-sel="' + i + '">' +
          '<span class="osdl-num">' + c.n + '</span><span class="osdl-name">' + esc(c.name) + '</span>' +
          '<span class="osdl-now">' + (info && info.now ? esc(info.now[0]) : 'Program bilgisi yok') + '</span></div>';
      }).join('') + '</div><div class="osdl-hint">▲▼ Seç · OK İzle · BACK Kapat</div>';
    var f = el.querySelector('.osdl-row.focused'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest' });
  }

  function setVolume(v) {
    var vid = videoEl();
    v = clamp(v, 0, 1);
    vid.volume = v;
    vid.muted = v === 0;
    toast('Ses: ' + Math.round(v * 100) + '%' + (vid.muted ? ' (sessiz)' : ''));
    if (state.osd.mode === 'info') { renderOsd(); resetOsdTimer(); }
  }
  function toggleMute() {
    var vid = videoEl();
    vid.muted = !vid.muted;
    toast(vid.muted ? 'Ses kapatıldı' : 'Ses açıldı (' + Math.round(vid.volume * 100) + '%)');
    if (state.osd.mode === 'info') { renderOsd(); resetOsdTimer(); }
  }

  function activateOsdBtn(id) {
    if (!player.ch) return;
    if (id === 'list') { openOsdList(); return; }
    if (id === 'guide') { hideOsd(); openGuide(player.list.length ? player.list : null, 'player'); return; }
    if (id === 'fav') { toggleFav(player.ch.n); }
    else if (id === 'engine') { cycleEngine(); return; }
    else if (id === 'volup') setVolume(videoEl().volume + 0.1);
    else if (id === 'voldown') setVolume(videoEl().volume - 0.1);
    else if (id === 'mute') toggleMute();
    else if (id === 'reload') { retryStream(); return; }
    if (state.osd.mode === 'info') { renderOsd(); resetOsdTimer(); }
  }

  function zap(dir) {
    var list = player.list.length ? player.list : CH.map(function (c) { return c.n; });
    var pos = list.indexOf(player.ch.n);
    if (pos < 0) pos = 0;
    var np = (pos + dir + list.length) % list.length;
    playChannel(list[np], list);
  }

  function goHome() {
    teardownStream();
    clearTimeout(player.watchdog); clearTimeout(player.retryTimer); clearTimeout(state.bufTimer);
    player.ch = null; player.started = false; player.url = ''; player.hls = null; player.plan = []; player.tried = {};
    state.err = null; state.loading = null; setLoading(false); hideError();
    hideOsd(); closeOsdList(); cancelNum();
    showScreen('home');
    renderHome();
  }

  function playerRoute(code, key) {
    var mode = state.osd.mode;
    if (isDigitCode(code)) { startNum(digitOf(code, key)); return true; }
    if (code === 69) { cycleEngine(); return true; } // E: oynatıcı motorunu değiştir
    if (code === 13) { // OK
      if (state.err) { retryStream(); return true; }
      if (mode === 'list') { var n = player.list[state.osd.sel]; closeOsdList(); if (n) playChannel(n, player.list); return true; }
      if (mode === 'info' && state.osd.focus >= 0) { activateOsdBtn(OSD_BTNS[state.osd.focus].id); return true; }
      openOsdList(); return true;
    }
    if (code === 8 || code === 27) { // Back: oynatıcıdan çık, kanal listesine/ana ekrana dön (uygulamadan çıkma)
      goHome(); return true;
    }
    if (code === 38 || code === 40) {
      var d = code === 38 ? -1 : 1;
      if (mode === 'list') { state.osd.sel = clamp(state.osd.sel + d, 0, player.list.length - 1); renderOsdList(); return true; }
      zap(d); return true;
    }
    if (code === 33 || code === 34) { // PageUp / PageDown
      var d2 = code === 33 ? -1 : 1;
      if (mode === 'list') { state.osd.sel = clamp(state.osd.sel + d2 * 6, 0, player.list.length - 1); renderOsdList(); return true; }
      if (!state.err) zap(d2);
      return true;
    }
    if (code === 427 || code === 428) { // P+ / P- kanal tuşları
      if (!state.err) zap(code === 427 ? 1 : -1);
      return true;
    }
    if (code === 37 || code === 39) {
      var d3 = code === 39 ? 1 : -1, cnt = OSD_BTNS.length;
      if (mode === 'info') {
        state.osd.focus = state.osd.focus < 0 ? (d3 > 0 ? 0 : cnt - 1) : (state.osd.focus + d3 + cnt) % cnt;
        renderOsd(); resetOsdTimer(); return true;
      }
      if (mode === 'none' && !state.err) {
        showInfoOsd();
        state.osd.focus = code === 39 ? 0 : cnt - 1;
        renderOsd(); resetOsdTimer(); return true;
      }
      return true;
    }
    if (code === 403) { if (player.ch) { toggleFav(player.ch.n); if (mode === 'info') { renderOsd(); resetOsdTimer(); } else if (mode === 'list') renderOsdList(); } return true; }
    if (code === 404) { hideOsd(); openGuide(player.list.length ? player.list : null, 'player'); return true; }
    if (code === 405) { if (mode === 'list') closeOsdList(); else openOsdList(); return true; }
    if (code === 406) { toggleMute(); return true; }
    if (code === 415) { // oynat
      if (state.err) retryStream();
      else { try { var p = videoEl().play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} toast('Oynatılıyor'); }
      return true;
    }
    if (code === 19) { try { videoEl().pause(); } catch (e) {} toast('Duraklatıldı'); return true; }
    if (code === 463) { // oynat / duraklat
      var v = videoEl();
      if (v.paused) { try { var p2 = v.play(); if (p2 && p2.catch) p2.catch(function () {}); } catch (e) {} toast('Oynatılıyor'); }
      else { try { v.pause(); } catch (e) {} toast('Duraklatıldı'); }
      return true;
    }
    return false;
  }

  /* ==================== REHBER (YAYIN AKIŞI) ==================== */
  var guide = state.guide;

  function progsOf(row) {
    var c = BY_N.get(guide.list[row]);
    return c && c.epg && PROG[c.epg] ? PROG[c.epg] : [];
  }
  function pickProgForWin(row, t) {
    var ps = progsOf(row); if (!ps.length) return -1;
    for (var i = 0; i < ps.length; i++) if (ps[i][1] <= t && t < ps[i][2]) return i;
    for (var j = 0; j < ps.length; j++) if (ps[j][2] > guide.win) return j;
    return ps.length - 1;
  }
  function ensureWin() {
    var ps = progsOf(guide.row), p = ps && ps[guide.pi]; if (!p) return;
    var w = guide.win;
    if (p[1] < w) w = Math.floor(p[1] / 1800) * 1800;
    if (p[2] > w + GUIDE_SPAN) w = Math.ceil((p[2] - GUIDE_SPAN) / 1800) * 1800;
    guide.win = w;
  }

  function openGuide(list, from) {
    hideOsd(); closeOsdList(); cancelNum();
    var nums;
    if (list && list.length) nums = list.slice();
    else if (from === 'home' && state.home.arr && state.home.arr.length) nums = state.home.arr.slice();
    else nums = CH.map(function (c) { return c.n; });
    guide.list = nums; guide.from = from || 'home';
    var t = nowSec();
    guide.win = Math.floor((t - 1800) / 1800) * 1800;
    var row = 0;
    if (from === 'player' && player.ch) { var i = nums.indexOf(player.ch.n); if (i >= 0) row = i; }
    else if (from === 'home') row = clamp(state.home.list, 0, nums.length - 1);
    guide.row = row;
    guide.pi = pickProgForWin(row, t);
    showScreen('guide');
    renderGuide();
  }

  function closeGuide() {
    if (guide.from === 'player' && player.ch) { showScreen('player'); return; }
    showScreen('home'); renderHome();
  }

  function renderGuide() {
    var t = nowSec(), win = guide.win, span = GUIDE_SPAN, list = guide.list;
    if (!list.length) { guide.list = CH.map(function (c) { return c.n; }); list = guide.list; }
    guide.row = clamp(guide.row, 0, list.length - 1);
    var rows = '';
    for (var i = 0; i < list.length; i++) {
      var c = BY_N.get(list[i]), ps = progsOf(i), blocks = '';
      if (!ps.length) {
        blocks = '<div class="gblock empty">Program bilgisi yok</div>';
      } else {
        for (var pi = 0; pi < ps.length; pi++) {
          var p = ps[pi];
          if (p[2] <= win || p[1] >= win + span) continue;
          var l = Math.max(0, (p[1] - win) / span * 100), r = Math.min(100, (p[2] - win) / span * 100);
          var cur = p[1] <= t && t < p[2], sel = i === guide.row && pi === guide.pi;
          blocks += '<div class="gblock' + (cur ? ' now' : '') + (sel ? ' focused' : '') + '" data-row="' + i + '" data-pi="' + pi + '" style="left:' + l.toFixed(2) + '%;width:' + (r - l).toFixed(2) + '%">' +
            '<div class="gblock-title">' + esc(p[0]) + '</div><div class="gblock-time">' + fmtHM(p[1]) + ' – ' + fmtHM(p[2]) + '</div>' +
            (cur ? '<i class="gblock-fill" style="width:' + progProgress(p, t).toFixed(1) + '%"></i>' : '') + '</div>';
        }
      }
      rows += '<div class="grow' + (i === guide.row ? ' focused' : '') + '" data-row="' + i + '">' +
        '<div class="gchan" data-row="' + i + '"><span class="gchan-num">' + c.n + '</span><span class="gchan-name">' + esc(c.name) + '</span></div>' +
        '<div class="gtrack">' + blocks + '</div></div>';
    }
    var ticks = '';
    for (var k = 0; k <= span; k += 1800) {
      ticks += '<div class="ga-tick' + (k === span ? ' last' : '') + '" style="left:' + (k / span * 100).toFixed(3) + '%"><span>' + fmtHM(win + k) + '</span></div>';
    }
    var nowPct = (t - win) / span * 100;
    var nowLine = (nowPct >= 0 && nowPct <= 100) ? '<div class="gnow-line" style="left:calc(22rem + (100% - 22rem) * ' + (nowPct / 100).toFixed(4) + ')"></div>' : '';
    $('#screen-guide').innerHTML =
      '<div class="ghead"><div class="ghead-title">Yayın Akışı<span class="ghead-sub">' + fmtHM(win) + ' – ' + fmtHM(win + span) + '</span></div>' +
      '<div class="ghead-clock">' + fmtHM(t) + ' · ' + dayLong(t) + '</div></div>' +
      '<div class="gbody"><div class="gaxis"><div class="gaxis-spacer"></div><div class="gaxis-ticks">' + ticks + '</div></div>' +
      '<div class="grows-wrap"><div class="grows" id="guideRows">' + rows + '</div>' + nowLine + '</div></div>' +
      '<div class="gfoot"><span><b>▲▼</b>Kanal</span><span><b>◀▶</b>Program / saat</span><span><b>OK</b>Kanalı aç</span><span><b>BACK</b>Geri</span>' +
      '<span class="gfoot-note">Program bilgisi: EPGshare TR1 · Saatler Türkiye (UTC+3)' + (state.home.query && guide.from === 'home' ? ' · Filtre: “' + esc(state.home.query) + '”' : '') + '</span></div>';
    var f = $('#guideRows .gblock.focused') || $('#guideRows .grow.focused');
    if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest' });
  }

  function guideKey(code) {
    var n = guide.list.length, t = nowSec();
    if (code === 38 || code === 40) {
      var d = code === 38 ? -1 : 1;
      guide.row = clamp(guide.row + d, 0, n - 1);
      guide.pi = pickProgForWin(guide.row, t);
      renderGuide();
    } else if (code === 37 || code === 39) {
      var d2 = code === 39 ? 1 : -1, ps = progsOf(guide.row);
      if (ps.length) {
        var np = clamp(guide.pi + d2, 0, ps.length - 1);
        if (np === guide.pi) { guide.win += d2 * 1800; }
        else { guide.pi = np; ensureWin(); }
      } else guide.win += d2 * 1800;
      renderGuide();
    } else if (code === 13) {
      playChannel(guide.list[guide.row], guide.list);
    } else if (code === 33 || code === 34) {
      var d3 = code === 33 ? -1 : 1;
      guide.row = clamp(guide.row + d3 * 6, 0, n - 1);
      guide.pi = pickProgForWin(guide.row, t);
      renderGuide();
    }
  }

  /* ==================== KLAVYE YÖNLENDİRME ==================== */
  function routeKey(code, key) {
    // Sayısal giriş sürüyorsa
    if (state.num.buf) {
      if (isDigitCode(code)) {
        if (state.num.buf.length < 3) {
          state.num.buf += digitOf(code, key);
          clearTimeout(state.num.timer);
          state.num.timer = setTimeout(commitNum, 1800);
          renderNum();
        }
        return true;
      }
      if (code === 13) { commitNum(); return true; }
      if (code === 8 || code === 27) { cancelNum(); return true; }
      cancelNum();
    }

    if (state.screen === 'home') {
      if (state.kb.open) {
        if (code >= 37 && code <= 40 || code === 13) { kbKey(code); return true; }
        if (code === 8) { if (state.home.query) kbPress('Sil'); else closeKeyboard(); return true; }
        if (code === 27) { closeKeyboard(); return true; }
        if (isDigitCode(code)) { startNum(digitOf(code, key)); return true; }
        if (isSearchChar(key)) { kbPress(key); return true; }
        return code === 403 || code === 404 || code === 405 || code === 406;
      }
      if (isDigitCode(code)) { startNum(digitOf(code, key)); return true; }
      if (code === 8) { if (state.home.query) { state.home.query = ''; state.home.list = 0; renderHome(); } return true; }
      if (code === 27) { if (state.home.query) { state.home.query = ''; state.home.list = 0; renderHome(); } return true; }
      if ((code >= 37 && code <= 40) || code === 13 || code === 33 || code === 34 || code === 403 || code === 404 || code === 405) { homeKey(code); return true; }
      if (code === 406) return true;
      if (isSearchChar(key)) {
        state.kb.open = true; state.home.focus = 'keyboard';
        state.home.query = (state.home.query + key).slice(0, 40); state.home.list = 0;
        renderKeyboard(); renderSidebar(); renderList(); renderSearchBox();
        return true;
      }
      return false;
    }
    if (state.screen === 'player') return playerRoute(code, key);
    if (state.screen === 'settings') return settingsKey(code);
    if (state.screen === 'guide') {
      if ((code >= 37 && code <= 40) || code === 13 || code === 33 || code === 34) { guideKey(code); return true; }
      if (code === 8 || code === 27 || code === 404) { closeGuide(); return true; }
      if (isDigitCode(code)) { startNum(digitOf(code, key)); return true; }
      return true;
    }
    return false;
  }

  function onKeyDown(e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    var code = e.keyCode || e.which || 0, key = e.key || '';
    if (routeKey(code, key)) e.preventDefault();
  }

  /* ==================== OLAY BAĞLARI ==================== */
  function onPlaying() {
    player.started = true;
    clearTimeout(player.watchdog); clearTimeout(state.bufTimer);
    state.loading = null; setLoading(false);
    if (state.err) hideError();
    if (!player.frameArmed) { player.frameArmed = true; armFrameWatch(); }
    if (state.osd.mode === 'info') { $('#osd').classList.remove('hidden'); renderOsd(); }
  }
  function onWaiting() {
    if (!player.ch || state.err) return;
    clearTimeout(state.bufTimer);
    state.bufTimer = setTimeout(function () {
      if (player.ch && !state.err && !state.loading && videoEl().readyState < 3) {
        state.loading = 'Arabelleğe alınıyor…'; setLoading(true);
        if (state.osd.mode === 'info') renderOsd();
      }
    }, 1500);
  }

  function bindEvents() {
    window.addEventListener('keydown', onKeyDown);

    $('#sidebar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-side]'); if (b) onSideClick(+b.dataset.side);
    });
    $('#channelList').addEventListener('click', function (e) {
      var fav = e.target.closest('[data-fav]');
      if (fav) { e.stopPropagation(); toggleFav(+fav.dataset.fav); renderList(); return; }
      var card = e.target.closest('.ch-card');
      if (card) { var i = +card.dataset.i; state.home.list = i; state.home.focus = 'list'; playFromHome(i); }
    });
    $('#channelList').addEventListener('mousemove', function (e) {
      var card = e.target.closest('.ch-card'); if (!card) return;
      var i = +card.dataset.i;
      if (state.home.focus === 'list' && state.home.list === i && !state.kb.open) return;
      state.home.focus = 'list'; state.home.list = i;
      updateListFocus(); updateSidebarFocus();
    });
    $('#searchBtn').addEventListener('click', openKeyboard);
    $('#keyboard').addEventListener('click', function (e) {
      var b = e.target.closest('[data-k]');
      if (b) { state.kb.idx = +b.dataset.k; kbPress(KB_KEYS[state.kb.idx]); }
      else if (e.target.id === 'keyboard') closeKeyboard();
    });
    $('#osd').addEventListener('click', function (e) {
      var b = e.target.closest('[data-btn]'); if (b) activateOsdBtn(b.dataset.btn);
    });
    $('#osdList').addEventListener('click', function (e) {
      var r = e.target.closest('[data-sel]');
      if (r) { var n = player.list[+r.dataset.sel]; closeOsdList(); if (n) playChannel(n, player.list); }
    });
    $('#videoPlayer').addEventListener('click', function () {
      if (!player.ch || state.err) return;
      if (state.osd.mode === 'none') showInfoOsd();
      else if (state.osd.mode === 'info') hideOsd();
      else if (state.osd.mode === 'list') closeOsdList();
    });
    $('#playerError').addEventListener('click', function (e) {
      if (e.target.closest('[data-engine]')) { cycleEngine(); return; }
      retryStream();
    });
    $('#screen-guide').addEventListener('click', function (e) {
      var b = e.target.closest('.gblock[data-row]');
      if (b) { guide.row = +b.dataset.row; guide.pi = +b.dataset.pi; var bn = guide.list[guide.row]; if (bn) playChannel(bn, guide.list); return; }
      var c = e.target.closest('.gchan[data-row]');
      if (c) { guide.row = +c.dataset.row; var cn = guide.list[guide.row]; if (cn) playChannel(cn, guide.list); }
    });

    var v = videoEl();
    v.addEventListener('playing', onPlaying);
    v.addEventListener('waiting', onWaiting);
    v.addEventListener('error', function () {
      if (!player.ch || player.hls || state.err) return;
      if (player.native) onStreamFail('network');
    });
  }

  /* ==================== BAŞLAT ==================== */
  function tick() {
    renderClock();
    if (state.screen === 'home') {
      renderSidebar(); renderList(); renderSearchBox();
    } else if (state.screen === 'guide') {
      renderGuide();
    }
  }

  function init() {
    bindEvents();
    showScreen('home');
    renderHome();
    setInterval(renderClock, 1000);
    setInterval(tick, 30000);
  }

  init();
})();
