import { BadRequestException, Injectable } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import {
  PRACTICE_SKILLS,
  PracticeSkill,
  addPractice,
  isTimeZone,
  practiceDays,
  practiceSummary,
  timeZoneOf,
} from '../../core/database/practice-ledger';

/** One report may cover at most this much, even after a long silence. */
const MAX_REPORT_SEC = 90;

@Injectable()
export class PracticeService {
  /** Up to when each learner's time is already counted. Two open tabs cannot fill the same minute twice. */
  private readonly countedUntil = new Map<string, number>();

  constructor(private readonly sqlite: SqliteService) {}

  /** Adds the seconds each skill was used, together never more than really passed since the last report. */
  addTime(userId: string, report: Partial<Record<PracticeSkill, unknown>>, now = Date.now()): number {
    let left = Math.min(MAX_REPORT_SEC, (now - (this.countedUntil.get(userId) ?? 0)) / 1000);
    let counted = 0;
    for (const skill of PRACTICE_SKILLS) {
      const seconds = Math.round(Math.min(Math.max(0, Number(report?.[skill]) || 0), left));
      if (seconds <= 0) continue;
      addPractice(this.sqlite.db, userId, { skill, seconds }, new Date(now));
      left -= seconds;
      counted += seconds;
    }
    if (counted) this.countedUntil.set(userId, now);
    return counted;
  }

  setTimeZone(userId: string, timeZone: unknown): void {
    if (!isTimeZone(timeZone)) throw new BadRequestException('Unknown time zone.');
    this.sqlite.db.prepare('UPDATE users SET time_zone = ? WHERE id = ?').run(timeZone, userId);
  }

  summary(userId: string) {
    return { ...practiceSummary(this.sqlite.db, userId), timeZone: timeZoneOf(this.sqlite.db, userId) };
  }

  /** How often saved words came back right, over the last days. */
  recall(userId: string, days: number, now = Date.now()) {
    const row = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS answers, SUM(rating != 'again') AS remembered
         FROM review_events WHERE user_id = ? AND created_at >= ?`,
      )
      .get(userId, new Date(now - days * 86_400_000).toISOString());
    return { answers: Number(row?.answers) || 0, remembered: Number(row?.remembered) || 0 };
  }

  days(userId: string, count: unknown) {
    return practiceDays(this.sqlite.db, userId, Math.max(1, Math.min(371, Math.round(Number(count) || 7))));
  }
}
