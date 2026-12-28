/* ==========================================================================
   CHANNELS — AMERICAN ENGLISH TTS & YOUTUBE PLAYER ENGINE (channels/speech.js)
   1. Instant American English Web Speech synthesis with voice ranking & 0.75x/1x
   2. Official YT.Player IFrame API integration with 0ms seek, endSec clip stop,
      playback speed control, and graceful embed-error fallback.
   ========================================================================== */
(function (global) {
  'use strict';

  const PREFERRED_VOICES = [
    'Ava',
    'Samantha',
    'Allison',
    'Alex',
    'Nicky',
    'Aaron',
    'Google US English',
    'Microsoft Aria',
    'Microsoft Jenny',
    'Microsoft Guy',
    'Microsoft Andrew',
  ];

  let activeSpeakToken = 0;
  let activeButtonEl = null;

  function pickAmericanVoice() {
    if (typeof global.speechSynthesis === 'undefined') return null;
    const voices = global.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;

    const usVoices = voices.filter((v) => /^en[-_]us$/i.test(v.lang || ''));
    const pool = usVoices.length ? usVoices : voices.filter((v) => /^en/i.test(v.lang || ''));
    if (!pool.length) return null;

    for (const pref of PREFERRED_VOICES) {
      const hit = pool.find((v) => (v.name || '').includes(pref));
      if (hit) return hit;
    }
    return pool.find((v) => v.localService) || pool[0];
  }

  function clearActiveButton() {
    if (activeButtonEl) {
      activeButtonEl.classList.remove('is-speaking');
      activeButtonEl = null;
    }
  }

  function stopSpeech() {
    activeSpeakToken += 1;
    clearActiveButton();
    try {
      if (typeof global.speechSynthesis !== 'undefined') {
        global.speechSynthesis.cancel();
      }
    } catch {}
  }

  function speak(text, opts = {}) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return false;
    if (typeof global.speechSynthesis === 'undefined') {
      global.FlaptapWorkspace?.showToast?.('Speech playback is not supported in this browser.');
      return false;
    }

    const triggerEl = opts.buttonEl || null;
    const wasSameActive = Boolean(triggerEl && triggerEl === activeButtonEl);
    stopSpeech();
    if (wasSameActive) return false;

    const token = ++activeSpeakToken;
    if (triggerEl) {
      activeButtonEl = triggerEl;
      triggerEl.classList.add('is-speaking');
    }

    try {
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'en-US';
      utter.rate = Number(opts.rate) || 0.96;
      utter.pitch = 1.0;
      const voice = pickAmericanVoice();
      if (voice) utter.voice = voice;

      const finish = () => {
        if (token !== activeSpeakToken) return;
        clearActiveButton();
        if (typeof opts.onEnd === 'function') opts.onEnd();
      };
      utter.onend = finish;
      utter.onerror = finish;

      if (typeof opts.onStart === 'function') opts.onStart();
      global.speechSynthesis.speak(utter);
      return true;
    } catch {
      clearActiveButton();
      return false;
    }
  }

  if (typeof global.speechSynthesis !== 'undefined' && typeof global.speechSynthesis.addEventListener === 'function') {
    global.speechSynthesis.addEventListener('voiceschanged', () => {
      pickAmericanVoice();
    });
  }

  global.FlaptapChannelsSpeech = {
    speak,
    stop: stopSpeech,
  };

  /* ---------- Official YouTube IFrame API Manager ---------- */

  let ytApiPromise = null;

  function ensureYtApi() {
    if (global.YT && typeof global.YT.Player === 'function') {
      return Promise.resolve(global.YT);
    }
    if (ytApiPromise) return ytApiPromise;

    ytApiPromise = new Promise((resolve) => {
      const prevReady = global.onYouTubeIframeAPIReady;
      let resolved = false;
      const done = () => {
        if (resolved) return;
        if (global.YT && typeof global.YT.Player === 'function') {
          resolved = true;
          resolve(global.YT);
        }
      };

      global.onYouTubeIframeAPIReady = () => {
        try {
          if (typeof prevReady === 'function') prevReady();
        } catch {}
        done();
      };

      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        document.head.appendChild(tag);
      }

      const poll = setInterval(() => {
        if (global.YT && typeof global.YT.Player === 'function') {
          clearInterval(poll);
          done();
        }
      }, 120);

      setTimeout(() => {
        clearInterval(poll);
        if (!resolved) {
          resolved = true;
          resolve(global.YT || null);
        }
      }, 7000);
    });

    return ytApiPromise;
  }

  function createPlayerController() {
    let player = null;
    let rafId = null;
    let currentVideoId = '';
    let mountSeq = 0;
    let ready = false;
    let currentRate = 1.0;
    let pendingSeek = null;
    let activeClip = null;
    let clipStateListener = null;
    let loopClip = false;

    function notifyClipState(playing, clipId) {
      if (typeof clipStateListener === 'function') {
        try {
          clipStateListener({ playing: Boolean(playing), clipId: clipId || null });
        } catch {}
      }
    }

    function cancelRafOnly() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function clearClipWatch(notify = false) {
      const hadClip = Boolean(activeClip);
      cancelRafOnly();
      activeClip = null;
      if (notify && hadClip) {
        notifyClipState(false, null);
      }
    }

    function watchClipEnd() {
      cancelRafOnly();
      if (!activeClip || !(activeClip.endSec > activeClip.startSec)) return;

      const tick = () => {
        if (!player || !ready || !activeClip || typeof player.getCurrentTime !== 'function') {
          clearClipWatch(true);
          return;
        }
        try {
          const t = Number(player.getCurrentTime()) || 0;
          const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : 1;
          const elapsed = performance.now() - activeClip.seekIssuedAt;

          if (!activeClip.enteredWindow) {
            if (t >= activeClip.startSec - 0.35 && t < activeClip.endSec - 0.03) {
              activeClip.enteredWindow = true;
            } else if (elapsed > 750 && state === 1) {
              activeClip.enteredWindow = true;
            } else {
              rafId = requestAnimationFrame(tick);
              return;
            }
          }

          if (t < activeClip.startSec - 0.9 || t > activeClip.endSec + 1.5) {
            clearClipWatch(true);
            return;
          }

          const stopMargin = Math.min(0.12, 0.035 * (Number(currentRate) || 1));
          if (t >= activeClip.endSec - stopMargin) {
            if (loopClip) {
              try {
                player.seekTo(activeClip.startSec, true);
                if (typeof player.playVideo === 'function') player.playVideo();
                activeClip.seekIssuedAt = performance.now();
                activeClip.enteredWindow = false;
              } catch {}
              rafId = requestAnimationFrame(tick);
              return;
            }
            try {
              if (typeof player.pauseVideo === 'function') player.pauseVideo();
            } catch {}
            clearClipWatch(true);
            return;
          }
          rafId = requestAnimationFrame(tick);
        } catch {
          clearClipWatch(true);
        }
      };

      rafId = requestAnimationFrame(tick);
    }

    function destroy() {
      mountSeq += 1;
      clearClipWatch(true);
      ready = false;
      pendingSeek = null;
      currentVideoId = '';
      currentRate = 1.0;
      if (player) {
        try {
          player.destroy();
        } catch {}
        player = null;
      }
    }

    async function mount(slotEl, ytId, opts = {}) {
      if (!slotEl || !ytId) return false;
      destroy();
      const seq = mountSeq;
      currentVideoId = ytId;
      currentRate = Number(opts.rate) || 1.0;

      const startSec = Math.max(0, Number(opts.startSec) || 0);
      const endSec = Math.max(0, Number(opts.endSec) || 0);
      const autoplay = opts.autoplay !== false ? 1 : 0;
      const initialClipId = opts.clipId || null;

      const mountTarget = document.createElement('div');
      mountTarget.id = `ch-yt-mount-${seq}`;
      mountTarget.className = 'ch-yt-mount';
      slotEl.replaceChildren(mountTarget);

      const YT = await ensureYtApi();
      if (seq !== mountSeq || !slotEl.isConnected) return false;

      if (!YT || typeof YT.Player !== 'function') {
        const iframe = document.createElement('iframe');
        iframe.className = 'ch-yt-fallback-iframe';
        const loopParam = loopClip ? `&loop=1&playlist=${encodeURIComponent(ytId)}` : '';
        iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?autoplay=${autoplay}&playsinline=1&rel=0&modestbranding=1&start=${Math.floor(startSec)}${loopParam}`;
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        iframe.allowFullscreen = true;
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';
        slotEl.replaceChildren(iframe);
        return true;
      }

      return new Promise((resolve) => {
        try {
          player = new YT.Player(mountTarget, {
            videoId: ytId,
            width: '100%',
            height: '100%',
            playerVars: {
              autoplay,
              controls: 1,
              playsinline: 1,
              rel: 0,
              modestbranding: 1,
              enablejsapi: 1,
              start: Math.floor(startSec),
              origin: global.location.origin,
            },
            events: {
              onReady: () => {
                if (seq !== mountSeq) return;
                ready = true;
                if (currentRate !== 1 && typeof player.setPlaybackRate === 'function') {
                  try {
                    player.setPlaybackRate(currentRate);
                  } catch {}
                }
                if (pendingSeek) {
                  const p = pendingSeek;
                  pendingSeek = null;
                  seekAndPlay(p.startSec, p.endSec, { clipId: p.clipId });
                } else if (endSec > startSec) {
                  seekAndPlay(startSec, endSec, { clipId: initialClipId });
                } else if (startSec > 0) {
                  try {
                    player.seekTo(startSec, true);
                    if (autoplay && typeof player.playVideo === 'function') player.playVideo();
                  } catch {}
                }
                if (typeof opts.onReady === 'function') opts.onReady(player);
                resolve(true);
              },
              onStateChange: (ev) => {
                if (seq !== mountSeq) return;
                const state = ev?.data;
                if (state === 0) {
                  if (!loopClip) {
                    clearClipWatch(true);
                    return;
                  }
                  const restart = activeClip && activeClip.endSec > activeClip.startSec
                    ? activeClip.startSec
                    : 0;
                  try {
                    player.seekTo(restart, true);
                    if (typeof player.playVideo === 'function') player.playVideo();
                  } catch {}
                  if (activeClip) {
                    activeClip.seekIssuedAt = performance.now();
                    activeClip.enteredWindow = false;
                    watchClipEnd();
                  }
                  return;
                }
                if (!activeClip) return;
                if (state === 2 && performance.now() - activeClip.seekIssuedAt > 500) {
                  clearClipWatch(true);
                }
              },
              onError: (ev) => {
                if (seq !== mountSeq) return;
                clearClipWatch(true);
                if (typeof opts.onError === 'function') opts.onError(ev?.data);
                resolve(false);
              },
            },
          });
        } catch {
          if (typeof opts.onError === 'function') opts.onError(0);
          resolve(false);
        }
      });
    }

    function seekAndPlay(startSec, endSec = 0, opts = {}) {
      const start = Math.max(0, Number(startSec) || 0);
      const end = Math.max(0, Number(endSec) || 0);
      const clipId = opts.clipId || null;
      if (!player || !ready || typeof player.seekTo !== 'function') {
        pendingSeek = { startSec: start, endSec: end, clipId };
        return false;
      }
      try {
        cancelRafOnly();
        player.seekTo(start, true);
        if (typeof player.playVideo === 'function') player.playVideo();
        if (end > start) {
          activeClip = {
            id: clipId,
            startSec: start,
            endSec: end,
            seekIssuedAt: performance.now(),
            enteredWindow: false,
          };
          notifyClipState(true, clipId);
          watchClipEnd();
        } else {
          activeClip = null;
          notifyClipState(false, null);
        }
        return true;
      } catch {
        clearClipWatch(true);
        return false;
      }
    }

    function pause() {
      clearClipWatch(true);
      if (!player || !ready || typeof player.pauseVideo !== 'function') return false;
      try {
        player.pauseVideo();
        return true;
      } catch {
        return false;
      }
    }

    function isPlaying() {
      if (!player || !ready || typeof player.getPlayerState !== 'function') return false;
      try {
        return player.getPlayerState() === 1;
      } catch {
        return false;
      }
    }

    function play() {
      if (!player || !ready || typeof player.playVideo !== 'function') return false;
      try {
        player.playVideo();
        return true;
      } catch {
        return false;
      }
    }

    function togglePlay() {
      if (!player || !ready) return null;
      if (isPlaying()) {
        try {
          player.pauseVideo();
        } catch {}
        return false;
      }
      return play() ? true : null;
    }

    function getDuration() {
      if (!player || !ready || typeof player.getDuration !== 'function') return 0;
      try {
        return Number(player.getDuration()) || 0;
      } catch {
        return 0;
      }
    }

    // Relative seek used by the keyboard controls: clamps into the media window
    // and cancels any active clip loop so manual seeking never fights the watcher.
    function seekBy(deltaSec) {
      if (!player || !ready || typeof player.seekTo !== 'function') return null;
      const delta = Number(deltaSec) || 0;
      const duration = getDuration();
      const target = Math.max(0, getCurrentTime() + delta);
      const clamped = duration > 0 ? Math.min(duration - 0.05, target) : target;
      try {
        clearClipWatch(true);
        player.seekTo(clamped, true);
        return clamped;
      } catch {
        return null;
      }
    }

    function toggleMute() {
      if (!player || !ready) return null;
      try {
        const muted = typeof player.isMuted === 'function' ? player.isMuted() : false;
        if (muted) player.unMute();
        else player.mute();
        return !muted;
      } catch {
        return null;
      }
    }

    function setRate(rate) {
      currentRate = Number(rate) || 1;
      if (!player || !ready || typeof player.setPlaybackRate !== 'function') return;
      try {
        player.setPlaybackRate(currentRate);
      } catch {}
    }

    function setClipStateListener(fn) {
      clipStateListener = typeof fn === 'function' ? fn : null;
    }

    function isPlayingClip(clipId) {
      return Boolean(activeClip && clipId && activeClip.id === clipId);
    }

    function setLoop(enabled) {
      loopClip = Boolean(enabled);
    }

    function getLoop() {
      return loopClip;
    }

    function getCurrentTime() {
      if (!player || !ready || typeof player.getCurrentTime !== 'function') return 0;
      try {
        return Number(player.getCurrentTime()) || 0;
      } catch {
        return 0;
      }
    }

    return {
      mount,
      seekAndPlay,
      pause,
      play,
      togglePlay,
      isPlaying,
      stopClipWatch: () => clearClipWatch(true),
      setRate,
      setLoop,
      getLoop,
      getCurrentTime,
      getDuration,
      seekBy,
      toggleMute,
      setClipStateListener,
      isPlayingClip,
      destroy,
      getVideoId: () => currentVideoId,
    };
  }

  function createHtmlMediaController() {
    let mediaEl = null;
    let activeClip = null;
    let loopClip = false;
    let clipStateListener = null;
    let currentRate = 1.0;

    function notify(playing, clipId) {
      if (typeof clipStateListener === 'function') {
        try {
          clipStateListener({ playing: Boolean(playing), clipId: clipId || null });
        } catch {}
      }
    }

    function onTimeUpdate() {
      if (!mediaEl || !activeClip || !(activeClip.endSec > activeClip.startSec)) return;
      if (mediaEl.currentTime >= activeClip.endSec - 0.04) {
        if (loopClip) {
          mediaEl.currentTime = activeClip.startSec;
          void mediaEl.play().catch(() => {});
        } else {
          mediaEl.pause();
          activeClip = null;
          notify(false, null);
        }
      }
    }

    function onEnded() {
      if (!mediaEl) return;
      if (!loopClip) {
        activeClip = null;
        notify(false, null);
        return;
      }
      const restart = activeClip && activeClip.endSec > activeClip.startSec ? activeClip.startSec : 0;
      try {
        mediaEl.currentTime = restart;
        void mediaEl.play().catch(() => {});
      } catch {}
    }

    function destroy() {
      if (mediaEl) {
        mediaEl.removeEventListener('timeupdate', onTimeUpdate);
        mediaEl.removeEventListener('ended', onEnded);
        try {
          mediaEl.pause();
          mediaEl.removeAttribute('src');
          mediaEl.load();
        } catch {}
        mediaEl = null;
      }
      activeClip = null;
      notify(false, null);
    }

    function mount(slotEl, srcUrl, opts = {}) {
      destroy();
      if (!slotEl || !srcUrl) return false;
      const isAudio = Boolean(opts.isAudio) || /\.(mp3|m4a|wav|ogg|opus|aac|flac)(?:$|\?)/i.test(srcUrl);
      const el = document.createElement(isAudio ? 'audio' : 'video');
      el.className = isAudio ? 'ch-html-audio' : 'ch-html-video';
      el.controls = true;
      el.playsInline = true;
      el.preload = 'metadata';
      el.src = srcUrl;
      currentRate = Number(opts.rate) || 1.0;
      el.playbackRate = currentRate;
      el.addEventListener('timeupdate', onTimeUpdate);
      el.addEventListener('ended', onEnded);
      el.addEventListener('error', () => {
        if (typeof opts.onError === 'function') opts.onError();
      });
      slotEl.replaceChildren(el);
      mediaEl = el;
      const start = Math.max(0, Number(opts.startSec) || 0);
      const end = Math.max(0, Number(opts.endSec) || 0);
      if (start > 0 || end > start) {
        seekAndPlay(start, end, { clipId: opts.clipId });
      }
      return true;
    }

    function seekAndPlay(startSec, endSec = 0, opts = {}) {
      if (!mediaEl) return false;
      const start = Math.max(0, Number(startSec) || 0);
      const end = Math.max(0, Number(endSec) || 0);
      mediaEl.currentTime = start;
      void mediaEl.play().catch(() => {});
      if (end > start) {
        activeClip = { id: opts.clipId || null, startSec: start, endSec: end };
        notify(true, activeClip.id);
      } else {
        activeClip = null;
        notify(false, null);
      }
      return true;
    }

    return {
      mount,
      seekAndPlay,
      pause: () => {
        activeClip = null;
        mediaEl?.pause();
        notify(false, null);
      },
      play: () => {
        if (!mediaEl) return false;
        void mediaEl.play().catch(() => {});
        return true;
      },
      togglePlay: () => {
        if (!mediaEl) return null;
        if (mediaEl.paused) {
          void mediaEl.play().catch(() => {});
          return true;
        }
        activeClip = null;
        mediaEl.pause();
        notify(false, null);
        return false;
      },
      isPlaying: () => Boolean(mediaEl && !mediaEl.paused && !mediaEl.ended),
      setRate: (rate) => {
        currentRate = Number(rate) || 1;
        if (mediaEl) mediaEl.playbackRate = currentRate;
      },
      setLoop: (enabled) => {
        loopClip = Boolean(enabled);
      },
      getLoop: () => loopClip,
      getCurrentTime: () => (mediaEl ? Number(mediaEl.currentTime) || 0 : 0),
      getDuration: () => (mediaEl ? Number(mediaEl.duration) || 0 : 0),
      seekBy: (deltaSec) => {
        if (!mediaEl) return null;
        const delta = Number(deltaSec) || 0;
        const duration = Number(mediaEl.duration) || 0;
        const target = Math.max(0, (Number(mediaEl.currentTime) || 0) + delta);
        const clamped = duration > 0 ? Math.min(duration - 0.05, target) : target;
        try {
          activeClip = null;
          notify(false, null);
          mediaEl.currentTime = clamped;
          return clamped;
        } catch {
          return null;
        }
      },
      toggleMute: () => {
        if (!mediaEl) return null;
        mediaEl.muted = !mediaEl.muted;
        return mediaEl.muted;
      },
      setClipStateListener: (fn) => {
        clipStateListener = typeof fn === 'function' ? fn : null;
      },
      isPlayingClip: (clipId) => Boolean(activeClip && clipId && activeClip.id === clipId),
      destroy,
    };
  }

  global.FlaptapChannelsYt = {
    createController: createPlayerController,
    createHtmlMediaController,
    ensureYtApi,
  };
})(window);
