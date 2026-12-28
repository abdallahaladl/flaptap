export type ChannelQueueDirection = 'newest_first' | 'oldest_first';

export type ChannelContentScope = 'shorts' | 'videos' | 'all' | 'playlist' | 'collection' | 'feed';

/** `playlist` follows a live YouTube list; `collection` is a list imported by the learner. */
export type ChannelSourceKind = 'creator' | 'playlist' | 'collection';

export type ChannelListType =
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
  | 'custom';

export type ChannelVideoStatus = 'new' | 'progress' | 'done';

export type ChannelReviewItemKind =
  | 'idiom'
  | 'phrasal_verb'
  | 'expression'
  | 'slang'
  | 'word'
  | 'sentence';

export type ChannelReviewStatus = '' | 'pending' | 'running' | 'ready' | 'failed';

export type ChannelReviewMasteryRating = 'again' | 'hard' | 'good' | 'easy';

export interface ChannelReviewExample {
  en: string;
  tr: string;
}

export type ChannelSyncStatus = 'idle' | 'running' | 'done' | 'paused' | 'error';

export interface ChannelSyncState {
  state: ChannelSyncStatus;
  pagesFetched: number;
  addedCount: number;
  /** Videos dropped because they left the followed playlist. */
  removedCount?: number;
  totalVideos: number;
  hasMore: boolean;
  error: string;
  startedAt: string;
  updatedAt: string;
}

export interface ChannelReviewItem {
  id: string;
  kind: ChannelReviewItemKind;
  text: string;
  ipa: string;
  meaning: string;
  translation: string;
  usageNote: string;
  focusTip: string;
  contextSentence: string;
  examples: ChannelReviewExample[];
  register: string;
  masteryLevel: number;
  reviewCount: number;
  lastReviewedAt: string;
  nextReviewAt: string;
  userNote: string;
  isFavorite: boolean;
  tags: string[];
  startSec: number;
  endSec: number;
  source: string;
  createdAt: string;
  channelId: string;
  channelTitle: string;
  channelHandle: string;
  channelPlatform: string;
  channelAccentColor: string;
  channelAvatarUrl: string;
  videoId: string;
  videoTitle: string;
  videoOrderNumber: number;
  videoDurationSeconds: number;
  youtubeVideoId: string;
  videoSourceUrl: string;
}

export interface ChannelReviewSeed {
  kind: ChannelReviewItemKind;
  text: string;
  ipa?: string;
  meaning?: string;
  translation?: string;
  usageNote?: string;
  focusTip?: string;
  contextSentence?: string;
  examples?: ChannelReviewExample[];
  register?: string;
  userNote?: string;
  isFavorite?: boolean;
  tags?: string[];
  startSec?: number;
  endSec?: number;
  source?: string;
}

export interface ChannelReviewSummary {
  totalItems: number;
  dueCount: number;
  masteredCount: number;
  totalReviews: number;
  minReviewCount: number;
  maxReviewCount: number;
  avgReviewCount: number;
  lowestTierCount: number;
  reviewedTodayCount: number;
  favoritesCount: number;
  byKind: Record<ChannelReviewItemKind, number>;
  completedVideos: number;
  /** Completed Shorts that already have AI review items. */
  preparedVideos: number;
  /** Extraction jobs currently pending or running. */
  pendingVideos: number;
  platforms: Array<{ platform: string; itemCount: number }>;
  channels: Array<{
    id: string;
    title: string;
    handle: string;
    platform: string;
    accentColor: string;
    avatarUrl: string;
    itemCount: number;
  }>;
}

export interface ChannelReviewListResult {
  summary: ChannelReviewSummary;
  items: ChannelReviewItem[];
  pagination: { page: number; limit: number; totalItems: number; totalPages: number };
}

export type ChannelCategory =
  | 'accent'
  | 'vocabulary'
  | 'slang'
  | 'camera'
  | 'pronunciation'
  | 'tech';

export type ChannelDrillItemKind = 'word' | 'stage';

export interface ChannelVideoDrillItem {
  id: string;
  kind: ChannelDrillItemKind;
  term: string;
  ipa: string;
  partOfSpeech: string;
  translation: string;
  definition: string;
  contextSentence: string;
  coachTip: string;
  completed: boolean;
}

