/**
 * Flaptap screen audit: opens every page on every supported screen and fails on layout defects.
 *
 *   npm run audit:screens                              every page, every screen, English
 *   npm run audit:screens -- --quick                   one screen per class, for quick iterations
 *   npm run audit:screens -- --page=studio,vocabulary  only pages whose name contains one of these
 *   npm run audit:screens -- --screen=iphone,ipad      only screens whose name contains one of these
 *   npm run audit:screens -- --lang=en,ar --theme=dark languages and theme
 *   npm run audit:screens -- --fresh                   reload the page for every screen instead of resizing it
 *   npm run audit:screens -- --shard=1/3               one third of the pages, to split a long run
 *   npm run audit:screens -- --shots                   also save a screenshot of every combination
 *
 * It starts its own server on a temporary copy of the local database, blocks every outside
 * request (no YouTube, no AI provider) and removes the copy afterwards. Your data is never touched.
 * The report and screenshots land in data/audit_screenshots/ (git-ignored).
 */
const puppeteer = require('puppeteer');
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMockProvider, KEY } = require('./fixtures/mock_ai_provider');
const { ROOT, registerAccount, startTestServer } = require('./lib/test_server');

const OUT_DIR = path.join(ROOT, 'data', 'audit_screenshots');

/** Sizes are what the page really gets, in CSS pixels, with the browser's own bars showing. */
const SCREENS = [
  { name: 'phone-tiny-320', w: 320, h: 508, touch: true },
  { name: 'fold-cover-344', w: 344, h: 748, touch: true },
  { name: 'android-small-360', w: 360, h: 640, touch: true, quick: true },
  { name: 'iphone-se-375', w: 375, h: 553, touch: true },
  { name: 'iphone-393', w: 393, h: 659, touch: true, quick: true },
  { name: 'android-412', w: 412, h: 785, touch: true },
  { name: 'iphone-max-440', w: 440, h: 763, touch: true },
  { name: 'android-landscape-640', w: 640, h: 312, touch: true },
  { name: 'iphone-landscape-852', w: 852, h: 340, touch: true, quick: true },
  { name: 'tablet-small-600', w: 600, h: 904, touch: true },
  { name: 'fold-open-673', w: 673, h: 785, touch: true },
  { name: 'ipad-mini-744', w: 744, h: 1059, touch: true },
  { name: 'android-tablet-800', w: 800, h: 1204, touch: true },
  { name: 'ipad-820', w: 820, h: 1106, touch: true, quick: true },
  { name: 'ipad-pro-1032', w: 1032, h: 1302, touch: true },
  { name: 'ipad-landscape-1180', w: 1180, h: 746, touch: true, quick: true },
  { name: 'android-tablet-landscape-1280', w: 1280, h: 724, touch: true },
  { name: 'ipad-pro-landscape-1376', w: 1376, h: 958, touch: true },
  { name: 'window-narrow-960', w: 960, h: 700 },
  { name: 'laptop-1280', w: 1280, h: 633, quick: true },
  { name: 'laptop-1366', w: 1366, h: 641 },
  { name: 'macbook-air-1470', w: 1470, h: 797, quick: true },
  { name: 'macbook-pro-1728', w: 1728, h: 992 },
  { name: 'monitor-1920', w: 1920, h: 945, quick: true },
  { name: 'monitor-2560', w: 2560, h: 1305 },
  { name: 'ultrawide-3440', w: 3440, h: 1305, quick: true },
  { name: 'monitor-4k-3840', w: 3840, h: 2025 },
];

const click = (selector) => async (page) => {
  const found = await page.evaluate((s) => {
    const el = [...document.querySelectorAll(s)].find((n) => n.getClientRects().length);
    if (el) el.click();
    return Boolean(el);
  }, selector);
  return found;
};

/** Extracted phrases are painted a moment after the transcript. */
const phrasesReady = (page) => page.waitForSelector('.lens-tab', { timeout: 5000 }).then(() => true, () => false);
const openPhrase = async (page) =>
  (await phrasesReady(page)) &&
  page.evaluate(() => {
    const word = [...document.querySelectorAll('.lens-tab')].find((tab) => tab.offsetParent)?.closest('.lens-mark');
    if (word) window.FlaptapLensInspector.open(word.dataset.lensIds.split(' '), word);
    return Boolean(word);
  });

