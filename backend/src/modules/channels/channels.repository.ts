import { Injectable } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { SqliteService } from '../../core/database/sqlite.service';
import { buildDefaultStageItems } from './channels.catalog';
import { ParsedBatchVideoEntry } from './channels.discovery.service';
import {
  ChannelCategory,
  ChannelFeedDetail,
  ChannelFeedSummary,
  ChannelQueueDirection,
  ChannelQueueMapSegment,
  ChannelStats,
  ChannelVideoDrillItem,
  ChannelVideoRecord,
  ChannelVideoStatus,
  ChannelsOverview,
  GlobalQueueItem,
} from './channels.types';

export function deriveVideoCompletion(
  rawItems: ChannelVideoDrillItem[],
  fallbackSeed = 'vid',
): {
  items: ChannelVideoDrillItem[];
  totalItems: number;
  completedItems: number;
  wordsCount: number;
  stagesCount: number;
  progressPct: number;
  status: ChannelVideoStatus;
} {
  let items = Array.isArray(rawItems)
    ? rawItems
        .filter((it) => it && typeof it === 'object' && String(it.term || '').trim())
        .map((it, idx) => ({
          id: String(it.id || `${fallbackSeed}_item_${idx + 1}`),
          kind: (it.kind === 'word' ? 'word' : 'stage') as 'word' | 'stage',
          term: String(it.term || '').trim(),
          ipa: String(it.ipa || '').trim() || '/—/',
          partOfSpeech: String(it.partOfSpeech || (it.kind === 'word' ? 'expression' : 'stage')).trim(),
          translation: String(it.translation || '').trim(),
          definition: String(it.definition || '').trim(),
          contextSentence: String(it.contextSentence || '').trim(),
          coachTip: String(it.coachTip || '').trim(),
          completed: Boolean(it.completed),
        }))
    : [];

  if (items.length === 0) {
    items = buildDefaultStageItems(fallbackSeed);
  }

  const totalItems = items.length;
  const completedItems = items.filter((it) => it.completed).length;
  const wordsCount = items.filter((it) => it.kind === 'word').length;
  const stagesCount = items.filter((it) => it.kind === 'stage').length;
  const status: ChannelVideoStatus =
    totalItems > 0 && completedItems === totalItems
      ? 'done'
      : completedItems > 0
        ? 'progress'
        : 'new';
  const progressPct = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;

  return {
    items,
    totalItems,
    completedItems,
    wordsCount,
    stagesCount,
    progressPct,
    status,
  };
}

@Injectable()
export class ChannelsRepository {
  constructor(private readonly sqlite: SqliteService) {}

  private parseItemsJson(rawJson: string, fallbackSeed: string): ChannelVideoDrillItem[] {
    try {
      const parsed = JSON.parse(String(rawJson || '[]'));
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Fall through
    }
    return buildDefaultStageItems(fallbackSeed);
  }

