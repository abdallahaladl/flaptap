import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SqliteService } from '../../core/database/sqlite.service';
import { parseYoutubeListRef, resolveContentScope } from './content-plus.lists';
import { STATUS_SQL } from './content-plus.progress.repository';
import {
  CollectionKind,
  ContentScope,
  ListType,
  QueueDirection,
  SourceKind,
  SourceRecord,
  Totals,
  VideoCard,
  VideoEntry,
  VideoQuery,
  VideoStatus,
} from './content-plus.types';

type Row = Record<string, any>;

/** `preset_id` of the list that collects single videos. */
export const SAVED_VIDEOS_ID = 'saved_videos';

/** Named one by one, because the unread drill texts of Study Radar make `v.*` several times slower. */
const VIDEO_COLUMNS = [
  'id', 'channel_id', 'user_id', 'video_key', 'video_id', 'source_url', 'platform', 'is_short', 'position_index', 'title',
  'thumbnail_url', 'published_at', 'created_at', 'origin', 'is_fresh',
].map((column) => `v.${column}`);

/** Every video of a learner with its shared progress and its place in the queue of its source. */
const CARDS_SQL = `SELECT ${VIDEO_COLUMNS.join(', ')}, COALESCE(p.watched_pct, 0) AS watched_pct, COALESCE(p.position_sec, 0) AS position_sec,
    COALESCE(p.watched_sec, 0) AS watched_sec, COALESCE(p.notes, '') AS shared_notes, COALESCE(p.lesson_id, '') AS lesson_id,
    COALESCE(p.last_watched_at, '') AS last_watched_at, MAX(COALESCE(p.last_watched_at, ''), COALESCE(p.done_at, '')) AS studied_at,
    COALESCE(NULLIF(CAST(ROUND(p.duration_sec) AS INTEGER), 0), v.duration_seconds) AS seconds,
    ${STATUS_SQL} AS state,
    ROW_NUMBER() OVER (
      PARTITION BY v.channel_id
      ORDER BY CASE WHEN f.queue_direction = 'oldest_first' THEN v.position_index ELSE -v.position_index END, v.created_at
    ) AS queue_order
  FROM channel_videos v
  JOIN channel_feeds f ON f.id = v.channel_id
  LEFT JOIN video_progress p ON p.user_id = v.user_id AND p.video_key = v.video_key
  WHERE v.user_id = ?`;

const TOTALS_SQL = `COUNT(*) AS videos, SUM(state = 'done') AS done, SUM(state = 'progress') AS in_progress, SUM(is_fresh) AS fresh,
  SUM(seconds) AS seconds_total, SUM(CASE WHEN state = 'done' THEN 0 ELSE MAX(0, seconds - watched_sec) END) AS seconds_left,
  MAX(studied_at) AS studied_at`;

/** The lesson the learner linked while it exists, otherwise the one they already made from this video. */
const LESSON_SQL = `COALESCE(
  (SELECT l.id FROM lessons l WHERE l.id = c.lesson_id AND l.user_id = c.user_id),
  (SELECT l.id FROM lessons l WHERE l.track = 'media_hub' AND l.video_id = c.video_id AND c.video_id != '' AND l.user_id = c.user_id
   ORDER BY l.updated_at DESC LIMIT 1), '')`;

const UP_NEXT_ORDER = `state = 'progress' DESC, CASE WHEN state = 'progress' THEN last_watched_at END DESC, queue_order`;

const SORTS: Record<string, string> = {
  queue: 'queue_order',
  longest: 'seconds DESC, queue_order',
  shortest: 'seconds = 0, seconds, queue_order',
};

export interface SourceStats {
  totals: Totals;
  studiedAt: string;
}

function toTotals(row: Row | undefined): Totals {
  const videos = Number(row?.videos) || 0;
  const done = Number(row?.done) || 0;
  const secondsTotal = Math.round(Number(row?.seconds_total) || 0);
  const secondsLeft = Math.round(Number(row?.seconds_left) || 0);
  return {
    videos,
    done,
    inProgress: Number(row?.in_progress) || 0,
    remaining: videos - done,
    fresh: Number(row?.fresh) || 0,
    secondsTotal,
    secondsWatched: secondsTotal - secondsLeft,
    secondsLeft,
    completionPct: videos ? Math.round((done / videos) * 1000) / 10 : 0,
  };
}

