/* ==========================================================================
   CONTENT PLUS — WATCH TRACKER
   Remembers which parts of a video really played. Skipping ahead adds nothing,
   replaying a line counts once. Runs for every video opened in the studio.
   ========================================================================== */
(function (global) {
  'use strict';

  const SAMPLE_MS = 1000;
  const FLUSH_MS = 15000;
  /** At 2x speed one sample covers 2 s of video; anything longer was a jump. */
  const MAX_STEP_SEC = 3.5;
  const JOIN_GAP_SEC = 0.5;

  /** Turns playhead readings into ranges that were really played. */
  function createRanges() {
    let ranges = [];
    let last = null;

    function add(from, to) {
      const next = [];
      let [start, end] = [from, to];
      ranges.forEach(([a, b]) => {
        if (b < start - JOIN_GAP_SEC || a > end + JOIN_GAP_SEC) next.push([a, b]);
        else [start, end] = [Math.min(a, start), Math.max(b, end)];
      });
      next.push([start, end]);
      ranges = next.sort((x, y) => x[0] - y[0]);
    }

    return {
      sample(now) {
        if (last !== null && now > last && now - last <= MAX_STEP_SEC) add(last, now);
        last = now;
      },
      /** The next reading starts a new stretch. */
      lift() {
        last = null;
      },
      take() {
        const taken = ranges.map(([a, b]) => [Number(a.toFixed(2)), Number(b.toFixed(2))]);
        ranges = [];
        return taken;
      },
    };
  }

  function start() {
    const ranges = createRanges();
    let watching = null;
    let lastFlushAt = 0;

    const player = () => global.studioState?.ytPlayer;
    const read = (name) => Number(player()?.[name]?.() || 0);

    function identify() {
      const item = global.FlaptapStudioBridge?.getItem();
      if (!item) return null;
      const videoId = /^[\w-]{11}$/.test(item.videoId || '') ? item.videoId : '';
      if (!videoId && !item.sourceUrl) return null;
      return videoId ? { videoId } : { url: item.sourceUrl };
    }

    const sameVideo = (a, b) => a?.videoId === b?.videoId && a?.url === b?.url;

    function buildReport() {
      const played = ranges.take();
      if (!watching || !played.length || !watching.duration) return null;
      return { ...watching.ref, position: watching.position, duration: watching.duration, ranges: played };
    }

    async function flush() {
      lastFlushAt = Date.now();
      const report = buildReport();
      if (!report) return;
      try {
        const { progress } = await global.FlaptapContentPlusApi.saveProgress(report);
        document.dispatchEvent(new CustomEvent('flaptap:watch-progress', { detail: { ...progress, videoId: report.videoId, url: report.url } }));
      } catch {
        // The next report carries on from here; a lost stretch only makes progress a little lower.
      }
    }

    function sample() {
      const ref = identify();
      if (watching && !sameVideo(watching.ref, ref)) {
        void flush();
        ranges.lift();
        watching = null;
      }
      if (!ref || !global.studioState?.isPlaying) return ranges.lift();
      watching = { ref, position: read('getCurrentTime'), duration: read('getDuration') };
      ranges.sample(watching.position);
      if (Date.now() - lastFlushAt >= FLUSH_MS) void flush();
      return undefined;
    }

    setInterval(sample, SAMPLE_MS);
    document.addEventListener('flaptap:playback-state', (e) => {
      if (e.detail.isPlaying || !watching) return;
      const now = read('getCurrentTime');
      if (now > 0) {
        watching.position = now;
        ranges.sample(now);
      }
      ranges.lift();
      void flush();
    });
    global.addEventListener('pagehide', () => {
      const report = buildReport();
      if (report) navigator.sendBeacon('/api/content-plus/progress', JSON.stringify(report));
    });

    return { flush };
  }

  if (typeof module === 'object' && module.exports) module.exports = { createRanges };
  else {
    document.addEventListener('DOMContentLoaded', () => {
      global.FlaptapWatchTracker = start();
    });
  }
})(typeof window === 'undefined' ? globalThis : window);