/**
 * `act` opens a state on top of the page; returning false means that state does not exist on this screen.
 * `toggles` marks an act that would undo itself when run twice, so the page is reloaded before each run.
 */
function buildPages(ids) {
  const studio = `/studio?id=${ids.lesson}`;
  const layout = (name) => (page) =>
    page.evaluate((n) => {
      if (innerWidth <= 768) return false;
      window.switchStudioLayout?.(n);
      return true;
    }, name);
  const mode = (name) => (page) => page.evaluate((n) => (window.switchStudioMode?.(n), true), name);
  return [
    { name: 'home', path: '/' },
    { name: 'home-signed-out', path: '/', guest: true },
    { name: 'home-menu', path: '/', toggles: true, act: click('#mobile-nav-btn') },
    { name: 'install-window', path: '/', toggles: true, act: click('#pwa-install-btn') },
    { name: 'sign-in', path: '/playroom', guest: true, toggles: true, act: click('[data-open-auth="login"]') },
    { name: 'account', path: '/', toggles: true, act: click('#open-account-btn') },
    { name: 'playroom', path: '/playroom' },
    { name: 'playroom-file', path: '/playroom', act: click('[data-lessons-input="upload"]') },
    { name: 'dialogues', path: '/dialogue' },
    { name: 'phonetics', path: '/pronunciation' },
    { name: 'think-aloud', path: '/think' },
    { name: 'think-aloud-spines', path: '/think/spines' },
    { name: 'think-aloud-sessions', path: '/think/sessions' },
    { name: 'max', path: '/max' },
    ids.feed && { name: 'max-course', path: `/max/${ids.feed}` },
    ids.video && { name: 'studio-course', path: `/studio?video=${ids.video}` },
    ids.video && { name: 'studio-course-list', path: `/studio?video=${ids.video}`, toggles: true, act: click('#course-place') },
    { name: 'phrase-miner', path: '/extractor' },
    { name: 'phrase-miner-library', path: '/extractor/library' },
    ids.note && { name: 'phrase-miner-guide', path: `/extractor/library/${ids.note}` },
    { name: 'phrase-builder', path: '/library' },
    { name: 'phrase-builder-browse', path: '/library/browse' },
    ids.item && { name: 'phrase-builder-item', path: `/library/item/${ids.item}` },
    { name: 'ai-chat', path: '/chat' },
    ids.thread && { name: 'ai-chat-thread', path: `/chat/${ids.thread}` },
    { name: 'vocabulary', path: '/vocabulary' },
    { name: 'vocabulary-review', path: '/vocabulary/review', act: click('[data-review="reveal"]') },
    { name: 'phrase-library', path: '/phrases/library' },
    { name: 'progress', path: '/progress' },
    { name: 'settings', path: '/settings' },
    { name: 'settings-storage', path: '/settings/storage' },
    { name: 'settings-data', path: '/settings/data' },
    { name: 'ai-engines', path: '/ai-engines' },
    { name: 'ai-engines-detail', path: '/ai-engines/antigravity' },
    { name: 'ai-engines-link', path: `/ai-engines/${ids.link}` },
    { name: 'ai-engines-link-models', path: `/ai-engines/${ids.link}`, toggles: true, act: click('.ae-model-button') },
    ...(ids.lesson
      ? [
          { name: 'studio', path: studio },
          { name: 'studio-flow', path: `${studio}&surface=flow` },
          { name: 'studio-test', path: studio, act: mode('test') },
          { name: 'studio-notes', path: studio, toggles: true, act: click('#studio-notes-btn') },
          { name: 'studio-phrase-card', path: studio, toggles: true, act: openPhrase },
          {
            name: 'studio-phrase-list',
            path: studio,
            toggles: true,
            act: async (page) => (await phrasesReady(page)) && page.evaluate(() => (window.FlaptapLenses.toggleList(true), true)),
          },
          ...['immerse', 'watch', 'echo', 'study', 'read'].map((l) => ({
            name: `studio-${l}`,
            path: studio,
            act: layout(l),
          })),
          ...Object.entries({
            player: '#scb-more-btn',
            zoom: '#video-zoom-level-pill',
            speed: '#speed-trigger-btn',
            'after-line': '#studio-flow-btn',
            'layout-menu': '#studio-layout-btn',
            menu: '#studio-menu-btn',
            translate: '#studio-translate-btn',
            tools: '#studio-tools-menu-btn',
            extract: '#studio-extract-btn',
          }).map(([name, button]) => ({ name: `studio-window-${name}`, path: studio, toggles: true, act: click(button) })),
        ]
      : []),
  ].filter(Boolean);
}