function toCard(row: Row): VideoCard {
  return {
    id: String(row.id),
    sourceId: String(row.channel_id),
    videoId: String(row.video_id),
    url: String(row.source_url),
    title: String(row.title),
    thumbnailUrl: String(row.thumbnail_url),
    isShort: Number(row.is_short) === 1,
    platform: String(row.platform),
    durationSeconds: Number(row.seconds) || 0,
    publishedAt: String(row.published_at || ''),
    order: Number(row.queue_order),
    status: row.state as VideoStatus,
    watchedPct: Number(row.watched_pct),
    positionSeconds: Number(row.position_sec),
    isFresh: Number(row.is_fresh) === 1,
    isUpNext: Number(row.is_up_next) === 1,
    lessonId: String(row.live_lesson_id || ''),
    notes: String(row.shared_notes),
    studiedAt: String(row.studied_at || ''),
  };
}

function kindOf(row: Row, scope: ContentScope): SourceKind {
  if (row.preset_id || scope === 'collection') return 'list';
  if (scope === 'playlist') return (row.source_kind as CollectionKind) || 'playlist';
  if (scope !== 'feed' && /^YouTube/.test(row.platform) && (row.youtube_channel_id || row.source_url)) return 'channel';
  return row.source_url && row.platform !== 'Custom' ? 'feed' : 'list';
}

function toSource(row: Row): SourceRecord {
  const scope = resolveContentScope(row.content_scope, String(row.platform));
  const kind = kindOf(row, scope);
  const listType: ListType | '' =
    row.preset_id === SAVED_VIDEOS_ID
      ? 'saved'
      : scope === 'playlist' || kind === 'list'
        ? parseYoutubeListRef(row.source_url)?.listType || (kind === 'list' ? 'custom' : 'playlist')
        : '';
  return {
    id: String(row.id),
    userId: String(row.user_id),
    presetId: String(row.preset_id),
    title: String(row.title),
    handle: String(row.handle),
    creator: String(row.creator),
    platform: String(row.platform),
    kind,
    contentScope: kind === 'list' ? 'collection' : kind === 'feed' ? 'feed' : scope,
    listType,
    sourceUrl: String(row.source_url),
    avatarUrl: String(row.avatar_url),
    youtubeChannelId: String(row.youtube_channel_id),
    isPinned: Number(row.is_pinned) === 1,
    queueDirection: row.queue_direction === 'oldest_first' ? 'oldest_first' : 'newest_first',
    canSync: kind !== 'list',
    fullyRead: Number(row.full_sync_completed) === 1,
    // Tokens saved by Study Radar belong to another YouTube page and cannot be continued here.
    resumeToken: /^list:(.+)$/.exec(String(row.shorts_continuation))?.[1] || '',
    checkSignature: String(row.check_signature),
    lastSyncedAt: String(row.last_synced_at),
    lastCheckedAt: String(row.last_checked_at),
  };
}

export interface NewSource {
  title: string;
  platform: string;
  contentScope: ContentScope;
  sourceUrl: string;
  kind?: CollectionKind;
  presetId?: string;
  handle?: string;
  creator?: string;
  avatarUrl?: string;
  youtubeChannelId?: string;
  queueDirection: QueueDirection;
}

export interface SourcePatch {
  title?: string;
  handle?: string;
  creator?: string;
  avatarUrl?: string;
  youtubeChannelId?: string;
  isPinned?: boolean;
  queueDirection?: QueueDirection;
  fullyRead?: boolean;
  resumeToken?: string;
  checkSignature?: string;
  lastSyncedAt?: string;
  lastCheckedAt?: string;
}

const PATCH_COLUMNS: Record<keyof SourcePatch, string> = {
  title: 'title',
  handle: 'handle',
  creator: 'creator',
  avatarUrl: 'avatar_url',
  youtubeChannelId: 'youtube_channel_id',
  isPinned: 'is_pinned',
  queueDirection: 'queue_direction',
  fullyRead: 'full_sync_completed',
  resumeToken: 'shorts_continuation',
  checkSignature: 'check_signature',
  lastSyncedAt: 'last_synced_at',
  lastCheckedAt: 'last_checked_at',
};

@Injectable()
export class ContentPlusRepository {
  private inTransaction = false;

  constructor(private readonly sqlite: SqliteService) {}

