import { Injectable } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { ProgressRecord, VideoStatus } from './content-plus.types';

type Range = [number, number];

const DONE_AT_PCT = 90;
const MAX_RANGES = 200;
/** Playhead readings are a moment apart, so ranges this close belong together. */
const JOIN_GAP_SEC = 0.5;

/** Joins ranges into a sorted list without overlaps. */
export function mergeRanges(ranges: Range[]): Range[] {
  const merged: Range[] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1] + JOIN_GAP_SEC) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  if (merged.length <= MAX_RANGES) return merged;
  // Dropping the shortest ones can only make progress a little lower, never too high.
  const longest = [...merged].sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, MAX_RANGES);
  return longest.sort((a, b) => a[0] - b[0]);
}

const sumRanges = (ranges: Range[]) => ranges.reduce((sum, [a, b]) => sum + b - a, 0);

function cleanRanges(raw: unknown, duration: number): Range[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((range) => (Array.isArray(range) ? [Number(range[0]), Number(range[1])] : [NaN, NaN]) as Range)
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b))
    .map(([a, b]) => [Math.max(0, a), duration > 0 ? Math.min(duration, b) : b] as Range)
    .filter(([a, b]) => b > a);
}

export function statusOf(done: boolean, watchedPct: number, positionSec: number): VideoStatus {
  if (done) return 'done';
  return watchedPct >= 1 || positionSec >= 3 ? 'progress' : 'new';
}

/** The same rule as `statusOf`, for filtering and counting in SQL. `p` is `video_progress`. */
export const STATUS_SQL = `CASE WHEN p.done = 1 THEN 'done'
  WHEN p.watched_pct >= 1 OR p.position_sec >= 3 THEN 'progress' ELSE 'new' END`;

/** One truth per learner and video, however many sources hold the video. */
@Injectable()
export class ContentPlusProgressRepository {
  constructor(private readonly sqlite: SqliteService) {}

  private row(userId: string, videoKey: string): Record<string, any> | undefined {
    return this.sqlite.db
      .prepare('SELECT * FROM video_progress WHERE user_id = ? AND video_key = ?')
      .get(userId, videoKey) as Record<string, any> | undefined;
  }

  public find(userId: string, videoKey: string): ProgressRecord | null {
    const row = this.row(userId, videoKey);
    if (!row) return null;
    const done = Number(row.done) === 1;
    const watchedPct = Number(row.watched_pct);
    const positionSeconds = Number(row.position_sec);
    return { videoKey, videoId: String(row.video_id), status: statusOf(done, watchedPct, positionSeconds), watchedPct, positionSeconds, done };
  }

  private write(userId: string, videoKey: string, videoId: string, patch: Record<string, string | number>): void {
    const values: Record<string, string | number> = { ...patch, updated_at: new Date().toISOString() };
    const columns = Object.keys(values);
    this.sqlite.db
      .prepare(
        `INSERT INTO video_progress (user_id, video_key, video_id, ${columns.join(', ')})
         VALUES (?, ?, ?, ${columns.map(() => '?').join(', ')})
         ON CONFLICT(user_id, video_key) DO UPDATE SET ${columns.map((c) => `${c} = excluded.${c}`).join(', ')}`,
      )
      .run(userId, videoKey, videoId, ...Object.values(values));
  }

  /** Adds what was played. A video becomes done by itself only at the moment it crosses 90 %. */
  public record(
    userId: string,
    video: { videoKey: string; videoId: string },
    report: { position?: unknown; duration?: unknown; ranges?: unknown },
  ): ProgressRecord & { justCompleted: boolean } {
    const row = this.row(userId, video.videoKey);
    const stored = JSON.parse(row?.ranges_json || '[]') as Range[];
    const reported = Number(report.duration) || 0;
    // An advert reports its own short length; what was already watched proves the video is longer.
    const lastWatched = stored.length ? stored[stored.length - 1][1] : 0;
    const duration = reported > 0 ? Math.max(reported, lastWatched) : Number(row?.duration_sec) || 0;
    const ranges = mergeRanges([...stored, ...cleanRanges(report.ranges, duration)]);
    const watchedSec = sumRanges(ranges);
    const watchedPct = duration > 0 ? Math.min(100, Math.floor((watchedSec / duration) * 100)) : 0;
    const position = Math.max(0, Math.min(Number(report.position) || 0, duration || Infinity));

    const wasDone = Number(row?.done) === 1;
    const justCompleted = !wasDone && watchedPct >= DONE_AT_PCT && (Number(row?.watched_pct) || 0) < DONE_AT_PCT;
    const now = new Date().toISOString();
    this.write(userId, video.videoKey, video.videoId, {
      position_sec: position,
      duration_sec: duration,
      ranges_json: JSON.stringify(ranges.map(([a, b]) => [Number(a.toFixed(2)), Number(b.toFixed(2))])),
      watched_sec: watchedSec,
      watched_pct: watchedPct,
      first_watched_at: String(row?.first_watched_at || now),
      last_watched_at: now,
      ...(justCompleted ? { done: 1, done_source: 'auto', done_at: now } : {}),
    });
    return { ...this.find(userId, video.videoKey)!, justCompleted };
  }

  /** Returns true when the video was not done before. */
  public setDone(userId: string, video: { videoKey: string; videoId: string }, done: boolean): boolean {
    const wasDone = Number(this.row(userId, video.videoKey)?.done) === 1;
    if (wasDone === done) return false;
    this.write(userId, video.videoKey, video.videoId, {
      done: done ? 1 : 0,
      done_source: done ? 'manual' : '',
      done_at: done ? new Date().toISOString() : '',
    });
    return done;
  }

  public annotate(userId: string, video: { videoKey: string; videoId: string }, patch: { notes?: string; lessonId?: string }): void {
    this.write(userId, video.videoKey, video.videoId, {
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.lessonId !== undefined ? { lesson_id: patch.lessonId } : {}),
    });
  }

  /** Clears what was watched but keeps the row, its notes, and its lesson. */
  public resetSource(userId: string, sourceId: string): number {
    const res = this.sqlite.db
      .prepare(
        `UPDATE video_progress
         SET position_sec = 0, ranges_json = '[]', watched_sec = 0, watched_pct = 0, done = 0, done_source = '',
             done_at = '', first_watched_at = '', last_watched_at = '', updated_at = ?
         WHERE user_id = ? AND video_key IN (SELECT video_key FROM channel_videos WHERE channel_id = ? AND user_id = ?)`,
      )
      .run(new Date().toISOString(), userId, sourceId, userId);
    return Number(res.changes);
  }

  /** A finished video counts as practice and feeds the daily streak. */
  public recordPractice(userId: string, videoKey: string): void {
    const now = new Date().toISOString();
    const { db } = this.sqlite;
    db.prepare(
      `INSERT INTO practice_logs (id, user_id, lesson_id, mode, drills_count, duration_sec, created_at)
       VALUES ('pl_' || lower(hex(randomblob(7))), ?, ?, 'channels', 1, 60, ?)`,
    ).run(userId, videoKey, now);
    const today = now.slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    db.prepare(
      `UPDATE users SET streak_days = CASE WHEN last_practice_date = ? THEN streak_days + 1 ELSE 1 END, last_practice_date = ?
       WHERE id = ? AND COALESCE(last_practice_date, '') != ?`,
    ).run(yesterday, today, userId, today);
  }
}