/** Runs inside the page. Every rule here is a rule in AGENTS.md section 5. */
function inspectPage(touch) {
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const issues = [];
  const label = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''}${text ? ` "${text}"` : ''}`;
  };
  const add = (rule, el, detail) => issues.push({ rule, target: el ? label(el) : 'page', detail });
  const styleOf = new Map();
  const css = (el) => {
    if (!styleOf.has(el)) styleOf.set(el, getComputedStyle(el));
    return styleOf.get(el);
  };
  const shown = (el) =>
    el.getClientRects().length > 0 &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    !el.closest('[aria-hidden="true"], [inert]');
  /** The nearest ancestor that clips or scrolls sideways, if there is one. */
  const sideClip = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/(auto|scroll|hidden|clip)/.test(css(p).overflowX)) return p;
      if (css(p).position === 'fixed') return null;
    }
    return null;
  };

  const extra = document.documentElement.scrollWidth - vw;
  if (extra > 1) add('page-scrolls-sideways', null, `${extra}px wider than the screen`);

  const all = [...document.body.querySelectorAll('*')].filter((el) => !el.closest('svg') || el.tagName === 'svg');
  const controls = [];
  for (const el of all) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const st = css(el);

    if (r.right > vw + 1 || r.left < -1) {
      const clip = sideClip(el);
      const scrolls = clip && /(auto|scroll)/.test(css(clip).overflowX);
      const parentOut = el.parentElement && el.parentElement.getBoundingClientRect().right > vw + 1;
      if (!scrolls && !clip && !parentOut) add('off-screen', el, `x ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
    }

    const isControl = el.matches(
      'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=option], [role=switch], [role=slider]',
    );
    if (isControl && !el.disabled) controls.push(el);

    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (ownText || el.matches('input, textarea, select')) {
      const size = parseFloat(st.fontSize);
      // Size 0 is a label for screen readers under a drawn icon.
      if (size > 0 && size < 10.9) add('text-too-small', el, `${size}px`);
      if (touch && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, select') && size < 16)
        add('field-zooms-on-iphone', el, `${size}px`);
    }
    if (ownText && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && st.overflowX !== 'visible' && !/(auto|scroll)/.test(st.overflowX) && st.textOverflow !== 'ellipsis' && !st.webkitLineClamp.match(/\d/))
      add('text-cut', el, `${el.scrollWidth}px of text in ${el.clientWidth}px`);
    if (isControl && el.matches('button, a, [role=tab]') && st.overflowX === 'visible' && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && st.display !== 'inline') {
      const spills = [...el.children].some((c) => shown(c) && css(c).position !== 'absolute' && (c.getBoundingClientRect().right > r.right + 2 || c.getBoundingClientRect().left < r.left - 2));
      if (spills || (ownText && el.children.length === 0)) add('label-spills-out', el, `${el.scrollWidth}px in ${el.clientWidth}px`);
    }
  }

  // Anything pinned to the screen must be reachable: it either fits or scrolls inside.
  for (const el of all) {
    if (css(el).position !== 'fixed' || !shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || css(el).pointerEvents === 'none') continue;
    if ((r.bottom > vh + 2 || r.top < -2) && r.top < vh && r.bottom > 0) add('panel-taller-than-screen', el, `y ${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh}`);
  }

  // Controls: big enough for a finger and not buried under something else. Lists repeat the same
  // control hundreds of times, so check the first, middle and last of each kind.
  const kinds = new Map();
  for (const el of controls) {
    const kind = `${el.tagName}.${typeof el.className === 'string' ? el.className : ''}.${el.closest('[role=dialog], aside, header, footer, nav')?.id || ''}`;
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind).push(el);
  }
  const sample = [...kinds.values()].flatMap((list) => [...new Set([list[0], list[list.length >> 1], list[list.length - 1]])]);
  // A toast lets taps through and leaves by itself, so it never counts as covering.
  document.querySelectorAll('[class*=toast]').forEach((t) => t.style.setProperty('pointer-events', 'none', 'important'));
  const topAt = (x, y) => document.elementFromPoint(Math.min(vw - 1, Math.max(0, x)), Math.min(vh - 1, Math.max(0, y)));
  const pinned = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) if (css(p).position === 'fixed') return p;
    return null;
  };
  for (const el of sample) {
    if (!el.isConnected || css(el).pointerEvents === 'none') continue;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx < 0 || cy < 0 || cx >= vw || cy >= vh) {
      add('unreachable', el, `center ${Math.round(cx)},${Math.round(cy)} on ${vw}x${vh}`);
      continue;
    }
    const wrap = el.closest('label');
    const hits = (x, y) => {
      const t = topAt(x, y);
      return Boolean(t) && (el === t || el.contains(t) || Boolean(wrap && wrap.contains(t)));
    };
    /** A control scrolled partly under a sticky bar comes free by scrolling back, if there is room to. */
    const underBar = (t) => {
      let bar = t;
      while (bar && css(bar).position !== 'sticky') bar = bar.parentElement;
      if (!bar || bar.contains(el)) return false;
      for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollTop >= 20) return true;
      return false;
    };
    /** The same, but an open window or a sticky bar over the edge of a control does not make the control small. */
    const reaches = (x, y) => {
      if (hits(x, y)) return true;
      const t = topAt(x, y);
      const open = t?.closest('dialog, [role=dialog], [role=menu], [popover]');
      return Boolean(open && !open.contains(el)) || (y < cy && underBar(t));
    };
    const top = topAt(cx, cy);
    // The picture is one large play button: a caption across its middle leaves plenty of it to press.
    const stillLarge = r.width > 160 && r.height > 160 && (hits(cx, r.top + r.height / 4) || hits(cx, r.bottom - r.height / 4));
    if (stillLarge) continue;
    if (top && !hits(cx, cy) && !top.contains(el)) {
      // An open window or menu covers the page behind it until it is closed.
      const open = top.closest('dialog, [role=dialog], [role=menu], [popover]');
      if (open && !open.contains(el)) continue;
      // A sheet or dialog on top of the page is supposed to cover it.
      const layer = pinned(top);
      if (!(layer && !layer.contains(el)) && !el.matches('input[type=checkbox], input[type=radio], input[type=file]')) add('covered', el, `by ${label(top)}`);
      else if (layer && !layer.contains(el) && !layer.closest('[role=dialog], [aria-modal=true]') && layer.getBoundingClientRect().height < vh * 0.5) add('covered', el, `by ${label(layer)}`);
      continue;
    }
    if (!touch || el.matches('input[type=range]') || (el.tagName === 'A' && css(el).display === 'inline')) continue;
    const box = wrap && el.matches('input') ? wrap.getBoundingClientRect() : r;
    // A pseudo-element may widen the real hit area, so ask the page itself.
    const wide = box.width >= 39.5 || (reaches(cx - 19, cy) && reaches(cx + 19, cy));
    const tall = box.height >= 39.5 || (reaches(cx, cy - 19) && reaches(cx, cy + 19));
    if (!wide || !tall) add('hard-to-tap', el, `${Math.round(box.width)}x${Math.round(box.height)}`);
  }
  return issues;
}

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v === undefined ? true : v];
  }),
);
const listArg = (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : null);
const matches = (name, wanted) => !wanted || wanted.some((w) => name.includes(w));

