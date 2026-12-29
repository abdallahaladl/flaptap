/* ==========================================================================
   CONTENT PLUS — LIVE UPDATES
   One open stream while Content Plus is on screen. It closes when the tab is
   hidden and comes back by itself, waiting longer after every failed try.
   ========================================================================== */
(function (global) {
  'use strict';

  const FIRST_WAIT_MS = 1000;
  const LONGEST_WAIT_MS = 60000;
  /** The server pings every 25 s; two missed pings mean the line is dead. */
  const SILENCE_MS = 60000;

  /** Yields { type, ...data } for both `event:` + `data:` frames and plain `data:` frames with a type. */
  async function* readEvents(body, onActivity) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      onActivity();
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop();
      for (const frame of frames) {
        const type = /^event: ?(.+)$/m.exec(frame)?.[1];
        const data = /^data: ?(.+)$/m.exec(frame)?.[1];
        if (data || type) yield { type, ...(data ? JSON.parse(data) : {}) };
      }
    }
  }

  /** @param {{ onEvent: (event) => void, onState: (live: boolean, again: boolean) => void }} handlers */
  function create({ onEvent, onState }) {
    let wanted = false;
    let sourceId = '';
    let abort = null;
    let failures = 0;
    let retry = 0;
    let silence = 0;
    let connectedBefore = false;

    function stop() {
      clearTimeout(retry);
      clearTimeout(silence);
      abort?.abort();
      abort = null;
    }

    async function run() {
      stop();
      const mine = (abort = new AbortController());
      const listen = () => {
        clearTimeout(silence);
        silence = setTimeout(() => mine.abort(), SILENCE_MS);
      };
      try {
        const response = await global.FlaptapContentPlusApi.openEvents(sourceId, mine.signal);
        if (response.status === 401) return close();
        if (!response.ok) throw new Error(String(response.status));
        failures = 0;
        listen();
        onState(true, connectedBefore);
        connectedBefore = true;
        for await (const event of readEvents(response.body, listen)) onEvent(event);
      } catch {
        /* The stream ended; the retry below brings it back. */
      }
      if (abort !== mine) return undefined;
      clearTimeout(silence);
      onState(false, false);
      const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** failures) * (0.75 + Math.random() / 2);
      failures += 1;
      retry = setTimeout(run, wait);
      return undefined;
    }

    function open(id = '') {
      if (wanted && abort && id === sourceId) return;
      wanted = true;
      sourceId = id;
      connectedBefore = false;
      failures = 0;
      if (!document.hidden) void run();
    }

    function close() {
      wanted = false;
      stop();
    }

    document.addEventListener('visibilitychange', () => {
      if (!wanted) return;
      if (document.hidden) stop();
      else void run();
    });

    return { open, close };
  }

  global.FlaptapContentPlusLive = { create };
})(window);
