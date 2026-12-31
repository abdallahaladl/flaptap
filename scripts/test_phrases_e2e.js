/**
 * The phrase tools in a real browser: find phrases in a text, create new ones, study both, and
 * meet them again in the Phrase Library. The stand-in AI answers; nothing leaves this computer.
 */
const assert = require('assert');
const { runSuite, withBrowser } = require('./lib/test_browser');

const SOURCE = 'Let us circle back to this tomorrow. The important thing is that we are all on the same page before the launch.';

runSuite('Phrases', (ok) =>
  withBrowser('phrases', async ({ page, go, press, shows, until, api, fill, join, useStandInAi }) => {
    /* ---------- Phrase Miner ---------- */
    await go('/extractor/library');
    await press('#aex-library-auth-gate [data-open-auth="register"]');
    await join({ name: 'Robin Vale', email: 'robin@flaptap.test', password: 'a-long-test-password' });
    await shows('#aex-library-empty-title', 'No guides yet');
    await useStandInAi();
    ok('joining from the empty guides stays on the guides');

    await go('/extractor');
    await press('[data-aex-source="text"]');
    await fill('#aex-text-input', SOURCE);
    await press('#aex-run-btn');
    await until(() => /^\/extractor\/library\/.+/.test(location.pathname));
    await shows('.aex-item', 'circle back');
    await shows('.aex-item', 'on the same page');
    const guide = page.url();
    ok('a pasted text becomes a guide with the phrases it really contains');

    await press('.aex-item [data-aex-check]');
    await shows('.aex-item', 'Studied');
    await go('/extractor/library');
    await shows('#aex-view-library', '1 / 2');
    await page.goto(guide, { waitUntil: 'networkidle2' });
    assert.strictEqual(await page.$$eval('.aex-item.is-completed', (all) => all.length), 1);
    ok('a studied phrase is saved, and the guide shows its real progress');

    /* ---------- Phrase Builder ---------- */
    await go('/library');
    await press('[data-ll-count="3"]');
    await fill('#ll-focus-topic-input', 'making plans');
    await press('#ll-generate-btn');
    await until(() => location.pathname === '/library/browse');
    await shows('.ll-card, .ll-item-surface', 'let me sleep on it');
    await shows('#ll-library-heading', 'Saved');
    assert.strictEqual((await api('/api/learning-library/items')).items.length, 3);
    ok('three phrases about a topic are created and saved once');

    /* ---------- Phrase Library ---------- */
    await press('.hub-tabs[data-hub="phrases"] a[href="/phrases/library"]');
    await until(() => document.querySelectorAll('#phrase-library-root .word-card').length === 5);
    await press('[data-origin="builder"]');
    await until(() => document.querySelectorAll('#phrase-library-root .word-card').length === 3);
    await press('[data-origin="miner"]');
    await until(() => document.querySelectorAll('#phrase-library-root .word-card').length === 2);
    ok('the Phrase Library shows both kinds together, and each on its own');
  }),
);
