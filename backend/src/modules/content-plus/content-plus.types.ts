export type QueueDirection = 'newest_first' | 'oldest_first';

export type ContentScope = 'videos' | 'shorts' | 'live' | 'all' | 'playlist' | 'collection' | 'feed';

/** The parts of a YouTube channel that can be followed on their own. */
export type ChannelScope = 'videos' | 'shorts' | 'live' | 'all';

export type CollectionKind = 'playlist' | 'course' | 'podcast';

export type SourceKind = 'channel' | CollectionKind | 'list' | 'feed';

export type ListType =
  | 'playlist'
  | 'uploads'
  | 'shorts'
  | 'videos'
  | 'live'
  | 'popular'
  | 'favorites'
  | 'album'
  | 'mix'
  | 'watch_later'
  | 'liked'
  | 'history'
  | 'saved'
  | 'custom';

export type VideoStatus = 'new' | 'progress' | 'done';

export interface VideoCard {
  id: string;
  sourceId: string;
  videoId: string;
  url: string;
  title: string;
  thumbnailUrl: string;
  isShort: boolean;
  platform: string;
  /** 0 when unknown. */
  durationSeconds: number;
  /** Empty when unknown. */
  publishedAt: string;
  order: number;
  status: VideoStatus;
  watchedPct: number;
  positionSeconds: number;
  isFresh: boolean;
  isUpNext: boolean;
  lessonId: string;
  notes: string;
  /** Empty until it was opened. */
  studiedAt: string;
}

export interface Totals {
  videos: number;
  done: number;
  inProgress: number;
  remaining: number;
  fresh: number;
  secondsTotal: number;
  secondsWatched: number;
  secondsLeft: number;
  completionPct: number;
}

export interface SyncState {
  state: 'idle' | 'running' | 'paused' | 'error';
  error: string;
  addedCount: number;
  totalVideos: number;
}

/** What the database knows about a source; the public `Source` is built from it. */
export interface SourceRecord {
  id: string;
  userId: string;
  presetId: string;
  title: string;
  handle: string;
  creator: string;
  platform: string;
  kind: SourceKind;
  contentScope: ContentScope;
  listType: ListType | '';
  sourceUrl: string;
  avatarUrl: string;
  youtubeChannelId: string;
  isPinned: boolean;
  queueDirection: QueueDirection;
  canSync: boolean;
  fullyRead: boolean;
  /** Where an interrupted first read goes on. */
  resumeToken: string;
  checkSignature: string;
  lastSyncedAt: string;
  lastCheckedAt: string;
}

export interface Source {
  id: string;
  title: string;
  handle: string;
  platform: string;
  kind: SourceKind;
  contentScope: ContentScope;
  listType: ListType | '';
  sourceUrl: string;
  avatarUrl: string;
  teacher: { key: string; name: string; avatarUrl: string };
  isPinned: boolean;
  queueDirection: QueueDirection;
  canSync: boolean;
  status: VideoStatus;
  totals: Totals;
  upNext: VideoCard | null;
  lastSyncedAt: string;
  lastCheckedAt: string;
  sync: SyncState;
}

/** A video on its way into a source. Unknown facts stay empty instead of being guessed. */
export interface VideoEntry {
  videoKey: string;
  videoId: string;
  url: string;
  platform: string;
  isShort: boolean;
  title: string;
  description: string;
  thumbnailUrl: string;
  durationSeconds: number;
  publishedAt: string;
}

export interface VideoInput {
  url: string;
  title?: string;
  description?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  publishedAt?: string;
  isShort?: boolean;
}

export interface CollectionRef {
  listId: string;
  kind: CollectionKind;
  title: string;
  count: number | null;
  thumbnailUrl: string;
  url: string;
}

export interface CollectionCard extends CollectionRef {
  followedId: string;
  totals?: Totals;
}

export type InspectionKind =
  | 'channel'
  | CollectionKind
  | 'video'
  | 'short'
  | 'feed'
  | 'private_list'
  | 'unsupported';

export interface InspectionOption {
  key: ChannelScope | 'list' | 'feed';
  label: string;
  count: number | null;
  followedId: string;
}

export interface Inspection {
  kind: InspectionKind;
  title: string;
  creator: string;
  avatarUrl: string;
  url: string;
  message: string;
  options: InspectionOption[];
  collections: CollectionCard[];
  hasMoreCollections: boolean;
}

export interface ProgressRecord {
  videoKey: string;
  videoId: string;
  status: VideoStatus;
  watchedPct: number;
  positionSeconds: number;
  done: boolean;
}

export interface ProgressReport {
  videoId?: string;
  url?: string;
  position?: number;
  duration?: number;
  ranges?: Array<[number, number]>;
  sourceId?: string;
}

export interface FollowItem {
  url: string;
  scope?: ChannelScope;
  kind?: CollectionKind;
  title?: string;
}

export interface ImportListDto {
  /** Set to refresh an existing imported list instead of creating one. */
  sourceId?: string;
  listType?: ListType;
  title?: string;
  videos: Array<{ videoId: string; title?: string; durationSeconds?: number; isShort?: boolean }>;
}

export interface VideoQuery {
  status?: string;
  q?: string;
  page?: number;
  limit?: number;
  sort?: string;
  /** Row id of a video; the page that holds it is returned. */
  around?: string;
}
