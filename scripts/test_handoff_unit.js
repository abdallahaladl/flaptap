/** Playroom is the only player of the site: every page hands off to it, and a stored file opens without a new request. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const DIST = path.join(ROOT, 'backend/dist');

/* ---- The address ---- */
const window = { location: { search: '' } };
window.window = window;
const context = vm.createContext(Object.assign(window, { URLSearchParams }));
for (const file of ['shell/routes.js', 'playroom/open.js']) vm.runInContext(fs.readFileSync(path.join(FRONTEND, file), 'utf8'), context);
const { url, arrival } = window.FlaptapPlayroom;
const plain = (value) => JSON.parse(JSON.stringify(value));

assert.strictEqual(url({ lessonId: 'l 1' }), '/studio?id=l+1');
assert.strictEqual(url({ lessonId: 'l1', url: 'https://x.test/a', video: 'v1', from: 'home' }), '/studio?id=l1&video=v1&from=home');
assert.strictEqual(url({ url: 'https://x.test/a?b=1&c=2', force: true }), '/studio?url=https%3A%2F%2Fx.test%2Fa%3Fb%3D1%26c%3D2&force=1');
assert.strictEqual(url({ sourceId: 's1', at: 0 }), '/studio?source=s1&t=0', 'the first second is a place too');
assert.strictEqual(url({ lessonId: 'l1', from: 'playroom' }), '/studio?id=l1');

/* ---- The way back ---- */
const back = (query) => plain(arrival(`?${query}`).back);
assert.deepStrictEqual(back(''), { path: '/playroom', title: 'Playroom' });
assert.deepStrictEqual(back('from=vocabulary'), { path: '/vocabulary', title: 'Vocabulary' });
assert.deepStrictEqual(back('from=american-extractor&back=%2Fextractor%2Flibrary%2Fn1'), { path: '/extractor/library/n1', title: 'Phrase Miner' });
assert.deepStrictEqual(back('from=plus'), { path: '/max', title: 'Content Max' }, 'old names still work');
for (const bad of ['https://evil.test/vocabulary', '//evil.test', '/\\evil.test', 'javascript:alert(1)', '/nowhere']) {
  assert.match(back(`from=home&back=${encodeURIComponent(bad)}`).path, /^\/(?![/\\])/, `${bad} never leaves the site`);
  assert(!back(`from=home&back=${encodeURIComponent(bad)}`).path.includes('evil'), bad);
}

/* ---- No other page plays media ---- */
const files = fs.readdirSync(FRONTEND, { recursive: true }).filter((file) => /\.(js|html)$/.test(file));
const PLAYS = /YT\.Player|new Audio\(|<audio\b|<video\b|createElement\(['"](audio|video)|youtube(-nocookie)?\.com\/embed/;
const ALLOWED = [/^studio\.(js|html)$/, /^think-aloud\/practice-page\.js$/]; // The second one shows the camera while recording.
for (const file of files) {
  const text = fs.readFileSync(path.join(FRONTEND, file), 'utf8');
  if (!ALLOWED.some((rule) => rule.test(file))) assert(!PLAYS.test(text), `${file} plays media itself. Hand off with FlaptapPlayroom instead.`);
  if (file !== path.join('playroom', 'open.js')) assert(!/\/studio\?/.test(text), `${file} builds the address itself. Use FlaptapPlayroom.url.`);
}

/* ---- Media that a feature already stored ---- */
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-handoff-'));
process.env.FLAPTAP_SQLITE_PATH = path.join(work, 'db.sqlite');
const load = (file) => require(path.join(DIST, file));
const { SqliteService } = load('core/database/sqlite.service.js');
const { HistoryRepository } = load('core/database/history.repository.js');
const { SharedSourcesRepository } = load('modules/shared-sources/shared-sources.repository.js');
const { SharedSourcesService } = load('modules/shared-sources/shared-sources.service.js');
const { PlayroomService } = load('modules/playroom/playroom.service.js');
const sqlite = new SqliteService();
for (const id of ['u1', 'u2']) {
  sqlite.db.prepare('INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(id, `${id}@unit.test`, id, 'x', new Date().toISOString());
}
const history = new HistoryRepository(sqlite);
const sources = new SharedSourcesService(new SharedSourcesRepository(sqlite), sqlite);
const untouchable = new Proxy({}, { get: (_, name) => () => assert.fail(`${String(name)} must not run for a stored file`) });
const playroom = new PlayroomService(history, untouchable, untouchable, untouchable, untouchable, untouchable, sources, untouchable, untouchable);
const stored = (key, extra) =>
  sources.upsert('u1', {
    sourceKey: key, sourceType: 'audio', title: 'A talk', creator: 'Me', sourceUrl: '', sourceLabel: 'Uploaded audio', mimeType: 'audio/mpeg', fileName: 'talk.mp3',
    hasAudio: true, hasVideo: false, mediaKind: 'audio', mediaId: 'talk.mp3', durationSeconds: 9, sourceMeta: {},
    transcriptText: 'We circle back soon. That works for me.',
    segments: [{ startSec: 0.5, endSec: 3, text: 'We circle back soon.' }, { startSec: 4, endSec: 8, text: 'That works for me.' }],
    ...extra,
  });

const source = stored('file:talk');
const lesson = playroom.openSource(source.id, { userId: 'u1' });
assert.deepStrictEqual(
  [lesson.title, lesson.media.mediaKind, lesson.media.streamUrl, lesson.sentences.map((s) => s.text)],
  ['A talk', 'audio', '/api/sources/media/talk.mp3', ['We circle back soon.', 'That works for me.']],
);
assert.strictEqual(playroom.openSource(source.id, { userId: 'u1' }).id, lesson.id, 'opening it again gives the same lesson');
assert.throws(() => playroom.openSource(source.id, { userId: 'u2' }), /no audio or video/, 'a source belongs to one person');
assert.throws(() => playroom.openSource(stored('text:page', { mediaKind: 'none' }).id, { userId: 'u1' }), /no audio or video/);
assert.throws(() => playroom.openSource(stored('file:bare', { segments: [] }).id, { userId: 'u1' }), /has no times/);

sqlite.onModuleDestroy?.();
fs.rmSync(work, { recursive: true, force: true });
console.log('Hand-off: all checks passed.');