async function startAuditServer() {
  const { base, dbPath, stop } = await startTestServer({ copyData: true });
  const auth = await registerAccount(base, 'Screen Audit');

  // Give the test account the busiest account's content, inside the temporary copy only.
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys=OFF; PRAGMA busy_timeout=5000');
  const owner = db.prepare('SELECT user_id u FROM lessons GROUP BY 1 ORDER BY COUNT(*) DESC LIMIT 1').get()?.u;
  const busiest = db.prepare('SELECT user_id u FROM practice_logs GROUP BY 1 ORDER BY COUNT(*) DESC LIMIT 1').get()?.u || owner;
  if (busiest) {
    for (const t of db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table'").all()) {
      if (!/\buser_id\b/.test(t.sql) || t.name === 'auth_sessions') continue;
      db.prepare(`UPDATE OR REPLACE "${t.name}" SET user_id = ? WHERE user_id = ?`).run(auth.user.id, busiest);
    }
  }
  const first = (table, order = 'rowid DESC') =>
    db.prepare(`SELECT id FROM ${table} WHERE user_id = ? ORDER BY ${order} LIMIT 1`).get(auth.user.id)?.id;
  const ids = {
    lesson: first('lessons', 'sentences_count DESC'),
    note: first('american_extractor_notes'),
    item: first('learning_library_items'),
    thread: first('ai_chat_threads'),
    feed: first('channel_feeds'),
    video: first('channel_videos'),
  };
  db.close();

  // A link to a stand-in provider, with a model that is gone, so every part of an engine's page has content.
  const mock = createMockProvider();
  await new Promise((r) => mock.server.listen(0, '127.0.0.1', r));
  const call = (method, route, body) =>
    fetch(`${base}/api/ai-engines${route}`, { method, headers: auth.headers, body: body && JSON.stringify(body) }).then((r) => r.json());
  const model = (id) => ({ id, name: `Name of ${id}`, context_length: 1048576, supported_parameters: ['reasoning'], reasoning: { mandatory: true, default_effort: 'high', supported_efforts: ['low', 'high', 'xhigh'] } });
  mock.lists.any = [model('a-very-long-laboratory-name/a-model-name-that-keeps-going-3.5-preview:free'), model('lab/older')];
  const link = await call('POST', '/connections', {
    label: 'Stand-in provider', baseUrl: `http://127.0.0.1:${mock.server.address().port}/any/v1`, format: 'openai-chat', apiKey: KEY, model: mock.lists.any[0].id, activate: true,
  });
  ids.link = link.engineId;
  await call('GET', `/${ids.link}`);
  await call('POST', `/${ids.link}/test`, {});
  mock.lists.any = [mock.lists.any[0], model('lab/newer')];
  await call('GET', `/${ids.link}?refresh=1`);
  const stopAll = () => {
    mock.server.closeAllConnections();
    mock.server.close();
    stop();
  };
  return { base, stop: stopAll, auth, ids };
}

