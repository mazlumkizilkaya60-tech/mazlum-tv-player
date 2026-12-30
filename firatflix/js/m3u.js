/* FıratFlix — M3U ayrıştırıcı (özgün kod) */
(function (global) {
  'use strict';
  function parseAttrs(line) {
    var attrs = {};
    var re = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
    var m;
    while ((m = re.exec(line))) attrs[m[1].toLowerCase()] = m[2];
    return attrs;
  }
  function extinfTitle(line) {
    var q = line.lastIndexOf('"');
    if (q >= 0) {
      var c = line.indexOf(',', q);
      return c >= 0 ? line.slice(c + 1).trim() : '';
    }
    var c2 = line.indexOf(',');
    return c2 >= 0 ? line.slice(c2 + 1).trim() : '';
  }
  // Film/dizi (VOD) tespiti: grup adı ya da dosya uzantısı
  var VOD_EXT = /\.(mp4|mkv|avi|mov|webm|m4v)(\?|#|$)/i;
  var VOD_GROUP = /(film|dizi|vod|sinema|movie|series|serie)/i;
  function isVod(group, url) {
    return VOD_GROUP.test(group || '') || VOD_EXT.test(url || '');
  }
  function hashId(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return 'c' + (h >>> 0).toString(36);
  }
  function kurdishFirst(groups) {
    var idx = -1;
    for (var i = 0; i < groups.length; i++) {
      if (/kürt|kurt/i.test(groups[i])) { idx = i; break; }
    }
    if (idx > 0) {
      var g = groups.splice(idx, 1)[0];
      groups.unshift(g);
    }
    return groups;
  }
  function parseM3U(text, onProgress) {
    return new Promise(function (resolve) {
      var lines = String(text || '').split(/\r?\n/);
      var total = lines.length;
      var live = [], vod = [];
      var liveGroups = [], vodGroups = [];
      var seenLive = {}, seenVod = {};
      var pending = null, nextGroup = '';
      var i = 0, counter = 0;
      function addGroup(arr, seen, g) {
        if (!seen[g]) { seen[g] = 1; arr.push(g); }
      }
      function step() {
        var end = Math.min(total, i + 500);
        for (; i < end; i++) {
          var line = lines[i].trim();
          if (!line) continue;
          if (line.charAt(0) === '#') {
            if (line.indexOf('#EXTINF') === 0) {
              var attrs = parseAttrs(line);
              pending = {
                name: (extinfTitle(line) || attrs['tvg-name'] || '').trim(),
                tvgId: attrs['tvg-id'] || '',
                tvgName: attrs['tvg-name'] || '',
                logo: attrs['tvg-logo'] || '',
                group: (attrs['group-title'] || '').trim()
              };
            } else if (line.indexOf('#EXTGRP') === 0) {
              var g = line.slice(7).replace(/^:\s*/, '').trim();
              if (pending && !pending.group) pending.group = g;
              else nextGroup = g;
            } else if (line.indexOf('#EXTVLCOPT') === 0) {
              // http-referrer / http-user-agent türü seçenekler tarayıcıda uygulanamaz; yok sayılır
            }
            continue;
          }
          if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(line)) {
            pending = null;
            nextGroup = '';
            continue;
          }
          var info = pending || { name: '', tvgId: '', tvgName: '', logo: '', group: '' };
          var group = (info.group || nextGroup || 'Diğer').trim() || 'Diğer';
          var name = (info.name || info.tvgName || ('Kanal ' + (counter + 1))).trim();
          counter++;
          var item = {
            id: hashId(name + '|' + line + '|' + group),
            name: name,
            group: group,
            logo: info.logo || '',
            tvgId: info.tvgId || '',
            url: line,
            kind: 'live'
          };
          if (isVod(group, line)) {
            item.kind = 'vod';
            vod.push(item);
            addGroup(vodGroups, seenVod, group);
          } else {
            live.push(item);
            addGroup(liveGroups, seenLive, group);
          }
          pending = null;
          nextGroup = '';
        }
        if (onProgress) {
          try { onProgress(Math.round(i / total * 100)); } catch (e) {}
        }
        if (i < total) {
          setTimeout(step, 0);
        } else {
          resolve({
            live: live,
            vod: vod,
            groups: kurdishFirst(liveGroups),
            vodGroups: kurdishFirst(vodGroups)
          });
        }
      }
      step();
    });
  }
  global.FFParse = { parseM3U: parseM3U, hashId: hashId, isVod: isVod };
})(window);
