/* Mazlum TV channel picker bridge.
   Loads mazlum.m3u, shows a remote-friendly channel picker, and starts the
   original FıratFlix TV player through window.FlixTv.initPlayer. */
(function () {
    'use strict';

    var PREFERRED_GROUP_ORDER = ['Kürtçe', 'Haber', 'Spor', 'Çocuk', 'Müzik', 'Belgesel & Kültür', 'Ulusal', 'Diğer / Yerel'];

    var picker = document.getElementById('channelPicker');
    var tabsEl = document.getElementById('pickerTabs');
    var listEl = document.getElementById('pickerList');
    var countEl = document.getElementById('pickerCount');

    var allChannels = [];
    var groups = [];
    var activeGroup = 0;
    var focusIdx = 0;
    var pickerOpen = true;
    var hasPlayed = false;
    var itemEls = [];

    function isBackKey(code) {
        return code === 8 || code === 27 || code === 10009 || code === 461;
    }

    function parseM3U(text) {
        var lines = text.split(/\r?\n/);
        var out = [];
        var pending = null;
        var num = 0;

        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) continue;

            if (line.indexOf('#EXTINF') === 0) {
                var name = '';
                var comma = line.lastIndexOf(',');
                if (comma !== -1) name = line.slice(comma + 1).trim();
                var group = 'Diğer / Yerel';
                var gm = line.match(/group-title="([^"]*)"/i);
                if (gm && gm[1]) group = gm[1].trim();
                pending = { name: name || ('Kanal ' + (num + 1)), group: group };
                continue;
            }

            if (line.charAt(0) === '#') continue;

            if (pending) {
                num += 1;
                out.push({
                    num: num,
                    name: pending.name,
                    group: pending.group,
                    streamUrl: line
                });
                pending = null;
            }
        }
        return out;
    }

    function buildGroups(channels) {
        var available = {};
        var ordered = [];
        var i;

        for (i = 0; i < channels.length; i++) available[channels[i].group] = true;

        for (i = 0; i < PREFERRED_GROUP_ORDER.length; i++) {
            if (available[PREFERRED_GROUP_ORDER[i]]) ordered.push(PREFERRED_GROUP_ORDER[i]);
        }
        for (i = 0; i < channels.length; i++) {
            if (ordered.indexOf(channels[i].group) === -1) ordered.push(channels[i].group);
        }

        groups = [{ name: 'Tümü', channels: channels.slice() }];
        for (i = 0; i < ordered.length; i++) {
            (function (groupName) {
                groups.push({
                    name: groupName,
                    channels: channels.filter(function (c) { return c.group === groupName; })
                });
            })(ordered[i]);
        }
    }

    function currentList() {
        return groups[activeGroup] ? groups[activeGroup].channels : [];
    }

    function renderTabs() {
        tabsEl.innerHTML = '';
        for (var i = 0; i < groups.length; i++) {
            (function (idx) {
                var tab = document.createElement('div');
                tab.className = 'picker-tab' + (idx === activeGroup ? ' active' : '');
                tab.textContent = groups[idx].name + ' (' + groups[idx].channels.length + ')';
                tab.onclick = function () {
                    setGroup(idx);
                };
                tabsEl.appendChild(tab);
            })(i);
        }
    }

    function renderList() {
        var list = currentList();
        listEl.innerHTML = '';
        itemEls = [];

        if (!list.length) {
            listEl.innerHTML = '<div class="picker-empty">Bu grupta kanal yok.</div>';
            return;
        }

        for (var i = 0; i < list.length; i++) {
            (function (idx) {
                var ch = list[idx];
                var item = document.createElement('div');
                item.className = 'picker-item' + (idx === focusIdx ? ' focused' : '');

                var num = document.createElement('div');
                num.className = 'picker-num';
                num.textContent = ch.num;

                var name = document.createElement('div');
                name.className = 'picker-name';
                name.textContent = ch.name;

                var group = document.createElement('div');
                group.className = 'picker-group';
                group.textContent = ch.group;

                item.appendChild(num);
                item.appendChild(name);
                item.appendChild(group);
                item.onclick = function () { selectChannel(idx); };
                listEl.appendChild(item);
                itemEls.push(item);
            })(i);
        }

        countEl.textContent = groups[activeGroup].name + ' • ' + list.length + ' kanal';
        scrollFocusedIntoView();
    }

    function updateFocus() {
        for (var i = 0; i < itemEls.length; i++) {
            if (i === focusIdx) itemEls[i].classList.add('focused');
            else itemEls[i].classList.remove('focused');
        }
        scrollFocusedIntoView();
    }

    function scrollFocusedIntoView() {
        var el = itemEls[focusIdx];
        if (!el) return;
        if (el.scrollIntoView) {
            try {
                el.scrollIntoView({ block: 'nearest' });
            } catch (_) {
                el.scrollIntoView(false);
            }
        }
    }

    function setGroup(idx) {
        if (idx < 0) idx = groups.length - 1;
        if (idx >= groups.length) idx = 0;
        activeGroup = idx;
        focusIdx = 0;
        renderTabs();
        renderList();
    }

    function moveFocus(delta) {
        var list = currentList();
        if (!list.length) return;
        focusIdx = (focusIdx + delta) % list.length;
        if (focusIdx < 0) focusIdx += list.length;
        updateFocus();
    }

    function showPicker() {
        pickerOpen = true;
        picker.classList.remove('hidden');
        renderTabs();
        renderList();
    }

    function hidePicker() {
        pickerOpen = false;
        picker.classList.add('hidden');
    }

    function selectChannel(idx) {
        var list = currentList();
        if (!list[idx]) return;
        var ch = list[idx];
        var channelsForZapping = list.slice();

        hidePicker();
        hasPlayed = true;

        if (window.FlixTv && typeof window.FlixTv.initPlayer === 'function') {
            window.FlixTv.initPlayer(ch.streamUrl, ch.name, 'CANLI TV', true, 0, null, channelsForZapping, idx);
        }
    }

    function loadChannels() {
        fetch('mazlum.m3u?v=20261229-1', { cache: 'no-store' })
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.text();
            })
            .then(function (text) {
                allChannels = parseM3U(text);
                buildGroups(allChannels);
                activeGroup = 0;
                focusIdx = 0;
                renderTabs();
                renderList();
            })
            .catch(function (err) {
                listEl.innerHTML = '<div class="picker-empty">Kanal listesi yüklenemedi. (' + (err && err.message ? err.message : 'hata') + ')</div>';
                countEl.textContent = 'Liste yüklenemedi';
            });
    }

    function isVisiblePrompt() {
        var prompt = document.getElementById('unmutePrompt');
        return !!(prompt && !prompt.classList.contains('hidden'));
    }

    window.addEventListener('keydown', function (e) {
        var code = e.keyCode || e.which;

        if (pickerOpen) {
            var handled = true;
            if (code === 38) { // UP
                moveFocus(-1);
            } else if (code === 40) { // DOWN
                moveFocus(1);
            } else if (code === 37) { // LEFT: previous group
                setGroup(activeGroup - 1);
            } else if (code === 39) { // RIGHT: next group
                setGroup(activeGroup + 1);
            } else if (code === 13) { // OK
                selectChannel(focusIdx);
            } else if (code === 427 || code === 33) { // P+ / PageUp
                moveFocus(-1);
            } else if (code === 428 || code === 34) { // P- / PageDown
                moveFocus(1);
            } else if (isBackKey(code)) {
                // Back closes the picker only while something is playing; otherwise keep the picker open.
                if (hasPlayed) {
                    hidePicker();
                }
            } else {
                handled = false;
            }

            if (handled) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
            return;
        }

        if (isBackKey(code)) {
            var sideDrawer = document.getElementById('sideDrawer');
            var tracksModal = document.getElementById('tracksModal');
            var drawerOpen = !!(sideDrawer && !sideDrawer.classList.contains('hidden'));
            var modalOpen = !!(tracksModal && tracksModal.classList.contains('active'));

            // Let the original player close its own channel drawer, track modal or unmute prompt first.
            if (drawerOpen || modalOpen || isVisiblePrompt()) return;

            // Otherwise BACK returns to the channel picker without stopping playback and without leaving the page.
            e.preventDefault();
            e.stopImmediatePropagation();
            showPicker();
        }
    }, true);

    loadChannels();
})();