const viewport = (screen) => ({
  width: screen.w,
  height: screen.h,
  isMobile: Boolean(screen.touch),
  hasTouch: Boolean(screen.touch),
  deviceScaleFactor: 1,
});

async function openTab(browser, env, screen, lang, theme, guest) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(viewport(screen));
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    const u = r.url();
    if (u.startsWith(env.base) || /^(data|blob|about):/.test(u)) r.continue();
    else r.abort();
  });
  if (!guest) await context.setCookie({ name: 'flaptap_session', value: env.auth.token, domain: '127.0.0.1', path: '/' });
  await page.evaluateOnNewDocument(
    (a) => {
      localStorage.setItem('flaptap_ui_lang', a.lang);
      localStorage.setItem('flaptap_theme', a.theme);
    },
    { lang, theme },
  );
  return { context, page };
}

/** Placeholders always fit, so a page that still shows them has not been checked. */
const isLoaded = () =>
  !(location.pathname === '/studio' && !document.querySelector('.sentence-driller-card, .read-sentence, .course-empty, .studio-pending-transcript-card')) &&
  ![...document.querySelectorAll('[class*="skel"], [aria-busy="true"]')].some((el) => el.checkVisibility());

async function settle(page) {
  await page.waitForNetworkIdle({ idleTime: 150, timeout: 5000 }).catch(() => {});
  await page.waitForFunction(isLoaded, { timeout: 15000 }).catch(() => {
    throw new Error('still loading after 15 seconds');
  });
  await page.evaluate(async () => {
    const still = Promise.all(
      document.getAnimations().map((a) => (a.effect?.getComputedTiming().iterations === Infinity ? null : a.finished.catch(() => null))),
    );
    await Promise.race([still, new Promise((r) => setTimeout(r, 900))]);
  });
}

