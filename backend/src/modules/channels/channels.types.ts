export type ChannelQueueDirection = 'newest_first' | 'oldest_first';

export type ChannelVideoStatus = 'new' | 'progress' | 'done';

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
  isPinned: boolean;
  status: ChannelVideoStatus;
  stats: ChannelStats;
  upNextVideo: ChannelVideoRecord | null;
  queueMap: ChannelQueueMapSegment[];
  lastPracticedVideoId: string;
  youtubeChannelId: string;
  hasMoreShorts: boolean;
  lastSyncedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelFeedDetail extends ChannelFeedSummary {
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

export interface UpdateChannelDto {
  title?: string;
  handle?: string;
  description?: string;
  category?: ChannelCategory;
  targetLanguage?: string;
  queueDirection?: ChannelQueueDirection;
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

export interface ToggleVideoItemDto {
  itemId?: string;
  completed?: boolean;
  checkAll?: boolean;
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
