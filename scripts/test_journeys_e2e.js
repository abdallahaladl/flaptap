/**
 * What a learner really does, in a real browser on an isolated server: join, open a lesson, practice,
 * save a phrase, review it, see the progress, change settings, leave and come back.
 * AI answers come from the stand-in provider; nothing leaves this computer.
 */
const assert = require('assert');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { ROOT, runSuite, withBrowser } = require('./lib/test_browser');

const LEARNER = { name: 'Sam Reed', email: 'sam@flaptap.test', password: 'a-long-test-password' };

/** A quiet 60-second tone, so the studio plays a real recording. */
function toneWav(seconds = 60, rate = 8000) {
  const wav = Buffer.alloc(44 + seconds * rate, 128);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + seconds * rate, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(seconds * rate, 40);
  for (let i = 0; i < seconds * rate; i++) wav[44 + i] = 128 + Math.round(6 * Math.sin(i / 6));
  return wav;
}

function seedLesson(dbPath, userId) {
  process.env.FLAPTAP_SQLITE_PATH = dbPath;
  const { SqliteService } = require(path.join(ROOT, 'backend/dist/core/database/sqlite.service.js'));
  const { HistoryRepository } = require(path.join(ROOT, 'backend/dist/core/database/history.repository.js'));
  const sentence = (index, text, start) => {
    const words = text.split(' ').map((word, i) => ({ i, word, clean: word.toLowerCase().replace(/\W/g, ''), startMs: (start + i) * 1000, endMs: (start + i) * 1000 + 900 }));
    const endSec = start + words.length;
    return { id: `s${index}`, index, text, rawText: text, startSec: start, endSec, startMs: start * 1000, endMs: endSec * 1000, durationSec: words.length, words, highlightedHtml: text };
  };
  const sentences = [sentence(1, 'We should circle back to this tomorrow morning.', 0), sentence(2, 'That sounds like a plan to me.', 10)];
  new HistoryRepository(new SqliteService()).create(
    {
      id: 'lesson_journey',
      track: 'playroom',
      title: 'A talk about planning',
      creator: 'Test Speaker',
      sourceUrl: 'https://media.flaptap.test/talk.wav',
      sourceKey: 'media:journey',
      platform: 'uploaded_audio',
      mediaKind: 'audio',
      durationSeconds: 60,
      media: { hasAudio: true, hasVideo: false, mediaKind: 'audio', mediaId: 'journey.wav', streamUrl: '/api/sources/media/journey.wav', mimeType: 'audio/wav', durationSeconds: 60 },
      sentences,
      chunks: [],
      transcriptData: { sourceType: 'uploaded_audio', platform: 'uploaded_audio', reviewStatus: 'none', sentences, paragraphs: [], raw: { sentences, words: [], cues: [], paragraphs: [], fullText: sentences.map((s) => s.text).join(' ') } },
    },
    { userId },
  );
}