async function run() {
  const screens = SCREENS.filter((s) => matches(s.name, listArg(args.screen)) && (!args.quick || s.quick));
  const langs = listArg(args.lang) || ['en'];
  const themes = listArg(args.theme) || ['light'];
  const env = await startAuditServer();
  const pages = buildPages(env.ids).filter((p) => matches(p.name, listArg(args.page)));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await puppeteer.launch({ headless: true });
  const [shard, shards] = String(args.shard || '1/1').split('/').map(Number);
  // One job is one page on every screen of one kind: the page loads once and is then resized, the
  // way a rotated phone or a dragged window does it.
  const jobs = [];
  pages.forEach((p, i) => {
    if (i % shards !== shard - 1) return;
    for (const lang of langs) for (const theme of themes) for (const touch of [true, false]) {
      const list = screens.filter((s) => Boolean(s.touch) === touch);
      if (args.fresh) jobs.push(...list.map((s) => ({ p, lang, theme, list: [s] })));
      else if (list.length) jobs.push({ p, lang, theme, list });
    }
  });
  const found = [];
  let checked = 0;
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { p, lang, theme, list } = job;
      const { context, page } = await openTab(browser, env, list[0], lang, theme, p.guest);
      let errors = [];
      page.on('pageerror', (e) => errors.push(String(e.message || e)));
      for (const [i, screen] of list.entries()) {
        const where = { page: p.name, screen: screen.name, lang, theme };
        try {
          await page.setViewport(viewport(screen));
          if (i === 0 || p.toggles) await page.goto(env.base + p.path, { waitUntil: 'load', timeout: 30000 });
          await settle(page);
          if (p.act) {
            if ((await p.act(page)) === false) continue;
            await settle(page);
          }
          if (args.shots) await page.screenshot({ path: path.join(OUT_DIR, `${p.name}__${screen.name}__${lang}__${theme}.png`) });
          for (const issue of await page.evaluate(inspectPage, Boolean(screen.touch))) found.push({ ...where, ...issue });
          for (const e of errors) found.push({ ...where, rule: 'script-error', target: 'page', detail: e.slice(0, 160) });
          await page.evaluate(() => scrollTo(0, 0));
          checked++;
        } catch (e) {
          found.push({ ...where, rule: 'did-not-open', target: 'page', detail: String(e.message || e).slice(0, 160) });
        }
        errors = [];
      }
      await context.close();
    }
  };
  try {
    await Promise.all(Array.from({ length: Number(args.jobs) || Math.max(2, Math.min(6, os.cpus().length >> 1)) }, worker));
  } finally {
    await browser.close();
    env.stop();
  }
  return { found, checked, screens: screens.length, pages: pages.length };
}

function report({ found, checked, screens, pages }) {
  const groups = new Map();
  for (const f of found) {
    const key = `${f.rule}|${f.page}|${f.target.replace(/ ".*/, '')}`;
    if (!groups.has(key)) groups.set(key, { ...f, screens: new Set() });
    groups.get(key).screens.add(f.lang === 'en' ? f.screen : `${f.screen}/${f.lang}`);
  }
  const rows = [...groups.values()].sort((a, b) => a.rule.localeCompare(b.rule) || b.screens.size - a.screens.size);
  for (const g of rows) {
    const names = [...g.screens];
    console.log(`${g.rule}  ${g.page}  ${g.target}  (${g.detail})  on ${names.length}: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ', ...' : ''}`);
  }
  fs.writeFileSync(path.join(OUT_DIR, `report${args.shard ? `-${String(args.shard).replace('/', 'of')}` : ''}.json`), JSON.stringify(found, null, 1));
  console.log(`\nChecked ${checked} page and screen combinations (${pages} pages, ${screens} screens): ${rows.length} problems.`);
  return rows.length;
}

run()
  .then((result) => process.exit(report(result) || !result.checked ? 1 : 0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
