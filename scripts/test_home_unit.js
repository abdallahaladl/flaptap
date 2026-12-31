/** Home says only what is true: real records, plain rules, and headlines straight from their publishers. */
const assert = require('assert');
const { createRunner, load, startContentPlus, vid } = require('./fixtures/content_plus.js');

const Ledger = load('core/database/practice-ledger.js');
const { HomeService, chooseNextStep } = load('modules/home/home.service.js');
const { HomeDiscoveriesService, newestEntry } = load('modules/home/home.discoveries.service.js');
const { PhrasesService } = load('modules/phrases/phrases.service.js');
const { VocabularyService } = load('modules/vocabulary/vocabulary.service.js');

const { test, summary } = createRunner('Home');
const item = (title, date, link = 'https://example.test/a') =>
  `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>${date}</pubDate></item>`;

async function main() {
  const plus = await startContentPlus();
  const { app, sqlite, repo, service } = plus;
  const { db } = sqlite;
  ['new', 'busy', 'other'].forEach(plus.addUser);
  const home = new HomeService(sqlite, repo);
  const words = new VocabularyService(sqlite);

  await test('a new learner sees zeros, a week of empty days and where to start', () => {
    const view = home.overview('new');
    assert.deepStrictEqual(view.next, { kind: 'start' });
    assert.deepStrictEqual([view.dueWords, view.continue, view.newVideos], [0, [], []]);
    assert.deepStrictEqual([view.practice.todaySeconds, view.practice.streakDays, view.practice.measuredSince], [0, 0, '']);
    assert.strictEqual(view.practice.days.length, 7);
    assert(view.practice.days.every((day) => day.seconds === 0));
  });

  await test('the next step follows one order: due words, speaking, going on, something new', () => {
    const days = (listening, speaking) => [{ listening, speaking, recall: 0, seconds: listening + speaking }];
    const card = { kind: 'lesson', id: 'l1' };
    const video = { id: 'v1' };
    const pick = (facts) => chooseNextStep({ dueWords: 0, days: days(0, 0), continueCards: [], newVideos: [], ...facts }).kind;
    const all = { dueWords: 3, days: days(4000, 0), continueCards: [card], newVideos: [video] };
    assert.strictEqual(pick(all), 'review');
    assert.strictEqual(pick({ ...all, dueWords: 0 }), 'speak');
    assert.strictEqual(pick({ ...all, dueWords: 0, days: days(4000, 60) }), 'continue');
    assert.strictEqual(pick({ newVideos: [video] }), 'watch');
    assert.strictEqual(pick({}), 'start');
  });

  await test('a video left halfway is offered where it stopped, and nothing of another learner is', () => {
    service.importList('busy', { title: 'Course', videos: [1, 2].map((n) => ({ videoId: vid(n), title: `Lesson ${n}`, durationSeconds: 600 })) });
    service.saveProgress('busy', { videoId: vid(1), position: 300, duration: 600, ranges: [[0, 300]] });
    const view = home.overview('busy');
    assert.deepStrictEqual(view.continue.map((c) => [c.kind, c.title, c.secondsLeft, c.pct]), [['video', 'Lesson 1', 300, 50]]);
    assert.strictEqual(view.next.kind, 'continue');
    assert.deepStrictEqual(home.overview('other').continue, []);
  });

  await test('a word is due until it is reviewed or finished', () => {
    const word = words.save({ term: 'by and large', definition: 'mostly' }, { userId: 'busy' });
    db.prepare('UPDATE vocabulary_items SET next_review_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', word.id);
    assert.strictEqual(home.overview('busy').dueWords, 1);
    assert.deepStrictEqual(home.overview('busy').next, { kind: 'review', count: 1 });
    db.prepare('UPDATE vocabulary_items SET is_completed = 1 WHERE id = ?').run(word.id);
    assert.strictEqual(home.overview('busy').dueWords, 0);
  });

  await test('minutes on Home are the minutes of the ledger', () => {
    Ledger.addPractice(db, 'busy', { skill: 'listening', seconds: 120 });
    const { practice } = home.overview('busy');
    assert.strictEqual(practice.todaySeconds, 120);
    assert.strictEqual(practice.days.at(-1).listening, 120);
  });

  await test('a feed gives its newest entry that has a title, a date and an address', () => {
    const xml = `<rss>${item('Old', 'Mon, 28 Dec 2026 10:00:00 GMT')}${item('New &amp; true', 'Wed, 30 Dec 2026 10:00:00 GMT', 'https://example.test/b')}
      ${item('No date', 'soon')}${item('Bad address', 'Thu, 31 Dec 2026 10:00:00 GMT', 'javascript:alert(1)')}</rss>`;
    assert.deepStrictEqual(newestEntry(xml), { title: 'New & true', url: 'https://example.test/b', publishedAt: '2026-12-30T10:00:00.000Z' });
    assert.strictEqual(newestEntry('<html>Not a feed</html>'), null);
    const coded = newestEntry(item('It&#8217;s &#x201C;fine&#x201D; &#99999999;', 'Wed, 30 Dec 2026 10:00:00 GMT', 'https://example.test/?p=1&#038;utm=2'));
    assert.deepStrictEqual([coded.title, coded.url], ['It’s “fine” &#99999999;', 'https://example.test/?p=1&utm=2']);
  });

  await test('English today leaves out a silent feed, is asked for once, and stays off when live reads are off', async () => {
    let asked = 0;
    let isOff = false;
    const fetcher = {
      isLiveDisabled: () => isOff,
      getFeed: async (url) => {
        asked += 1;
        if (url.includes('npr')) throw new Error('down');
        return `<rss>${item(`From ${new URL(url).hostname}`, 'Wed, 30 Dec 2026 10:00:00 GMT')}</rss>`;
      },
    };
    const english = new HomeDiscoveriesService(fetcher);
    const start = Date.now();
    assert.deepStrictEqual((await english.list(start)).map((entry) => entry.kind), ['word', 'read']);
    await english.list(start + 60_000);
    assert.strictEqual(asked, 3, 'answers from memory within the pause');
    await english.list(start + 20 * 60_000);
    assert.strictEqual(asked, 4, 'only the silent feed is tried again');
    isOff = true;
    assert.deepStrictEqual(await new HomeDiscoveriesService(fetcher).list(), []);
    assert.strictEqual(asked, 4);
  });

  await test('the phrase library shows both stores, searches them, and keeps learners apart', () => {
    const now = new Date().toISOString();
    db.prepare('INSERT INTO american_extractor_notes (id, user_id, title, items_json, item_count, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      'n1', 'busy', 'A talk', JSON.stringify([{ term: 'circle back', meaning: 'return to it later', contextSentence: "Let's circle back." }, { term: 'ballpark', meaning: 'rough' }]), 2, now,
    );
    db.prepare(
      `INSERT INTO learning_library_items (id, user_id, domain_id, category_id, category_label, expression, canonical_key, slug_key, core_meaning, examples_json, created_at, updated_at)
       VALUES ('b1', 'busy', 'd', 'c', 'Fillers', 'you know what', 'k', 's', 'introduces a thought', ?, ?, ?)`,
    ).run(JSON.stringify([{ sentence: "You know what? Let's go." }]), now, now);
    const phrases = new PhrasesService(sqlite);
    const terms = (query, user = 'busy') => phrases.list(user, query).items.map((phrase) => phrase.term).sort();
    assert.deepStrictEqual(terms({}), ['ballpark', 'circle back', 'you know what']);
    assert.deepStrictEqual(terms({ origin: 'builder' }), ['you know what']);
    assert.deepStrictEqual(terms({ q: 'LATER' }), ['circle back']);
    assert.deepStrictEqual(terms({ q: '%' }), []);
    assert.deepStrictEqual(terms({}, 'other'), []);
    assert.strictEqual(phrases.list('busy', { origin: 'builder' }).items[0].example, "You know what? Let's go.");
    assert.deepStrictEqual([phrases.list('busy', { limit: 1 }).items.length, phrases.list('busy', { limit: 1 }).total], [1, 3]);
  });

  await app?.close?.();
  summary();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