runSuite('Journeys', (ok) => {
  const wav = toneWav();
  const playRecording = (request, url) => {
    if (!url.includes('/api/sources/media/journey.wav')) return false;
    request.respond({ status: 200, contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes' }, body: wav });
    return true;
  };
  return withBrowser(
    'journeys',
    async ({ page, dbPath, go, press, shows, until, api, fill, join, useStandInAi }) => {
      /* ---------- A visitor ---------- */
      await go('/');
      await page.waitForSelector('.home-intro h1');
      assert(!(await page.$('.home-goal')), 'a visitor sees no numbers');
      assert.deepStrictEqual(await page.$$eval('#app-sidebar .sidebar-nav-link', (links) => links.map((a) => a.innerText.trim().split('\n')[0])), [
        'Home', 'Playroom', 'Content Max', 'Speaking', 'Phrases', 'Vocabulary', 'Progress', 'AI Chat', 'AI Engines', 'Settings',
      ]);
      ok('a visitor sees what Flaptap is, the ten places of the sidebar and no invented numbers');

      await fill('#home-link-form input', 'https://www.youtube.com/watch?v=zzJourney01');
      await press('#home-link-form button[type="submit"]');
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), join(LEARNER)]);
      assert.strictEqual(new URL(page.url()).pathname, '/studio', 'joining goes on with the link that was pasted');
      await page.waitForSelector('.studio-pending-transcript-card', { visible: true });
      ok('a pasted link survives joining, and a source that cannot be read says so');

      /* ---------- A new learner ---------- */
      await go('/');
      await shows('.home-goal h2', '0 of 15 min');
      await shows('.home-next h2', 'Open your first video');
      assert.strictEqual(await page.evaluate(() => localStorage.getItem('flaptap_auth_token')), null, 'the browser keeps no session token');
      const { user } = await api('/api/auth/me');
      ok('a new learner starts at zero, and the session lives in the cookie only');

      /* ---------- Practice in the studio is measured ---------- */
      seedLesson(dbPath, user.id);
      await go('/playroom');
      await shows('.lesson-card-title', 'A talk about planning');
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), press('.lesson-card-title a')]);
      await page.waitForSelector('.sentence-driller-card');
      await shows('#studio-audio-stage-title', 'A talk about planning');
      await new Promise((r) => setTimeout(r, 2500));
      assert.strictEqual((await api('/api/practice')).totalSeconds, 0, 'an open lesson that does not play is not practice');
      await page.evaluate(() => document.getElementById('studio-html5-player').play());
      await until(() => document.getElementById('studio-html5-player').currentTime > 4.5);
      await page.evaluate(() => document.getElementById('studio-html5-player').pause());
      await page.waitForResponse((response) => response.url().endsWith('/api/practice/time'));
      const { totalSeconds, days } = await api('/api/practice?days=7');
      assert(totalSeconds >= 3 && totalSeconds <= 8, `about five seconds were heard, ${totalSeconds} were counted`);
      assert.strictEqual(days.at(-1).listening, totalSeconds);
      await press('.sentence-driller-card .item-check-btn');
      await until(async () => (await (await fetch('/api/history/lesson_journey')).json()).completedDrills === 1);
      ok('only time that really played is counted, and a finished sentence is saved');

      /* ---------- Home goes on where the learner stopped ---------- */
      await go('/');
      await shows('.home-cards .lesson-card', '1 of 2');
      await shows('.home-next h2', 'A talk about planning');
      ok('Home offers the started lesson with its real progress');

      /* ---------- Phrases to review ---------- */
      const db = new DatabaseSync(dbPath);
      db.exec('PRAGMA busy_timeout = 5000');
      db.prepare('INSERT INTO american_extractor_notes (id, user_id, title, items_json, item_count, created_at) VALUES (?, ?, ?, ?, 2, ?)').run(
        'aex_journey', user.id, 'Planning words', JSON.stringify([
          { id: 'i1', term: 'circle back', ipa: '/ˈsɝkəl bæk/', meaning: 'talk about it again later', localizedMeaning: 'نرجع للموضوع', contextSentence: 'We should circle back tomorrow.' },
          { id: 'i2', term: 'ballpark figure', ipa: '/ˈbɑlpɑrk/', meaning: 'a rough number', contextSentence: 'Give me a ballpark figure.' },
        ]), new Date().toISOString());
      /* A file that only Phrase Miner knows: its phrases play in Playroom, at their own second. */
      db.prepare(
        `INSERT INTO shared_sources (id, user_id, source_key, source_type, title, mime_type, has_audio, media_kind, media_id, duration_seconds, transcript_text, segments_json, created_at, updated_at)
         VALUES ('src_file', ?, 'file:journey', 'audio', 'A voice note', 'audio/wav', 1, 'audio', 'journey.wav', 60, ?, ?, ?, ?)`,
      ).run(
        user.id, 'Morning, everyone. Let us wrap up the budget. Talk to you soon.',
        JSON.stringify([{ startSec: 0, endSec: 3, text: 'Morning, everyone.' }, { startSec: 12, endSec: 16, text: 'Let us wrap up the budget.' }, { startSec: 20, endSec: 23, text: 'Talk to you soon.' }]),
        new Date().toISOString(), new Date().toISOString(),
      );
      db.prepare('INSERT INTO american_extractor_notes (id, user_id, source_id, title, source_meta_json, items_json, item_count, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)').run(
        'aex_file', user.id, 'src_file', 'Voice note phrases', JSON.stringify({ sourceId: 'src_file', hasAudio: true, mediaKind: 'audio', mediaId: 'journey.wav' }),
        JSON.stringify([{ id: 'i1', index: 1, term: 'wrap up', meaning: 'finish', contextSentence: 'Let us wrap up the budget.', startSec: 12, endSec: 16 }]), '2026-01-01T00:00:00.000Z');
      await go('/extractor/library/aex_file');
      await page.waitForSelector('.aex-clip-btn', { visible: true });
      assert.strictEqual(await page.$('#section-american-extractor :is(audio, video, iframe)'), null, 'Phrase Miner has no player of its own');
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), press('.aex-clip-btn')]);
      await page.waitForSelector('.sentence-driller-card.active-drilling');
      const arrived = await page.evaluate(() => ({
        line: document.querySelector('.active-drilling').innerText.includes('wrap up the budget'),
        silent: document.getElementById('studio-html5-player').paused,
        back: document.getElementById('back-to-library-link').getAttribute('href'),
      }));
      assert.deepStrictEqual(arrived, { line: true, silent: true, back: '/extractor/library/aex_file' });
      await page.reload({ waitUntil: 'networkidle2' });
      await page.waitForSelector('.sentence-driller-card.active-drilling');
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), press('#back-to-library-link')]);
      await page.waitForSelector('.aex-clip-btn', { visible: true });
      ok('a clip of a stored file opens in Playroom at its line, silent, and the way back leads to the guide');

      /* A course video plays at once; what needs its text says so instead of offering an empty test. */
      const now = new Date().toISOString();
      db.prepare("INSERT INTO channel_feeds (id, user_id, title, created_at, updated_at) VALUES ('chf_journey', ?, 'A course', ?, ?)").run(user.id, now, now);
      db.prepare(
        `INSERT INTO channel_videos (id, channel_id, user_id, video_key, video_id, source_url, title, created_at, updated_at)
         VALUES ('chv_journey', 'chf_journey', ?, 'yt:aaaaaaaaaaa', 'aaaaaaaaaaa', 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'The first lesson', ?, ?)`,
      ).run(user.id, now, now);
      await go('/studio?video=chv_journey&from=content-max&surface=flow');
      await page.waitForSelector('.studio-canvas[data-no-transcript]');
      const blocked = () => page.$$eval('.st-act', (cards) => cards.filter((c) => c.getAttribute('aria-disabled') === 'true').map((c) => (c.matches('.is-test') ? 'test' : 'extract')));
      assert.deepStrictEqual(await blocked(), ['test', 'extract']);
      await press('.st-act.is-test');
      await until(() => document.body.innerText.includes('Get the transcript first'));
      assert.strictEqual(await page.$eval('#mode-panel-test', (el) => el.offsetHeight), 0, 'no test without lines');
      // The studio remembers the chosen view; the journeys below start from Lines.
      await page.evaluate(() => localStorage.removeItem('flaptap_shadow_surface'));
      ok('a course video without a transcript asks for it and offers no empty test');

      await go('/phrases');
      await press('.hub-tabs[data-hub="phrases"] a[href="/phrases/library"]');
      await shows('#phrase-library-root .word-card', 'circle back');
      await press('#phrase-library-root [data-add-phrase]');
      await shows('#phrase-library-root .word-card button:disabled', 'In review');
      await fill('#phrase-library-root input[type="search"]', 'ballpark');
      await until(() => document.querySelectorAll('#phrase-library-root .word-card').length === 1);
      ok('one library holds the phrases, finds them, and sends one to the review');

      db.prepare("UPDATE vocabulary_items SET next_review_at = '2020-01-01T00:00:00.000Z'").run();
      await go('/');
      await shows('.home-next h2', 'Review your words');
      await press('.home-next .btn-vox');
      await shows('.review-term', 'circle back');
      assert.strictEqual(new URL(page.url()).pathname, '/vocabulary/review');
      await page.keyboard.press('Space');
      await shows('.review-answer', 'talk about it again later');
      await page.keyboard.press('2');
      await page.waitForSelector('.review-card.is-finished');
      await press('[data-review="close"]');
      await shows('.word-card', 'circle back');
      ok('Home leads to the due word, and the keyboard is enough to review it');

      /* ---------- Speaking, answered by the stand-in AI ---------- */
      await useStandInAi();
      await go('/speaking');
      await fill('#section-dialogue [name="request"]', 'Two friends grab coffee before work');
      await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 25000 }), press('#section-dialogue [type="submit"]')]);
      await shows('.sentence-driller-card', 'grab a coffee');
      await go('/dialogue');
      await shows('#section-dialogue .lesson-card', 'Coffee Before Work');
      ok('a described situation becomes a dialogue, opens in the studio and stays under Dialogues');

      await go('/chat');
      await fill('#ft-ai-input', 'How do Americans say this?');
      await press('#ft-ai-send-btn');
      await shows('main', 'Hello from the mock provider.');
      await shows('#ft-ai-thread-list', 'How do Americans say this?');
      await page.reload({ waitUntil: 'networkidle2' });
      await shows('main', 'Hello from the mock provider.');
      ok('AI Chat answers a question, lists the conversation at once, and still has it after a reload');

      /* ---------- Progress and Settings ---------- */
      await go('/history');
      assert.strictEqual(new URL(page.url()).pathname, '/progress', 'the old address still works');
      await shows('#progress-root .stat', '100%');
      assert.strictEqual(await page.$$eval('.practice-day', (all) => all.length), 7);
      await press('[data-range="30"]');
      await until(() => document.querySelectorAll('.practice-day').length === 30);
      ok('Progress shows the measured days and what was remembered');

      await go('/settings');
      await press('[data-choice="goal"] [data-value="30"]');
      await until(async () => (await (await fetch('/api/auth/me')).json()).user.dailyGoalMinutes === 30);
      await press('[data-choice="theme"] [data-value="dark"]');
      await page.select('#settings-ui-lang', 'ar');
      await until(() => document.documentElement.dir === 'rtl');
      await go('/');
      assert.deepStrictEqual(await page.evaluate(() => [document.documentElement.dir, document.documentElement.dataset.theme]), ['rtl', 'dark']);
      await shows('.home-goal h2', '30');
      await go('/settings');
      await page.select('#settings-ui-lang', 'en');
      ok('goal, theme and language are kept after a reload');

      await press('[data-settings-tab="storage"]');
      await press('[data-delete-lesson="lesson_journey"]');
      await press('#ft-confirm-accept-btn');
      await until(() => !document.querySelector('[data-lesson="lesson_journey"]') && document.querySelectorAll('.storage-list li').length === 3);
      await page.goBack();
      await until(() => location.pathname === '/settings' && document.querySelector('[data-choice="goal"]'));
      ok('a lesson can be deleted after a question, and Back works between the views');

      /* ---------- Leaving and coming back ---------- */
      await press('#open-account-btn');
      await press('#logout-btn');
      await until(async () => (await fetch('/api/home')).status === 401);
      await go('/');
      await page.waitForSelector('.home-intro h1');
      await go('/vocabulary');
      await press('#vocab-auth-gate-card [data-open-auth="login"]');
      await fill('#login-email', LEARNER.email);
      await fill('#login-password', LEARNER.password);
      await press('#login-form button[type="submit"]');
      await shows('.word-card', 'circle back');
      ok('signing out closes everything, signing in brings it back');
      db.close();
    },
    playRecording,
  );
});
