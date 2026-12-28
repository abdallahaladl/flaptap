import { Injectable } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { SqliteService } from '../../core/database/sqlite.service';
import { buildDefaultStageItems } from './channels.catalog';
import { ParsedBatchVideoEntry } from './channels.discovery.service';
import { describeSource, resolveContentScope } from './channels.lists';
import {
  ChannelCategory,
  ChannelContentScope,
  ChannelFeedDetail,
  ChannelFeedSummary,
  ChannelQueueDirection,
  ChannelQueueMapSegment,
  ChannelReviewExample,
  ChannelReviewItem,
  ChannelReviewItemKind,
  ChannelReviewListResult,
  ChannelReviewMasteryRating,
  ChannelReviewSeed,
  ChannelReviewStatus,
  ChannelReviewSummary,
  ChannelStats,
  ChannelVideoDrillItem,
  ChannelVideoRecord,
  ChannelVideoStatus,
  ChannelsOverview,
  GlobalQueueItem,
  UpdateReviewItemDto,
} from './channels.types';

interface ChannelQueueLightRow {
  id: string;
  title: string;
  queueOrderNumber: number;
  status: ChannelVideoStatus;
  durationSeconds: number;
}

interface ChannelSnapshot {
  upNextVideo: ChannelVideoRecord | null;
  queueMap: ChannelQueueMapSegment[];
  stats: ChannelStats;
  lightRows: ChannelQueueLightRow[];
}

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
      reviewStatus: (String(row.review_status || '') as ChannelReviewStatus) || '',
      reviewCount: Number(row.review_count) || 0,
      reviewedAt: String(row.reviewed_at || ''),
      reviewPreview: [],
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  }

  private orderClause(queueDirection: ChannelQueueDirection): string {
    return queueDirection === 'oldest_first'
      ? 'position_index ASC, created_at ASC'
      : 'position_index DESC, created_at DESC';
  }

  private reviewCountSelect(alias = ''): string {
    const prefix = alias ? `${alias}.` : '';
    return `(SELECT COUNT(*) FROM channel_review_items cri WHERE cri.video_id = ${prefix}id AND cri.source != 'basic')`;
  }

  /**
   * Aggregates channel progress with lightweight SQL (no JSON parsing, no full
   * item hydration). Only Up Next is hydrated because the UI previews it.
   */
  private loadChannelSnapshot(
    userId: string,
    channelId: string,
    queueDirection: ChannelQueueDirection,
    lastPracticedVideoId = '',
  ): ChannelSnapshot {
    const orderSql = this.orderClause(queueDirection);

    const lightRows = this.sqlite.db
      .prepare(
        `SELECT * FROM (
           SELECT id, title, status, duration_seconds,
                  ROW_NUMBER() OVER (ORDER BY ${orderSql}) AS rn
           FROM channel_videos
           WHERE user_id = ? AND channel_id = ?
         ) ORDER BY rn ASC`,
      )
      .all(userId, channelId)
      .map((row: any) => ({
        id: String(row.id || ''),
        title: String(row.title || ''),
        queueOrderNumber: Number(row.rn) || 1,
        status: (String(row.status || 'new') as ChannelVideoStatus) || 'new',
        durationSeconds: Number(row.duration_seconds) || 45,
      })) as ChannelQueueLightRow[];

    let completedVideos = 0;
    let inProgressVideos = 0;
    let newVideos = 0;
    let remainingDurationSec = 0;

    for (const v of lightRows) {
      if (v.status === 'done') completedVideos += 1;
      else if (v.status === 'progress') {
        inProgressVideos += 1;
        remainingDurationSec += Math.max(30, v.durationSeconds * 2);
      } else {
        newVideos += 1;
        remainingDurationSec += Math.max(45, v.durationSeconds * 3);
      }
    }

    const wordAgg = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN json_extract(j.value, '$.completed') THEN 1 ELSE 0 END) AS mastered
         FROM channel_videos v, json_each(v.items_json) j
         WHERE v.user_id = ? AND v.channel_id = ?
           AND json_extract(j.value, '$.kind') = 'word'`,
      )
      .get(userId, channelId) as { total?: number | null; mastered?: number | null } | undefined;

    const drillAgg = this.sqlite.db
      .prepare(
        `SELECT COALESCE(SUM(total_items), 0) AS total,
                COALESCE(SUM(completed_items), 0) AS completed
         FROM channel_videos WHERE user_id = ? AND channel_id = ?`,
      )
      .get(userId, channelId) as { total?: number; completed?: number } | undefined;

    let upNextLight: ChannelQueueLightRow | null = null;
    if (lastPracticedVideoId) {
      upNextLight =
        lightRows.find((v) => v.id === lastPracticedVideoId && v.status === 'progress') || null;
    }
    if (!upNextLight) {
      upNextLight = lightRows.find((v) => v.status === 'progress') || null;
    }
    if (!upNextLight) {
      upNextLight = lightRows.find((v) => v.status === 'new') || null;
    }

    let upNextVideo: ChannelVideoRecord | null = null;
    if (upNextLight) {
      const upRow = this.sqlite.db
        .prepare(
          `SELECT channel_videos.*, ${this.reviewCountSelect('channel_videos')} AS review_count
           FROM channel_videos WHERE id = ? AND user_id = ? AND channel_id = ? LIMIT 1`,
        )
        .get(upNextLight.id, userId, channelId) as Record<string, any> | undefined;
      if (upRow) {
        upNextVideo = this.mapVideoRow(upRow, upNextLight.queueOrderNumber, upNextLight.id);
      }
    }

    const totalVideos = lightRows.length;
    const totalDrills = Number(drillAgg?.total) || 0;
    const completedDrills = Number(drillAgg?.completed) || 0;
    const wordsCount = Number(wordAgg?.total) || 0;
    const masteredWordsCount = Number(wordAgg?.mastered) || 0;
    const remainingVideos = Math.max(0, totalVideos - completedVideos);
    const completionPct =
      totalVideos > 0 ? Math.round((completedVideos / totalVideos) * 1000) / 10 : 0;
    const drillsPct =
      totalDrills > 0 ? Math.round((completedDrills / totalDrills) * 1000) / 10 : 0;

    return {
      upNextVideo,
      queueMap: this.buildQueueMap(lightRows, upNextVideo?.id || '', 40),
      lightRows,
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
    orderedVideos: ChannelQueueLightRow[],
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
    const contentScope = resolveContentScope(row.content_scope, String(row.platform || ''));
    const source = describeSource(contentScope, String(row.source_url || ''));
    const lastPracticedVideoId = String(row.last_practiced_video_id || '');

    const { upNextVideo, queueMap, stats } = this.loadChannelSnapshot(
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
      handle: String(row.handle || (source.sourceKind === 'creator' ? '@Creator' : '')),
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
      contentScope,
      ...source,
      isPinned: Number(row.is_pinned) === 1,
      status,
      stats,
      upNextVideo,
      queueMap,
      lastPracticedVideoId,
      youtubeChannelId: String(row.youtube_channel_id || ''),
      hasMoreShorts: Number(row.has_more_shorts) === 1,
      fullSyncCompleted: Number(row.full_sync_completed) === 1,
      lastSyncedAt: String(row.last_synced_at || row.updated_at || ''),
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  }

  public recalculateChannelAggregates(userId: string, channelId: string): void {
    const agg = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS total_videos,
                SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS completed_videos,
                SUM(CASE WHEN status = 'progress' THEN 1 ELSE 0 END) AS in_progress_videos,
                COALESCE(SUM(total_items), 0) AS total_drills,
                COALESCE(SUM(completed_items), 0) AS completed_drills
         FROM channel_videos
         WHERE user_id = ? AND channel_id = ?`,
      )
      .get(userId, channelId) as Record<string, any> | undefined;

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
        Number(agg?.total_videos) || 0,
        Number(agg?.completed_videos) || 0,
        Number(agg?.in_progress_videos) || 0,
        Number(agg?.total_drills) || 0,
        Number(agg?.completed_drills) || 0,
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

  /** A list is identified by its canonical YouTube URL, so adding it twice reopens it. */
  public findListBySourceUrl(userId: string, platform: string, sourceUrl: string): string {
    if (!sourceUrl) return '';
    const row = this.sqlite.db
      .prepare(
        'SELECT id FROM channel_feeds WHERE user_id = ? AND platform = ? AND source_url = ? LIMIT 1',
      )
      .get(userId, platform, sourceUrl) as { id?: string } | undefined;
    return String(row?.id || '');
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
      contentScope?: ChannelContentScope;
      youtubeChannelId?: string;
      shortsContinuation?: string;
      hasMoreShorts?: boolean;
      fullSyncCompleted?: boolean;
      newestFirstEntries?: boolean;
      videos: ParsedBatchVideoEntry[];
    },
  ): ChannelFeedDetail {
    const channelId = `ch_${uuidv4()}`;
    const now = new Date().toISOString();
    const queueDirection: ChannelQueueDirection =
      params.queueDirection === 'oldest_first' ? 'oldest_first' : 'newest_first';
    const contentScope: ChannelContentScope = params.contentScope || 'shorts';

    this.sqlite.db
      .prepare(
        `INSERT INTO channel_feeds (
          id, user_id, preset_id, handle, title, creator, platform, source_url,
          avatar_url, accent_color, category, description, target_language,
          queue_direction, content_scope, is_pinned, total_videos, completed_videos,
          in_progress_videos, total_drills, completed_drills,
          last_practiced_video_id, youtube_channel_id, shorts_continuation,
          has_more_shorts, full_sync_completed, last_synced_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, '', ?, ?, ?, ?, ?, ?, ?)`,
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
        contentScope,
        String(params.youtubeChannelId || ''),
        String(params.shortsContinuation || ''),
        params.hasMoreShorts ? 1 : 0,
        params.fullSyncCompleted ? 1 : 0,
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
    origin: 'source' | 'manual' = 'source',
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
        practiced_count, last_practiced_at, created_at, updated_at, origin
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 0, '', ?, ?, ?)`,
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
        origin,
      );

      posCursor += posStep;
      addedCount += 1;
    }

    this.recalculateChannelAggregates(userId, channelId);
    return { addedCount, skippedDuplicatesCount };
  }

  /**
   * Makes a list follow the order of its source: `entries` first, in the given order,
   * then everything the learner already had. Safe to call repeatedly.
   *
   * `prune` removes videos that left the source, but only untouched ones: anything with
   * progress, notes, or saved expressions stays, and so do links the learner added.
   */
  public mirrorListOrder(
    userId: string,
    channelId: string,
    entries: ParsedBatchVideoEntry[],
    opts: { prune?: boolean } = {},
  ): { addedCount: number; removedCount: number } {
    const db = this.sqlite.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const { addedCount } = this.insertVideosIntoChannel(userId, channelId, entries, 'append');

      const rows = db
        .prepare(
          `SELECT id, video_key, position_index, title, origin,
                  (status = 'new' AND practiced_count = 0 AND notes = '' AND review_status = ''
                   AND NOT EXISTS (SELECT 1 FROM channel_review_items ri WHERE ri.video_id = channel_videos.id)
                  ) AS untouched
           FROM channel_videos WHERE user_id = ? AND channel_id = ?
           ORDER BY position_index ASC, created_at ASC`,
        )
        .all(userId, channelId) as Array<Record<string, any>>;
      const byKey = new Map(rows.map((row) => [String(row.video_key), row]));
      const listed = new Set(entries.map((entry) => entry.videoKey));

      const removeStmt = db.prepare('DELETE FROM channel_videos WHERE id = ? AND user_id = ?');
      const leftovers: Array<Record<string, any>> = [];
      let removedCount = 0;
      for (const row of rows) {
        if (listed.has(String(row.video_key))) continue;
        if (opts.prune && row.origin === 'source' && Number(row.untouched) === 1) {
          removeStmt.run(row.id, userId);
          removedCount += 1;
        } else {
          leftovers.push(row);
        }
      }

      const updateStmt = db.prepare(
        `UPDATE channel_videos SET position_index = ?, title = ?, origin = ? WHERE id = ? AND user_id = ?`,
      );
      let position = 0;
      const place = (row: Record<string, any>, title: string, origin: string) => {
        position += 1;
        if (Number(row.position_index) === position && row.title === title && row.origin === origin) return;
        updateStmt.run(position, title, origin, row.id, userId);
      };
      const placed = new Set<string>();
      for (const entry of entries) {
        const row = byKey.get(entry.videoKey);
        if (!row || placed.has(entry.videoKey)) continue;
        placed.add(entry.videoKey);
        // Imports without titles must not overwrite a title we already know.
        const placeholder = entry.title.endsWith(`· ${entry.videoKey}`);
        place(row, placeholder ? String(row.title) : entry.title, 'source');
      }
      for (const row of leftovers) place(row, String(row.title), String(row.origin));

      if (removedCount > 0) this.recalculateChannelAggregates(userId, channelId);
      db.exec('COMMIT');
      return { addedCount, removedCount };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  public getChannelSyncMeta(
    userId: string,
    channelId: string,
  ): {
    id: string;
    handle: string;
    sourceUrl: string;
    platform: string;
    contentScope: ChannelContentScope;
    youtubeChannelId: string;
    shortsContinuation: string;
    hasMoreShorts: boolean;
    fullSyncCompleted: boolean;
    title: string;
  } | null {
    const row = this.sqlite.db
      .prepare(
        `SELECT id, title, handle, source_url, platform, content_scope, youtube_channel_id, shorts_continuation, has_more_shorts, full_sync_completed
         FROM channel_feeds WHERE id = ? AND user_id = ? LIMIT 1`,
      )
      .get(channelId, userId) as Record<string, any> | undefined;
    if (!row) return null;
    const contentScope = resolveContentScope(row.content_scope, String(row.platform || ''));
    return {
      id: String(row.id),
      handle: String(row.handle || ''),
      sourceUrl: String(row.source_url || ''),
      platform: String(row.platform || 'YouTube Shorts'),
      contentScope,
      youtubeChannelId: String(row.youtube_channel_id || ''),
      shortsContinuation: String(row.shorts_continuation || ''),
      hasMoreShorts: Number(row.has_more_shorts) === 1,
      fullSyncCompleted: Number(row.full_sync_completed) === 1,
      title: String(row.title || ''),
    };
  }

  public updateChannelSyncMeta(
    userId: string,
    channelId: string,
    patch: {
      youtubeChannelId?: string;
      shortsContinuation?: string;
      hasMoreShorts?: boolean;
      fullSyncCompleted?: boolean;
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
             full_sync_completed = ?,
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
        patch.fullSyncCompleted !== undefined
          ? patch.fullSyncCompleted
            ? 1
            : 0
          : Number(existing.full_sync_completed) || 0,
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

    const reviewAgg = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS total
         FROM channel_review_items ri
         JOIN channel_videos v ON v.id = ri.video_id
         WHERE ri.user_id = ? AND ri.source != 'basic'`,
      )
      .get(userId) as { total?: number } | undefined;
    const reviewPendingAgg = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS c FROM channel_videos v
         WHERE v.user_id = ? AND v.status = 'done'
           AND v.review_status IN ('pending', 'running')`,
      )
      .get(userId) as { c?: number } | undefined;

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
      reviewItemsCount: Number(reviewAgg?.total) || 0,
      reviewPendingVideos: Number(reviewPendingAgg?.c) || 0,
      upNextSpotlight: upNextQueue[0] || null,
      upNextQueue,
      channels,
    };
  }

  private buildVideoFilter(query: {
    status?: string;
    q?: string;
  }): { where: string; params: any[] } {
    const parts: string[] = [];
    const params: any[] = [];

    const statusFilter = String(query.status || 'all').trim().toLowerCase();
    if (statusFilter === 'remaining') parts.push(`status != 'done'`);
    else if (statusFilter === 'new') parts.push(`status = 'new'`);
    else if (statusFilter === 'progress') parts.push(`status = 'progress'`);
    else if (statusFilter === 'done') parts.push(`status = 'done'`);

    const searchQ = String(query.q || '').trim().toLowerCase();
    if (searchQ) {
      const like = `%${searchQ}%`;
      parts.push(
        `(lower(title) LIKE ? OR lower(description) LIKE ? OR lower(items_json) LIKE ?
          OR CAST(queue_order AS TEXT) = ? OR '#' || CAST(queue_order AS TEXT) = ?)`,
      );
      params.push(like, like, like, searchQ, searchQ);
    }

    return { where: parts.length ? `WHERE ${parts.join(' AND ')}` : '', params };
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
    const orderSql = this.orderClause(summary.queueDirection);
    const requestedLimit = Math.max(8, Math.min(96, Number(query.limit) || 36));

    const cte = `WITH ordered AS (
      SELECT v.*,
             ROW_NUMBER() OVER (ORDER BY ${orderSql.replace('position_index', 'v.position_index').replace('created_at', 'v.created_at')}) AS queue_order,
             ${this.reviewCountSelect('v')} AS review_count
      FROM channel_videos v
      WHERE v.user_id = ? AND v.channel_id = ?
    )`;
    const cteParams: any[] = [userId, channelId];
    const filter = this.buildVideoFilter(query);

    const countRow = this.sqlite.db
      .prepare(`${cte} SELECT COUNT(*) AS c FROM ordered ${filter.where}`)
      .get(...cteParams, ...filter.params) as { c?: number } | undefined;
    const totalFiltered = Number(countRow?.c) || 0;

    const upNextId = summary.upNextVideo?.id || '';
    let upNextIdxInFiltered = -1;
    if (upNextId) {
      const filterAnd = filter.where ? `AND ${filter.where.replace(/^WHERE /, '')}` : '';
      const upNextRow = this.sqlite.db
        .prepare(`${cte} SELECT queue_order FROM ordered WHERE id = ? ${filterAnd}`)
        .get(...cteParams, upNextId, ...filter.params) as { queue_order?: number } | undefined;
      if (upNextRow) {
        const beforeRow = this.sqlite.db
          .prepare(
            `${cte} SELECT COUNT(*) AS c FROM ordered ${filter.where ? `${filter.where} AND` : 'WHERE'} queue_order <= ?`,
          )
          .get(...cteParams, ...filter.params, Number(upNextRow.queue_order) || 0) as
          | { c?: number }
          | undefined;
        upNextIdxInFiltered = Math.max(0, (Number(beforeRow?.c) || 0) - 1);
      }
    }

    const hasExplicitPage = Number.isFinite(Number(query.page)) && Number(query.page) > 0;
    const limit = requestedLimit;
    let desiredPage = hasExplicitPage ? Number(query.page) : 1;

    if (!hasExplicitPage && upNextIdxInFiltered >= limit) {
      desiredPage = Math.floor(upNextIdxInFiltered / limit) + 1;
    }

    const upNextPage = upNextIdxInFiltered >= 0 ? Math.floor(upNextIdxInFiltered / limit) + 1 : 1;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / limit));
    const page = Math.max(1, Math.min(totalPages, desiredPage));
    const offset = (page - 1) * limit;

    const rows = this.sqlite.db
      .prepare(
        `${cte} SELECT * FROM ordered ${filter.where} ORDER BY queue_order ASC LIMIT ? OFFSET ?`,
      )
      .all(...cteParams, ...filter.params, limit, offset) as Array<Record<string, any>>;

    const pageVideos = rows.map((r) =>
      this.mapVideoRow(r, Number(r.queue_order) || 1, upNextId),
    );

    if (pageVideos.length > 0) {
      const placeholders = pageVideos.map(() => '?').join(',');
      const previewRows = this.sqlite.db
        .prepare(
          `SELECT video_id, text FROM channel_review_items
           WHERE user_id = ? AND source != 'basic' AND video_id IN (${placeholders})
           ORDER BY CASE kind WHEN 'idiom' THEN 0 WHEN 'phrasal_verb' THEN 1 WHEN 'expression' THEN 2 WHEN 'slang' THEN 3 WHEN 'word' THEN 4 ELSE 5 END, created_at ASC`,
        )
        .all(userId, ...pageVideos.map((v) => v.id)) as Array<{ video_id: string; text: string }>;
      const previewMap = new Map<string, string[]>();
      for (const pr of previewRows) {
        const list = previewMap.get(pr.video_id) || [];
        if (list.length < 3 && pr.text) {
          list.push(pr.text);
          previewMap.set(pr.video_id, list);
        }
      }
      for (const pv of pageVideos) {
        pv.reviewPreview = previewMap.get(pv.id) || [];
      }
    }

    const reviewCountRow = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS c FROM channel_review_items
         WHERE user_id = ? AND channel_id = ? AND source != 'basic'`,
      )
      .get(userId, channelId) as { c?: number } | undefined;

    return {
      ...summary,
      reviewItemCount: Number(reviewCountRow?.c) || 0,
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
      contentScope?: ChannelContentScope;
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
    const contentScope = resolveContentScope(
      patch.contentScope !== undefined ? patch.contentScope : existing.content_scope,
      String(existing.platform || ''),
    );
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
             target_language = ?, queue_direction = ?, content_scope = ?, is_pinned = ?,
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
        contentScope,
        isPinned,
        accentColor,
        now,
        channelId,
        userId,
      );

    return this.getChannelDetail(userId, channelId);
  }

  public getChannelVideoCount(userId: string, channelId: string): number {
    const row = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS c FROM channel_videos WHERE user_id = ? AND channel_id = ?`,
      )
      .get(userId, channelId) as { c?: number } | undefined;
    return Number(row?.c) || 0;
  }

  public getUserNativeLanguage(userId: string): string {
    const row = this.sqlite.db
      .prepare('SELECT native_language FROM users WHERE id = ? LIMIT 1')
      .get(userId) as { native_language?: string } | undefined;
    return String(row?.native_language || '').trim();
  }

  public getChannelReviewContext(
    userId: string,
    channelId: string,
  ): { title: string; handle: string; targetLanguage: string; platform: string } | null {
    const row = this.sqlite.db
      .prepare(
        `SELECT title, handle, target_language, platform FROM channel_feeds
         WHERE id = ? AND user_id = ? LIMIT 1`,
      )
      .get(channelId, userId) as Record<string, any> | undefined;
    if (!row) return null;
    return {
      title: String(row.title || 'Channel'),
      handle: String(row.handle || ''),
      targetLanguage: String(row.target_language || 'ar'),
      platform: String(row.platform || 'YouTube Shorts'),
    };
  }

  public getVideoById(userId: string, channelId: string, videoId: string): ChannelVideoRecord | null {
    const row = this.sqlite.db
      .prepare(
        `SELECT v.*, ${this.reviewCountSelect('v')} AS review_count
         FROM channel_videos v
         WHERE v.id = ? AND v.channel_id = ? AND v.user_id = ? LIMIT 1`,
      )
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

  /* ------------------------------------------------------------------ */
  /* Review Shelf — AI shadow lines harvested from completed Shorts      */
  /* ------------------------------------------------------------------ */

  private parseExamplesJson(raw: unknown): ChannelReviewExample[] {
    try {
      const parsed = JSON.parse(String(raw || '[]'));
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((ex: any) => ({
          en: String(ex?.en || '').trim(),
          tr: String(ex?.tr || '').trim(),
        }))
        .filter((ex) => ex.en.length > 0)
        .slice(0, 4);
    } catch {
      return [];
    }
  }

  private parseTagsJson(raw: unknown): string[] {
    try {
      const parsed = JSON.parse(String(raw || '[]'));
      if (!Array.isArray(parsed)) return [];
      return parsed.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 10);
    } catch {
      return [];
    }
  }

  private mapReviewRow(row: Record<string, any>): ChannelReviewItem {
    return {
      id: String(row.id || ''),
      kind: (String(row.kind || 'expression') as ChannelReviewItemKind) || 'expression',
      text: String(row.text || ''),
      ipa: String(row.ipa || ''),
      meaning: String(row.meaning || ''),
      translation: String(row.translation || ''),
      usageNote: String(row.usage_note || ''),
      focusTip: String(row.focus_tip || ''),
      contextSentence: String(row.context_sentence || ''),
      examples: this.parseExamplesJson(row.examples_json),
      register: String(row.register || ''),
      masteryLevel: Number(row.mastery_level) || 0,
      reviewCount: Math.max(1, Number(row.review_count) || 1),
      lastReviewedAt: String(row.last_reviewed_at || ''),
      nextReviewAt: String(row.next_review_at || ''),
      userNote: String(row.user_note || ''),
      isFavorite: Number(row.is_favorite) === 1,
      tags: this.parseTagsJson(row.tags_json),
      startSec: Number(row.start_sec) || 0,
      endSec: Number(row.end_sec) || 0,
      source: String(row.source || 'ai'),
      createdAt: String(row.created_at || ''),
      channelId: String(row.channel_id || ''),
      channelTitle: String(row.channel_title || 'Channel'),
      channelHandle: String(row.channel_handle || ''),
      channelPlatform: String(row.channel_platform || 'YouTube Shorts'),
      channelAccentColor: String(row.accent_color || '#0071E3'),
      channelAvatarUrl: String(row.avatar_url || ''),
      videoId: String(row.video_id || ''),
      videoTitle: String(row.video_title || 'Short'),
      videoOrderNumber: Number(row.queue_order) || 0,
      videoDurationSeconds: Number(row.video_duration_seconds) || 0,
      youtubeVideoId: String(row.youtube_video_id || ''),
      videoSourceUrl: String(row.video_source_url || ''),
    };
  }

  public getReviewSummary(userId: string): ChannelReviewSummary {
    const byKind: Record<ChannelReviewItemKind, number> = {
      idiom: 0,
      phrasal_verb: 0,
      expression: 0,
      slang: 0,
      word: 0,
      sentence: 0,
    };

    const kindRows = this.sqlite.db
      .prepare(
        `SELECT ri.kind AS kind, COUNT(*) AS c
         FROM channel_review_items ri
         JOIN channel_videos v ON v.id = ri.video_id
         WHERE ri.user_id = ? AND ri.source != 'basic'
         GROUP BY ri.kind`,
      )
      .all(userId) as Array<{ kind?: string; c?: number }>;

    let totalItems = 0;
    for (const r of kindRows) {
      const kind = String(r.kind || '') as ChannelReviewItemKind;
      const count = Number(r.c) || 0;
      if (kind in byKind) byKind[kind] += count;
      totalItems += count;
    }

    const nowIso = new Date().toISOString();
    const todayPrefix = nowIso.slice(0, 10);
    const srsAgg = this.sqlite.db
      .prepare(
        `SELECT
           SUM(CASE WHEN ri.mastery_level >= 3 THEN 1 ELSE 0 END) AS mastered,
           SUM(CASE WHEN ri.mastery_level < 3 AND (ri.next_review_at = '' OR ri.next_review_at <= ?) THEN 1 ELSE 0 END) AS due,
           COALESCE(SUM(CASE WHEN ri.review_count > 0 THEN ri.review_count ELSE 1 END), 0) AS total_reviews,
           COALESCE(MIN(CASE WHEN ri.review_count > 0 THEN ri.review_count ELSE 1 END), 0) AS min_rc,
           COALESCE(MAX(CASE WHEN ri.review_count > 0 THEN ri.review_count ELSE 1 END), 0) AS max_rc,
           SUM(CASE WHEN ri.last_reviewed_at LIKE ? THEN 1 ELSE 0 END) AS reviewed_today,
           SUM(CASE WHEN ri.is_favorite = 1 THEN 1 ELSE 0 END) AS favorites_count
         FROM channel_review_items ri
         JOIN channel_videos v ON v.id = ri.video_id
         WHERE ri.user_id = ? AND ri.source != 'basic'`,
      )
      .get(nowIso, `${todayPrefix}%`, userId) as
      | {
          mastered?: number;
          due?: number;
          total_reviews?: number;
          min_rc?: number;
          max_rc?: number;
          reviewed_today?: number;
          favorites_count?: number;
        }
      | undefined;

    const minReviewCount = totalItems > 0 ? Math.max(1, Number(srsAgg?.min_rc) || 1) : 0;
    const maxReviewCount = totalItems > 0 ? Math.max(1, Number(srsAgg?.max_rc) || 1) : 0;
    const totalReviews = Number(srsAgg?.total_reviews) || 0;
    const avgReviewCount = totalItems > 0 ? Math.round((totalReviews / totalItems) * 10) / 10 : 0;

    let lowestTierCount = 0;
    if (totalItems > 0) {
      const tierRow = this.sqlite.db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM channel_review_items ri
           JOIN channel_videos v ON v.id = ri.video_id
           WHERE ri.user_id = ? AND ri.source != 'basic'
             AND (CASE WHEN ri.review_count > 0 THEN ri.review_count ELSE 1 END) = ?`,
        )
        .get(userId, minReviewCount) as { c?: number } | undefined;
      lowestTierCount = Number(tierRow?.c) || 0;
    }

    const videosAgg = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS completed,
                SUM(CASE WHEN review_status IN ('pending', 'running') THEN 1 ELSE 0 END) AS pending,
                SUM(CASE WHEN review_status = 'ready' AND EXISTS (
                  SELECT 1 FROM channel_review_items ri WHERE ri.video_id = channel_videos.id AND ri.source != 'basic'
                ) THEN 1 ELSE 0 END) AS prepared
         FROM channel_videos WHERE user_id = ? AND status = 'done'`,
      )
      .get(userId) as { completed?: number; pending?: number; prepared?: number } | undefined;

    const channelRows = this.sqlite.db
      .prepare(
        `SELECT ch.id AS id, ch.title AS title, ch.handle AS handle, ch.platform AS platform,
                ch.accent_color AS accent_color, ch.avatar_url AS avatar_url,
                COUNT(ri.id) AS item_count
         FROM channel_review_items ri
         JOIN channel_videos v ON v.id = ri.video_id
         JOIN channel_feeds ch ON ch.id = ri.channel_id
         WHERE ri.user_id = ? AND ri.source != 'basic' AND ch.user_id = ?
         GROUP BY ch.id
         ORDER BY item_count DESC, ch.title ASC`,
      )
      .all(userId, userId) as Array<Record<string, any>>;

    const platformMap = new Map<string, number>();
    for (const r of channelRows) {
      const plat = String(r.platform || 'YouTube Shorts');
      platformMap.set(plat, (platformMap.get(plat) || 0) + (Number(r.item_count) || 0));
    }

    const completedVideos = Number(videosAgg?.completed) || 0;
    const preparedVideos = Number(videosAgg?.prepared) || 0;

    return {
      totalItems,
      dueCount: Number(srsAgg?.due) || 0,
      masteredCount: Number(srsAgg?.mastered) || 0,
      totalReviews,
      minReviewCount,
      maxReviewCount,
      avgReviewCount,
      lowestTierCount,
      reviewedTodayCount: Number(srsAgg?.reviewed_today) || 0,
      favoritesCount: Number(srsAgg?.favorites_count) || 0,
      byKind,
      completedVideos,
      preparedVideos,
      pendingVideos: Number(videosAgg?.pending) || 0,
      platforms: Array.from(platformMap.entries())
        .map(([platform, itemCount]) => ({ platform, itemCount }))
        .sort((a, b) => b.itemCount - a.itemCount),
      channels: channelRows.map((r) => ({
        id: String(r.id || ''),
        title: String(r.title || 'Channel'),
        handle: String(r.handle || ''),
        platform: String(r.platform || 'YouTube Shorts'),
        accentColor: String(r.accent_color || '#0071E3'),
        avatarUrl: String(r.avatar_url || ''),
        itemCount: Number(r.item_count) || 0,
      })),
    };
  }

  public listReview(
    userId: string,
    query: {
      channelId?: string;
      platform?: string;
      kind?: string;
      mastery?: string;
      tier?: string;
      favorite?: boolean | string;
      due?: boolean | string;
      sort?: string;
      q?: string;
      page?: number;
      limit?: number;
    } = {},
  ): ChannelReviewListResult {
    const limit = Math.max(8, Math.min(200, Number(query.limit) || 36));
    const requestedPage = Math.max(1, Number(query.page) || 1);

    const base = `WITH video_orders AS (
      SELECT v.id AS vid,
             ROW_NUMBER() OVER (
               PARTITION BY v.channel_id
               ORDER BY
                 CASE WHEN ch.queue_direction = 'oldest_first' THEN v.position_index ELSE -v.position_index END ASC,
                 CASE WHEN ch.queue_direction = 'oldest_first' THEN v.created_at END ASC,
                 CASE WHEN ch.queue_direction != 'oldest_first' THEN v.created_at END DESC
             ) AS queue_order
      FROM channel_videos v
      JOIN channel_feeds ch ON ch.id = v.channel_id AND ch.user_id = v.user_id
      WHERE v.user_id = ?
    ),
    base AS (
      SELECT ri.*,
             (CASE WHEN ri.review_count > 0 THEN ri.review_count ELSE 1 END) AS effective_reviews,
             v.title AS video_title,
             v.source_url AS video_source_url,
             v.video_id AS youtube_video_id,
             v.duration_seconds AS video_duration_seconds,
             ch.title AS channel_title,
             ch.handle AS channel_handle,
             ch.platform AS channel_platform,
             ch.accent_color AS accent_color,
             ch.avatar_url AS avatar_url,
             COALESCE(vo.queue_order, 1) AS queue_order
      FROM channel_review_items ri
      JOIN channel_videos v ON v.id = ri.video_id
      JOIN channel_feeds ch ON ch.id = ri.channel_id AND ch.user_id = ri.user_id
      LEFT JOIN video_orders vo ON vo.vid = v.id
      WHERE ri.user_id = ? AND ri.source != 'basic'
    )`;

    const parts: string[] = [];
    const params: any[] = [userId, userId];

    const channelId = String(query.channelId || '').trim();
    if (channelId) {
      parts.push('channel_id = ?');
      params.push(channelId);
    }

    const platform = String(query.platform || '').trim().toLowerCase();
    if (platform && platform !== 'all') {
      parts.push('lower(channel_platform) = ?');
      params.push(platform);
    }

    const kind = String(query.kind || '').trim().toLowerCase();
    const nowIso = new Date().toISOString();
    if (kind === 'due') {
      parts.push("(mastery_level < 3 AND (next_review_at = '' OR next_review_at <= ?))");
      params.push(nowIso);
    } else if (kind && ['idiom', 'phrasal_verb', 'expression', 'slang', 'word', 'sentence'].includes(kind)) {
      parts.push('kind = ?');
      params.push(kind);
    }

    if (query.due === true || query.due === '1' || query.due === 'true') {
      parts.push("(mastery_level < 3 AND (next_review_at = '' OR next_review_at <= ?))");
      params.push(nowIso);
    }

    if (query.favorite === true || query.favorite === '1' || query.favorite === 'true') {
      parts.push('is_favorite = 1');
    }

    const tier = String(query.tier || '').trim().toLowerCase();
    if (tier === 'lowest') {
      parts.push(
        `effective_reviews = (SELECT COALESCE(MIN(CASE WHEN cri.review_count > 0 THEN cri.review_count ELSE 1 END), 1) FROM channel_review_items cri WHERE cri.user_id = ? AND cri.source != 'basic')`,
      );
      params.push(userId);
    } else if (tier === '1') {
      parts.push('effective_reviews = 1');
    } else if (tier === '2_3') {
      parts.push('effective_reviews BETWEEN 2 AND 3');
    } else if (tier === '4_plus') {
      parts.push('effective_reviews >= 4');
    }

    const mastery = String(query.mastery || '').trim().toLowerCase();
    if (mastery === 'mastered') {
      parts.push('mastery_level >= 3');
    } else if (mastery === 'learning') {
      parts.push('mastery_level < 3');
    }

    const searchQ = String(query.q || '').trim().toLowerCase();
    if (searchQ) {
      const like = `%${searchQ}%`;
      parts.push(
        `(lower(text) LIKE ? OR lower(meaning) LIKE ? OR lower(translation) LIKE ?
          OR lower(examples_json) LIKE ? OR lower(user_note) LIKE ? OR lower(video_title) LIKE ? OR lower(channel_title) LIKE ? OR lower(channel_platform) LIKE ?)`,
      );
      params.push(like, like, like, like, like, like, like, like);
    }

    const where = parts.length ? `WHERE ${parts.join(' AND ')}` : '';

    const countRow = this.sqlite.db
      .prepare(`${base} SELECT COUNT(*) AS c FROM base ${where}`)
      .get(...params) as { c?: number } | undefined;
    const totalItems = Number(countRow?.c) || 0;
    const totalPages = Math.max(1, Math.ceil(totalItems / limit));
    const page = Math.min(totalPages, requestedPage);
    const offset = (page - 1) * limit;

    const sortKey = String(query.sort || 'least_reviewed').trim().toLowerCase();
    let orderBy =
      "ORDER BY effective_reviews ASC, CASE WHEN last_reviewed_at = '' THEN created_at ELSE last_reviewed_at END ASC, created_at ASC, id ASC";
    if (sortKey === 'most_reviewed') {
      orderBy = 'ORDER BY effective_reviews DESC, last_reviewed_at DESC, created_at DESC';
    } else if (sortKey === 'recent') {
      orderBy = 'ORDER BY created_at DESC, id DESC';
    } else if (sortKey === 'oldest_reviewed') {
      orderBy = "ORDER BY CASE WHEN last_reviewed_at = '' THEN '0' ELSE last_reviewed_at END ASC, effective_reviews ASC";
    } else if (sortKey === 'alpha') {
      orderBy = 'ORDER BY lower(text) ASC, id ASC';
    } else if (sortKey === 'due') {
      orderBy = 'ORDER BY mastery_level ASC, effective_reviews ASC, next_review_at ASC, created_at DESC';
    }

    const rows = this.sqlite.db
      .prepare(`${base} SELECT * FROM base ${where} ${orderBy} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Array<Record<string, any>>;

    return {
      summary: this.getReviewSummary(userId),
      items: rows.map((r) => this.mapReviewRow(r)),
      pagination: { page, limit, totalItems, totalPages },
    };
  }

  public getVideoReviewItems(
    userId: string,
    channelId: string,
    videoId: string,
  ): { status: ChannelReviewStatus; items: ChannelReviewItem[]; error: string } | null {
    const video = this.sqlite.db
      .prepare(
        `SELECT review_status, review_error FROM channel_videos
         WHERE id = ? AND channel_id = ? AND user_id = ? LIMIT 1`,
      )
      .get(videoId, channelId, userId) as
      | { review_status?: string; review_error?: string }
      | undefined;
    if (!video) return null;

    const rows = this.sqlite.db
      .prepare(
        `SELECT ri.*, v.title AS video_title, v.source_url AS video_source_url,
                v.video_id AS youtube_video_id, v.duration_seconds AS video_duration_seconds,
                ch.title AS channel_title, ch.handle AS channel_handle, ch.platform AS channel_platform,
                ch.accent_color AS accent_color, ch.avatar_url AS avatar_url,
                (SELECT COUNT(*) FROM channel_videos cv
                  WHERE cv.channel_id = v.channel_id
                    AND (
                      (ch.queue_direction = 'oldest_first' AND (cv.position_index < v.position_index OR (cv.position_index = v.position_index AND cv.created_at < v.created_at)))
                      OR
                      (ch.queue_direction != 'oldest_first' AND (cv.position_index > v.position_index OR (cv.position_index = v.position_index AND cv.created_at > v.created_at)))
                    )) + 1 AS queue_order
         FROM channel_review_items ri
         JOIN channel_videos v ON v.id = ri.video_id
         JOIN channel_feeds ch ON ch.id = ri.channel_id
         WHERE ri.user_id = ? AND ri.channel_id = ? AND ri.video_id = ? AND ri.source != 'basic'
         ORDER BY ri.start_sec ASC, ri.end_sec ASC, ri.created_at ASC`,
      )
      .all(userId, channelId, videoId) as Array<Record<string, any>>;

    return {
      status: (String(video.review_status || '') as ChannelReviewStatus) || '',
      items: rows.map((r) => this.mapReviewRow(r)),
      error: String(video.review_error || ''),
    };
  }

  public replaceVideoReviewItems(
    userId: string,
    channelId: string,
    videoId: string,
    items: ChannelReviewSeed[],
  ): void {
    const now = new Date().toISOString();
    const insert = this.sqlite.db.prepare(
      `INSERT INTO channel_review_items (
         id, user_id, channel_id, video_id, kind, text, ipa, meaning, translation,
         usage_note, focus_tip, context_sentence, examples_json, register,
         mastery_level, review_count, last_reviewed_at, next_review_at,
         user_note, is_favorite, tags_json,
         start_sec, end_sec, source, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const normKey = (t: string) => String(t || '').trim().toLowerCase().replace(/[.!?,"“”]+$/g, '').replace(/\s+/g, ' ');

    this.sqlite.db.exec('BEGIN IMMEDIATE');
    try {
      const existingRows = this.sqlite.db
        .prepare(
          `SELECT text, mastery_level, review_count, last_reviewed_at, next_review_at, user_note, is_favorite, tags_json
           FROM channel_review_items WHERE video_id = ? AND user_id = ? AND source != 'manual'`,
        )
        .all(videoId, userId) as Array<Record<string, any>>;

      const preserved = new Map<string, Record<string, any>>();
      for (const ex of existingRows) {
        const k = normKey(String(ex.text || ''));
        if (k && !preserved.has(k)) preserved.set(k, ex);
      }

      this.sqlite.db
        .prepare("DELETE FROM channel_review_items WHERE video_id = ? AND user_id = ? AND source != 'manual'")
        .run(videoId, userId);

      for (const item of items) {
        const prev = preserved.get(normKey(item.text));
        const reviewCount = prev ? Math.max(1, Number(prev.review_count) || 1) : 1;
        const masteryLevel = prev ? Number(prev.mastery_level) || 0 : 0;
        const lastReviewedAt = prev ? String(prev.last_reviewed_at || '') : now;
        const nextReviewAt = prev ? String(prev.next_review_at || '') : '';
        const userNote = prev ? String(prev.user_note || '') : String(item.userNote || '');
        const isFavorite = prev ? (Number(prev.is_favorite) === 1 ? 1 : 0) : item.isFavorite ? 1 : 0;
        const tagsJson = prev ? String(prev.tags_json || '[]') : JSON.stringify(item.tags || []);

        insert.run(
          `cri_${uuidv4()}`,
          userId,
          channelId,
          videoId,
          item.kind,
          item.text,
          item.ipa || '',
          item.meaning || '',
          item.translation || '',
          item.usageNote || '',
          item.focusTip || '',
          item.contextSentence || '',
          JSON.stringify(Array.isArray(item.examples) ? item.examples : []),
          item.register || '',
          masteryLevel,
          reviewCount,
          lastReviewedAt,
          nextReviewAt,
          userNote,
          isFavorite,
          tagsJson,
          Math.round(Math.max(0, Number(item.startSec) || 0) * 1000) / 1000,
          Math.round(Math.max(0, Number(item.endSec) || 0) * 1000) / 1000,
          item.source || 'ai',
          now,
        );
      }

      this.sqlite.db
        .prepare(
          `UPDATE channel_videos
           SET review_status = 'ready', reviewed_at = ?, review_error = '', updated_at = ?
           WHERE id = ? AND channel_id = ? AND user_id = ?`,
        )
        .run(now, now, videoId, channelId, userId);

      this.sqlite.db.exec('COMMIT');
    } catch (err) {
      try {
        this.sqlite.db.exec('ROLLBACK');
      } catch {
        /* already rolled back */
      }
      throw err;
    }
  }

  public addManualReviewItem(
    userId: string,
    channelId: string,
    videoId: string,
    seed: ChannelReviewSeed,
  ): ChannelReviewItem {
    const now = new Date().toISOString();
    const id = `cri_${uuidv4()}`;
    this.sqlite.db
      .prepare(
        `INSERT INTO channel_review_items (
           id, user_id, channel_id, video_id, kind, text, ipa, meaning, translation,
           usage_note, focus_tip, context_sentence, examples_json, register,
           mastery_level, review_count, last_reviewed_at, next_review_at,
           user_note, is_favorite, tags_json,
           start_sec, end_sec, source, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, '', ?, ?, ?, ?, ?, 'manual', ?)`,
      )
      .run(
        id,
        userId,
        channelId,
        videoId,
        seed.kind || 'idiom',
        seed.text,
        seed.ipa || '',
        seed.meaning || '',
        seed.translation || '',
        seed.usageNote || '',
        seed.focusTip || '',
        seed.contextSentence || '',
        JSON.stringify(Array.isArray(seed.examples) ? seed.examples : []),
        seed.register || 'everyday',
        now,
        seed.userNote || '',
        seed.isFavorite ? 1 : 0,
        JSON.stringify(Array.isArray(seed.tags) ? seed.tags : []),
        Math.max(0, Number(seed.startSec) || 0),
        Math.max(0, Number(seed.endSec) || 0),
        now,
      );

    this.sqlite.db
      .prepare(
        `UPDATE channel_videos SET review_status = 'ready', reviewed_at = ?, review_error = '', updated_at = ?
         WHERE id = ? AND channel_id = ? AND user_id = ?`,
      )
      .run(now, now, videoId, channelId, userId);

    return this.getReviewItemById(userId, id)!;
  }

  public getReviewItemById(userId: string, itemId: string): ChannelReviewItem | null {
    const row = this.sqlite.db
      .prepare(
        `SELECT ri.*, v.title AS video_title, v.source_url AS video_source_url,
                v.video_id AS youtube_video_id, v.duration_seconds AS video_duration_seconds,
                ch.title AS channel_title, ch.handle AS channel_handle, ch.platform AS channel_platform,
                ch.accent_color AS accent_color, ch.avatar_url AS avatar_url,
                1 AS queue_order
         FROM channel_review_items ri
         JOIN channel_videos v ON v.id = ri.video_id
         JOIN channel_feeds ch ON ch.id = ri.channel_id
         WHERE ri.id = ? AND ri.user_id = ? LIMIT 1`,
      )
      .get(itemId, userId) as Record<string, any> | undefined;
    return row ? this.mapReviewRow(row) : null;
  }

  public rateReviewItem(
    userId: string,
    itemId: string,
    rating: ChannelReviewMasteryRating,
  ): ChannelReviewItem | null {
    const existing = this.sqlite.db
      .prepare('SELECT id, mastery_level, review_count FROM channel_review_items WHERE id = ? AND user_id = ? LIMIT 1')
      .get(itemId, userId) as { id: string; mastery_level?: number; review_count?: number } | undefined;
    if (!existing) return null;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const prevLevel = Number(existing.mastery_level) || 0;
    let nextLevel = prevLevel;
    let delayMs = 0;

    if (rating === 'again') {
      nextLevel = 0;
      delayMs = 0;
    } else if (rating === 'hard') {
      nextLevel = Math.max(1, prevLevel);
      delayMs = 12 * 60 * 60 * 1000;
    } else if (rating === 'good') {
      nextLevel = Math.min(3, Math.max(2, prevLevel + 1));
      delayMs = 3 * 24 * 60 * 60 * 1000;
    } else {
      nextLevel = 3;
      delayMs = 10 * 24 * 60 * 60 * 1000;
    }

    const nextReviewAt = delayMs > 0 ? new Date(nowMs + delayMs).toISOString() : nowIso;
    const nextCount = Math.max(1, Number(existing.review_count) || 1) + 1;

    this.sqlite.db
      .prepare(
        `UPDATE channel_review_items
         SET mastery_level = ?, review_count = ?, last_reviewed_at = ?, next_review_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(nextLevel, nextCount, nowIso, nextReviewAt, itemId, userId);

    return this.getReviewItemById(userId, itemId);
  }

  public logReviewItem(
    userId: string,
    itemId: string,
    opts: { delta?: number; rating?: ChannelReviewMasteryRating } = {},
  ): {
    item: ChannelReviewItem;
    summary: ChannelReviewSummary;
    tierLeveledUp: boolean;
    previousMinReviewCount: number;
  } | null {
    const existing = this.sqlite.db
      .prepare('SELECT id, mastery_level, review_count FROM channel_review_items WHERE id = ? AND user_id = ? LIMIT 1')
      .get(itemId, userId) as { id: string; mastery_level?: number; review_count?: number } | undefined;
    if (!existing) return null;

    const prevMinRow = this.sqlite.db
      .prepare(
        `SELECT COALESCE(MIN(CASE WHEN review_count > 0 THEN review_count ELSE 1 END), 1) AS m
         FROM channel_review_items WHERE user_id = ? AND source != 'basic'`,
      )
      .get(userId) as { m?: number } | undefined;
    const previousMinReviewCount = Math.max(1, Number(prevMinRow?.m) || 1);

    const delta = Math.max(1, Math.min(10, Math.floor(Number(opts.delta) || 1)));
    const currentCount = Math.max(1, Number(existing.review_count) || 1);
    const nextCount = currentCount + delta;
    const prevLevel = Number(existing.mastery_level) || 0;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    let nextLevel = prevLevel;
    let nextReviewAt = '';
    if (opts.rating === 'again') {
      nextLevel = 0;
      nextReviewAt = nowIso;
    } else if (opts.rating === 'hard') {
      nextLevel = Math.max(1, prevLevel);
      nextReviewAt = new Date(nowMs + 12 * 3600 * 1000).toISOString();
    } else if (opts.rating === 'good') {
      nextLevel = Math.min(3, Math.max(2, prevLevel + 1));
      nextReviewAt = new Date(nowMs + 3 * 86400 * 1000).toISOString();
    } else if (opts.rating === 'easy') {
      nextLevel = 3;
      nextReviewAt = new Date(nowMs + 10 * 86400 * 1000).toISOString();
    } else {
      const autoLevel = nextCount >= 5 ? 3 : nextCount >= 3 ? 2 : 1;
      nextLevel = Math.min(3, Math.max(prevLevel, autoLevel));
      nextReviewAt = new Date(nowMs + (nextCount >= 4 ? 7 : 2) * 86400 * 1000).toISOString();
    }

    this.sqlite.db
      .prepare(
        `UPDATE channel_review_items
         SET review_count = ?, mastery_level = ?, last_reviewed_at = ?, next_review_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(nextCount, nextLevel, nowIso, nextReviewAt, itemId, userId);

    const item = this.getReviewItemById(userId, itemId)!;
    const summary = this.getReviewSummary(userId);
    const tierLeveledUp = summary.totalItems > 0 && summary.minReviewCount > previousMinReviewCount;

    return { item, summary, tierLeveledUp, previousMinReviewCount };
  }

  public undoReviewItem(userId: string, itemId: string): { item: ChannelReviewItem; summary: ChannelReviewSummary } | null {
    const existing = this.sqlite.db
      .prepare('SELECT id, review_count FROM channel_review_items WHERE id = ? AND user_id = ? LIMIT 1')
      .get(itemId, userId) as { id: string; review_count?: number } | undefined;
    if (!existing) return null;

    const currentCount = Math.max(1, Number(existing.review_count) || 1);
    const nextCount = Math.max(1, currentCount - 1);

    this.sqlite.db
      .prepare(`UPDATE channel_review_items SET review_count = ? WHERE id = ? AND user_id = ?`)
      .run(nextCount, itemId, userId);

    return {
      item: this.getReviewItemById(userId, itemId)!,
      summary: this.getReviewSummary(userId),
    };
  }

  public updateReviewItem(
    userId: string,
    itemId: string,
    patch: UpdateReviewItemDto,
  ): ChannelReviewItem | null {
    const existing = this.sqlite.db
      .prepare('SELECT * FROM channel_review_items WHERE id = ? AND user_id = ? LIMIT 1')
      .get(itemId, userId) as Record<string, any> | undefined;
    if (!existing) return null;

    const text = patch.text !== undefined ? String(patch.text).trim() || String(existing.text) : String(existing.text);
    const kind = patch.kind !== undefined ? String(patch.kind).trim() : String(existing.kind);
    const ipa = patch.ipa !== undefined ? String(patch.ipa).trim() : String(existing.ipa || '');
    const translation = patch.translation !== undefined ? String(patch.translation).trim() : String(existing.translation || '');
    const meaning = patch.meaning !== undefined ? String(patch.meaning).trim() : String(existing.meaning || '');
    const usageNote = patch.usageNote !== undefined ? String(patch.usageNote).trim() : String(existing.usage_note || '');
    const focusTip = patch.focusTip !== undefined ? String(patch.focusTip).trim() : String(existing.focus_tip || '');
    const userNote = patch.userNote !== undefined ? String(patch.userNote).trim() : String(existing.user_note || '');
    const isFavorite = patch.isFavorite !== undefined ? (patch.isFavorite ? 1 : 0) : Number(existing.is_favorite) || 0;
    const reviewCount =
      patch.reviewCount !== undefined && Number.isFinite(Number(patch.reviewCount))
        ? Math.max(1, Math.floor(Number(patch.reviewCount)))
        : Math.max(1, Number(existing.review_count) || 1);
    const examplesJson =
      patch.examples !== undefined
        ? JSON.stringify(
            (Array.isArray(patch.examples) ? patch.examples : [])
              .map((ex) => ({ en: String(ex?.en || '').trim(), tr: String(ex?.tr || '').trim() }))
              .filter((ex) => ex.en.length > 0)
              .slice(0, 4),
          )
        : String(existing.examples_json || '[]');
    const tagsJson =
      patch.tags !== undefined
        ? JSON.stringify((Array.isArray(patch.tags) ? patch.tags : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 10))
        : String(existing.tags_json || '[]');

    this.sqlite.db
      .prepare(
        `UPDATE channel_review_items
         SET kind = ?, text = ?, ipa = ?, translation = ?, meaning = ?,
             usage_note = ?, focus_tip = ?, user_note = ?, is_favorite = ?,
             review_count = ?, examples_json = ?, tags_json = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        kind,
        text,
        ipa,
        translation,
        meaning,
        usageNote,
        focusTip,
        userNote,
        isFavorite,
        reviewCount,
        examplesJson,
        tagsJson,
        itemId,
        userId,
      );

    return this.getReviewItemById(userId, itemId);
  }

  public bulkReviewAction(
    userId: string,
    ids: string[],
    action: 'log_review' | 'favorite' | 'unfavorite' | 'delete',
  ): { affected: number; summary: ChannelReviewSummary } {
    const cleanIds = Array.from(new Set((Array.isArray(ids) ? ids : []).map((x) => String(x || '').trim()).filter(Boolean)));
    if (cleanIds.length === 0) {
      return { affected: 0, summary: this.getReviewSummary(userId) };
    }
    const placeholders = cleanIds.map(() => '?').join(',');
    const nowIso = new Date().toISOString();
    let changes = 0;

    if (action === 'log_review') {
      const res = this.sqlite.db
        .prepare(
          `UPDATE channel_review_items
           SET review_count = (CASE WHEN review_count > 0 THEN review_count ELSE 1 END) + 1,
               last_reviewed_at = ?
           WHERE user_id = ? AND id IN (${placeholders})`,
        )
        .run(nowIso, userId, ...cleanIds);
      changes = Number(res.changes) || 0;
    } else if (action === 'favorite' || action === 'unfavorite') {
      const favVal = action === 'favorite' ? 1 : 0;
      const res = this.sqlite.db
        .prepare(
          `UPDATE channel_review_items SET is_favorite = ? WHERE user_id = ? AND id IN (${placeholders})`,
        )
        .run(favVal, userId, ...cleanIds);
      changes = Number(res.changes) || 0;
    } else if (action === 'delete') {
      const res = this.sqlite.db
        .prepare(`DELETE FROM channel_review_items WHERE user_id = ? AND id IN (${placeholders})`)
        .run(userId, ...cleanIds);
      changes = Number(res.changes) || 0;
    }

    return { affected: changes, summary: this.getReviewSummary(userId) };
  }

  public findOrCreateQuickCaptureVideo(userId: string): { channelId: string; videoId: string } {
    const existingFeed = this.sqlite.db
      .prepare(`SELECT id FROM channel_feeds WHERE user_id = ? AND preset_id = 'quick_captures' LIMIT 1`)
      .get(userId) as { id?: string } | undefined;

    let channelId = existingFeed?.id ? String(existingFeed.id) : '';
    if (!channelId) {
      const created = this.createChannel(userId, {
        presetId: 'quick_captures',
        handle: '@QuickCaptures',
        title: 'Quick Captures',
        creator: 'Personal Notes',
        platform: 'Custom',
        sourceUrl: '',
        accentColor: '#0071E3',
        category: 'vocabulary',
        description: 'Standalone idioms and expressions captured directly in Study Bank.',
        contentScope: 'feed',
        videos: [
          {
            videoKey: 'quick_capture_box',
            videoId: 'quick_capture_box',
            sourceUrl: 'https://flaptap.local/quick-captures',
            platform: 'Custom',
            isShort: false,
            title: 'Standalone Study Captures',
            description: 'Expressions added directly from Study Bank.',
            thumbnailUrl: '',
            durationSeconds: 30,
            publishedAt: new Date().toISOString(),
            items: [],
          },
        ],
      });
      channelId = created.id;
    }

    const existingVid = this.sqlite.db
      .prepare(`SELECT id FROM channel_videos WHERE user_id = ? AND channel_id = ? LIMIT 1`)
      .get(userId, channelId) as { id?: string } | undefined;

    let videoId = existingVid?.id ? String(existingVid.id) : '';
    if (!videoId) {
      this.insertVideosIntoChannel(userId, channelId, [
        {
          videoKey: 'quick_capture_box',
          videoId: 'quick_capture_box',
          sourceUrl: 'https://flaptap.local/quick-captures',
          platform: 'Custom',
          isShort: false,
          title: 'Standalone Study Captures',
          description: 'Expressions added directly from Study Bank.',
          thumbnailUrl: '',
          durationSeconds: 30,
          publishedAt: new Date().toISOString(),
          items: [],
        },
      ]);
      const insertedVid = this.sqlite.db
        .prepare(`SELECT id FROM channel_videos WHERE user_id = ? AND channel_id = ? LIMIT 1`)
        .get(userId, channelId) as { id?: string } | undefined;
      videoId = String(insertedVid?.id || '');
    }

    return { channelId, videoId };
  }

  public updateVideoNotes(
    userId: string,
    channelId: string,
    videoId: string,
    notes: string,
  ): ChannelVideoRecord | null {
    const existing = this.getVideoById(userId, channelId, videoId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.sqlite.db
      .prepare(
        `UPDATE channel_videos SET notes = ?, updated_at = ? WHERE id = ? AND channel_id = ? AND user_id = ?`,
      )
      .run(String(notes || ''), now, videoId, channelId, userId);
    return this.getVideoById(userId, channelId, videoId);
  }

  public deleteReviewItem(userId: string, itemId: string): boolean {
    const res = this.sqlite.db
      .prepare('DELETE FROM channel_review_items WHERE id = ? AND user_id = ?')
      .run(itemId, userId);
    return (Number(res.changes) || 0) > 0;
  }

  public markVideoReviewStatus(
    userId: string,
    channelId: string,
    videoId: string,
    status: ChannelReviewStatus,
    error = '',
  ): void {
    this.sqlite.db
      .prepare(
        `UPDATE channel_videos
         SET review_status = ?, review_error = ?, updated_at = ?
         WHERE id = ? AND channel_id = ? AND user_id = ?`,
      )
      .run(status, error, new Date().toISOString(), videoId, channelId, userId);
  }

  public listDoneVideosPendingReview(
    userId: string,
    channelId = '',
  ): Array<{ channelId: string; videoId: string; title: string }> {
    const rows = this.sqlite.db
      .prepare(
        `SELECT v.channel_id, v.id, v.title FROM channel_videos v
         WHERE v.user_id = ? AND v.status = 'done'
           AND (
             v.review_status IN ('pending', 'running', 'failed')
             OR (
               v.review_status = 'ready'
               AND NOT EXISTS (
                 SELECT 1 FROM channel_review_items ri
                 WHERE ri.video_id = v.id AND ri.source != 'basic'
               )
             )
           )
           ${channelId ? 'AND v.channel_id = ?' : ''}
         ORDER BY v.updated_at DESC`,
      )
      .all(...(channelId ? [userId, channelId] : [userId])) as Array<Record<string, any>>;
    return rows.map((r) => ({
      channelId: String(r.channel_id || ''),
      videoId: String(r.id || ''),
      title: String(r.title || ''),
    }));
  }

  public countReviewItems(userId: string): number {
    const row = this.sqlite.db
      .prepare(
        `SELECT COUNT(*) AS c FROM channel_review_items
         WHERE user_id = ? AND source != 'basic'`,
      )
      .get(userId) as { c?: number } | undefined;
    return Number(row?.c) || 0;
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
