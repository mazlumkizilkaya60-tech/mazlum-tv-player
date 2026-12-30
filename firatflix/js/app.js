/* FıratFlix — arayüz, gezinme, ayarlar (özgün kod) */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LS = {
    source: 'ff_source',
    engine: 'ff_engine',
    http: 'ff_allow_http',
    fav: 'ff_favorites',
    recent: 'ff_recent'
  };
  var KEYS = [
    'A', 'B', 'C', 'Ç', 'D', 'E',
    'F', 'G', 'Ğ', 'H', 'I', 'İ',
    'J', 'K', 'L', 'M', 'N', 'O',
    'Ö', 'P', 'R', 'S', 'Ş', 'T',
    'U', 'Ü', 'V', 'Y', 'Z', 'Sil',
    '0', '1', '2', '3', '4', '5',
    '6', '7', '8', '9', 'Boşluk', 'Temizle'
  ];
  var KEY_COLS = 6, KEY_ROWS = 7;
  var MENU_LABELS = ['Arama', 'Favori Videolar', 'Canlı TV', 'VOD', 'Ayarlar'];
  var SET_LABELS = ['M3U kaynak adresi', 'Oynatıcı motoru', 'HTTP yayınlara izin ver', 'Önbelleği temizle'];
  var S = {
    view: 'live',
    backView: 'live',
    searchBackView: 'live',
    data: { live: [], vod: [], groups: [], vodGroups: [] },
    map: {},
    cat: { live: 0, vod: 0 },
    favTab: 0,
    page: 0,
    sPage: 0,
    searchFull: [],
    items: [],
    rows: 3,
    zone: 'grid',
    focus: { grid: 0, tabs: 0, menu: 2, skey: 0, settings: 0 },
    menuOpen: false,
    prevZone: 'grid',
    query: '',
    modal: { open: false, btn: -1 },
    settings: { source: '', engine: 'auto', allowHttp: false },
    loaded: false,
    returnState: null
  };
  var lastFocusEl = null;
  var toastTimer = 0;
  var resizeTimer = 0;
  var io = null;
  /* ================= depolama ================= */
  function lsGet(k, def) {
    try {
      var v = localStorage.getItem(k);
      return v == null ? def : v;
    } catch (e) { return def; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }
  function getArr(k) {
    try {
      var a = JSON.parse(lsGet(k, '[]'));
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function setArr(k, a) { lsSet(k, JSON.stringify(a)); }
  function loadSettings() {
    S.settings.source = lsGet(LS.source, '') || '';
    var e = lsGet(LS.engine, 'auto');
    S.settings.engine = (e === 'tv' || e === 'hls') ? e : 'auto';
    S.settings.allowHttp = lsGet(LS.http, '0') === '1';
  }
  function isFav(id) { return getArr(LS.fav).indexOf(id) >= 0; }
  function toggleFav(item) {
    if (!item) return;
    var a = getArr(LS.fav);
    var i = a.indexOf(item.id);
    if (i >= 0) { a.splice(i, 1); toast('Favorilerden çıkarıldı'); }
    else { a.push(item.id); toast('Favorilere eklendi'); }
    setArr(LS.fav, a);
    if (S.view === 'favorites' && S.favTab === 0 && !FFPlayer.isOpen()) {
      renderGrid();
    }
  }
  function addRecent(item) {
    if (!item) return;
    var r = getArr(LS.recent).filter(function (x) { return x !== item.id; });
    r.unshift(item.id);
    setArr(LS.recent, r.slice(0, 24));
  }
  /* ================= yardımcılar ================= */
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function gcls(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return 'g' + (Math.abs(h) % 5);
  }
  function initial(name) {
    var t = (name || '').trim();
    return t ? t.charAt(0).toLocaleUpperCase('tr') : '•';
  }
  function engineLabel(e) { return e === 'tv' ? 'TV (yerleşik)' : (e === 'hls' ? 'HLS.js' : 'Otomatik'); }
  function sourceLabel() {
    var src = S.settings.source;
    if (!src) return 'Varsayılan liste';
    try { return new URL(src, location.href).hostname || src; } catch (e) { return src; }
  }
  /* ================= kart / DOM ================= */
  function ensureIO() {
    if (io || !('IntersectionObserver' in window)) return;
    io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var en = entries[i];
        if (!en.isIntersecting) continue;
        var img = en.target;
        io.unobserve(img);
        var src = img.getAttribute('data-src');
        if (src) img.src = src;
      }
    }, { rootMargin: '120px' });
  }
  function lazyImg(img) {
    if (io) io.observe(img);
    else img.src = img.getAttribute('data-src');
  }
  function makeCard(item, index, poster) {
    var el = document.createElement('div');
    el.className = 'card' + (poster ? ' poster' : '');
    el.setAttribute('data-i', index);
    var art = document.createElement('div');
    art.className = 'card-art';
    var ph = document.createElement('div');
    ph.className = 'ph ' + gcls(item.name);
    ph.textContent = initial(item.name);
    art.appendChild(ph);
    if (item.logo) {
      var img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.setAttribute('data-src', item.logo);
      img.addEventListener('error', function () { img.style.display = 'none'; });
      art.appendChild(img);
      lazyImg(img);
    }
    var shade = document.createElement('div');
    shade.className = 'card-shade';
    var label = document.createElement('div');
    label.className = 'card-label';
    label.textContent = item.name;
    el.appendChild(art);
    el.appendChild(shade);
    el.appendChild(label);
    return el;
  }
  function menuEls() { return Array.prototype.slice.call(document.querySelectorAll('#menu .menu-item')); }
  function settingEls() { return Array.prototype.slice.call(document.querySelectorAll('#settingsView .set-row')); }
  function keyEls() { return Array.prototype.slice.call($('keys').children); }
  function modalBtns() { return Array.prototype.slice.call(document.querySelectorAll('#urlModal .modal-btn')); }
  function gridCards() { return Array.prototype.slice.call(($('grid')).children); }
  function sgridCards() { return Array.prototype.slice.call(($('sgrid')).children); }
  /* ================= odak / başlık ================= */
  function updateTopTitle() {
    var t = '';
    if (S.menuOpen || S.zone === 'menu') {
      t = MENU_LABELS[S.focus.menu] || '';
    } else if (S.zone === 'tabs') {
      var d = tabDefs();
      t = d[S.focus.tabs] || '';
    } else if (S.zone === 'grid' || S.zone === 'sresult') {
      var it = S.items[S.focus.grid];
      t = it ? it.name : '';
    } else if (S.zone === 'skey') {
      t = S.query ? '“' + S.query + '”' : 'Arama';
    } else if (S.zone === 'settings') {
      t = SET_LABELS[S.focus.settings] || 'Ayarlar';
    }
    $('topTitleText').textContent = t;
  }
  function focusEl(el) {
    if (lastFocusEl !== el) {
      if (lastFocusEl) lastFocusEl.classList.remove('focused');
      lastFocusEl = el || null;
      if (el) {
        el.classList.add('focused');
        try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
      }
    }
    updateTopTitle();
  }
  function focusCurrent() {
    var el = null;
    if (S.menuOpen || S.zone === 'menu') el = menuEls()[S.focus.menu];
    else if (S.zone === 'menubtn') el = $('menuBtn');
    else if (S.zone === 'tabs') el = $('tabs').children[S.focus.tabs];
    else if (S.zone === 'grid') el = gridCards()[S.focus.grid];
    else if (S.zone === 'skey') el = keyEls()[S.focus.skey];
    else if (S.zone === 'sresult') el = sgridCards()[S.focus.grid];
    else if (S.zone === 'settings') el = settingEls()[S.focus.settings];
    focusEl(el);
  }
  /* ================= sekmeler / listeler ================= */
  function tabDefs() {
    if (S.view === 'live') return S.data.groups;
    if (S.view === 'vod') return S.data.vodGroups;
    if (S.view === 'favorites') return ['Favoriler', 'Son İzlenenler'];
    return [];
  }
  function activeTabIndex() {
    if (S.view === 'live') return S.cat.live;
    if (S.view === 'vod') return S.cat.vod;
    if (S.view === 'favorites') return S.favTab;
    return 0;
  }
  function currentFullList() {
    var g, i, out = [], ids, it;
    if (S.view === 'live') {
      g = S.data.groups[S.cat.live];
      return S.data.live.filter(function (c) { return c.group === g; });
    }
    if (S.view === 'vod') {
      g = S.data.vodGroups[S.cat.vod];
      return S.data.vod.filter(function (c) { return c.group === g; });
    }
    if (S.view === 'favorites') {
      ids = S.favTab === 0 ? getArr(LS.fav) : getArr(LS.recent);
      for (i = 0; i < ids.length; i++) {
        it = S.map[ids[i]];
        if (it) out.push(it);
      }
      return out;
    }
    if (S.view === 'search') return S.searchFull;
    return [];
  }
  function computeLayout() {
    var r = window.innerWidth / Math.max(1, window.innerHeight);
    S.rows = r >= 2.0 ? 2 : (r >= 1.45 ? 3 : 4);
  }
  function pageSize(view) {
    if (view === 'search') return 15;
    return 5 * S.rows;
  }
  function renderTabs() {
    var defs = tabDefs();
    var el = $('tabs');
    if (lastFocusEl && el.contains(lastFocusEl)) lastFocusEl = null;
    if (!defs.length) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    el.classList.remove('hidden');
    el.innerHTML = '';
    var act = activeTabIndex();
    for (var i = 0; i < defs.length; i++) {
      var d = document.createElement('div');
      d.className = 'tab' + (i === act ? ' active' : '');
      d.setAttribute('data-i', i);
      d.textContent = defs[i];
      el.appendChild(d);
    }
    if (S.zone === 'tabs' && S.focus.tabs >= defs.length) S.focus.tabs = Math.max(0, defs.length - 1);
  }
  function updatePageInfo(page, pages) {
    var el = $('pageInfo');
    if (pages > 1) {
      el.textContent = (page + 1) + ' / ' + pages;
      el.classList.remove('hidden');
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  }
  function renderGrid(focusIdx) {
    var isSearch = S.view === 'search';
    var grid = isSearch ? $('sgrid') : $('grid');
    var emptyEl = isSearch ? $('searchEmpty') : $('gridEmpty');
    var full = currentFullList();
    var ps = pageSize(S.view);
    var pages = Math.max(1, Math.ceil(full.length / ps));
    var page = isSearch ? S.sPage : S.page;
    if (page >= pages) page = pages - 1;
    if (page < 0) page = 0;
    if (isSearch) S.sPage = page; else S.page = page;
    S.items = full.slice(page * ps, page * ps + ps);
    lastFocusEl = null;
    grid.innerHTML = '';
    var poster = S.view === 'vod';
    for (var i = 0; i < S.items.length; i++) grid.appendChild(makeCard(S.items[i], i, poster));
    grid.style.setProperty('--rows', S.rows);
    if (typeof focusIdx === 'number') {
      S.focus.grid = focusIdx;
    }
    if (S.focus.grid >= S.items.length) S.focus.grid = Math.max(0, S.items.length - 1);
    if (S.focus.grid < 0) S.focus.grid = 0;
    var msg = '';
    if (!full.length) {
      if (S.view === 'live') msg = 'Bu kategoride kanal yok.';
      else if (S.view === 'vod') msg = 'Film veya dizi bulunamadı. M3U kaynağınıza film/dizi ekleyin.';
      else if (S.view === 'favorites') msg = S.favTab === 0
        ? 'Henüz favori yok. Bir yayını açıp alttaki "Favori" düğmesine basın.'
        : 'Henüz izlenen bir yayın yok.';
      else if (S.view === 'search') msg = S.query ? 'Sonuç bulunamadı.' : 'Kanal veya film adı yazın.';
    }
    if (msg) { emptyEl.textContent = msg; emptyEl.classList.remove('hidden'); }
    else emptyEl.classList.add('hidden');
    updatePageInfo(page, pages);
    focusCurrent();
  }
  /* ================= görünüm ================= */
  function updateMenuActive() {
    var items = menuEls();
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', items[i].getAttribute('data-view') === S.view);
    }
  }
  function updateSettingsUI() {
    var total = S.data.live.length + S.data.vod.length;
    $('setSource').textContent = sourceLabel() + (total ? ' · ' + total + ' yayın' : '');
    $('setEngine').textContent = engineLabel(S.settings.engine);
    $('setHttp').textContent = S.settings.allowHttp ? 'Açık' : 'Kapalı';
    var rows = settingEls();
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle('focused', S.zone === 'settings' && i === S.focus.settings);
    }
  }
  function updateSearchResults() {
    var q = S.query.trim().toLocaleLowerCase('tr');
    if (!q) { S.searchFull = []; return; }
    var parts = q.split(/\s+/).filter(Boolean);
    var all = S.data.live.concat(S.data.vod);
    var out = [];
    for (var i = 0; i < all.length; i++) {
      var it = all[i];
      var hay = (it.name + ' ' + it.group).toLocaleLowerCase('tr');
      var ok = true;
      for (var j = 0; j < parts.length; j++) {
        if (hay.indexOf(parts[j]) < 0) { ok = false; break; }
      }
      if (ok) out.push(it);
    }
    S.searchFull = out;
  }
  function renderSearch() {
    $('searchQuery').textContent = S.query;
    updateSearchResults();
    renderGrid();
  }
  function renderView() {
    var v = S.view;
    $('gridView').classList.toggle('hidden', v === 'search' || v === 'settings');
    $('searchView').classList.toggle('hidden', v !== 'search');
    $('settingsView').classList.toggle('hidden', v !== 'settings');
    renderTabs();
    if (v === 'search') {
      renderSearch();
    } else if (v === 'settings') {
      updateSettingsUI();
      focusCurrent();
    } else {
      renderGrid();
    }
  }
  function setView(v) {
    closeMenu(true);
    if (v === 'settings') S.backView = (S.view === 'settings' ? 'live' : S.view);
    if (v === 'search') {
      S.searchBackView = (S.view !== 'search' ? S.view : 'live');
      S.query = '';
    }
    S.view = v;
    S.page = 0;
    S.sPage = 0;
    S.focus.grid = 0;
    S.zone = v === 'settings' ? 'settings' : (v === 'search' ? 'skey' : 'grid');
    if (v === 'settings') S.focus.settings = 0;
    if (v === 'search') S.focus.skey = 0;
    if (v === 'favorites') S.favTab = 0;
    if (v === 'live' || v === 'vod' || v === 'favorites') S.focus.tabs = activeTabIndex();
    updateMenuActive();
    if (lastFocusEl) lastFocusEl.classList.remove('focused');
    lastFocusEl = null;
    renderView();
  }
  function switchTab(i) {
    var defs = tabDefs();
    if (i < 0 || i >= defs.length) return;
    if (S.view === 'live') S.cat.live = i;
    else if (S.view === 'vod') S.cat.vod = i;
    else if (S.view === 'favorites') S.favTab = i;
    S.focus.tabs = i;
    S.zone = 'tabs';
    S.page = 0;
    S.focus.grid = 0;
    renderTabs();
    renderGrid();
  }
  /* ================= menü ================= */
  function openMenu() {
    if (S.menuOpen) return;
    S.menuOpen = true;
    S.prevZone = S.zone;
    var items = menuEls();
    for (var i = 0; i < items.length; i++) {
      if (items[i].getAttribute('data-view') === S.view) { S.focus.menu = i; break; }
    }
    $('menu').classList.add('open');
    $('menu').setAttribute('aria-hidden', 'false');
    $('scrim').classList.add('open');
    S.zone = 'menu';
    focusCurrent();
  }
  function closeMenu(silent) {
    if (!S.menuOpen) return;
    S.menuOpen = false;
    $('menu').classList.remove('open');
    $('menu').setAttribute('aria-hidden', 'true');
    $('scrim').classList.remove('open');
    if (!silent) {
      S.zone = S.prevZone || 'grid';
      focusCurrent();
    }
  }
  function menuSelect(i) {
    var items = menuEls();
    var it = items[i];
    if (!it) return;
    var v = it.getAttribute('data-view');
    S.menuOpen = false;
    $('menu').classList.remove('open');
    $('menu').setAttribute('aria-hidden', 'true');
    $('scrim').classList.remove('open');
    setView(v);
  }
  /* ================= arama / ayarlar eylemleri ================= */
  function pressKey(k) {
    if (k === 'Sil') S.query = S.query.slice(0, -1);
    else if (k === 'Temizle') S.query = '';
    else if (k === 'Boşluk') { if (S.query.length < 40) S.query += ' '; }
    else if (S.query.length < 40) S.query += k;
    S.sPage = 0;
    S.focus.grid = 0;
    S.zone = 'skey';
    renderSearch();
  }
  function cycleEngine(dir) {
    var order = ['auto', 'tv', 'hls'];
    var i = order.indexOf(S.settings.engine);
    if (i < 0) i = 0;
    i = (i + (dir || 1) + 3) % 3;
    S.settings.engine = order[i];
    lsSet(LS.engine, S.settings.engine);
    updateSettingsUI();
    toast('Oynatıcı motoru: ' + engineLabel(S.settings.engine));
  }
  function toggleHttp() {
    S.settings.allowHttp = !S.settings.allowHttp;
    lsSet(LS.http, S.settings.allowHttp ? '1' : '0');
    updateSettingsUI();
    toast('HTTP yayınlara izin: ' + (S.settings.allowHttp ? 'Açık' : 'Kapalı'));
  }
  function clearCache() {
    setArr(LS.fav, []);
    setArr(LS.recent, []);
    S.query = '';
    toast('Önbellek temizlendi (favoriler ve son izlenenler silindi)');
  }
  function activateSetting(i) {
    if (i === 0) openModal();
    else if (i === 1) cycleEngine(1);
    else if (i === 2) toggleHttp();
    else if (i === 3) clearCache();
  }
  /* ================= URL penceresi ================= */
  function openModal() {
    S.modal.open = true;
    S.modal.btn = -1;
    S.zone = 'modal';
    var input = $('urlInput');
    input.value = S.settings.source;
    $('urlModal').classList.remove('hidden');
    updateModalFocus();
    setTimeout(function () {
      try { input.focus(); input.select(); } catch (e) {}
    }, 30);
  }
  function closeModal() {
    S.modal.open = false;
    $('urlModal').classList.add('hidden');
    try { $('urlInput').blur(); } catch (e) {}
    S.zone = 'settings';
    updateSettingsUI();
    focusCurrent();
  }
  function updateModalFocus() {
    var btns = modalBtns();
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('focused', S.modal.btn === i);
    }
  }
  function saveSource(useDefault) {
    var input = $('urlInput');
    var val = useDefault ? '' : input.value.trim();
    if (val && !/^https?:\/\//i.test(val)) {
      toast('Adres http:// veya https:// ile başlamalı');
      return;
    }
    S.settings.source = val;
    lsSet(LS.source, val);
    closeModal();
    toast(val ? 'Kaynak kaydedildi, liste yükleniyor…' : 'Varsayılan liste seçildi');
    loadData();
  }
  function modalAct(act) {
    if (act === 'save') saveSource(false);
    else if (act === 'default') saveSource(true);
    else closeModal();
  }
  function handleModalKey(e) {
    var input = $('urlInput');
    var k = e.key || '';
    var c = e.keyCode || e.which || 0;
    if (S.modal.btn < 0) {
      if (k === 'ArrowDown' || c === 40) {
        e.preventDefault();
        try { input.blur(); } catch (er) {}
        S.modal.btn = 0;
        updateModalFocus();
        return;
      }
      if (k === 'Enter' || c === 13) {
        e.preventDefault();
        saveSource(false);
        return;
      }
      if (k === 'Escape' || c === 27 || k === 'BrowserBack' || k === 'GoBack' || c === 461) {
        e.preventDefault();
        closeModal();
        return;
      }
      return;
    }
    var btns = modalBtns();
    var n = btns.length;
    if (k === 'ArrowLeft' || c === 37) {
      e.preventDefault();
      S.modal.btn = (S.modal.btn - 1 + n) % n;
      updateModalFocus();
    } else if (k === 'ArrowRight' || c === 39) {
      e.preventDefault();
      S.modal.btn = (S.modal.btn + 1) % n;
      updateModalFocus();
    } else if (k === 'ArrowUp' || c === 38) {
      e.preventDefault();
      S.modal.btn = -1;
      updateModalFocus();
      try { input.focus(); } catch (er) {}
    } else if (k === 'Enter' || c === 13) {
      e.preventDefault();
      modalAct(btns[S.modal.btn].getAttribute('data-act'));
    } else if (k === 'Escape' || k === 'Backspace' || c === 27 || c === 8 || c === 461) {
      e.preventDefault();
      closeModal();
    }
  }
  /* ================= veri yükleme ================= */
  function showLoad(text, retry) {
    $('loadOverlay').classList.remove('hidden');
    $('loadText').textContent = text;
    $('loadRetry').classList.toggle('hidden', !retry);
  }
  function setLoadText(text) { $('loadText').textContent = text; }
  function hideLoad() { $('loadOverlay').classList.add('hidden'); }
  function fetchText(url, timeout) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (ctrl) { try { ctrl.abort(); } catch (e) {} }
        reject(new Error('timeout'));
      }, timeout || 20000);
      var opts = { cache: 'no-store' };
      if (ctrl) opts.signal = ctrl.signal;
      fetch(url, opts).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (t) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(t);
      }).catch(function (err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }
  function loadData() {
    S.loaded = false;
    showLoad('Kanallar yükleniyor…', false);
    var src = S.settings.source;
    var p;
    if (src) {
      p = fetchText(src, 25000).catch(function () {
        toast('Kaynak yüklenemedi. Varsayılan liste kullanılıyor.');
        return fetchText('mazlum-tv.m3u?v=20261230-1', 20000);
      });
    } else {
      p = fetchText('mazlum-tv.m3u?v=20261230-1', 20000);
    }
    p.then(function (text) {
      return FFParse.parseM3U(text, function (pct) {
        setLoadText('Kanallar ayrıştırılıyor… %' + pct);
      });
    }).then(function (data) {
      S.data = data;
      S.map = {};
      var all = data.live.concat(data.vod);
      for (var i = 0; i < all.length; i++) S.map[all[i].id] = all[i];
      S.cat.live = 0;
      S.cat.vod = 0;
      S.page = 0;
      S.sPage = 0;
      S.focus.grid = 0;
      if (S.view === 'live' || S.view === 'vod' || S.view === 'favorites') S.focus.tabs = activeTabIndex();
      S.loaded = true;
      hideLoad();
      if (S.view === 'settings') {
        updateSettingsUI();
      } else {
        lastFocusEl = null;
        renderView();
      }
    }).catch(function () {
      showLoad('Kanal listesi yüklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.', true);
    });
  }
  /* ================= oynatıcı ================= */
  function openFocused() {
    var item = S.items[S.focus.grid];
    if (!item) return;
    S.returnState = {
      view: S.view,
      zone: S.zone,
      page: S.page,
      sPage: S.sPage,
      grid: S.focus.grid
    };
    addRecent(item);
    FFPlayer.open(item, { live: S.data.live });
  }
  function onPlayerClosed() {
    var r = S.returnState;
    var same = r && r.view === S.view;
    if (same) {
      S.page = r.page || 0;
      S.sPage = r.sPage || 0;
      S.zone = r.zone || (S.view === 'search' ? 'sresult' : 'grid');
    } else {
      S.zone = (S.view === 'search' ? 'sresult' : 'grid');
    }
    if (S.view === 'favorites' && S.favTab === 0) {
      renderGrid(same ? r.grid : undefined);
    } else if (S.view === 'search') {
      renderGrid(same ? r.grid : 0);
    } else {
      focusCurrent();
    }
  }
  /* ================= klavye / kumanda ================= */
  function norm(e) {
    var k = e.key || '';
    var c = e.keyCode || e.which || 0;
    if (k === 'ArrowLeft' || c === 37) return 'left';
    if (k === 'ArrowRight' || c === 39) return 'right';
    if (k === 'ArrowUp' || c === 38) return 'up';
    if (k === 'ArrowDown' || c === 40) return 'down';
    if (k === 'Enter' || k === 'Select' || k === 'Accept' || c === 13) return 'ok';
    if (k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || k === 'GoBack' || k === 'XF86Back' || c === 8 || c === 27 || c === 461) return 'back';
    if (k === 'PageDown' || c === 34) return 'pgdown';
    if (k === 'PageUp' || c === 33) return 'pgup';
    return '';
  }
  function goPage(view, delta, row, col) {
    var isSearch = view === 'search';
    var full = currentFullList();
    var ps = pageSize(view);
    var pages = Math.max(1, Math.ceil(full.length / ps));
    var page = isSearch ? S.sPage : S.page;
    var np = page + delta;
    if (np < 0 || np >= pages) return false;
    var start = np * ps;
    var count = Math.min(ps, full.length - start);
    var idx = Math.min(row * 5 + col, count - 1);
    if (idx < 0) idx = 0;
    if (isSearch) S.sPage = np; else S.page = np;
    renderGrid(idx);
    return true;
  }
  function handleNav(k, e) {
    var zone = S.zone;
    var idx, row, col, count, rows;
    if (k === 'back') {
      if (S.menuOpen) { closeMenu(); return true; }
      if (S.view === 'search') {
        if (S.zone === 'sresult') { S.zone = 'skey'; focusCurrent(); }
        else if (S.query) {
          S.query = S.query.slice(0, -1);
          S.sPage = 0;
          S.focus.grid = 0;
          S.zone = 'skey';
          renderSearch();
        } else {
          setView(S.searchBackView || 'live');
        }
        return true;
      }
      if (S.view === 'settings') { setView(S.backView || 'live'); return true; }
      if (S.view === 'favorites' || S.view === 'vod') { setView('live'); return true; }
      if (S.zone === 'tabs') { S.zone = 'grid'; focusCurrent(); return true; }
      return true;
    }
    if (zone === 'menu' || S.menuOpen) {
      if (k === 'up') { S.focus.menu = (S.focus.menu + 4) % 5; focusCurrent(); return true; }
      if (k === 'down') { S.focus.menu = (S.focus.menu + 1) % 5; focusCurrent(); return true; }
      if (k === 'ok') { menuSelect(S.focus.menu); return true; }
      if (k === 'left' || k === 'right') { closeMenu(); return true; }
      return true;
    }
    if (zone === 'menubtn') {
      if (k === 'ok') { openMenu(); return true; }
      if (k === 'right' || k === 'down') {
        if (S.view === 'search') { S.zone = 'skey'; focusCurrent(); }
        else if (S.view === 'settings') { S.zone = 'settings'; focusCurrent(); }
        else if (tabDefs().length) { S.zone = 'tabs'; S.focus.tabs = activeTabIndex(); focusCurrent(); }
        else { S.zone = 'grid'; S.focus.grid = 0; focusCurrent(); }
        return true;
      }
      return true;
    }
    if (zone === 'tabs') {
      var defs = tabDefs();
      idx = S.focus.tabs;
      if (k === 'left') {
        if (idx > 0) switchTab(idx - 1);
        else { S.zone = 'menubtn'; focusCurrent(); }
        return true;
      }
      if (k === 'right') {
        if (idx < defs.length - 1) switchTab(idx + 1);
        return true;
      }
      if (k === 'down' || k === 'ok') {
        S.zone = 'grid';
        S.focus.grid = 0;
        focusCurrent();
        return true;
      }
      if (k === 'up') { S.zone = 'menubtn'; focusCurrent(); return true; }
      return true;
    }
    if (zone === 'grid') {
      count = S.items.length;
      if (!count) {
        if (k === 'up') {
          if (tabDefs().length) { S.zone = 'tabs'; S.focus.tabs = activeTabIndex(); focusCurrent(); }
          else { S.zone = 'menubtn'; focusCurrent(); }
        } else if (k === 'left') { S.zone = 'menubtn'; focusCurrent(); }
        return true;
      }
      idx = S.focus.grid;
      rows = S.rows;
      row = Math.floor(idx / 5);
      col = idx % 5;
      if (k === 'left') {
        if (col > 0) { S.focus.grid = idx - 1; focusCurrent(); }
        else if (goPage('grid', -1, row, 4)) {}
        else { S.zone = 'menubtn'; focusCurrent(); }
        return true;
      }
      if (k === 'right') {
        if (col < 4 && idx + 1 < count) { S.focus.grid = idx + 1; focusCurrent(); }
        else goPage('grid', 1, row, 0);
        return true;
      }
      if (k === 'up') {
        if (row > 0) { S.focus.grid = idx - 5; focusCurrent(); }
        else if (tabDefs().length) { S.zone = 'tabs'; S.focus.tabs = activeTabIndex(); focusCurrent(); }
        else { S.zone = 'menubtn'; focusCurrent(); }
        return true;
      }
      if (k === 'down') {
        if (row < rows - 1 && idx + 5 < count) { S.focus.grid = idx + 5; focusCurrent(); }
        else if (row >= rows - 1) goPage('grid', 1, 0, col);
        return true;
      }
      if (k === 'pgdown') { goPage('grid', 1, row, col); return true; }
      if (k === 'pgup') { goPage('grid', -1, row, col); return true; }
      if (k === 'ok') { openFocused(); return true; }
      return true;
    }
    if (zone === 'sresult') {
      count = S.items.length;
      if (!count) { if (k === 'left' || k === 'up') { S.zone = 'skey'; focusCurrent(); } return true; }
      idx = S.focus.grid;
      row = Math.floor(idx / 5);
      col = idx % 5;
      if (k === 'left') {
        if (col > 0) { S.focus.grid = idx - 1; focusCurrent(); }
        else { S.zone = 'skey'; focusCurrent(); }
        return true;
      }
      if (k === 'right') {
        if (col < 4 && idx + 1 < count) { S.focus.grid = idx + 1; focusCurrent(); }
        else goPage('search', 1, row, 0);
        return true;
      }
      if (k === 'up') {
        if (row > 0) { S.focus.grid = idx - 5; focusCurrent(); }
        else { S.zone = 'skey'; focusCurrent(); }
        return true;
      }
      if (k === 'down') {
        if (row < 2 && idx + 5 < count) { S.focus.grid = idx + 5; focusCurrent(); }
        else if (row >= 2) goPage('search', 1, 0, col);
        return true;
      }
      if (k === 'pgdown') { goPage('search', 1, row, col); return true; }
      if (k === 'pgup') { goPage('search', -1, row, col); return true; }
      if (k === 'ok') { openFocused(); return true; }
      return true;
    }
    if (zone === 'skey') {
      idx = S.focus.skey;
      row = Math.floor(idx / KEY_COLS);
      col = idx % KEY_COLS;
      if (k === 'left') {
        if (col > 0) { S.focus.skey = idx - 1; focusCurrent(); }
        else { S.zone = 'menubtn'; focusCurrent(); }
        return true;
      }
      if (k === 'right') {
        if (col < KEY_COLS - 1) { S.focus.skey = idx + 1; focusCurrent(); }
        else if (S.items.length) { S.zone = 'sresult'; S.focus.grid = 0; focusCurrent(); }
        return true;
      }
      if (k === 'up') {
        if (row > 0) { S.focus.skey = idx - KEY_COLS; focusCurrent(); }
        else { S.zone = 'menubtn'; focusCurrent(); }
        return true;
      }
      if (k === 'down') {
        if (idx + KEY_COLS < KEYS.length) { S.focus.skey = idx + KEY_COLS; focusCurrent(); }
        return true;
      }
      if (k === 'ok') {
        pressKey(KEYS[idx]);
        return true;
      }
      return true;
    }
    if (zone === 'settings') {
      idx = S.focus.settings;
      if (k === 'up') { if (idx > 0) { S.focus.settings = idx - 1; focusCurrent(); } return true; }
      if (k === 'down') { if (idx < 3) { S.focus.settings = idx + 1; focusCurrent(); } return true; }
      if (k === 'ok') { activateSetting(idx); return true; }
      if (k === 'left' || k === 'right') {
        if (idx === 1) cycleEngine(k === 'right' ? 1 : -1);
        else if (idx === 2) toggleHttp();
        return true;
      }
      return true;
    }
    return false;
  }
  function onKeyDown(e) {
    if (FFPlayer.isOpen()) {
      if (FFPlayer.handleKey(e)) e.preventDefault();
      return;
    }
    if (S.modal.open) { handleModalKey(e); return; }
    if (!S.loaded && !$('loadRetry').classList.contains('hidden')) {
      if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); loadData(); }
      return;
    }
    if (!S.loaded) return;
    var k = norm(e);
    if (!k) {
      var ch = e.key || '';
      if ((ch === 'f' || ch === 'F') && (S.zone === 'grid' || S.zone === 'sresult')) {
        var it = S.items[S.focus.grid];
        if (it) { toggleFav(it); e.preventDefault(); }
      } else if (ch === 'm' || ch === 'M') {
        if (S.menuOpen) closeMenu(); else openMenu();
        e.preventDefault();
      }
      return;
    }
    if (handleNav(k, e)) e.preventDefault();
  }
  /* ================= bağlama ================= */
  function bind() {
    $('menuBtn').addEventListener('click', function () { openMenu(); });
    $('scrim').addEventListener('click', function () { closeMenu(); });
    $('menu').addEventListener('click', function (e) {
      var it = e.target.closest ? e.target.closest('.menu-item') : null;
      if (!it) return;
      menuSelect(parseInt(it.getAttribute('data-item'), 10));
    });
    $('tabs').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('.tab') : null;
      if (!t) return;
      switchTab(parseInt(t.getAttribute('data-i'), 10));
    });
    $('grid').addEventListener('click', function (e) {
      var c = e.target.closest ? e.target.closest('.card') : null;
      if (!c) return;
      var i = parseInt(c.getAttribute('data-i'), 10);
      if (isNaN(i)) return;
      S.zone = 'grid';
      S.focus.grid = i;
      focusCurrent();
      openFocused();
    });
    $('sgrid').addEventListener('click', function (e) {
      var c = e.target.closest ? e.target.closest('.card') : null;
      if (!c) return;
      var i = parseInt(c.getAttribute('data-i'), 10);
      if (isNaN(i)) return;
      S.zone = 'sresult';
      S.focus.grid = i;
      focusCurrent();
      openFocused();
    });
    $('keys').addEventListener('click', function (e) {
      var k = e.target.closest ? e.target.closest('.key') : null;
      if (!k) return;
      var i = parseInt(k.getAttribute('data-i'), 10);
      if (isNaN(i)) return;
      S.zone = 'skey';
      S.focus.skey = i;
      focusCurrent();
      pressKey(KEYS[i]);
    });
    $('settingsView').addEventListener('click', function (e) {
      var r = e.target.closest ? e.target.closest('.set-row') : null;
      if (!r) return;
      var i = parseInt(r.getAttribute('data-row'), 10);
      if (isNaN(i)) return;
      S.zone = 'settings';
      S.focus.settings = i;
      updateSettingsUI();
      focusCurrent();
      activateSetting(i);
    });
    $('urlInput').addEventListener('focus', function () {
      S.modal.btn = -1;
      updateModalFocus();
    });
    modalBtns().forEach(function (b) {
      b.addEventListener('click', function () { modalAct(b.getAttribute('data-act')); });
    });
    $('loadRetry').addEventListener('click', function () { loadData(); });
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (FFPlayer.isOpen() || S.modal.open) return;
        if (S.view === 'live' || S.view === 'vod' || S.view === 'favorites') {
          computeLayout();
          renderGrid();
        }
      }, 200);
    });
  }
  function buildKeys() {
    var el = $('keys');
    el.innerHTML = '';
    for (var i = 0; i < KEYS.length; i++) {
      var k = KEYS[i];
      var d = document.createElement('div');
      var act = (k === 'Sil' || k === 'Temizle' || k === 'Boşluk');
      d.className = 'key' + (act ? ' action' : '');
      d.setAttribute('data-i', i);
      d.textContent = k;
      el.appendChild(d);
    }
  }
  function init() {
    if (FFPlayer.isTv()) document.documentElement.classList.add('tv');
    loadSettings();
    ensureIO();
    buildKeys();
    FFPlayer.init();
    FFPlayer.configure({
      getSettings: function () { return S.settings; },
      isFavorite: isFav,
      toggleFavorite: toggleFav,
      onChannel: function (item) { addRecent(item); },
      onSettingsRequest: function () {
        FFPlayer.close();
        setView('settings');
        S.focus.settings = 2;
        updateSettingsUI();
        focusCurrent();
      },
      onClose: onPlayerClosed
    });
    bind();
    computeLayout();
    updateMenuActive();
    loadData();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
