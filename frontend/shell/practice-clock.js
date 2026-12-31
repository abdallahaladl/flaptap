/* ==========================================================================
   PRACTICE CLOCK
   Measures real practice. A page says how to tell that a skill is being used
   right now; the clock looks once a second and reports the seconds it saw. The
   server never counts more time than has really passed.
   ========================================================================== */
(function (global) {
  'use strict';

  const TICK_MS = 1000;
  const REPORT_AFTER_SEC = 30;
  /** A slower tick, as in a hidden tab, counts for at most this long. */
  const LONGEST_TICK_SEC = 3;
  /** One second trains one thing: speaking over a video is speaking. */
  const ORDER = ['speaking', 'recall', 'listening'];

  const probes = { speaking: new Set(), recall: new Set(), listening: new Set() };
  const seen = { speaking: 0, recall: 0, listening: 0 };
  let lastTick = Date.now();
  let wasActive = false;
  let isSignedOut = false;

  /** `isActive` is asked every second; it returns true while the learner uses the skill. Returns a stop function. */
  function track(skill, isActive) {
    probes[skill].add(isActive);
    return () => probes[skill].delete(isActive);
  }

  function tick() {
    const now = Date.now();
    const passed = Math.min(LONGEST_TICK_SEC, (now - lastTick) / 1000);
    lastTick = now;
    const skill = ORDER.find((name) => [...probes[name]].some((isActive) => isActive()));
    if (skill) seen[skill] += passed;
    const total = seen.speaking + seen.recall + seen.listening;
    if (total >= REPORT_AFTER_SEC || (wasActive && !skill && total >= 1)) void report();
    wasActive = Boolean(skill);
  }

  async function report() {
    const seconds = Object.fromEntries(ORDER.map((skill) => [skill, Math.round(seen[skill])]).filter(([, n]) => n > 0));
    if (isSignedOut || !Object.keys(seconds).length) return;
    ORDER.forEach((skill) => (seen[skill] = 0));
    try {
      // keepalive lets the last report leave with the page.
      const res = await fetch('/api/practice/time', {
        method: 'POST',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(seconds),
      });
      if (res.status === 401) isSignedOut = true;
      if (!res.ok) return;
      const summary = await res.json();
      void syncTimeZone(summary.timeZone);
      global.dispatchEvent(new CustomEvent('flaptap:practice', { detail: summary }));
    } catch {
      // Offline: keep the seconds for the next report.
      for (const [skill, n] of Object.entries(seconds)) seen[skill] += n;
    }
  }

  /** Days and streaks follow the clock on the learner's wall. */
  async function syncTimeZone(known) {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone || timeZone === known) return;
    await fetch('/api/practice/time-zone', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeZone }),
    }).catch(() => {});
  }

  global.setInterval(tick, TICK_MS);
  global.addEventListener('pagehide', () => {
    tick();
    void report();
  });
  global.addEventListener('flaptap:auth-changed', ({ detail }) => {
    isSignedOut = !detail?.user;
    ORDER.forEach((skill) => (seen[skill] = 0));
    if (detail?.user) void syncTimeZone(detail.user.timeZone);
  });

  global.FlaptapPracticeClock = { track };
})(window);
