import { PracticeDay, PracticeSummary } from '../../core/database/practice-ledger';

/** Something the learner started and can go on with. */
export interface ContinueCard {
  kind: 'video' | 'lesson' | 'guide';
  /** The Content Plus row, the lesson or the study guide. */
  id: string;
  title: string;
  creator: string;
  thumbnailUrl: string;
  videoId: string;
  url: string;
  lessonId: string;
  /** Seconds left of a video; 0 when unknown or not a video. */
  secondsLeft: number;
  done: number;
  total: number;
  pct: number;
  studiedAt: string;
}

export interface NewVideo {
  id: string;
  title: string;
  creator: string;
  thumbnailUrl: string;
  videoId: string;
  url: string;
  lessonId: string;
  durationSeconds: number;
  publishedAt: string;
}

/** The one thing worth doing now, and why. The page turns it into words. */
export type NextStep =
  | { kind: 'review'; count: number }
  | { kind: 'speak'; listenedMinutes: number }
  | { kind: 'continue'; card: ContinueCard }
  | { kind: 'watch'; video: NewVideo }
  | { kind: 'start' };

export interface HomeOverview {
  practice: PracticeSummary & { days: PracticeDay[] };
  goalMinutes: number;
  dueWords: number;
  next: NextStep;
  continue: ContinueCard[];
  newVideos: NewVideo[];
}

export type DiscoveryKind = 'word' | 'listen' | 'read';

/** A headline from a public feed: only its title, date and address are kept. */
export interface Discovery {
  kind: DiscoveryKind;
  source: string;
  title: string;
  url: string;
  publishedAt: string;
}
