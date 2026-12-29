/* ==========================================================================
   FLAPTAP MEDIA CLOCK
   Where the voice really is, between the readings a player gives.
   A reading can only arrive late, never early, so the freshest one of the last
   two windows is the truth and the wall clock carries it forward.
   ========================================================================== */

(function (root) {
  'use strict';

  /** An old best reading is forgotten after two windows, so a short stall heals itself. */
  const WINDOW_SEC = 1;
  /** Never run further ahead of the player than this: it may have stalled. */
  const MAX_LEAD_SEC = 0.4;
  /** Readings wobble; a bigger step back is a real seek. */
  const SEEK_BACK_SEC = 0.25;

  function createMediaClock(nowSec = () => performance.now() / 1000) {
    let anchor = null;

    /** Call it on every seek, pause and rate change. */
    function reset() {
      anchor = null;
    }

    function read(reportedSec, rate = 1) {
      const now = nowSec();
      if (!anchor || anchor.rate !== rate || reportedSec < anchor.reported - SEEK_BACK_SEC) {
        const offset = reportedSec - now * rate;
        anchor = { rate, reported: reportedSec, windowStart: now, best: offset, lastBest: offset, shown: reportedSec };
        return reportedSec;
      }
      const offset = reportedSec - now * rate;
      if (now - anchor.windowStart >= WINDOW_SEC) {
        anchor.lastBest = anchor.best;
        anchor.best = offset;
        anchor.windowStart = now;
      }
      anchor.best = Math.max(anchor.best, offset);
      anchor.reported = Math.max(anchor.reported, reportedSec);
      const estimate = now * rate + Math.max(anchor.best, anchor.lastBest);
      anchor.shown = Math.max(anchor.shown, Math.min(estimate, reportedSec + MAX_LEAD_SEC * rate));
      return anchor.shown;
    }

    return { read, reset };
  }

  root.FlaptapMediaClock = { create: createMediaClock };
  if (typeof module === 'object' && module.exports) module.exports = root.FlaptapMediaClock;
})(typeof window === 'undefined' ? globalThis : window);