  private mapVideoRow(
    row: Record<string, any>,
    queueOrderNumber = 1,
    upNextId = '',
  ): ChannelVideoRecord {
    const id = String(row.id || '');
    const videoKey = String(row.video_key || id);
    const rawItems = this.parseItemsJson(String(row.items_json || '[]'), videoKey);
    const derived = deriveVideoCompletion(rawItems, videoKey);

    return {
      id,
      channelId: String(row.channel_id || ''),
      userId: String(row.user_id || ''),
      videoKey,
      videoId: String(row.video_id || ''),
      sourceUrl: String(row.source_url || ''),
      platform: String(row.platform || 'YouTube Shorts'),
      isShort: Number(row.is_short) !== 0,
      positionIndex: Number(row.position_index) || 1,
      queueOrderNumber,
      isUpNext: Boolean(upNextId && id === upNextId),
      title: String(row.title || 'Short'),
      description: String(row.description || ''),
      thumbnailUrl: String(row.thumbnail_url || ''),
      durationSeconds: Number(row.duration_seconds) || 45,
      publishedAt: String(row.published_at || ''),
      items: derived.items,
      wordsCount: derived.wordsCount,
      stagesCount: derived.stagesCount,
      totalItems: derived.totalItems,
      completedItems: derived.completedItems,
      progressPct: derived.progressPct,
      status: derived.status,
      notes: String(row.notes || ''),
      linkedLessonId: String(row.linked_lesson_id || ''),
      practicedCount: Number(row.practiced_count) || 0,
      lastPracticedAt: String(row.last_practiced_at || ''),
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  }

  private loadOrderedChannelVideos(
    userId: string,
    channelId: string,
    queueDirection: ChannelQueueDirection,
    lastPracticedVideoId = '',
  ): {
    orderedVideos: ChannelVideoRecord[];
    upNextVideo: ChannelVideoRecord | null;
    queueMap: ChannelQueueMapSegment[];
    stats: ChannelStats;
  } {
    const orderSql =
      queueDirection === 'oldest_first'
        ? 'ORDER BY position_index ASC, created_at ASC'
        : 'ORDER BY position_index DESC, created_at DESC';

    const rows = this.sqlite.db
      .prepare(
        `SELECT * FROM channel_videos
         WHERE user_id = ? AND channel_id = ?
         ${orderSql}`,
      )
      .all(userId, channelId) as Array<Record<string, any>>;

    const preliminary = rows.map((r, idx) => this.mapVideoRow(r, idx + 1, ''));

    // Find Up Next video in the active queue order:
    // 1. If lastPracticedVideoId is currently 'progress', resume it
    // 2. Otherwise first 'progress' video in queue order
    // 3. Otherwise first 'new' video in queue order
    let upNext: ChannelVideoRecord | null = null;
    if (lastPracticedVideoId) {
      const candidate = preliminary.find(
        (v) => v.id === lastPracticedVideoId && v.status === 'progress',
      );
      if (candidate) upNext = candidate;
    }
    if (!upNext) {
      upNext = preliminary.find((v) => v.status === 'progress') || null;
    }
    if (!upNext) {
      upNext = preliminary.find((v) => v.status === 'new') || null;
    }

    const upNextId = upNext?.id || '';
    const orderedVideos = preliminary.map((v) => ({
      ...v,
      isUpNext: Boolean(upNextId && v.id === upNextId),
    }));
    const finalUpNext = upNextId
      ? orderedVideos.find((v) => v.id === upNextId) || null
      : null;

    let completedVideos = 0;
    let inProgressVideos = 0;
    let newVideos = 0;
    let totalDrills = 0;
    let completedDrills = 0;
    let wordsCount = 0;
    let masteredWordsCount = 0;
    let remainingDurationSec = 0;

    for (const v of orderedVideos) {
      if (v.status === 'done') completedVideos += 1;
      else if (v.status === 'progress') {
        inProgressVideos += 1;
        remainingDurationSec += Math.max(30, v.durationSeconds * 2);
      } else {
        newVideos += 1;
        remainingDurationSec += Math.max(45, v.durationSeconds * 3);
      }

      totalDrills += v.totalItems;
      completedDrills += v.completedItems;
      for (const item of v.items) {
        if (item.kind === 'word') {
          wordsCount += 1;
          if (item.completed) masteredWordsCount += 1;
        }
      }
    }

    const totalVideos = orderedVideos.length;
    const remainingVideos = Math.max(0, totalVideos - completedVideos);
    const completionPct =
      totalVideos > 0 ? Math.round((completedVideos / totalVideos) * 1000) / 10 : 0;
    const drillsPct =
      totalDrills > 0 ? Math.round((completedDrills / totalDrills) * 1000) / 10 : 0;

    const queueMap = this.buildQueueMap(orderedVideos, upNextId, 40);

    return {
      orderedVideos,
      upNextVideo: finalUpNext,
      queueMap,
      stats: {
        totalVideos,
        completedVideos,
        inProgressVideos,
        newVideos,
        remainingVideos,
        completionPct,
        totalDrills,
        completedDrills,
        drillsPct,
        wordsCount,
        masteredWordsCount,
        estimatedRemainingMinutes: Math.ceil(remainingDurationSec / 60),
      },
    };
  }

  private buildQueueMap(
    orderedVideos: ChannelVideoRecord[],
    upNextId: string,
    maxSegments = 40,
  ): ChannelQueueMapSegment[] {
    const total = orderedVideos.length;
    if (total === 0) return [];

    const bucketCount = Math.min(total, Math.max(1, maxSegments));
    const segments: ChannelQueueMapSegment[] = [];

    for (let i = 0; i < bucketCount; i++) {
      const startIdx = Math.floor((i * total) / bucketCount);
      const endIdx = Math.max(startIdx + 1, Math.floor(((i + 1) * total) / bucketCount));
      const slice = orderedVideos.slice(startIdx, endIdx);
      if (slice.length === 0) continue;

      const completedCount = slice.filter((v) => v.status === 'done').length;
      const inProgressCount = slice.filter((v) => v.status === 'progress').length;
      const upNextEntry = slice.find((v) => v.id === upNextId);
      const containsUpNext = Boolean(upNextEntry);
      const rep = upNextEntry || slice.find((v) => v.status !== 'done') || slice[0];

      let status: 'done' | 'up_next' | 'progress' | 'new' = 'new';
      if (containsUpNext) status = 'up_next';
      else if (completedCount === slice.length) status = 'done';
      else if (completedCount > 0 || inProgressCount > 0) status = 'progress';

      const fillPct = Math.round((completedCount / slice.length) * 100);

      segments.push({
        segmentIndex: i + 1,
        startOrder: slice[0].queueOrderNumber,
        endOrder: slice[slice.length - 1].queueOrderNumber,
        totalCount: slice.length,
        completedCount,
        inProgressCount,
        containsUpNext,
        representativeVideoId: rep.id,
        representativeOrder: rep.queueOrderNumber,
        representativeTitle: rep.title,
        status,
        fillPct,
      });
    }

    return segments;
  }

  private buildChannelSummaryFromRow(row: Record<string, any>): ChannelFeedSummary {
    const userId = String(row.user_id || '');
    const channelId = String(row.id || '');
    const queueDirection: ChannelQueueDirection =
      row.queue_direction === 'oldest_first' ? 'oldest_first' : 'newest_first';
    const lastPracticedVideoId = String(row.last_practiced_video_id || '');

    const { upNextVideo, queueMap, stats } = this.loadOrderedChannelVideos(
      userId,
      channelId,
      queueDirection,
      lastPracticedVideoId,
    );

    const status: ChannelVideoStatus =
      stats.totalVideos > 0 && stats.completedVideos === stats.totalVideos
        ? 'done'
        : stats.completedVideos > 0 || stats.inProgressVideos > 0
          ? 'progress'
          : 'new';

    return {
      id: channelId,
      userId,
      presetId: String(row.preset_id || ''),
      handle: String(row.handle || '@Creator'),
      title: String(row.title || 'Creator Channel'),
      creator: String(row.creator || row.handle || ''),
      platform: String(row.platform || 'YouTube Shorts'),
      sourceUrl: String(row.source_url || ''),
      avatarUrl: String(row.avatar_url || ''),
      accentColor: String(row.accent_color || '#0071E3'),
      category: (String(row.category || 'accent') as ChannelCategory) || 'accent',
      description: String(row.description || ''),
      targetLanguage: String(row.target_language || 'ar'),
      queueDirection,
      isPinned: Number(row.is_pinned) === 1,
      status,
      stats,
      upNextVideo,
      queueMap,
      lastPracticedVideoId,
      youtubeChannelId: String(row.youtube_channel_id || ''),
      hasMoreShorts: Number(row.has_more_shorts) === 1,
      lastSyncedAt: String(row.last_synced_at || row.updated_at || ''),
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  }

  public recalculateChannelAggregates(userId: string, channelId: string): void {
    const rows = this.sqlite.db
      .prepare('SELECT items_json, video_key FROM channel_videos WHERE user_id = ? AND channel_id = ?')
      .all(userId, channelId) as Array<{ items_json: string; video_key: string }>;

    let totalVideos = 0;
    let completedVideos = 0;
    let inProgressVideos = 0;
    let totalDrills = 0;
    let completedDrills = 0;

    for (const r of rows) {
      totalVideos += 1;
      const derived = deriveVideoCompletion(
        this.parseItemsJson(r.items_json, r.video_key),
        r.video_key,
      );
      if (derived.status === 'done') completedVideos += 1;
      else if (derived.status === 'progress') inProgressVideos += 1;
      totalDrills += derived.totalItems;
      completedDrills += derived.completedItems;
    }

    const now = new Date().toISOString();
    this.sqlite.db
      .prepare(
        `UPDATE channel_feeds
         SET total_videos = ?,
             completed_videos = ?,
             in_progress_videos = ?,
             total_drills = ?,
             completed_drills = ?,
             updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        totalVideos,
        completedVideos,
        inProgressVideos,
        totalDrills,
        completedDrills,
        now,
        channelId,
        userId,
      );
  }

  public findChannelByPresetId(userId: string, presetId: string): ChannelFeedSummary | null {
    if (!presetId) return null;
    const row = this.sqlite.db
      .prepare('SELECT * FROM channel_feeds WHERE user_id = ? AND preset_id = ? LIMIT 1')
      .get(userId, presetId) as Record<string, any> | undefined;
    return row ? this.buildChannelSummaryFromRow(row) : null;
  }

  public createChannel(
    userId: string,
    params: {
      presetId?: string;
      handle: string;
      title: string;
      creator: string;
      platform: string;
      sourceUrl: string;
      avatarUrl?: string;
      accentColor?: string;
      category?: ChannelCategory;
      description?: string;
      targetLanguage?: string;
      queueDirection?: ChannelQueueDirection;
      youtubeChannelId?: string;
      shortsContinuation?: string;
      hasMoreShorts?: boolean;
      newestFirstEntries?: boolean;
      videos: ParsedBatchVideoEntry[];
    },
  ): ChannelFeedDetail {
    const channelId = `ch_${uuidv4()}`;
    const now = new Date().toISOString();
    const queueDirection: ChannelQueueDirection =
      params.queueDirection === 'oldest_first' ? 'oldest_first' : 'newest_first';

    this.sqlite.db
      .prepare(
        `INSERT INTO channel_feeds (
          id, user_id, preset_id, handle, title, creator, platform, source_url,
          avatar_url, accent_color, category, description, target_language,
          queue_direction, is_pinned, total_videos, completed_videos,
          in_progress_videos, total_drills, completed_drills,
          last_practiced_video_id, youtube_channel_id, shorts_continuation,
          has_more_shorts, last_synced_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, '', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        channelId,
        userId,
        String(params.presetId || ''),
        params.handle,
        params.title,
        params.creator || params.handle,
        params.platform || 'YouTube Shorts',
        params.sourceUrl || '',
        params.avatarUrl || '',
        params.accentColor || '#0071E3',
        params.category || 'accent',
        params.description || '',
        params.targetLanguage || 'ar',
        queueDirection,
        String(params.youtubeChannelId || ''),
        String(params.shortsContinuation || ''),
        params.hasMoreShorts ? 1 : 0,
        now,
        now,
        now,
      );

    if (Array.isArray(params.videos) && params.videos.length > 0) {
      this.insertVideosIntoChannel(
        userId,
        channelId,
        params.videos,
        params.newestFirstEntries ? 'newer' : 'append',
      );
    }

    return this.getChannelDetail(userId, channelId)!;
  }

  public insertVideosIntoChannel(
    userId: string,
    channelId: string,
    entries: ParsedBatchVideoEntry[],
    placement: 'append' | 'newer' | 'older' = 'append',
  ): { addedCount: number; skippedDuplicatesCount: number } {
    const checkStmt = this.sqlite.db.prepare(
      'SELECT id FROM channel_videos WHERE channel_id = ? AND video_key = ? LIMIT 1',
    );
    const freshEntries: ParsedBatchVideoEntry[] = [];
    const seenKeys = new Set<string>();
    let skippedDuplicatesCount = 0;

    for (const entry of entries) {
      if (seenKeys.has(entry.videoKey) || checkStmt.get(channelId, entry.videoKey)) {
        skippedDuplicatesCount += 1;
        continue;
      }
      seenKeys.add(entry.videoKey);
      freshEntries.push(entry);
    }

    if (freshEntries.length === 0) {
      return { addedCount: 0, skippedDuplicatesCount };
    }

    const boundsRow = this.sqlite.db
      .prepare(
        'SELECT MAX(position_index) AS max_pos, MIN(position_index) AS min_pos FROM channel_videos WHERE user_id = ? AND channel_id = ?',
      )
      .get(userId, channelId) as { max_pos?: number | null; min_pos?: number | null } | undefined;

    const maxPos = boundsRow?.max_pos !== null && boundsRow?.max_pos !== undefined ? Number(boundsRow.max_pos) : 0;
    const minPos = boundsRow?.min_pos !== null && boundsRow?.min_pos !== undefined ? Number(boundsRow.min_pos) : 1;

    let posCursor =
      placement === 'newer'
        ? maxPos + freshEntries.length
        : placement === 'older'
          ? minPos - 1
          : maxPos + 1;
    const posStep = placement === 'append' ? 1 : -1;

    let addedCount = 0;
    const now = new Date().toISOString();

    const insertStmt = this.sqlite.db.prepare(
      `INSERT INTO channel_videos (
        id, channel_id, user_id, video_key, video_id, source_url, platform,
        is_short, position_index, title, description, thumbnail_url,
        duration_seconds, published_at, items_json, total_items,
        completed_items, status, notes, linked_lesson_id,
        practiced_count, last_practiced_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 0, '', ?, ?)`,
    );

    for (const entry of freshEntries) {
      const derived = deriveVideoCompletion(entry.items, entry.videoKey);
      const id = `chv_${uuidv4()}`;

      insertStmt.run(
        id,
        channelId,
        userId,
        entry.videoKey,
        entry.videoId || entry.videoKey,
        entry.sourceUrl,
        entry.platform || 'YouTube Shorts',
        entry.isShort ? 1 : 0,
        posCursor,
        entry.title,
        entry.description || '',
        entry.thumbnailUrl || '',
        entry.durationSeconds || 45,
        entry.publishedAt || now,
        JSON.stringify(derived.items),
        derived.totalItems,
        derived.completedItems,
        derived.status,
        now,
        now,
      );

      posCursor += posStep;
      addedCount += 1;
    }

    this.recalculateChannelAggregates(userId, channelId);
    return { addedCount, skippedDuplicatesCount };
  }

  public getChannelSyncMeta(
    userId: string,
    channelId: string,
  ): {
    id: string;
    handle: string;
    sourceUrl: string;
    platform: string;
    youtubeChannelId: string;
    shortsContinuation: string;
    hasMoreShorts: boolean;
  } | null {
    const row = this.sqlite.db
      .prepare(
        `SELECT id, handle, source_url, platform, youtube_channel_id, shorts_continuation, has_more_shorts
         FROM channel_feeds WHERE id = ? AND user_id = ? LIMIT 1`,
      )
      .get(channelId, userId) as Record<string, any> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      handle: String(row.handle || ''),
      sourceUrl: String(row.source_url || ''),
      platform: String(row.platform || 'YouTube Shorts'),
      youtubeChannelId: String(row.youtube_channel_id || ''),
      shortsContinuation: String(row.shorts_continuation || ''),
      hasMoreShorts: Number(row.has_more_shorts) === 1,
    };
  }

  public updateChannelSyncMeta(
    userId: string,
    channelId: string,
    patch: {
      youtubeChannelId?: string;
      shortsContinuation?: string;
      hasMoreShorts?: boolean;
      avatarUrl?: string;
      title?: string;
      handle?: string;
    },
  ): void {
    const existing = this.sqlite.db
      .prepare('SELECT * FROM channel_feeds WHERE id = ? AND user_id = ? LIMIT 1')
      .get(channelId, userId) as Record<string, any> | undefined;
    if (!existing) return;

    const now = new Date().toISOString();
    this.sqlite.db
      .prepare(
        `UPDATE channel_feeds
         SET youtube_channel_id = ?,
             shorts_continuation = ?,
             has_more_shorts = ?,
             avatar_url = ?,
             title = ?,
             handle = ?,
             last_synced_at = ?,
             updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.youtubeChannelId !== undefined ? patch.youtubeChannelId : String(existing.youtube_channel_id || ''),
        patch.shortsContinuation !== undefined ? patch.shortsContinuation : String(existing.shorts_continuation || ''),
        patch.hasMoreShorts !== undefined ? (patch.hasMoreShorts ? 1 : 0) : Number(existing.has_more_shorts) || 0,
        patch.avatarUrl !== undefined && patch.avatarUrl ? patch.avatarUrl : String(existing.avatar_url || ''),
        patch.title !== undefined && patch.title ? patch.title : String(existing.title || ''),
        patch.handle !== undefined && patch.handle ? patch.handle : String(existing.handle || ''),
        now,
        now,
        channelId,
        userId,
      );
  }

  public listChannels(userId: string): ChannelFeedSummary[] {
    const rows = this.sqlite.db
      .prepare(
        `SELECT * FROM channel_feeds
         WHERE user_id = ?
         ORDER BY is_pinned DESC, updated_at DESC, created_at DESC`,
      )
      .all(userId) as Array<Record<string, any>>;

    return rows.map((r) => this.buildChannelSummaryFromRow(r));
  }

  public getOverview(userId: string): ChannelsOverview {
    const channels = this.listChannels(userId);
    let totalVideos = 0;
    let completedVideos = 0;
    let inProgressVideos = 0;
    let totalDrills = 0;
    let completedDrills = 0;
    let totalWordsHarvested = 0;
    let masteredWordsCount = 0;
    let completedChannels = 0;

    const upNextQueue: GlobalQueueItem[] = [];

    for (const ch of channels) {
      totalVideos += ch.stats.totalVideos;
      completedVideos += ch.stats.completedVideos;
      inProgressVideos += ch.stats.inProgressVideos;
      totalDrills += ch.stats.totalDrills;
      completedDrills += ch.stats.completedDrills;
      totalWordsHarvested += ch.stats.wordsCount;
      masteredWordsCount += ch.stats.masteredWordsCount;
      if (ch.status === 'done') completedChannels += 1;

      if (ch.upNextVideo) {
        upNextQueue.push({
          channelId: ch.id,
          channelTitle: ch.title,
          channelHandle: ch.handle,
          channelPlatform: ch.platform,
          channelAccentColor: ch.accentColor,
          channelCompletionPct: ch.stats.completionPct,
          channelCompletedVideos: ch.stats.completedVideos,
          channelTotalVideos: ch.stats.totalVideos,
          queueDirection: ch.queueDirection,
          video: ch.upNextVideo,
        });
      }
    }

    const remainingVideos = Math.max(0, totalVideos - completedVideos);
    const overallCompletionPct =
      totalVideos > 0 ? Math.round((completedVideos / totalVideos) * 1000) / 10 : 0;

    return {
      totalChannels: channels.length,
      completedChannels,
      totalVideos,
      completedVideos,
      inProgressVideos,
      remainingVideos,
      overallCompletionPct,
      totalDrills,
      completedDrills,
      totalWordsHarvested,
      masteredWordsCount,
      upNextSpotlight: upNextQueue[0] || null,
      upNextQueue,
      channels,
    };
  }

  public getChannelDetail(
    userId: string,
    channelId: string,
    query: {
      status?: string;
      q?: string;
      page?: number;
      limit?: number;
    } = {},
  ): ChannelFeedDetail | null {
    const row = this.sqlite.db
      .prepare('SELECT * FROM channel_feeds WHERE id = ? AND user_id = ? LIMIT 1')
      .get(channelId, userId) as Record<string, any> | undefined;

    if (!row) return null;

    const summary = this.buildChannelSummaryFromRow(row);
    const { orderedVideos } = this.loadOrderedChannelVideos(
      userId,
      channelId,
      summary.queueDirection,
      summary.lastPracticedVideoId,
    );

    const statusFilter = String(query.status || 'all').trim().toLowerCase();
    const searchQ = String(query.q || '').trim().toLowerCase();
    const requestedLimit = Math.max(4, Math.min(240, Number(query.limit) || 48));

    const filtered = orderedVideos.filter((v) => {
      if (statusFilter === 'remaining' && v.status === 'done') return false;
      if (statusFilter === 'new' && v.status !== 'new') return false;
      if (statusFilter === 'progress' && v.status !== 'progress') return false;
      if (statusFilter === 'done' && v.status !== 'done') return false;

      if (searchQ) {
        const numMatch = `#${v.queueOrderNumber}` === searchQ || String(v.queueOrderNumber) === searchQ;
        const textBlob = [
          v.title,
          v.description,
          ...v.items.map((it) => `${it.term} ${it.translation} ${it.ipa} ${it.contextSentence}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!numMatch && !textBlob.includes(searchQ)) return false;
      }

      return true;
    });

    // Find which page in the filtered list contains upNextVideo
    const upNextId = summary.upNextVideo?.id || '';
    const upNextIdxInFiltered = upNextId
      ? filtered.findIndex((v) => v.id === upNextId)
      : -1;

    // If caller did not ask for a specific page, ensure Up Next is included on the initial view
    const hasExplicitPage = Number.isFinite(Number(query.page)) && Number(query.page) > 0;
    let limit = requestedLimit;
    let desiredPage = hasExplicitPage ? Number(query.page) : 1;

    if (!hasExplicitPage && upNextIdxInFiltered >= limit) {
      if (upNextIdxInFiltered < 192) {
        limit = Math.min(240, upNextIdxInFiltered + requestedLimit);
        desiredPage = 1;
      } else {
        desiredPage = Math.floor(upNextIdxInFiltered / limit) + 1;
      }
    }

    const upNextPage =
      upNextIdxInFiltered >= 0 ? Math.floor(upNextIdxInFiltered / limit) + 1 : 1;

    const totalFiltered = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / limit));
    const page = Math.max(1, Math.min(totalPages, desiredPage));
    const offset = (page - 1) * limit;
    const pageVideos = filtered.slice(offset, offset + limit);

    return {
      ...summary,
      videos: pageVideos,
      pagination: {
        page,
        limit,
        totalFiltered,
        totalPages,
        upNextPage,
        upNextQueueNumber: summary.upNextVideo?.queueOrderNumber || 0,
      },
    };
  }

  public updateChannel(
    userId: string,
    channelId: string,
    patch: {
      title?: string;
      handle?: string;
      description?: string;
      category?: ChannelCategory;
      targetLanguage?: string;
      queueDirection?: ChannelQueueDirection;
      isPinned?: boolean;
      accentColor?: string;
    },
  ): ChannelFeedDetail | null {
    const existing = this.sqlite.db
      .prepare('SELECT * FROM channel_feeds WHERE id = ? AND user_id = ? LIMIT 1')
      .get(channelId, userId) as Record<string, any> | undefined;
    if (!existing) return null;

    const title =
      patch.title !== undefined ? String(patch.title).trim() || String(existing.title) : String(existing.title);
    let handle =
      patch.handle !== undefined ? String(patch.handle).trim() || String(existing.handle) : String(existing.handle);
    if (handle && !handle.startsWith('@')) handle = `@${handle}`;

    const description =
      patch.description !== undefined ? String(patch.description).trim() : String(existing.description || '');
    const category =
      patch.category !== undefined ? String(patch.category).trim() : String(existing.category || 'accent');
    const targetLanguage =
      patch.targetLanguage !== undefined
        ? String(patch.targetLanguage).trim() || 'ar'
        : String(existing.target_language || 'ar');
    const queueDirection: ChannelQueueDirection =
      patch.queueDirection !== undefined
        ? patch.queueDirection === 'oldest_first'
          ? 'oldest_first'
          : 'newest_first'
        : existing.queue_direction === 'oldest_first'
          ? 'oldest_first'
          : 'newest_first';
    const isPinned =
      patch.isPinned !== undefined ? (patch.isPinned ? 1 : 0) : Number(existing.is_pinned) || 0;
    const accentColor =
      patch.accentColor !== undefined
        ? String(patch.accentColor).trim() || '#0071E3'
        : String(existing.accent_color || '#0071E3');

    const now = new Date().toISOString();
    this.sqlite.db
      .prepare(
        `UPDATE channel_feeds
         SET title = ?, handle = ?, description = ?, category = ?,
             target_language = ?, queue_direction = ?, is_pinned = ?,
             accent_color = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        title,
        handle,
        description,
        category,
        targetLanguage,
        queueDirection,
        isPinned,
        accentColor,
        now,
        channelId,
        userId,
      );

    return this.getChannelDetail(userId, channelId);
  }

  public getVideoById(userId: string, channelId: string, videoId: string): ChannelVideoRecord | null {
    const row = this.sqlite.db
      .prepare('SELECT * FROM channel_videos WHERE id = ? AND channel_id = ? AND user_id = ? LIMIT 1')
      .get(videoId, channelId, userId) as Record<string, any> | undefined;
    if (!row) return null;
    return this.mapVideoRow(row, 1, '');
  }

  public updateVideoItems(
    userId: string,
    channelId: string,
    videoId: string,
    updater: (items: ChannelVideoDrillItem[]) => ChannelVideoDrillItem[],
  ): {
    video: ChannelVideoRecord;
    previousStatus: ChannelVideoStatus;
    transitionedToDone: boolean;
  } | null {
    const row = this.sqlite.db
      .prepare('SELECT * FROM channel_videos WHERE id = ? AND channel_id = ? AND user_id = ? LIMIT 1')
      .get(videoId, channelId, userId) as Record<string, any> | undefined;
    if (!row) return null;

    const videoKey = String(row.video_key || videoId);
    const prevDerived = deriveVideoCompletion(
      this.parseItemsJson(String(row.items_json || '[]'), videoKey),
      videoKey,
    );
    const nextItems = updater(prevDerived.items);
    const nextDerived = deriveVideoCompletion(nextItems, videoKey);
    const now = new Date().toISOString();
    const transitionedToDone = prevDerived.status !== 'done' && nextDerived.status === 'done';
    const nextPracticedCount =
      (Number(row.practiced_count) || 0) + (transitionedToDone ? 1 : 0);

    this.sqlite.db
      .prepare(
        `UPDATE channel_videos
         SET items_json = ?,
             total_items = ?,
             completed_items = ?,
             status = ?,
             practiced_count = ?,
             last_practiced_at = ?,
             updated_at = ?
         WHERE id = ? AND channel_id = ? AND user_id = ?`,
      )
      .run(
        JSON.stringify(nextDerived.items),
        nextDerived.totalItems,
        nextDerived.completedItems,
        nextDerived.status,
        nextPracticedCount,
        now,
        now,
        videoId,
        channelId,
        userId,
      );

    this.sqlite.db
      .prepare(
        `UPDATE channel_feeds
         SET last_practiced_video_id = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(videoId, now, channelId, userId);

    this.recalculateChannelAggregates(userId, channelId);

    const updatedRow = this.sqlite.db
      .prepare('SELECT * FROM channel_videos WHERE id = ? AND channel_id = ? AND user_id = ? LIMIT 1')
      .get(videoId, channelId, userId) as Record<string, any>;

    return {
      video: this.mapVideoRow(updatedRow, 1, ''),
      previousStatus: prevDerived.status,
      transitionedToDone,
    };
  }

  public resetChannelProgress(userId: string, channelId: string): number {
    const rows = this.sqlite.db
      .prepare('SELECT id, video_key, items_json FROM channel_videos WHERE user_id = ? AND channel_id = ?')
      .all(userId, channelId) as Array<{ id: string; video_key: string; items_json: string }>;

    const now = new Date().toISOString();
    const updStmt = this.sqlite.db.prepare(
      `UPDATE channel_videos
       SET items_json = ?, total_items = ?, completed_items = 0, status = 'new', updated_at = ?
       WHERE id = ? AND user_id = ?`,
    );

    let resetVideos = 0;
    for (const r of rows) {
      const items = this.parseItemsJson(r.items_json, r.video_key).map((it) => ({
        ...it,
        completed: false,
      }));
      const derived = deriveVideoCompletion(items, r.video_key);
      updStmt.run(JSON.stringify(derived.items), derived.totalItems, now, r.id, userId);
      resetVideos += 1;
    }

    this.sqlite.db
      .prepare(`UPDATE channel_feeds SET last_practiced_video_id = '', updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(now, channelId, userId);

    this.recalculateChannelAggregates(userId, channelId);
    return resetVideos;
  }

  public deleteVideo(userId: string, channelId: string, videoId: string): boolean {
    const res = this.sqlite.db
      .prepare('DELETE FROM channel_videos WHERE id = ? AND channel_id = ? AND user_id = ?')
      .run(videoId, channelId, userId);
    const removed = (Number(res.changes) || 0) > 0;
    if (removed) {
      this.recalculateChannelAggregates(userId, channelId);
    }
    return removed;
  }

  public deleteChannel(userId: string, channelId: string): { deleted: boolean; title: string; videosRemoved: number } {
    const row = this.sqlite.db
      .prepare('SELECT id, title FROM channel_feeds WHERE id = ? AND user_id = ? LIMIT 1')
      .get(channelId, userId) as { id: string; title?: string } | undefined;
    if (!row) return { deleted: false, title: '', videosRemoved: 0 };

    const vRes = this.sqlite.db
      .prepare('DELETE FROM channel_videos WHERE channel_id = ? AND user_id = ?')
      .run(channelId, userId);
    const cRes = this.sqlite.db
      .prepare('DELETE FROM channel_feeds WHERE id = ? AND user_id = ?')
      .run(channelId, userId);

    return {
      deleted: (Number(cRes.changes) || 0) > 0,
      title: String(row.title || 'Channel'),
      videosRemoved: Number(vRes.changes) || 0,
    };
  }
}
