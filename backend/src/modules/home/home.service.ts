import { Injectable } from '@nestjs/common';
import { PracticeDay, practiceDays, practiceSummary } from '../../core/database/practice-ledger';
import { SqliteService } from '../../core/database/sqlite.service';
import { ContentPlusRepository } from '../content-plus/content-plus.repository';
import { VideoCard } from '../content-plus/content-plus.types';
import { ContinueCard, HomeOverview, NewVideo, NextStep } from './home.types';

const CONTINUE_CARDS = 6;
const NEW_VIDEOS = 8;
const NEW_FOR_DAYS = 21;
/** Listening this long in a week without speaking is worth a nudge. */
const LISTENED_ENOUGH_SEC = 30 * 60;

/** Chooses the next step by plain rules, so the reason shown is the reason used. */
export function chooseNextStep(facts: {
  dueWords: number;
  days: PracticeDay[];
  continueCards: ContinueCard[];
  newVideos: NewVideo[];
}): NextStep {
  if (facts.dueWords > 0) return { kind: 'review', count: facts.dueWords };
  const listened = facts.days.reduce((sum, day) => sum + day.listening, 0);
  const spoken = facts.days.reduce((sum, day) => sum + day.speaking, 0);
  if (listened >= LISTENED_ENOUGH_SEC && spoken === 0) return { kind: 'speak', listenedMinutes: Math.round(listened / 60) };
  if (facts.continueCards[0]) return { kind: 'continue', card: facts.continueCards[0] };
  if (facts.newVideos[0]) return { kind: 'watch', video: facts.newVideos[0] };
  return { kind: 'start' };
}

/** Everything on Home that belongs to the learner. Reads the database only: no network, no AI. */
@Injectable()
export class HomeService {
  constructor(
    private readonly sqlite: SqliteService,
    private readonly videos: ContentPlusRepository,
  ) {}

  overview(userId: string, now: Date = new Date()): HomeOverview {
    const days = practiceDays(this.sqlite.db, userId, 7, now);
    const teachers = new Map(this.videos.listSources(userId).map((source) => [source.id, source.creator || source.title]));
    const continueCards = this.continueCards(userId, teachers);
    const newVideos = this.newVideos(userId, teachers, now);
    const user = this.sqlite.db.prepare('SELECT daily_goal_minutes FROM users WHERE id = ?').get(userId);
    const due = this.sqlite.db
      .prepare('SELECT COUNT(*) AS n FROM vocabulary_items WHERE user_id = ? AND is_completed = 0 AND next_review_at <= ?')
      .get(userId, now.toISOString());
    const dueWords = Number(due?.n) || 0;
    return {
      practice: { ...practiceSummary(this.sqlite.db, userId, now), days },
      goalMinutes: Number(user?.daily_goal_minutes) || 15,
      dueWords,
      next: chooseNextStep({ dueWords, days, continueCards, newVideos }),
      continue: continueCards,
      newVideos,
    };
  }

  private continueCards(userId: string, teachers: Map<string, string>): ContinueCard[] {
    const videos = this.videos.lastWatched(userId, CONTINUE_CARDS).map((card) => this.videoToContinue(card, teachers));
    // A video that is also a lesson is one thing to go on with.
    const lessonIds = new Set(videos.map((card) => card.lessonId).filter(Boolean));
    const lessons = this.startedLessons(userId).filter((card) => !lessonIds.has(card.id));
    return [...videos, ...lessons, ...this.startedGuides(userId)]
      .sort((a, b) => b.studiedAt.localeCompare(a.studiedAt))
      .slice(0, CONTINUE_CARDS);
  }

  private videoToContinue(card: VideoCard, teachers: Map<string, string>): ContinueCard {
    return {
      kind: 'video',
      id: card.id,
      title: card.title,
      creator: teachers.get(card.sourceId) || card.platform,
      thumbnailUrl: card.thumbnailUrl,
      videoId: card.videoId,
      url: card.url,
      lessonId: card.lessonId,
      secondsLeft: card.durationSeconds ? Math.max(0, Math.round(card.durationSeconds * (1 - card.watchedPct / 100))) : 0,
      done: 0,
      total: 0,
      pct: card.watchedPct,
      studiedAt: card.studiedAt,
    };
  }

  private startedLessons(userId: string): ContinueCard[] {
    return this.sqlite.db
      .prepare(
        `SELECT id, title, creator, thumbnail_url, video_id, source_url, completed_items_count AS done, total_items_count AS total, updated_at
         FROM lessons WHERE user_id = ? AND is_completed = 0 AND completed_items_count > 0
         ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(userId, CONTINUE_CARDS)
      .map((row) => this.setToContinue('lesson', row));
  }

  private startedGuides(userId: string): ContinueCard[] {
    return this.sqlite.db
      .prepare(
        `SELECT * FROM (
           SELECT id, title, creator, item_count AS total, COALESCE(NULLIF(updated_at, ''), created_at) AS updated_at,
                  COALESCE(json_array_length(completion_json, '$.items'), 0) AS done
           FROM american_extractor_notes WHERE user_id = ? AND is_completed = 0
         ) WHERE done > 0 AND done < total ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(userId, CONTINUE_CARDS)
      .map((row) => this.setToContinue('guide', row));
  }

  private setToContinue(kind: 'lesson' | 'guide', row: Record<string, any>): ContinueCard {
    const done = Number(row.done) || 0;
    const total = Number(row.total) || 0;
    return {
      kind,
      id: String(row.id),
      title: String(row.title),
      creator: String(row.creator || ''),
      thumbnailUrl: String(row.thumbnail_url || ''),
      videoId: String(row.video_id || ''),
      url: String(row.source_url || ''),
      lessonId: kind === 'lesson' ? String(row.id) : '',
      secondsLeft: 0,
      done,
      total,
      pct: total ? Math.round((done / total) * 100) : 0,
      studiedAt: String(row.updated_at || ''),
    };
  }

  private newVideos(userId: string, teachers: Map<string, string>, now: Date): NewVideo[] {
    const since = new Date(now.getTime() - NEW_FOR_DAYS * 86_400_000).toISOString();
    return this.videos.newVideos(userId, since, NEW_VIDEOS).map((card) => ({
      id: card.id,
      title: card.title,
      creator: teachers.get(card.sourceId) || card.platform,
      thumbnailUrl: card.thumbnailUrl,
      videoId: card.videoId,
      url: card.url,
      lessonId: card.lessonId,
      durationSeconds: card.durationSeconds,
      publishedAt: card.publishedAt,
    }));
  }
}
