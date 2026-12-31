/** Practice is measured once, on the learner's own calendar, and never invented. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-practice-'));
process.env.FLAPTAP_SQLITE_PATH = path.join(dir, 'test.sqlite');
const dist = path.join(__dirname, '../backend/dist');
const { SqliteService } = require(`${dist}/core/database/sqlite.service`);
const Ledger = require(`${dist}/core/database/practice-ledger`);
const { PracticeService } = require(`${dist}/modules/practice/practice.service`);

const open = () => new SqliteService();
const addUser = (db, id, timeZone = '') =>
  db
    .prepare('INSERT INTO users (id, email, name, password_hash, created_at, time_zone) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, `${id}@flaptap.test`, id, 'x', new Date().toISOString(), timeZone);

try {
  const { db } = open();
  addUser(db, 'cairo', 'Africa/Cairo');
  addUser(db, 'la', 'America/Los_Angeles');

  // The same moment is a different day in Cairo and in Los Angeles.
  const lateEvening = new Date('2026-12-30T23:30:00Z');
  for (const user of ['cairo', 'la']) Ledger.addPractice(db, user, { skill: 'listening', seconds: 60 }, lateEvening);
  const dayOf = (user) => db.prepare('SELECT day FROM practice_days WHERE user_id = ?').get(user).day;
  assert.deepStrictEqual([dayOf('cairo'), dayOf('la')], ['2026-12-31', '2026-12-30']);

  // A streak survives until the day after the last practice is over.
  assert.strictEqual(Ledger.streakOf(['2026-12-28', '2026-12-29', '2026-12-30'], '2026-12-31'), 3);
  assert.strictEqual(Ledger.streakOf(['2026-12-28', '2026-12-29'], '2026-12-31'), 0);
  assert.strictEqual(Ledger.streakOf(['2026-12-31', '2027-01-01', '2026-12-29'], '2027-01-01'), 2);
  assert.strictEqual(Ledger.streakOf([], '2026-12-31'), 0);

  // Finished things without a time count for the streak and add no minutes.
  Ledger.addPractice(db, 'la', { skill: 'recall', items: 1 }, new Date('2026-12-31T20:00:00Z'));
  const la = Ledger.practiceSummary(db, 'la', new Date('2026-12-31T21:00:00Z'));
  assert.deepStrictEqual(la, { todaySeconds: 0, totalSeconds: 60, streakDays: 2, measuredSince: '2026-12-30' });
  assert.deepStrictEqual(
    Ledger.practiceDays(db, 'la', 3, new Date('2026-12-31T21:00:00Z')).map((d) => [d.day, d.listening, d.items]),
    [['2026-12-29', 0, 0], ['2026-12-30', 60, 0], ['2026-12-31', 0, 1]],
  );

  // A glance at a page does not earn a day; a full minute does.
  addUser(db, 'glance', 'UTC');
  const noon = new Date('2026-12-31T12:00:00Z');
  Ledger.addPractice(db, 'glance', { skill: 'recall', seconds: 2 }, noon);
  const glance = () => [Ledger.practiceSummary(db, 'glance', noon).streakDays, Ledger.practiceDays(db, 'glance', 1, noon)[0].counts];
  assert.deepStrictEqual(glance(), [0, false]);
  Ledger.addPractice(db, 'glance', { skill: 'listening', seconds: 58 }, noon);
  assert.deepStrictEqual(glance(), [1, true]);

  // A report never adds more than the time that really passed, from however many tabs.
  const practice = new PracticeService({ db });
  const start = Date.parse('2026-12-31T10:00:00Z');
  assert.strictEqual(practice.addTime('la', { listening: 30 }, start), 30);
  assert.strictEqual(practice.addTime('la', { listening: 30 }, start + 5_000), 5);
  assert.strictEqual(practice.addTime('la', { listening: 20, speaking: 10 }, start + 60_000), 30);
  assert.strictEqual(practice.addTime('la', { speaking: 9999, recall: 9999 }, start + 3_600_000), 90);
  assert.strictEqual(practice.addTime('la', { recall: -5, sleeping: 40 }, start + 7_200_000), 0);
  assert.throws(() => practice.setTimeZone('la', 'Mars/Base'), /Unknown time zone/);

  // Deleting a word removes its answers; clearing practice removes everything of one learner only.
  db.prepare("INSERT INTO vocabulary_items (id, user_id, term, definition, next_review_at, created_at) VALUES ('v1', 'la', 'gonna', 'd', 'now', 'now')").run();
  db.prepare("INSERT INTO review_events (user_id, item_id, rating, level_before, level_after, created_at) VALUES ('la', 'v1', 'good', 0, 1, 'now')").run();
  db.prepare("DELETE FROM vocabulary_items WHERE id = 'v1'").run();
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM review_events').get().n, 0);
  assert(Ledger.countPractice(db, 'la') > 0);
  Ledger.clearPractice(db, 'la');
  assert.deepStrictEqual([Ledger.countPractice(db, 'la'), Ledger.countPractice(db, 'cairo')], [0, 1]);

  // Older records become finished items with no time; recorded sessions keep theirs. It happens once.
  const log = db.prepare(
    'INSERT INTO practice_logs (id, user_id, lesson_id, mode, drills_count, duration_sec, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
  );
  log.run('p1', 'la', 'a', 'channels', 60, '2026-12-01T10:00:00Z');
  log.run('p2', 'la', 'b', 'channels', 60, '2026-12-01T11:00:00Z');
  log.run('p3', 'la', 'c', 'think_aloud', 95, '2026-12-02T11:00:00Z');
  db.exec('DROP TABLE practice_days');
  db.close();
  const rowsOf = (sqlite) =>
    sqlite.db.prepare("SELECT day, skill, seconds, items FROM practice_days WHERE user_id = 'la' ORDER BY day").all().map(Object.values);
  const expected = [['2026-12-01', 'listening', 0, 2], ['2026-12-02', 'speaking', 95, 1]];
  const second = open();
  assert.deepStrictEqual(rowsOf(second), expected);
  second.db.close();
  const third = open();
  assert.deepStrictEqual(rowsOf(third), expected, 'opening the database again must not add the old records twice');
  third.db.close();
  console.log('Practice: all checks passed.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