export interface ChannelVideoRecord {
  id: string;
  channelId: string;
  userId: string;
  videoKey: string;
  videoId: string;
  sourceUrl: string;
  platform: string;
  isShort: boolean;
  positionIndex: number;
  queueOrderNumber: number;
  isUpNext: boolean;
  title: string;
  description: string;
  thumbnailUrl: string;
  durationSeconds: number;
  publishedAt: string;
  items: ChannelVideoDrillItem[];
  wordsCount: number;
  stagesCount: number;
  totalItems: number;
  completedItems: number;
  progressPct: number;
  status: ChannelVideoStatus;
  notes: string;
  linkedLessonId: string;
  practicedCount: number;
  lastPracticedAt: string;
  reviewStatus: ChannelReviewStatus;
  reviewCount: number;
  reviewedAt: string;
  reviewPreview?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ChannelQueueMapSegment {
  segmentIndex: number;
  startOrder: number;
  endOrder: number;
  totalCount: number;
  completedCount: number;
  inProgressCount: number;
  containsUpNext: boolean;
  representativeVideoId: string;
  representativeOrder: number;
  representativeTitle: string;
  status: 'done' | 'up_next' | 'progress' | 'new';
  fillPct: number;
}

export interface ChannelStats {
  totalVideos: number;
  completedVideos: number;
  inProgressVideos: number;
  newVideos: number;
  remainingVideos: number;
  completionPct: number;
  totalDrills: number;
  completedDrills: number;
  drillsPct: number;
  wordsCount: number;
  masteredWordsCount: number;
  estimatedRemainingMinutes: number;
}

export interface ChannelFeedSummary {
  id: string;
  userId: string;
  presetId: string;
  handle: string;
  title: string;
  creator: string;
  platform: string;
  sourceUrl: string;
  avatarUrl: string;
  accentColor: string;
  category: ChannelCategory;
  description: string;
  targetLanguage: string;
  queueDirection: ChannelQueueDirection;
  contentScope: ChannelContentScope;
  sourceKind: ChannelSourceKind;
  listType: ChannelListType | '';
  listLabel: string;
  canSync: boolean;
  isPinned: boolean;
  status: ChannelVideoStatus;
  stats: ChannelStats;
  upNextVideo: ChannelVideoRecord | null;
  queueMap: ChannelQueueMapSegment[];
  lastPracticedVideoId: string;
  youtubeChannelId: string;
  hasMoreShorts: boolean;
  fullSyncCompleted: boolean;
  lastSyncedAt: string;
  sync?: ChannelSyncState;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelFeedDetail extends ChannelFeedSummary {
  reviewItemCount: number;
  videos: ChannelVideoRecord[];
  pagination: {
    page: number;
    limit: number;
    totalFiltered: number;
    totalPages: number;
    upNextPage: number;
    upNextQueueNumber: number;
  };
}

export interface GlobalQueueItem {
  channelId: string;
  channelTitle: string;
  channelHandle: string;
  channelPlatform: string;
  channelAccentColor: string;
  channelCompletionPct: number;
  channelCompletedVideos: number;
  channelTotalVideos: number;
  queueDirection: ChannelQueueDirection;
  video: ChannelVideoRecord;
}

export interface ChannelsOverview {
  totalChannels: number;
  completedChannels: number;
  totalVideos: number;
  completedVideos: number;
  inProgressVideos: number;
  remainingVideos: number;
  overallCompletionPct: number;
  totalDrills: number;
  completedDrills: number;
  totalWordsHarvested: number;
  masteredWordsCount: number;
  reviewItemsCount: number;
  reviewPendingVideos: number;
  upNextSpotlight: GlobalQueueItem | null;
  upNextQueue: GlobalQueueItem[];
  channels: ChannelFeedSummary[];
}

export interface StarterChannelVideoTemplate {
  videoId: string;
  sourceUrl: string;
  platform: string;
  isShort: boolean;
  title: string;
  description: string;
  durationSeconds: number;
  publishedAt: string;
  words: Array<{
    term: string;
    ipa: string;
    partOfSpeech?: string;
    translationAr: string;
    definition: string;
    contextSentence: string;
    coachTip: string;
  }>;
}

export interface StarterChannelPreset {
  id: string;
  handle: string;
  title: string;
  creator: string;
  platform: string;
  sourceUrl: string;
  accentColor: string;
  category: ChannelCategory;
  badge: string;
  description: string;
  queueDirection: ChannelQueueDirection;
  videosCount: number;
  wordsCount: number;
  videos: StarterChannelVideoTemplate[];
}

export interface CreateChannelDto {
  title?: string;
  handle?: string;
  sourceUrl?: string;
  platform?: string;
  category?: ChannelCategory;
  description?: string;
  targetLanguage?: string;
  queueDirection?: ChannelQueueDirection;
  contentScope?: ChannelContentScope;
  accentColor?: string;
  presetId?: string;
  batchUrlsText?: string;
  importFromMediaHub?: boolean;
  videos?: Array<{
    sourceUrl: string;
    title?: string;
    description?: string;
    thumbnailUrl?: string;
    durationSeconds?: number;
    words?: Array<{
      term: string;
      ipa?: string;
      translation?: string;
      definition?: string;
      contextSentence?: string;
      coachTip?: string;
    }>;
  }>;
}

export interface ImportListVideo {
  videoId: string;
  title?: string;
  durationSeconds?: number;
  isShort?: boolean;
}

export interface ImportListDto {
  /** Set to refresh an existing imported list instead of creating one. */
  channelId?: string;
  listType?: ChannelListType;
  title?: string;
  targetLanguage?: string;
  videos: ImportListVideo[];
}

export interface UpdateChannelDto {
  title?: string;
  handle?: string;
  description?: string;
  category?: ChannelCategory;
  targetLanguage?: string;
  queueDirection?: ChannelQueueDirection;
  contentScope?: ChannelContentScope;
  isPinned?: boolean;
  accentColor?: string;
}

export interface AddChannelVideosDto {
  batchUrlsText?: string;
  importFromMediaHub?: boolean;
  videos?: Array<{
    sourceUrl: string;
    title?: string;
    description?: string;
    durationSeconds?: number;
    words?: Array<{
      term: string;
      ipa?: string;
      partOfSpeech?: string;
      translation?: string;
      definition?: string;
      contextSentence?: string;
      coachTip?: string;
    }>;
  }>;
}

export interface ChannelReviewAiOptions {
  keyId?: string;
  model?: string;
  variant?: string;
  targetLanguage?: string;
  manualTranscript?: string;
}

export interface LogReviewDto {
  delta?: number;
  rating?: ChannelReviewMasteryRating;
}

export interface UpdateReviewItemDto {
  text?: string;
  kind?: ChannelReviewItemKind;
  ipa?: string;
  translation?: string;
  meaning?: string;
  usageNote?: string;
  focusTip?: string;
  userNote?: string;
  isFavorite?: boolean;
  tags?: string[];
  reviewCount?: number;
  examples?: ChannelReviewExample[];
}

export interface BulkReviewActionDto {
  ids: string[];
  action: 'log_review' | 'favorite' | 'unfavorite' | 'delete';
}

export interface QuickAddReviewItemDto {
  channelId?: string;
  videoId?: string;
  text: string;
  kind?: ChannelReviewItemKind;
  translation?: string;
  meaning?: string;
  ipa?: string;
  exampleEn?: string;
  exampleTr?: string;
  userNote?: string;
  startSec?: number;
}

export interface ToggleVideoItemDto {
  itemId?: string;
  completed?: boolean;
  checkAll?: boolean;
  targetLanguage?: string;
  keyId?: string;
  model?: string;
  variant?: string;
}

export interface AddVideoWordDto {
  term: string;
  ipa?: string;
  partOfSpeech?: string;
  translation?: string;
  definition?: string;
  contextSentence?: string;
  coachTip?: string;
  saveToVault?: boolean;
}

export interface AiExtractVideoWordsDto {
  targetLanguage?: string;
  providerId?: string;
  modelId?: string;
  keyId?: string;
  hintText?: string;
}
