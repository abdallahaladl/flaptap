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
        iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?autoplay=${autoplay}&playsinline=1&rel=0&modestbranding=1&start=${Math.floor(startSec)}`;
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
                if (seq !== mountSeq || !activeClip) return;
                const state = ev?.data;
                if (state === 0) {
                  clearClipWatch(true);
                } else if (state === 2 && performance.now() - activeClip.seekIssuedAt > 500) {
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

    return {
      mount,
      seekAndPlay,
      pause,
      stopClipWatch: () => clearClipWatch(true),
      setRate,
      setClipStateListener,
      isPlayingClip,
      destroy,
      getVideoId: () => currentVideoId,
    };
  }

  global.FlaptapChannelsYt = {
    createController: createPlayerController,
    ensureYtApi,
  };
})(window);
