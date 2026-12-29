/**
 * ==========================================================================
 * FIRATFLIX SMART TV PLAYER ENGINE (Vanilla JS)
 * High-performance, Remote-Controlled, Anti-Freeze HLS Player
 * ==========================================================================
 */

(function () {
    'use strict';

    // DOM Elements
    const video = document.getElementById('videoPlayer');
    const standbyScreen = document.getElementById('standbyScreen');
    const tvHostDisplay = document.getElementById('tvHostDisplay');
    const osdContainer = document.getElementById('osdContainer');
    const txtTitle = document.getElementById('txtTitle');
    const txtSubtitle = document.getElementById('txtSubtitle');
    const badgeQuality = document.getElementById('badgeQuality');
    const badgeLive = document.getElementById('badgeLive');
    const bufferingSpinner = document.getElementById('bufferingSpinner');
    const centerIcon = document.getElementById('centerIcon');
    const timelineContainer = document.getElementById('timelineContainer');
    const txtCurrentTime = document.getElementById('txtCurrentTime');
    const txtDuration = document.getElementById('txtDuration');
    const progressTrack = document.getElementById('progressTrack');
    const progressBuffered = document.getElementById('progressBuffered');
    const progressPlayed = document.getElementById('progressPlayed');
    const progressThumb = document.getElementById('progressThumb');
    const seekPreview = document.getElementById('seekPreview');
    
    // Next Episode Elements
    const nextEpisodeBanner = document.getElementById('nextEpisodeBanner');
    const nextCountdownText = document.getElementById('nextCountdownText');
    const nextEpisodeName = document.getElementById('nextEpisodeName');
    const btnNextEpisodeNow = document.getElementById('btnNextEpisodeNow');

    // Tracks Modal Elements
    const tracksModal = document.getElementById('tracksModal');
    const audioTrackList = document.getElementById('audioTrackList');
    const subtitleTrackList = document.getElementById('subtitleTrackList');

    // Side Drawer Elements (Live Channels / Series Episodes)
    const sideDrawer = document.getElementById('sideDrawer');
    const drawerIcon = document.getElementById('drawerIcon');
    const drawerTitle = document.getElementById('drawerTitle');
    const drawerSubtitle = document.getElementById('drawerSubtitle');
    const drawerCategoryLabel = document.getElementById('drawerCategoryLabel');
    const drawerCountBadge = document.getElementById('drawerCountBadge');
    const drawerItemsList = document.getElementById('drawerItemsList');

    // Fast Zapping HUD Elements
    const zappingHud = document.getElementById('zappingHud');
    const zapNum = document.getElementById('zapNum');
    const zapName = document.getElementById('zapName');
    let zappingTimer = null;

    // Direct Remote Numeric Dial HUD
    const numericHud = document.getElementById('numericHud');
    const numericDigits = document.getElementById('numericDigits');
    let numericBuffer = '';
    let numericTimer = null;

    // State Variables
    let hls = null;
    let isLiveStream = false;
    let currentStreamUrl = '';
    let currentTitle = '';
    let currentSubtitle = '';
    let nextEpisodeData = null;
    let isNextPopupVisible = false;
    let nextCountdownTimer = null;
    let nextRemainingSeconds = 10;

    // Channels & Episodes State
    let channelsList = [];
    let currentChannelIdx = -1;
    let totalChannelsCount = 0;
    let episodesList = [];
    let currentEpisodeIdx = -1;
    let isDrawerOpen = false;
    let drawerType = ''; // 'channels' or 'episodes'
    let focusedDrawerIndex = 0;

    let isSeeking = false;
    let seekTargetTime = 0;
    let seekDebounceTimer = null;

    let osdHideTimer = null;
    let isOsdVisible = false;
    let isModalOpen = false;
    let currentModalColumn = 'audio'; // 'audio' or 'subtitle'
    let focusedItemIndex = 0;

    // Display Current Host in Standby
    tvHostDisplay.textContent = window.location.origin;

    // =========================================================================
    // 1. HLS & VIDEO PLAYER SETUP
    // =========================================================================

    let hasAttemptedProxy = false;
    let hasUserInteracted = false;
    let isAutoplayBlocked = false;

    function showUnmutePrompt() {
        isAutoplayBlocked = true;
        const promptEl = document.getElementById('unmutePrompt');
        if (promptEl) promptEl.classList.remove('hidden');
    }

    function hideUnmutePrompt() {
        isAutoplayBlocked = false;
        const promptEl = document.getElementById('unmutePrompt');
        if (promptEl) promptEl.classList.add('hidden');
    }

    function unlockAudioAndResume() {
        hasUserInteracted = true;
        hideUnmutePrompt();
        if (video) {
            video.muted = false;
            safePlay();
        }
    }

    function safePlay() {
        if (!video) return;
        try {
            const p = video.play();
            if (p !== undefined) {
                p.then(function () {
                    // Başarılı oynatma
                    hideUnmutePrompt();
                }).catch(function (err) {
                    if (err && err.name === 'AbortError') return;
                    console.warn('[Player] Doğrudan sesli oynatma engellendi (Autoplay), sessiz başlatılıyor...', err);
                    video.muted = true;
                    const p2 = video.play();
                    if (p2 !== undefined) {
                        p2.then(function () {
                            showUnmutePrompt();
                        }).catch(function () {
                            showUnmutePrompt();
                        });
                    } else {
                        showUnmutePrompt();
                    }
                });
            }
        } catch (_) {}
    }

    function safePause() {
        if (!video) return;
        try {
            video.pause();
        } catch (_) {}
    }

    function initPlayer(streamUrl, title, subtitle, isLive, resumeTime, nextEp, channels, channelIdx, episodes, episodeIdx) {
        currentStreamUrl = streamUrl;
        currentTitle = title || 'Yayın';
        currentSubtitle = subtitle || '';
        isLiveStream = !!isLive;
        nextEpisodeData = nextEp || null;
        hasAttemptedProxy = false;

        if (channels !== undefined && channels !== null) {
            channelsList = channels;
            currentChannelIdx = (channelIdx !== undefined) ? channelIdx : 0;
        }
        if (episodes !== undefined && episodes !== null) {
            episodesList = episodes;
            currentEpisodeIdx = (episodeIdx !== undefined) ? episodeIdx : 0;
        }

        txtTitle.textContent = currentTitle;
        txtSubtitle.textContent = currentSubtitle;
        badgeLive.style.display = isLiveStream ? 'inline-block' : 'none';
        timelineContainer.style.display = isLiveStream ? 'none' : 'flex';

        standbyScreen.classList.add('hidden');
        showOsd();

        // Destroy previous HLS instance if any
        if (hls) {
            hls.destroy();
            hls = null;
        }

        // Optimized Smart TV Buffer Config (Rock Solid & Memory-Safe for Vestel / Low-RAM TVs)
        const isLowRamTv = Boolean(navigator.userAgent && /vestel|netcast|webos|smarttv|tizen|opera tv|appletv/i.test(navigator.userAgent));
        const hlsConfig = {
            maxBufferLength: isLowRamTv ? 25 : 40,
            maxMaxBufferLength: isLowRamTv ? 50 : 80,
            maxBufferSize: isLowRamTv ? (25 * 1024 * 1024) : (50 * 1024 * 1024), // 25MB - 50MB safe heap limit
            maxBufferHole: 0.8,
            liveSyncDurationCount: 3,
            liveMaxLatencyDurationCount: 8,
            enableWorker: !isLowRamTv, // Older Smart TV webviews crash when workers exceed RAM
            lowLatencyMode: false,
            backBufferLength: isLowRamTv ? 10 : 30,
            nudgeMaxRetry: 5,
            nudgeOffset: 0.1,
            xhrSetup: function (xhr, url) {
                xhr.withCredentials = false;
            }
        };

        let hlsNetworkErrorCount = 0;

        function playWithNative(url) {
            console.log('[Player] Native TV Oynatıcı başlatılıyor: ' + url);
            safePause();
            video.removeAttribute('src');
            video.src = url;
            video.load();
            if (resumeTime && resumeTime > 0) {
                video.currentTime = resumeTime;
            }
            safePlay();
        }

        // HLS.js or Native Video Strategy
        if (Hls.isSupported() && (streamUrl.indexOf('.m3u8') !== -1 || isLiveStream)) {
            hls = new Hls(hlsConfig);
            hls.loadSource(streamUrl);
            hls.attachMedia(video);

            hls.on(Hls.Events.MANIFEST_PARSED, function () {
                console.log('[HLS] Manifest yüklendi.');
                if (resumeTime && resumeTime > 0) {
                    video.currentTime = resumeTime;
                }
                safePlay();
                renderTracksModal();
            });

            hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, function () {
                renderTracksModal();
            });

            hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, function () {
                renderTracksModal();
            });

            // Error Recovery & Native Fallback
            hls.on(Hls.Events.ERROR, function (event, data) {
                if (data.fatal) {
                    switch (data.type) {
                        case Hls.ErrorTypes.NETWORK_ERROR:
                            hlsNetworkErrorCount++;
                            console.warn('[HLS] Network hatası (' + hlsNetworkErrorCount + '):', data);
                            if (hlsNetworkErrorCount <= 2) {
                                hls.startLoad();
                            } else if (hlsNetworkErrorCount === 3) {
                                console.warn('[HLS] Doğrudan TV donanım oynatıcısına (Native HLS) geçiliyor...');
                                hls.destroy();
                                hls = null;
                                playWithNative(streamUrl);
                            } else {
                                console.warn('[HLS] Yerel proxy bağlantısına geçiliyor...');
                                hls.destroy();
                                hls = null;
                                playWithNative('/stream?url=' + encodeURIComponent(streamUrl));
                            }
                            break;
                        case Hls.ErrorTypes.MEDIA_ERROR:
                            console.warn('[HLS] Medya hatası, toparlanıyor...');
                            hls.recoverMediaError();
                            break;
                        default:
                            console.error('[HLS] Kritik hata, yerel proxy deneniyor...', data);
                            hls.destroy();
                            hls = null;
                            playWithNative('/stream?url=' + encodeURIComponent(streamUrl));
                            break;
                    }
                }
            });

        } else {
            // Direct MP4 / MKV / TS stream via Native TV Player
            playWithNative(streamUrl);
        }

        resetNextBanner();
    }

    // =========================================================================
    // 2. VIDEO EVENT LISTENERS
    // =========================================================================

    video.addEventListener('waiting', function () {
        bufferingSpinner.classList.add('active');
    });

    video.addEventListener('seeking', function () {
        bufferingSpinner.classList.add('active');
    });

    video.addEventListener('seeked', function () {
        bufferingSpinner.classList.remove('active');
        safePlay();
    });

    video.addEventListener('error', function () {
        console.error('[Video Error]', video.error);
        bufferingSpinner.classList.remove('active');

        // TV Doğrudan video kaynağını açamazsa (509, CORS, User-Agent veya Codec hatası),
        // kesintisiz olarak telefon üzerindeki dahili HTTP proxy tüneline geçer!
        if (!hasAttemptedProxy && currentStreamUrl && currentStreamUrl.indexOf('/stream?url=') === -1) {
            hasAttemptedProxy = true;
            console.warn('[Player] Doğrudan akış başarısız oldu, yerel proxy bağlantısına aktarılıyor...');
            const proxyUrl = '/stream?url=' + encodeURIComponent(currentStreamUrl);
            playWithNative(proxyUrl);
        }
    });

    video.addEventListener('playing', function () {
        bufferingSpinner.classList.remove('active');
        showCenterRipple('▶');
    });

    video.addEventListener('pause', function () {
        bufferingSpinner.classList.remove('active');
        showCenterRipple('⏸');
        showOsd(false); // keep OSD visible when paused
    });

    video.addEventListener('timeupdate', function () {
        if (isSeeking) return;

        const current = video.currentTime;
        const total = video.duration || 0;

        txtCurrentTime.textContent = formatTime(current);
        txtDuration.textContent = formatTime(total);

        if (total > 0) {
            const percent = (current / total) * 100;
            progressPlayed.style.width = percent + '%';
            progressThumb.style.left = percent + '%';

            // Buffered calculation
            if (video.buffered.length > 0) {
                for (let i = video.buffered.length - 1; i >= 0; i--) {
                    if (video.buffered.start(i) <= current && current <= video.buffered.end(i)) {
                        const bufferedPercent = (video.buffered.end(i) / total) * 100;
                        progressBuffered.style.width = bufferedPercent + '%';
                        break;
                    }
                }
            }

            // Next Episode Check (30 seconds before end)
            if (!isLiveStream && nextEpisodeData && (total - current <= 30) && !isNextPopupVisible) {
                showNextEpisodeBanner();
            }
        }
    });

    video.addEventListener('ended', function () {
        if (nextEpisodeData) {
            playNextEpisode();
        } else {
            returnToStandby();
        }
    });

    // =========================================================================
    // 3. OSD & UI CONTROLS
    // =========================================================================

    function showOsd(autoHide) {
        if (autoHide === undefined) autoHide = true;
        osdContainer.classList.remove('hidden');
        isOsdVisible = true;

        if (osdHideTimer) {
            clearTimeout(osdHideTimer);
            osdHideTimer = null;
        }

        if (autoHide && !video.paused) {
            osdHideTimer = setTimeout(function () {
                hideOsd();
            }, 3500);
        }
    }

    function hideOsd() {
        if (video.paused || isModalOpen || isSeeking) return;
        osdContainer.classList.add('hidden');
        isOsdVisible = false;
    }

    function toggleOsd() {
        if (isOsdVisible) {
            hideOsd();
        } else {
            showOsd();
        }
    }

    function showCenterRipple(symbol) {
        centerIcon.textContent = symbol;
        centerIcon.classList.add('show');
        setTimeout(function () {
            centerIcon.classList.remove('show');
        }, 500);
    }

    function formatTime(seconds) {
        if (!seconds || isNaN(seconds) || seconds < 0) return '00:00';
        seconds = Math.floor(seconds);
        const hrs = Math.floor(seconds / 3600);
        const mins = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;

        const mStr = (mins < 10 ? '0' : '') + mins;
        const sStr = (secs < 10 ? '0' : '') + secs;

        if (hrs > 0) {
            const hStr = (hrs < 10 ? '0' : '') + hrs;
            return hStr + ':' + mStr + ':' + sStr;
        }
        return mStr + ':' + sStr;
    }

    // =========================================================================
    // 4. REMOTE SEEKING (LEFT / RIGHT)
    // =========================================================================

    function performSeek(deltaSeconds) {
        if (isLiveStream) return;
        showOsd(false);

        if (!isSeeking) {
            isSeeking = true;
            seekTargetTime = video.currentTime;
        }

        seekTargetTime = Math.max(0, Math.min(video.duration || 0, seekTargetTime + deltaSeconds));

        // Visual preview
        const total = video.duration || 1;
        const percent = (seekTargetTime / total) * 100;
        progressPlayed.style.width = percent + '%';
        progressThumb.style.left = percent + '%';
        txtCurrentTime.textContent = formatTime(seekTargetTime);

        seekPreview.textContent = formatTime(seekTargetTime);
        seekPreview.style.left = percent + '%';
        seekPreview.classList.add('active');

        // Debounce actual seek to prevent video stutter
        if (seekDebounceTimer) clearTimeout(seekDebounceTimer);
        seekDebounceTimer = setTimeout(function () {
            bufferingSpinner.classList.add('active');
            video.currentTime = seekTargetTime;
            isSeeking = false;
            seekPreview.classList.remove('active');
            showOsd(true);
        }, 350);
    }

    // =========================================================================
    // 5. NEXT EPISODE LOGIC
    // =========================================================================

    function showNextEpisodeBanner() {
        if (!nextEpisodeData || isNextPopupVisible) return;
        isNextPopupVisible = true;
        nextEpisodeName.textContent = nextEpisodeData.title || 'Sıradaki Bölüm';
        nextEpisodeBanner.classList.add('active');
        nextRemainingSeconds = 10;
        nextCountdownText.textContent = nextRemainingSeconds + ' sn';

        btnNextEpisodeNow.onclick = function () {
            playNextEpisode();
        };

        nextCountdownTimer = setInterval(function () {
            nextRemainingSeconds--;
            if (nextRemainingSeconds > 0) {
                nextCountdownText.textContent = nextRemainingSeconds + ' sn';
            } else {
                clearInterval(nextCountdownTimer);
                playNextEpisode();
            }
        }, 1000);
    }

    function resetNextBanner() {
        if (nextCountdownTimer) clearInterval(nextCountdownTimer);
        isNextPopupVisible = false;
        nextEpisodeBanner.classList.remove('active');
    }

    function playNextEpisode() {
        resetNextBanner();
        if (!nextEpisodeData) return;
        const next = nextEpisodeData;
        initPlayer(next.streamUrl, next.title, next.subtitle, false, 0, next.nextEpisode || null);
    }

    // =========================================================================
    // 6. AUDIO & SUBTITLE MODAL (REMOTE CONTROLLED)
    // =========================================================================

    function openTracksModal(defaultColumn) {
        currentModalColumn = defaultColumn || 'audio';
        focusedItemIndex = 0;
        renderTracksModal();
        tracksModal.classList.add('active');
        isModalOpen = true;
        updateModalFocus();
    }

    function closeTracksModal() {
        tracksModal.classList.remove('active');
        isModalOpen = false;
        showOsd(true);
    }

    function renderTracksModal() {
        const audioTracks = getAudioTracks();
        const subTracks = getSubtitleTracks();

        // Audio Tracks
        audioTrackList.innerHTML = '';
        if (audioTracks.length > 0) {
            audioTracks.forEach(function (track) {
                const item = document.createElement('div');
                item.className = 'track-item' + (track.selected ? ' selected' : '');
                item.dataset.index = track.index;
                item.dataset.type = 'audio';
                item.innerHTML = '<span>' + track.name + (track.lang ? ' (' + track.lang + ')' : '') + '</span><span class="track-check">✓</span>';
                item.onclick = function () { selectTrack('audio', track.index); };
                audioTrackList.appendChild(item);
            });
        } else {
            const item = document.createElement('div');
            item.className = 'track-item selected';
            item.innerHTML = '<span>Varsayılan Ses Akışı</span><span class="track-check">✓</span>';
            audioTrackList.appendChild(item);
        }

        // Subtitle Tracks
        subtitleTrackList.innerHTML = '';
        const isSubOff = !subTracks.some(function (t) { return t.selected; });
        const offItem = document.createElement('div');
        offItem.className = 'track-item' + (isSubOff ? ' selected' : '');
        offItem.dataset.index = -1;
        offItem.dataset.type = 'subtitle';
        offItem.innerHTML = '<span>Kapalı</span><span class="track-check">✓</span>';
        offItem.onclick = function () { selectTrack('subtitle', -1); };
        subtitleTrackList.appendChild(offItem);

        subTracks.forEach(function (track) {
            const item = document.createElement('div');
            item.className = 'track-item' + (track.selected ? ' selected' : '');
            item.dataset.index = track.index;
            item.dataset.type = 'subtitle';
            item.innerHTML = '<span>' + track.name + (track.lang ? ' (' + track.lang + ')' : '') + '</span><span class="track-check">✓</span>';
            item.onclick = function () { selectTrack('subtitle', track.index); };
            subtitleTrackList.appendChild(item);
        });
    }

    function getAudioTracks() {
        const list = [];
        if (hls && hls.audioTracks && hls.audioTracks.length > 0) {
            hls.audioTracks.forEach(function (t, i) {
                list.push({
                    index: i,
                    name: t.name || ('Ses ' + (i + 1)),
                    lang: t.lang || '',
                    selected: (i === hls.audioTrack)
                });
            });
        } else if (video.audioTracks && video.audioTracks.length > 0) {
            for (let i = 0; i < video.audioTracks.length; i++) {
                const t = video.audioTracks[i];
                list.push({
                    index: i,
                    name: t.label || ('Ses ' + (i + 1)),
                    lang: t.language || '',
                    selected: t.enabled
                });
            }
        }
        return list;
    }

    function getSubtitleTracks() {
        const list = [];
        if (hls && hls.subtitleTracks && hls.subtitleTracks.length > 0) {
            hls.subtitleTracks.forEach(function (t, i) {
                list.push({
                    index: i,
                    name: t.name || ('Altyazı ' + (i + 1)),
                    lang: t.lang || '',
                    selected: (i === hls.subtitleTrack)
                });
            });
        } else if (video.textTracks && video.textTracks.length > 0) {
            for (let i = 0; i < video.textTracks.length; i++) {
                const t = video.textTracks[i];
                list.push({
                    index: i,
                    name: t.label || ('Altyazı ' + (i + 1)),
                    lang: t.language || '',
                    selected: (t.mode === 'showing')
                });
            }
        }
        return list;
    }

    function updateModalFocus() {
        const activeList = currentModalColumn === 'audio' ? audioTrackList : subtitleTrackList;
        const items = activeList.querySelectorAll('.track-item');
        if (items.length === 0) return;

        if (focusedItemIndex < 0) focusedItemIndex = 0;
        if (focusedItemIndex >= items.length) focusedItemIndex = items.length - 1;

        // Clear all focused
        document.querySelectorAll('.track-item.focused').forEach(function (el) {
            el.classList.remove('focused');
        });

        items[focusedItemIndex].classList.add('focused');
        items[focusedItemIndex].scrollIntoView({ block: 'nearest' });
    }

    function selectTrack(column, idx) {
        if (column === 'audio') {
            if (hls && hls.audioTracks && hls.audioTracks.length > 0) {
                hls.audioTrack = idx;
            } else if (video.audioTracks && video.audioTracks.length > 0) {
                for (let i = 0; i < video.audioTracks.length; i++) {
                    video.audioTracks[i].enabled = (i === idx);
                }
            }
        } else if (column === 'subtitle') {
            if (hls && hls.subtitleTracks && hls.subtitleTracks.length > 0) {
                hls.subtitleTrack = idx;
            } else if (video.textTracks && video.textTracks.length > 0) {
                for (let i = 0; i < video.textTracks.length; i++) {
                    video.textTracks[i].mode = (i === idx) ? 'showing' : 'disabled';
                }
            }
        }
        renderTracksModal();
        setTimeout(closeTracksModal, 250);
    }

    function selectCurrentFocusedTrack() {
        const activeList = currentModalColumn === 'audio' ? audioTrackList : subtitleTrackList;
        const items = activeList.querySelectorAll('.track-item');
        if (items.length > focusedItemIndex) {
            const item = items[focusedItemIndex];
            const idx = parseInt(item.dataset.index, 10);
            selectTrack(currentModalColumn, idx);
        }
    }

    // =========================================================================
    // 6. SIDE DRAWER (LIVE CHANNELS & SERIES EPISODES) & FAST ZAPPING
    // =========================================================================

    // Virtual Windowing Parameters for TV Side Drawer (Supports 5000+ Channels with 0 lag)
    const VIRTUAL_WINDOW_SIZE = 24;
    const VIRTUAL_ITEM_HEIGHT = 68; // px (height + gap)
    let virtualStartIdx = 0;
    let virtualEndIdx = 0;

    function openSideDrawer(type) {
        if (isModalOpen) closeTracksModal();
        drawerType = type;
        isDrawerOpen = true;

        if (type === 'channels') {
            drawerIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="15" rx="2" ry="2"></rect><polyline points="17 2 12 7 7 2"></polyline></svg>';
            drawerTitle.textContent = 'CANLI TV KANALLARI';
            drawerSubtitle.textContent = (channelsList.length || 0) + ' Kanal • [OK] Seç / Zapping';
            drawerCategoryLabel.textContent = 'Tüm Kanallar Listesi';
            drawerCountBadge.textContent = (channelsList.length || 0) + ' Kanal';
            focusedDrawerIndex = currentChannelIdx >= 0 ? currentChannelIdx : 0;
        } else if (type === 'episodes') {
            drawerIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect><line x1="7" y1="2" x2="7" y2="22"></line><line x1="17" y1="2" x2="17" y2="22"></line><line x1="2" y1="12" x2="22" y2="12"></line><line x1="2" y1="7" x2="7" y2="7"></line><line x1="2" y1="17" x2="7" y2="17"></line><line x1="17" y1="17" x2="22" y2="17"></line><line x1="17" y1="7" x2="22" y2="7"></line></svg>';
            drawerTitle.textContent = 'BÖLÜMLER';
            drawerSubtitle.textContent = (episodesList.length || 0) + ' Bölüm • [OK] Başlat';
            drawerCategoryLabel.textContent = currentTitle || 'Dizi Bölümleri';
            drawerCountBadge.textContent = (episodesList.length || 0) + ' Bölüm';
            focusedDrawerIndex = currentEpisodeIdx >= 0 ? currentEpisodeIdx : 0;
        }

        sideDrawer.classList.remove('hidden');
        renderVirtualDrawerSlice(true);
    }

    function renderVirtualDrawerSlice(forceScroll) {
        const list = drawerType === 'channels' ? channelsList : episodesList;
        if (!list || list.length === 0) {
            drawerItemsList.innerHTML = '<div style="padding: 24px; text-align: center; color: #94a3b8; font-size: 15px;">Liste bulunamadı</div>';
            return;
        }

        const total = list.length;
        if (total <= VIRTUAL_WINDOW_SIZE) {
            virtualStartIdx = 0;
            virtualEndIdx = total;
        } else {
            virtualStartIdx = Math.max(0, Math.min(focusedDrawerIndex - Math.floor(VIRTUAL_WINDOW_SIZE / 2), total - VIRTUAL_WINDOW_SIZE));
            virtualEndIdx = Math.min(total, virtualStartIdx + VIRTUAL_WINDOW_SIZE);
        }

        drawerItemsList.innerHTML = '';

        // Top Spacer
        const topSpacerHeight = virtualStartIdx * VIRTUAL_ITEM_HEIGHT;
        if (topSpacerHeight > 0) {
            const topSpacer = document.createElement('div');
            topSpacer.className = 'virtual-spacer';
            topSpacer.style.height = topSpacerHeight + 'px';
            drawerItemsList.appendChild(topSpacer);
        }

        // Render visible slice
        for (let idx = virtualStartIdx; idx < virtualEndIdx; idx++) {
            const el = document.createElement('div');
            const isCurrentPlaying = (drawerType === 'channels' && idx === currentChannelIdx) || (drawerType === 'episodes' && idx === currentEpisodeIdx);
            el.className = 'drawer-item' + (isCurrentPlaying ? ' active' : '') + (idx === focusedDrawerIndex ? ' focused' : '');
            el.dataset.index = idx;
            el.style.minHeight = (VIRTUAL_ITEM_HEIGHT - 8) + 'px';

            if (drawerType === 'channels') {
                const ch = list[idx];
                el.innerHTML = `
                    <div class="drawer-item-left">
                        <div class="drawer-num-badge">${ch.num || (idx + 1)}</div>
                        <div class="drawer-item-text">
                            <div class="drawer-item-title">${ch.name}</div>
                            <div class="drawer-item-sub">Canlı Yayın</div>
                        </div>
                    </div>
                    ${isCurrentPlaying ? '<span class="drawer-item-badge now">YAYINDA</span>' : ''}
                `;
                el.onclick = (function (i) {
                    return function () { zapToChannel(i); };
                })(idx);
            } else {
                const ep = list[idx];
                el.innerHTML = `
                    <div class="drawer-item-left">
                        <div class="drawer-num-badge">B${ep.episodeNum || (idx + 1)}</div>
                        <div class="drawer-item-text">
                            <div class="drawer-item-title">${ep.title}</div>
                            <div class="drawer-item-sub">${ep.subtitle || ('Sezon ' + (ep.season || 1))}</div>
                        </div>
                    </div>
                    ${isCurrentPlaying ? '<span class="drawer-item-badge live">OYNATILIYOR</span>' : ''}
                `;
                el.onclick = (function (i) {
                    return function () { playEpisodeByIndex(i); };
                })(idx);
            }

            drawerItemsList.appendChild(el);
        }

        // Bottom Spacer
        const bottomSpacerHeight = (total - virtualEndIdx) * VIRTUAL_ITEM_HEIGHT;
        if (bottomSpacerHeight > 0) {
            const bottomSpacer = document.createElement('div');
            bottomSpacer.className = 'virtual-spacer';
            bottomSpacer.style.height = bottomSpacerHeight + 'px';
            drawerItemsList.appendChild(bottomSpacer);
        }

        const focusedEl = drawerItemsList.querySelector('.drawer-item.focused');
        if (focusedEl) {
            focusedEl.scrollIntoView({ block: 'nearest', behavior: forceScroll ? 'auto' : 'smooth' });
        }
    }

    function closeSideDrawer() {
        if (!isDrawerOpen) return;
        isDrawerOpen = false;
        drawerType = '';
        sideDrawer.classList.add('hidden');
        showOsd(true);
    }

    function updateDrawerFocus() {
        const list = drawerType === 'channels' ? channelsList : episodesList;
        if (!list || list.length === 0) return;
        const total = list.length;

        if (focusedDrawerIndex < 0) focusedDrawerIndex = 0;
        if (focusedDrawerIndex >= total) focusedDrawerIndex = total - 1;

        if (focusedDrawerIndex < virtualStartIdx + 3 || focusedDrawerIndex > virtualEndIdx - 4) {
            renderVirtualDrawerSlice(false);
        } else {
            const items = drawerItemsList.querySelectorAll('.drawer-item');
            items.forEach(function (el) {
                if (parseInt(el.dataset.index, 10) === focusedDrawerIndex) {
                    el.classList.add('focused');
                    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                } else {
                    el.classList.remove('focused');
                }
            });
        }
    }

    function selectCurrentDrawerItem() {
        if (!isDrawerOpen) return;
        if (drawerType === 'channels') {
            zapToChannel(focusedDrawerIndex);
        } else if (drawerType === 'episodes') {
            playEpisodeByIndex(focusedDrawerIndex);
        }
    }

    function zapToChannel(targetIndex) {
        if (!channelsList || channelsList.length === 0) return;
        if (targetIndex < 0) targetIndex = channelsList.length - 1;
        if (targetIndex >= channelsList.length) targetIndex = 0;

        currentChannelIdx = targetIndex;
        const ch = channelsList[targetIndex];

        showZappingHud(ch.num || (targetIndex + 1), ch.name);

        initPlayer(ch.streamUrl, ch.name, 'CANLI TV', true, 0, null);

        if (isDrawerOpen && drawerType === 'channels') {
            focusedDrawerIndex = currentChannelIdx;
            renderVirtualDrawerSlice(false);
        }

        notifyPhoneCommand('channel_changed', { index: targetIndex, name: ch.name });
    }

    function showZappingHud(num, name) {
        if (!zappingHud) return;
        zapNum.textContent = num;
        zapName.textContent = name;
        zappingHud.classList.remove('hidden');

        if (zappingTimer) clearTimeout(zappingTimer);
        zappingTimer = setTimeout(function () {
            zappingHud.classList.add('hidden');
        }, 3500);
    }

    function playEpisodeByIndex(targetIndex) {
        if (!episodesList || targetIndex < 0 || targetIndex >= episodesList.length) return;
        currentEpisodeIdx = targetIndex;
        const ep = episodesList[targetIndex];

        let nextEp = null;
        if (targetIndex < episodesList.length - 1) {
            const n = episodesList[targetIndex + 1];
            nextEp = {
                title: n.title,
                subtitle: n.subtitle,
                streamUrl: n.streamUrl
            };
        }

        closeSideDrawer();
        initPlayer(ep.streamUrl, ep.title, ep.subtitle, false, 0, nextEp);
        notifyPhoneCommand('episode_changed', { index: targetIndex, title: ep.title });
    }

    function handleNumericChannelInput(digit) {
        if (!channelsList || channelsList.length === 0) return;
        numericBuffer += digit.toString();
        if (numericDigits) numericDigits.textContent = numericBuffer;
        if (numericHud) numericHud.classList.remove('hidden');

        if (numericTimer) clearTimeout(numericTimer);
        numericTimer = setTimeout(function () {
            const channelNumber = parseInt(numericBuffer, 10);
            numericBuffer = '';
            if (numericHud) numericHud.classList.add('hidden');

            let targetIdx = channelsList.findIndex(function (c) {
                return c.num === channelNumber;
            });
            if (targetIdx === -1 && channelNumber >= 1 && channelNumber <= channelsList.length) {
                targetIdx = channelNumber - 1;
            }

            if (targetIdx !== -1) {
                zapToChannel(targetIdx);
            } else {
                showZappingHud(channelNumber, 'Kanal Bulunamadı');
            }
        }, 1500);
    }

    // =========================================================================
    // 7. TV REMOTE KEY CODES & SPATIAL NAVIGATION
    // =========================================================================

    window.addEventListener('keydown', function (e) {
        const code = e.keyCode || e.which;

        // Side Drawer Navigation (Channels / Episodes)
        if (isDrawerOpen) {
            const list = drawerType === 'channels' ? channelsList : episodesList;
            const totalItems = list ? list.length : 0;
            switch (code) {
                case 38: // UP
                    e.preventDefault();
                    focusedDrawerIndex--;
                    if (focusedDrawerIndex < 0 && totalItems > 0) {
                        focusedDrawerIndex = totalItems - 1; // Dairesel wrap-around
                    }
                    updateDrawerFocus();
                    return;
                case 40: // DOWN
                    e.preventDefault();
                    focusedDrawerIndex++;
                    if (focusedDrawerIndex >= totalItems && totalItems > 0) {
                        focusedDrawerIndex = 0; // Dairesel wrap-around
                    }
                    updateDrawerFocus();
                    return;
                case 13: // OK / ENTER
                    e.preventDefault();
                    selectCurrentDrawerItem();
                    return;
                case 27: // ESC
                case 8:  // BACKSPACE
                case 10009: // Tizen Return
                case 461:   // webOS Back
                case 37: // LEFT
                case 39: // RIGHT
                    e.preventDefault();
                    closeSideDrawer();
                    return;
            }
        }

        // Direct Remote Numeric Keypad (0 - 9)
        if (!isModalOpen && (!isDrawerOpen || drawerType === 'channels')) {
            let digit = -1;
            if (code >= 48 && code <= 57) {
                digit = code - 48;
            } else if (code >= 96 && code <= 105) {
                digit = code - 96;
            } else if (e.key && e.key.length === 1 && e.key >= '0' && e.key <= '9') {
                digit = parseInt(e.key, 10);
            }

            if (digit >= 0) {
                e.preventDefault();
                handleNumericChannelInput(digit);
                return;
            }
        }

        // Modal Open Navigation
        if (isModalOpen) {
            switch (code) {
                case 38: // UP
                    e.preventDefault();
                    focusedItemIndex--;
                    updateModalFocus();
                    return;
                case 40: // DOWN
                    e.preventDefault();
                    focusedItemIndex++;
                    updateModalFocus();
                    return;
                case 37: // LEFT
                    e.preventDefault();
                    currentModalColumn = 'audio';
                    focusedItemIndex = 0;
                    updateModalFocus();
                    return;
                case 39: // RIGHT
                    e.preventDefault();
                    currentModalColumn = 'subtitle';
                    focusedItemIndex = 0;
                    updateModalFocus();
                    return;
                case 13: // OK / ENTER
                    e.preventDefault();
                    selectCurrentFocusedTrack();
                    return;
                case 27: // ESC
                case 8:  // BACKSPACE
                case 10009: // Tizen Return
                case 461:   // webOS Back
                    e.preventDefault();
                    closeTracksModal();
                    return;
            }
        }

        // Next Episode Popup Active
        if (isNextPopupVisible && code === 13) {
            e.preventDefault();
            playNextEpisode();
            return;
        }

        // General Player Remote Keys
        switch (code) {
            case 13: // OK / ENTER
                e.preventDefault();
                if (isLiveStream) {
                    if (isOsdVisible) {
                        openSideDrawer('channels');
                    } else {
                        showOsd();
                    }
                } else {
                    if (video.paused) {
                        safePlay();
                    } else {
                        safePause();
                    }
                    showOsd();
                }
                break;

            case 37: // LEFT ARROW
                e.preventDefault();
                if (isLiveStream) {
                    openSideDrawer('channels');
                } else {
                    performSeek(-10);
                }
                break;

            case 39: // RIGHT ARROW
                e.preventDefault();
                if (isLiveStream) {
                    openSideDrawer('channels');
                } else {
                    performSeek(10);
                }
                break;

            case 38: // UP ARROW
                e.preventDefault();
                if (isLiveStream) {
                    openSideDrawer('channels');
                } else if (episodesList && episodesList.length > 0) {
                    openSideDrawer('episodes');
                } else {
                    openTracksModal('audio');
                }
                break;

            case 40: // DOWN ARROW
                e.preventDefault();
                if (isLiveStream) {
                    openSideDrawer('channels');
                } else {
                    openTracksModal('subtitle');
                }
                break;

            case 427: // CH_UP (Channel Up on Smart TV Remote)
            case 33:  // PageUp
                e.preventDefault();
                if (isLiveStream) {
                    zapToChannel(currentChannelIdx + 1);
                }
                break;

            case 428: // CH_DOWN (Channel Down on Smart TV Remote)
            case 34:  // PageDown
                e.preventDefault();
                if (isLiveStream) {
                    zapToChannel(currentChannelIdx - 1);
                }
                break;

            case 415: // PLAY
                e.preventDefault();
                safePlay();
                showOsd();
                break;

            case 19: // PAUSE
                e.preventDefault();
                safePause();
                showOsd(false);
                break;

            case 412: // STOP
                e.preventDefault();
                returnToStandby();
                break;

            case 405: // YELLOW KEY (Bölümler / Dublaj)
                e.preventDefault();
                if (episodesList && episodesList.length > 0) {
                    openSideDrawer('episodes');
                } else {
                    openTracksModal('audio');
                }
                break;

            case 406: // BLUE KEY (Altyazı / Subtitle)
                e.preventDefault();
                openTracksModal('subtitle');
                break;

            case 27: // ESC
            case 8:  // BACK
            case 10009: // Tizen Return
            case 461:   // webOS Back
                e.preventDefault();
                if (isDrawerOpen) {
                    closeSideDrawer();
                } else if (isModalOpen) {
                    closeTracksModal();
                } else if (isOsdVisible) {
                    hideOsd();
                } else {
                    returnToStandby();
                }
                break;

            default:
                showOsd();
                break;
        }
    });

    function returnToStandby() {
        hideUnmutePrompt();
        closeSideDrawer();
        if (hls) {
            hls.destroy();
            hls = null;
        }
        safePause();
        try {
            video.removeAttribute('src');
            video.load();
        } catch (_) {}
        currentStreamUrl = '';
        standbyScreen.classList.remove('hidden');
        osdContainer.classList.add('hidden');
        resetNextBanner();
    }

    // =========================================================================
    // 8. BI-DIRECTIONAL COMMUNICATION WITH PHONE (LOCAL HTTP API)
    // =========================================================================

    // Poll phone server for commands (/api/tv/poll)
    function startPollingCommands() {
        function poll() {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', '/api/tv/poll?t=' + Date.now(), true);
            xhr.timeout = 25000;
            xhr.onreadystatechange = function () {
                if (xhr.readyState === 4) {
                    if (xhr.status === 200 && xhr.responseText) {
                        try {
                            const cmd = JSON.parse(xhr.responseText);
                            handlePhoneCommand(cmd);
                        } catch (e) {
                            console.error('[POLL] Parse error', e);
                        }
                    }
                    setTimeout(poll, 600);
                }
            };
            xhr.ontimeout = function () {
                setTimeout(poll, 100);
            };
            xhr.onerror = function () {
                setTimeout(poll, 2000);
            };
            xhr.send();
        }
        poll();
    }

    function handlePhoneCommand(cmd) {
        if (!cmd || !cmd.action) return;
        console.log('[CMD from Phone]', cmd);

        switch (cmd.action) {
            case 'play':
                initPlayer(
                    cmd.streamUrl,
                    cmd.title,
                    cmd.subtitle,
                    cmd.isLive,
                    cmd.resumePosition || 0,
                    cmd.nextEpisode || null,
                    cmd.channels,
                    cmd.channelIndex,
                    cmd.episodes,
                    cmd.episodeIndex
                );
                break;

            case 'pause':
                safePause();
                break;

            case 'resume':
                safePlay();
                break;

            case 'seek':
                if (cmd.time !== undefined && !isLiveStream) {
                    video.currentTime = cmd.time;
                    showOsd();
                }
                break;

            case 'set_audio':
                if (cmd.trackId !== undefined) {
                    selectTrack('audio', cmd.trackId);
                }
                break;

            case 'set_subtitle':
                if (cmd.trackId !== undefined) {
                    selectTrack('subtitle', cmd.trackId);
                }
                break;

            case 'volume':
                if (cmd.value !== undefined) {
                    video.volume = Math.max(0, Math.min(1, cmd.value));
                }
                break;

            case 'stop':
                returnToStandby();
                break;
        }
    }

    // Report playback status to phone every 1.2 seconds (/api/tv/status)
    function startStatusReporting() {
        setInterval(function () {
            if (!currentStreamUrl) return;

            const audioList = getAudioTracks().map(function (t) {
                return { id: t.index, name: t.name, lang: t.lang, selected: t.selected };
            });
            const subList = getSubtitleTracks().map(function (t) {
                return { id: t.index, name: t.name, lang: t.lang, selected: t.selected };
            });

            const payload = {
                title: currentTitle,
                subtitle: currentSubtitle,
                isLive: isLiveStream,
                state: video.paused ? 'paused' : (bufferingSpinner.classList.contains('active') ? 'buffering' : 'playing'),
                currentTime: Math.floor(video.currentTime || 0),
                duration: Math.floor(video.duration || 0),
                audioTracks: audioList,
                subtitleTracks: subList
            };

            try {
                const xhr = new XMLHttpRequest();
                xhr.open('POST', '/api/tv/status', true);
                xhr.setRequestHeader('Content-Type', 'application/json');
                xhr.send(JSON.stringify(payload));
            } catch (e) {}
        }, 1200);
    }

    function notifyPhoneCommand(commandName, extraData) {
        try {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', '/api/tv/event', true);
            xhr.setRequestHeader('Content-Type', 'application/json');
            const data = Object.assign({ event: commandName }, extraData || {});
            xhr.send(JSON.stringify(data));
        } catch (e) {}
    }

    // =========================================================================
    // 9. SILENT STALL WATCHDOG (Donma Önleyici Bekçi Zamanlayıcı)
    // =========================================================================

    let watchdogTimer = null;
    let lastObservedTime = -1;
    let stallCount = 0;

    function startStallWatchdog() {
        if (watchdogTimer) clearInterval(watchdogTimer);
        watchdogTimer = setInterval(function () {
            if (!video || video.paused || video.ended || video.seeking || isSeeking || video.readyState < 3) {
                stallCount = 0;
                return;
            }

            const now = video.currentTime;
            if (now === lastObservedTime) {
                stallCount++;
                if (stallCount === 3) {
                    console.warn('[Watchdog] Anlık takılma tespit edildi. Yayın 0.05s ileri dürtülüyor...');
                    video.currentTime = now + 0.05;
                } else if (stallCount >= 6) {
                    console.warn('[Watchdog] Derin takılma tespit edildi. HLS motoru yeniden kurtarılıyor...');
                    if (hls) {
                        hls.recoverMediaError();
                        hls.startLoad();
                    }
                    video.play().catch(function () {});
                    stallCount = 0;
                }
            } else {
                stallCount = 0;
                lastObservedTime = now;
            }
        }, 1000);
    }

    // =========================================================================
    // 10. INITIAL URL PARAMS CHECK & STARTUP
    // =========================================================================

    function checkUrlParams() {
        const params = new URLSearchParams(window.location.search);
        const videoParam = params.get('video') || params.get('url');
        const titleParam = params.get('title');
        const subParam = params.get('subtitle');
        const liveParam = params.get('live') === '1' || params.get('isLive') === 'true';
        const resumeParam = parseFloat(params.get('resume') || '0');

        if (videoParam) {
            initPlayer(videoParam, titleParam, subParam, liveParam, resumeParam, null);
        }
    }

    // First TV Remote Interaction Unlocks Web Audio (100% Autoplay Compliant)
    function handleFirstUserGesture() {
        if (!hasUserInteracted || isAutoplayBlocked) {
            unlockAudioAndResume();
        }
    }
    window.addEventListener('keydown', handleFirstUserGesture, true);
    window.addEventListener('click', handleFirstUserGesture, true);

    // Mazlum TV: expose channel starter for the picker bridge (no other logic changed)
    window.FlixTv = { initPlayer: initPlayer };

    // Start Everything
    checkUrlParams();
    startPollingCommands();
    startStatusReporting();
    startStallWatchdog();

})();