  private get db() {
    return this.sqlite.db;
  }

  private transaction<T>(run: () => T): T {
    if (this.inTransaction) return run();
    this.db.exec('BEGIN IMMEDIATE');
    this.inTransaction = true;
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    } finally {
      this.inTransaction = false;
    }
  }

  /* ---------- Sources ---------- */

  public listSources(userId: string): SourceRecord[] {
    return (
      this.db
        .prepare('SELECT * FROM channel_feeds WHERE user_id = ? ORDER BY is_pinned DESC, updated_at DESC, created_at DESC')
        .all(userId) as Row[]
    ).map(toSource);
  }

  /** Sources of every learner, for the freshness timer. */
  public listAllSources(): SourceRecord[] {
    return (this.db.prepare('SELECT * FROM channel_feeds').all() as Row[]).map(toSource);
  }

  public findSource(userId: string, id: string): SourceRecord | null {
    const row = this.db.prepare('SELECT * FROM channel_feeds WHERE id = ? AND user_id = ?').get(id, userId) as Row | undefined;
    return row ? toSource(row) : null;
  }

  public findSourceByPreset(userId: string, presetId: string): SourceRecord | null {
    const row = this.db
      .prepare('SELECT * FROM channel_feeds WHERE user_id = ? AND preset_id = ? LIMIT 1')
      .get(userId, presetId) as Row | undefined;
    return row ? toSource(row) : null;
  }

  public createSource(userId: string, source: NewSource): SourceRecord {
    const id = `ch_${randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO channel_feeds (
           id, user_id, preset_id, handle, title, creator, platform, source_url, avatar_url,
           queue_direction, content_scope, source_kind, youtube_channel_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id, userId, source.presetId || '', source.handle || '', source.title, source.creator || '', source.platform,
        source.sourceUrl, source.avatarUrl || '',
        source.queueDirection, source.contentScope, source.kind || '', source.youtubeChannelId || '', now, now,
      );
    return this.findSource(userId, id)!;
  }

  public patchSource(userId: string, id: string, patch: SourcePatch): void {
    const entries = (Object.keys(patch) as Array<keyof SourcePatch>).filter((key) => patch[key] !== undefined);
    if (!entries.length) return;
    const values = entries.map((key) => {
      if (key === 'resumeToken') return patch.resumeToken ? `list:${patch.resumeToken}` : '';
      const value = patch[key]!;
      return typeof value === 'boolean' ? Number(value) : value;
    });
    this.db
      .prepare(`UPDATE channel_feeds SET ${entries.map((key) => `${PATCH_COLUMNS[key]} = ?`).join(', ')} WHERE id = ? AND user_id = ?`)
      .run(...values, id, userId);
  }

  public deleteSource(userId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM channel_feeds WHERE id = ? AND user_id = ?').run(id, userId).changes) > 0;
  }

  /* ---------- Totals ---------- */

  public statsBySource(userId: string, sourceId = ''): Map<string, SourceStats> {
    const rows = this.db
      .prepare(
        `SELECT channel_id, ${TOTALS_SQL} FROM (${CARDS_SQL} ${sourceId ? 'AND v.channel_id = ?' : ''}) GROUP BY channel_id`,
      )
      .all(userId, ...(sourceId ? [sourceId] : [])) as Row[];
    return new Map(rows.map((row) => [String(row.channel_id), { totals: toTotals(row), studiedAt: String(row.studied_at || '') }]));
  }

  public totalsOf(userId: string, sourceId: string): Totals {
    return this.statsBySource(userId, sourceId).get(sourceId)?.totals || toTotals(undefined);
  }

  /** A video that sits in two sources counts once. */
  public distinctTotals(userId: string): Totals {
    return toTotals(
      this.db
        .prepare(
          `SELECT ${TOTALS_SQL} FROM (
             SELECT state, watched_sec, studied_at, MAX(seconds) AS seconds, MAX(is_fresh) AS is_fresh
             FROM (${CARDS_SQL}) GROUP BY video_key
           )`,
        )
        .get(userId) as Row,
    );
  }

  /* ---------- Videos ---------- */

  public upNext(userId: string, sourceId = ''): VideoCard[] {
    return (
      this.db
        .prepare(
          `SELECT c.*, 1 AS is_up_next, ${LESSON_SQL} AS live_lesson_id FROM (
             SELECT *, ROW_NUMBER() OVER (PARTITION BY channel_id ORDER BY ${UP_NEXT_ORDER}) AS place
             FROM (${CARDS_SQL} ${sourceId ? 'AND v.channel_id = ?' : ''}) WHERE state != 'done'
           ) c WHERE place = 1`,
        )
        .all(userId, ...(sourceId ? [sourceId] : [])) as Row[]
    ).map(toCard);
  }

  public lastWatched(userId: string, limit: number): VideoCard[] {
    return (
      this.db
        .prepare(
          `SELECT c.*, ${LESSON_SQL} AS live_lesson_id FROM (
             SELECT *, ROW_NUMBER() OVER (PARTITION BY video_key ORDER BY created_at) AS copy
             FROM (${CARDS_SQL}) WHERE state = 'progress'
           ) c WHERE copy = 1 ORDER BY last_watched_at DESC LIMIT ?`,
        )
        .all(userId, limit) as Row[]
    ).map(toCard);
  }

  /** Unwatched videos that a followed channel or feed published since `since`, newest first. */
  public newVideos(userId: string, since: string, limit: number): VideoCard[] {
    return (
      this.db
        .prepare(
          `SELECT c.*, ${LESSON_SQL} AS live_lesson_id FROM (
             SELECT *, ROW_NUMBER() OVER (PARTITION BY video_key ORDER BY created_at) AS copy
             FROM (${CARDS_SQL}) WHERE state = 'new' AND origin != 'manual' AND (is_fresh = 1 OR published_at >= ?)
           ) c WHERE copy = 1 ORDER BY published_at DESC, created_at DESC LIMIT ?`,
        )
        .all(userId, since, limit) as Row[]
    ).map(toCard);
  }

  public listVideos(source: SourceRecord, query: VideoQuery = {}) {
    const where: string[] = [];
    const params: Array<string | number> = [];
    const status = String(query.status || 'all');
    if (status === 'fresh') where.push('is_fresh = 1');
    else if (status === 'remaining') where.push(`state != 'done'`);
    else if (['new', 'progress', 'done'].includes(status)) {
      where.push('state = ?');
      params.push(status);
    }
    const search = String(query.q || '').trim().toLowerCase();
    if (search) {
      where.push(`(instr(lower(title), ?) > 0 OR CAST(queue_order AS TEXT) = ?)`);
      params.push(search, search.replace(/^#/, ''));
    }

    // Channels and feeds keep newer videos at a higher position. Lists have their own order, so dates decide there.
    const byAge = source.kind === 'channel' || source.kind === 'feed' ? ['position_index'] : ['published_at', 'position_index'];
    const sort = String(query.sort || 'queue');
    const orderBy =
      sort === 'newest' ? byAge.map((c) => `${c} DESC`).join(', ') : sort === 'oldest' ? byAge.join(', ') : SORTS[sort] || SORTS.queue;

    const base = `SELECT *, ROW_NUMBER() OVER (ORDER BY ${orderBy}) AS place, COUNT(*) OVER () AS matches
      FROM (${CARDS_SQL} AND v.channel_id = ?) ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
    const args = [source.userId, source.id, ...params];

    const limit = Math.max(1, Math.min(200, Math.floor(Number(query.limit)) || 50));
    let page = Math.max(1, Math.floor(Number(query.page)) || 1);
    if (query.around) {
      const hit = this.db.prepare(`SELECT place FROM (${base}) WHERE id = ?`).get(...args, query.around) as Row | undefined;
      if (hit) page = Math.ceil(Number(hit.place) / limit);
    }
    const totalFiltered = Number((this.db.prepare(`SELECT COUNT(*) AS n FROM (${base})`).get(...args) as Row).n);
    const totalPages = Math.max(1, Math.ceil(totalFiltered / limit));
    page = Math.min(page, totalPages);

    const upNextId = this.upNext(source.userId, source.id)[0]?.id || '';
    const rows = this.db
      .prepare(
        `SELECT c.*, c.id = ? AS is_up_next, ${LESSON_SQL} AS live_lesson_id FROM (${base}) c
         WHERE place > ? AND place <= ? ORDER BY place`,
      )
      .all(upNextId, ...args, (page - 1) * limit, page * limit) as Row[];
    return { videos: rows.map(toCard), pagination: { page, limit, totalFiltered, totalPages } };
  }

  /** One video of the learner, or null. The key is what its progress is stored under. */
  public findVideo(userId: string, rowId: string): { card: VideoCard; videoKey: string } | null {
    const owner = this.db.prepare('SELECT channel_id, video_key FROM channel_videos WHERE id = ? AND user_id = ?').get(rowId, userId) as
      | Row
      | undefined;
    if (!owner) return null;
    const sourceId = String(owner.channel_id);
    const upNextId = this.upNext(userId, sourceId)[0]?.id || '';
    const row = this.db
      .prepare(
        `SELECT c.*, c.id = ? AS is_up_next, ${LESSON_SQL} AS live_lesson_id
         FROM (${CARDS_SQL} AND v.channel_id = ?) c WHERE c.id = ?`,
      )
      .get(upNextId, userId, sourceId, rowId) as Row;
    return { card: toCard(row), videoKey: String(owner.video_key) };
  }

  public neighbours(userId: string, card: VideoCard): { previous: VideoCard | null; next: VideoCard | null; nextToStudy: VideoCard | null } {
    const pick = (condition: string, order: string) => {
      const row = this.db
        .prepare(
          `SELECT c.*, ${LESSON_SQL} AS live_lesson_id FROM (${CARDS_SQL} AND v.channel_id = ?) c
           WHERE ${condition} ORDER BY queue_order ${order} LIMIT 1`,
        )
        .get(userId, card.sourceId, card.order) as Row | undefined;
      return row ? toCard(row) : null;
    };
    return {
      previous: pick('queue_order < ?', 'DESC'),
      next: pick('queue_order > ?', 'ASC'),
      nextToStudy: pick(`queue_order > ? AND state != 'done'`, 'ASC') || this.upNext(userId, card.sourceId)[0] || null,
    };
  }

  public sourcesWithVideo(userId: string, videoKey: string): string[] {
    return (
      this.db.prepare('SELECT channel_id FROM channel_videos WHERE user_id = ? AND video_key = ?').all(userId, videoKey) as Row[]
    ).map((row) => String(row.channel_id));
  }

  public clearFresh(userId: string, videoKey: string): void {
    this.db.prepare('UPDATE channel_videos SET is_fresh = 0 WHERE user_id = ? AND video_key = ? AND is_fresh = 1').run(userId, videoKey);
  }

  public ownsLesson(userId: string, lessonId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM lessons WHERE id = ? AND user_id = ?').get(lessonId, userId));
  }

  /** Keys the source already has or that the learner removed from it. */
  public knownKeys(sourceId: string): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT video_key FROM channel_videos WHERE channel_id = ?
         UNION SELECT video_key FROM channel_removed_videos WHERE channel_id = ?`,
      )
      .all(sourceId, sourceId) as Row[];
    return new Set(rows.map((row) => String(row.video_key)));
  }

  /**
   * Adds the videos a source does not have yet and fills in facts that were unknown before.
   * `newer` and `older` expect the newest video first; `append` keeps the given order.
   */
  public addVideos(
    source: SourceRecord,
    entries: VideoEntry[],
    placement: 'append' | 'newer' | 'older',
    opts: { fresh?: boolean; manual?: boolean } = {},
  ): number {
    return this.transaction(() => this.insertUnknown(source, entries, placement, opts));
  }

  private insertUnknown(
    source: SourceRecord,
    entries: VideoEntry[],
    placement: 'append' | 'newer' | 'older',
    opts: { fresh?: boolean; manual?: boolean },
  ): number {
    const now = new Date().toISOString();
    if (opts.manual) {
      const restore = this.db.prepare('DELETE FROM channel_removed_videos WHERE channel_id = ? AND video_key = ?');
      for (const entry of entries) restore.run(source.id, entry.videoKey);
    }
    const known = this.knownKeys(source.id);
    const added = entries.filter((entry) => !known.has(entry.videoKey));
    this.fillIn(source.id, entries.filter((entry) => known.has(entry.videoKey)));
    if (!added.length) return 0;

    const bounds = this.db
      .prepare('SELECT MAX(position_index) AS top, MIN(position_index) AS bottom FROM channel_videos WHERE channel_id = ?')
      .get(source.id) as Row;
    const top = Number(bounds.top ?? 0);
    const start = placement === 'newer' ? top + added.length : placement === 'older' ? Number(bounds.bottom ?? 1) - 1 : top + 1;
    const step = placement === 'append' ? 1 : -1;
    const insert = this.db.prepare(
      `INSERT INTO channel_videos (
         id, channel_id, user_id, video_key, video_id, source_url, platform, is_short, position_index, title, description,
         thumbnail_url, duration_seconds, published_at, created_at, updated_at, origin, is_fresh
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    added.forEach((entry, index) =>
      insert.run(
        `chv_${randomUUID()}`, source.id, source.userId, entry.videoKey, entry.videoId, entry.url, entry.platform,
        entry.isShort ? 1 : 0, start + step * index, entry.title, entry.description, entry.thumbnailUrl,
        entry.durationSeconds, entry.publishedAt, now, now, opts.manual ? 'manual' : 'source', opts.fresh ? 1 : 0,
      ),
    );
    return added.length;
  }

  private fillIn(sourceId: string, entries: VideoEntry[]): void {
    const update = this.db.prepare(
      `UPDATE channel_videos SET
         title = CASE WHEN ? THEN title ELSE ? END,
         duration_seconds = CASE WHEN ? > 0 THEN ? ELSE duration_seconds END,
         published_at = COALESCE(NULLIF(?, ''), published_at)
       WHERE channel_id = ? AND video_key = ?`,
    );
    for (const entry of entries) {
      const untitled = entry.title.endsWith(`· ${entry.videoKey}`) ? 1 : 0;
      update.run(untitled, entry.title, entry.durationSeconds, entry.durationSeconds, entry.publishedAt, sourceId, entry.videoKey);
    }
  }

  /**
   * Makes a source follow the order YouTube shows: `entries` first, then everything the learner had
   * besides them. `prune` drops videos that left the source, but never one with progress or notes,
   * and never a link the learner added.
   */
  public mirrorOrder(source: SourceRecord, entries: VideoEntry[], opts: { prune?: boolean; fresh?: boolean } = {}) {
    return this.transaction(() => {
      // Channels show the newest video first and keep it at the highest position.
      const newestFirst = source.kind === 'channel';
      const added = this.addVideos(source, entries, newestFirst ? 'newer' : 'append', { fresh: opts.fresh });
      const listed = new Map(entries.map((entry, index) => [entry.videoKey, index]));
      const rows = this.db
        .prepare(`SELECT * FROM (${CARDS_SQL} AND v.channel_id = ?) ORDER BY position_index ${newestFirst ? 'DESC' : ''}, created_at`)
        .all(source.userId, source.id) as Row[];
      const leftSource = (row: Row) => !listed.has(row.video_key);
      const doomed = opts.prune
        ? rows.filter((row) => leftSource(row) && row.origin === 'source' && row.state === 'new' && !row.shared_notes)
        : [];
      const remove = this.db.prepare('DELETE FROM channel_videos WHERE id = ?');
      doomed.forEach((row) => remove.run(row.id));

      const gone = new Set(doomed);
      const place = this.db.prepare('UPDATE channel_videos SET position_index = ?, origin = ? WHERE id = ?');
      [
        ...rows.filter((row) => !leftSource(row)).sort((a, b) => listed.get(a.video_key)! - listed.get(b.video_key)!),
        ...rows.filter((row) => leftSource(row) && !gone.has(row)),
      ].forEach((row, index) => {
        const position = newestFirst ? rows.length - gone.size - index : index + 1;
        const origin = leftSource(row) ? row.origin : 'source';
        if (row.position_index !== position || row.origin !== origin) place.run(position, origin, row.id);
      });
      return { added, removed: doomed.length };
    });
  }

  /** Removes a video and remembers it, so a later sync does not bring it back. */
  public removeVideo(userId: string, sourceId: string, rowId: string): boolean {
    return this.transaction(() => {
      const row = this.db
        .prepare('DELETE FROM channel_videos WHERE id = ? AND channel_id = ? AND user_id = ? RETURNING video_key')
        .get(rowId, sourceId, userId) as Row | undefined;
      if (!row) return false;
      this.db
        .prepare('INSERT OR REPLACE INTO channel_removed_videos (channel_id, video_key, removed_at) VALUES (?, ?, ?)')
        .run(sourceId, row.video_key, new Date().toISOString());
      return true;
    });
  }
}
