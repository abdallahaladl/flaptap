import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'crypto';

/** What a stretch of practice trained. */
export type PracticeSkill = 'listening' | 'speaking' | 'recall';
export const PRACTICE_SKILLS: PracticeSkill[] = ['listening', 'speaking', 'recall'];

export interface PracticeEntry {
  skill: PracticeSkill;
  /** Measured time only. Leave it out when nobody measured it. */
  seconds?: number;
  /** Things finished: a video, a sentence, a card. */
  items?: number;
  /** Adds a line to the activity timeline. */
  event?: { mode: string; refId?: string };
}

export interface PracticeDay {
  day: string;
  listening: number;
  speaking: number;
  recall: number;
  seconds: number;
  items: number;
  /** Enough was done for the day to count towards the streak. */
  counts: boolean;
}

export interface PracticeSummary {
  todaySeconds: number;
  totalSeconds: number;
  streakDays: number;
  /** The first day with measured time, or '' before there is any. */
  measuredSince: string;
}

const DAY_MS = 86_400_000;
/** Opening a page is not practice: a day counts from one finished item or one full minute. */
const STREAK_SECONDS = 60;
const countsForStreak = (day: { seconds: number; items: number }) =>
  Number(day.items) > 0 || Number(day.seconds) >= STREAK_SECONDS;
const formatters = new Map<string, Intl.DateTimeFormat>();

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The calendar day of a moment where the learner lives, as YYYY-MM-DD. */
export function dayIn(timeZone: string, at: Date = new Date()): string {
  const zone = timeZone || 'UTC';
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(zone, formatter);
  }
  return formatter.format(at);
}

export function shiftDay(day: string, by: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY_MS).toISOString().slice(0, 10);
}

export function timeZoneOf(db: DatabaseSync, userId: string): string {
  const row = db.prepare('SELECT time_zone FROM users WHERE id = ?').get(userId) as { time_zone?: string } | undefined;
  return row?.time_zone || 'UTC';
}

/** The only way practice is written. Every feature reports here, so the totals always agree. */
export function addPractice(db: DatabaseSync, userId: string, entry: PracticeEntry, at: Date = new Date()): void {
  const seconds = Math.max(0, Math.round(Number(entry.seconds) || 0));
  const items = Math.max(0, Math.round(Number(entry.items) || 0));
  if (!userId || (!seconds && !items)) return;
  db.prepare(
    `INSERT INTO practice_days (user_id, day, skill, seconds, items) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, day, skill) DO UPDATE SET seconds = seconds + excluded.seconds, items = items + excluded.items`,
  ).run(userId, dayIn(timeZoneOf(db, userId), at), entry.skill, seconds, items);

  if (entry.event) {
    db.prepare(
      `INSERT INTO practice_logs (id, user_id, lesson_id, mode, drills_count, duration_sec, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(`pl_${randomUUID()}`, userId, entry.event.refId || '', entry.event.mode, items, seconds, at.toISOString());
  }
}

/** One entry per day from `from` to today, empty days included. */
export function practiceDays(db: DatabaseSync, userId: string, count: number, at: Date = new Date()): PracticeDay[] {
  const today = dayIn(timeZoneOf(db, userId), at);
  const from = shiftDay(today, 1 - count);
  const days = new Map<string, PracticeDay>();
  for (let i = 0; i < count; i++) {
    const day = shiftDay(from, i);
    days.set(day, { day, listening: 0, speaking: 0, recall: 0, seconds: 0, items: 0, counts: false });
  }
  const rows = db
    .prepare('SELECT day, skill, seconds, items FROM practice_days WHERE user_id = ? AND day >= ?')
    .all(userId, from) as Array<{ day: string; skill: PracticeSkill; seconds: number; items: number }>;
  for (const row of rows) {
    const day = days.get(row.day);
    if (!day) continue;
    day[row.skill] = Number(row.seconds);
    day.seconds += Number(row.seconds);
    day.items += Number(row.items);
    day.counts = countsForStreak(day);
  }
  return [...days.values()];
}

/** Days in a row with practice, up to today. Today still counts as open until it is over. */
export function streakOf(practised: Iterable<string>, today: string): number {
  const days = new Set(practised);
  let day = days.has(today) ? today : shiftDay(today, -1);
  let streak = 0;
  while (days.has(day)) {
    streak++;
    day = shiftDay(day, -1);
  }
  return streak;
}

export function practiceSummary(db: DatabaseSync, userId: string, at: Date = new Date()): PracticeSummary {
  const today = dayIn(timeZoneOf(db, userId), at);
  const rows = db
    .prepare('SELECT day, SUM(seconds) AS seconds, SUM(items) AS items FROM practice_days WHERE user_id = ? GROUP BY day ORDER BY day')
    .all(userId) as Array<{ day: string; seconds: number; items: number }>;
  return {
    todaySeconds: Number(rows.find((r) => r.day === today)?.seconds) || 0,
    totalSeconds: rows.reduce((sum, r) => sum + Number(r.seconds), 0),
    streakDays: streakOf(rows.filter(countsForStreak).map((r) => r.day), today),
    measuredSince: rows.find((r) => Number(r.seconds) > 0)?.day || '',
  };
}

const PRACTICE_TABLES = ['practice_days', 'practice_logs', 'review_events'];

export function countPractice(db: DatabaseSync, userId: string): number {
  return PRACTICE_TABLES.reduce(
    (sum, table) => sum + Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(userId)?.n),
    0,
  );
}

/** Forgets every minute, finished item and review answer. Returns how many records went. */
export function clearPractice(db: DatabaseSync, userId: string): number {
  return PRACTICE_TABLES.reduce(
    (sum, table) => sum + Number(db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId).changes),
    0,
  );
}

/**
 * Runs once, when the ledger table is created. Older records carried a flat 60 seconds
 * that nobody measured, so they count as finished items with no time. Think Aloud
 * sessions were timed by the recorder and keep their seconds.
 */
export function importPracticeLogs(db: DatabaseSync): void {
  db.exec(`
    INSERT INTO practice_days (user_id, day, skill, seconds, items)
    SELECT p.user_id, substr(p.created_at, 1, 10),
           CASE p.mode WHEN 'channels' THEN 'listening' ELSE 'speaking' END,
           SUM(CASE WHEN p.mode = 'think_aloud' THEN p.duration_sec ELSE 0 END),
           COUNT(*)
    FROM practice_logs p JOIN users u ON u.id = p.user_id
    GROUP BY 1, 2, 3;
  `);
}
