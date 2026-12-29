import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { buildPendingLesson } from '../tracks/media-hub/media-hub.service';
import { VocabularyService } from '../vocabulary/vocabulary.service';
import { ContentPlusEvents } from './content-plus.events';
import { ContentPlusInspectService } from './content-plus.inspect.service';
import { LinkTarget, describeLink, parseVideoLines, toVideoEntries, videoIdentity } from './content-plus.links';
import {
  LIST_PLATFORM_IMPORTED,
  LIST_PLATFORM_LIVE,
  YoutubeListRef,
  importedListUrl,
  listTypeLabel,
  normalizeImportedListType,
  parseYoutubeListRef,
} from './content-plus.lists';
import { migrateStudyRadar } from './content-plus.migration';
import { personalListError } from './content-plus.playlist.service';
import { ContentPlusProgressRepository } from './content-plus.progress.repository';
import { ContentPlusRepository, SAVED_VIDEOS_ID, SourceStats } from './content-plus.repository';
import { ContentPlusSyncService, describeFailure } from './content-plus.sync.service';
import {
  ChannelScope,
  CollectionCard,
  CollectionRef,
  FollowItem,
  ImportListDto,
  Inspection,
  ProgressReport,
  QueueDirection,
  Source,
  SourceRecord,
  VideoCard,
  VideoInput,
  VideoQuery,
} from './content-plus.types';

const MAX_IMPORTED_VIDEOS = 5000;
const MAX_FOLLOW_ITEMS = 30;
const CONTINUE_CARDS = 6;
const SCOPES: ChannelScope[] = ['videos', 'shorts', 'live', 'all'];

@Injectable()
export class ContentPlusService implements OnModuleInit {
  constructor(
    private readonly sqlite: SqliteService,
    private readonly vocabulary: VocabularyService,
    private readonly repo: ContentPlusRepository,
    private readonly progress: ContentPlusProgressRepository,
    private readonly sync: ContentPlusSyncService,
    private readonly inspector: ContentPlusInspectService,
    private readonly events: ContentPlusEvents,
  ) {}

  onModuleInit(): void {
    migrateStudyRadar(this.sqlite, this.vocabulary);
  }

  /* ---------- Reading ---------- */

  public requireSource(userId: string, id: string): SourceRecord {
    const source = this.repo.findSource(userId, id);
    if (!source) throw new NotFoundException('This source was not found.');
    return source;
  }

  private requireVideo(userId: string, rowId: string) {
    const video = this.repo.findVideo(userId, rowId);
    if (!video) throw new NotFoundException('This video was not found.');
    return video;
  }

  public source(userId: string, id: string): Source {
    this.requireSource(userId, id);
    return this.present(userId, id)[0].source;
  }

  private present(userId: string, onlyId = ''): Array<{ source: Source; studiedAt: string }> {
    const records = this.repo.listSources(userId);
    const stats = this.repo.statsBySource(userId, onlyId);
    const upNext = new Map(this.repo.upNext(userId, onlyId).map((card) => [card.sourceId, card]));
    const channels = records.filter((record) => record.youtubeChannelId);
    const idByHandle = new Map(channels.filter((c) => c.handle).map((c) => [c.handle.toLowerCase(), c.youtubeChannelId]));
    const avatarByChannel = new Map(channels.filter((c) => c.kind === 'channel').map((c) => [c.youtubeChannelId, c.avatarUrl]));

    return records
      .filter((record) => !onlyId || record.id === onlyId)
      .map((record) => {
        const { totals, studiedAt }: SourceStats = stats.get(record.id) || {
          totals: { videos: 0, done: 0, inProgress: 0, remaining: 0, fresh: 0, secondsTotal: 0, secondsWatched: 0, secondsLeft: 0, completionPct: 0 },
          studiedAt: '',
        };
        const channelId = record.youtubeChannelId || idByHandle.get(record.handle.toLowerCase()) || '';
        const status: Source['status'] =
          totals.videos > 0 && totals.remaining === 0 ? 'done' : totals.done + totals.inProgress > 0 ? 'progress' : 'new';
        return {
          studiedAt,
          source: {
            id: record.id,
            title: record.title,
            handle: record.handle,
            platform: record.platform,
            kind: record.kind,
            contentScope: record.contentScope,
            listType: record.listType,
            sourceUrl: record.sourceUrl,
            avatarUrl: record.avatarUrl,
            teacher: {
              key: channelId || record.handle || record.id,
              name: record.creator || record.title,
              avatarUrl: avatarByChannel.get(channelId) || (record.kind === 'channel' || record.kind === 'feed' ? record.avatarUrl : ''),
            },
            isPinned: record.isPinned,
            queueDirection: record.queueDirection,
            canSync: record.canSync,
            status,
            totals,
            upNext: upNext.get(record.id) || null,
            lastSyncedAt: record.lastSyncedAt,
            lastCheckedAt: record.lastCheckedAt,
            sync: this.sync.stateOf(record.id, totals.videos),
          },
        };
      });
  }

  public overview(userId: string) {
    const presented = this.present(userId);
    const byLastStudied = [...presented].sort((a, b) => b.studiedAt.localeCompare(a.studiedAt));
    const candidates = [
      ...this.repo.lastWatched(userId, CONTINUE_CARDS),
      ...byLastStudied.filter(({ studiedAt }) => studiedAt).map(({ source }) => source.upNext),
    ];
    const cards = new Map<string, VideoCard>();
    for (const card of candidates) if (card && !cards.has(card.videoId)) cards.set(card.videoId, card);

    return {
      totals: this.repo.distinctTotals(userId),
      teachers: new Set(presented.filter(({ source }) => source.kind !== 'list').map(({ source }) => source.teacher.key)).size,
      sources: byLastStudied
        .sort((a, b) => Number(b.source.isPinned) - Number(a.source.isPinned))
        .map(({ source }) => source),
      continue: [...cards.values()].slice(0, CONTINUE_CARDS),
    };
  }

  public detail(userId: string, id: string, query: VideoQuery) {
    const record = this.requireSource(userId, id);
    return { source: this.source(userId, id), ...this.repo.listVideos(record, query) };
  }

  /* ---------- Inspecting and following ---------- */

  private findFollowed(sources: SourceRecord[], match: { listId?: string; channelId?: string; path?: string; scope?: string; url?: string }): string {
    const { listId, channelId, path, scope, url } = match;
    const hit = sources.find((source) => {
      if (listId) return source.platform === LIST_PLATFORM_LIVE && parseYoutubeListRef(source.sourceUrl)?.listId === listId;
      if (source.kind === 'channel') {
        const target = describeLink(source.sourceUrl);
        const samePath = target.type === 'channel' && target.path.toLowerCase() === path?.toLowerCase();
        return source.contentScope === scope && (source.youtubeChannelId ? source.youtubeChannelId === channelId : samePath);
      }
      return Boolean(url) && source.kind === 'feed' && source.sourceUrl === url;
    });
    return hit?.id || '';
  }

  private withFollowed(userId: string, items: CollectionRef[]): CollectionCard[] {
    const sources = this.repo.listSources(userId);
    const stats = this.repo.statsBySource(userId);
    return items.map((item) => {
      const followedId = this.findFollowed(sources, { listId: item.listId });
      const totals = stats.get(followedId)?.totals;
      return { ...item, followedId, ...(totals ? { totals } : {}) };
    });
  }

  public async inspect(userId: string, url: string): Promise<Inspection> {
    const target = describeLink(url);
    const base: Inspection = {
      kind: 'unsupported',
      title: '',
      creator: '',
      avatarUrl: '',
      url: String(url || '').trim(),
      message: '',
      options: [],
      collections: [],
      hasMoreCollections: false,
    };
    if (target.type === 'unsupported') return { ...base, message: target.message };
    if (target.type === 'video') return { ...base, kind: target.isShort ? 'short' : 'video', url: target.url };

    if (target.type === 'list') {
      const { ref } = target;
      if (ref.access === 'personal') {
        const { message } = describeFailure(personalListError(ref));
        return { ...base, kind: 'private_list', title: listTypeLabel(ref.listType), url: ref.canonicalUrl, message };
      }
      const facts = await this.inspector.list(ref);
      const followedId = this.findFollowed(this.repo.listSources(userId), { listId: ref.listId });
      return {
        ...base,
        kind: facts.kind,
        title: facts.title,
        creator: facts.creator,
        avatarUrl: facts.thumbnailUrl,
        url: ref.canonicalUrl,
        options: [{ key: 'list', label: listTypeLabel(ref.listType), count: facts.count, followedId }],
      };
    }

    const sources = this.repo.listSources(userId);
    if (target.type === 'channel') {
      const channel = await this.inspector.channel(target.path);
      let message = '';
      const { items, hasMore } = await this.inspector.collections(channel, { first: target.part }).catch((err) => {
        // The channel itself can still be followed without its playlists.
        message = `Its playlists could not be read: ${describeFailure(err).message}`;
        return { items: [], hasMore: false };
      });
      return {
        ...base,
        kind: 'channel',
        title: channel.title,
        creator: channel.handle,
        avatarUrl: channel.avatarUrl,
        url: `https://www.youtube.com${target.path}`,
        message,
        // The part named in the link comes first, which is how the screen knows what to preselect.
        options: this.inspector
          .scopesOf(channel)
          .map(({ key, label }) => ({
            key,
            label,
            count: null,
            followedId: this.findFollowed(sources, { channelId: channel.channelId, path: target.path, scope: key }),
          }))
          .sort((a, b) => Number(b.key === target.part) - Number(a.key === target.part)),
        collections: this.withFollowed(userId, items),
        hasMoreCollections: hasMore,
      };
    }

    const feed = await this.inspector.feed(target);
    return {
      ...base,
      kind: 'feed',
      title: feed.title,
      creator: feed.handle,
      avatarUrl: feed.avatarUrl,
      url: target.url,
      options: [
        { key: 'feed', label: 'All episodes', count: feed.entries.length || null, followedId: this.findFollowed(sources, { url: target.url }) },
      ],
    };
  }

  public async collections(userId: string, id: string, more: boolean) {
    const source = this.requireSource(userId, id);
    if (source.kind !== 'channel') throw new BadRequestException('Only channels have playlists and courses.');
    const target = describeLink(source.sourceUrl);
    const path = source.youtubeChannelId ? `/channel/${source.youtubeChannelId}` : target.type === 'channel' ? target.path : `/${source.handle}`;
    const { items, hasMore } = await this.inspector.collections(await this.inspector.channel(path), { more });
    return { collections: this.withFollowed(userId, items), hasMore };
  }

  public async follow(userId: string, items: FollowItem[]) {
    if (!Array.isArray(items) || !items.length || items.length > MAX_FOLLOW_ITEMS) {
      throw new BadRequestException(`Choose between 1 and ${MAX_FOLLOW_ITEMS} things to follow.`);
    }
    const ids = new Set<string>();
    const failed: Array<{ url: string; message: string }> = [];
    for (const item of items) {
      try {
        ids.add(await this.followOne(userId, item || { url: '' }));
      } catch (err) {
        failed.push({ url: String(item?.url || ''), message: describeFailure(err).message });
      }
    }
    return { sources: [...ids].map((id) => this.source(userId, id)), failed };
  }

  /** Saves the source right away and reads its videos in the background. Following twice gives the same source. */
  private async followOne(userId: string, item: FollowItem): Promise<string> {
    const target = describeLink(item.url);
    const title = String(item.title || '').trim().slice(0, 160);
    if (target.type === 'unsupported') throw new BadRequestException(target.message);
    if (target.type === 'video') return this.saveVideos(userId, [{ url: target.url, title, isShort: target.isShort }]);
    if (target.type === 'list') return this.followList(userId, target.ref, item, title);
    if (target.type === 'channel') return this.followChannel(userId, target, item, title);

    const followed = this.findFollowed(this.repo.listSources(userId), { url: target.url });
    if (followed) return followed;
    const feed = await this.inspector.feed(target);
    if (!feed.entries.length) throw new BadRequestException('Nothing to follow was found at this link.');
    const source = this.repo.createSource(userId, {
      title: title || feed.title || new URL(target.url).hostname,
      handle: feed.handle || (target.type === 'creator' ? target.handle : ''),
      creator: feed.title,
      platform: target.type === 'creator' ? target.platform : 'Podcast RSS',
      contentScope: 'feed',
      sourceUrl: target.url,
      avatarUrl: feed.avatarUrl,
      queueDirection: 'newest_first',
    });
    void this.sync.start(source);
    return source.id;
  }

  private async followChannel(userId: string, target: Extract<LinkTarget, { type: 'channel' }>, item: FollowItem, title: string) {
    const part = SCOPES.find((scope) => scope === (item.scope || target.part)) || 'videos';
    const channel = await this.inspector.channel(target.path);
    const match = { channelId: channel.channelId, path: target.path, scope: part };
    const followed = this.findFollowed(this.repo.listSources(userId), match);
    if (followed) return followed;
    const source = this.repo.createSource(userId, {
      title: title || channel.title || channel.handle,
      handle: channel.handle,
      creator: channel.title,
      platform: part === 'shorts' ? 'YouTube Shorts' : 'YouTube',
      contentScope: part,
      sourceUrl: `https://www.youtube.com${target.path}`,
      avatarUrl: channel.avatarUrl,
      youtubeChannelId: channel.channelId,
      queueDirection: 'newest_first',
    });
    void this.sync.start(source);
    return source.id;
  }

  private async followList(userId: string, ref: YoutubeListRef, item: FollowItem, title: string): Promise<string> {
    if (ref.access === 'personal') throw personalListError(ref);
    const followed = this.findFollowed(this.repo.listSources(userId), { listId: ref.listId });
    if (followed) return followed;
    // Read before saving, so a private or mistyped playlist fails with a reason instead of leaving an empty source.
    const facts = await this.inspector.list(ref);
    const source = this.repo.createSource(userId, {
      title: title || facts.title,
      handle: facts.handle,
      creator: facts.creator,
      platform: LIST_PLATFORM_LIVE,
      contentScope: 'playlist',
      kind: item.kind || facts.kind,
      sourceUrl: ref.canonicalUrl,
      avatarUrl: facts.thumbnailUrl,
      youtubeChannelId: facts.channelId,
      queueDirection: 'oldest_first',
    });
    void this.sync.start(source);
    return source.id;
  }

  private saveVideos(userId: string, videos: VideoInput[]): string {
    const source =
      this.repo.findSourceByPreset(userId, SAVED_VIDEOS_ID) ||
      this.repo.createSource(userId, {
        presetId: SAVED_VIDEOS_ID,
        title: listTypeLabel('saved'),
        platform: LIST_PLATFORM_IMPORTED,
        contentScope: 'collection',
        sourceUrl: '',
        queueDirection: 'newest_first',
      });
    this.repo.addVideos(source, toVideoEntries(videos), 'append', { manual: true });
    return source.id;
  }

  /**
   * Saves a list the learner copied out of their own YouTube account (Watch Later, Liked,
   * History, a private playlist). Importing again merges: new videos join in list order,
   * nothing is removed, and progress is kept.
   */
  public importList(userId: string, dto: ImportListDto) {
    const requested = Array.isArray(dto?.videos) ? dto.videos.slice(0, MAX_IMPORTED_VIDEOS) : [];
    const entries = toVideoEntries(
      requested
        .filter((video) => /^[\w-]{11}$/.test(String(video?.videoId || '')))
        .map((video) => ({ ...video, url: `https://www.youtube.com/watch?v=${video.videoId}`, isShort: Boolean(video.isShort) })),
    );
    if (!entries.length) throw new BadRequestException('No YouTube videos were found in that list.');

    const listType = normalizeImportedListType(dto.listType);
    const sourceUrl = importedListUrl(listType);
    const updateId = String(dto.sourceId || '');
    const existing = updateId
      ? this.requireSource(userId, updateId)
      : this.repo.listSources(userId).find((s) => sourceUrl && s.platform === LIST_PLATFORM_IMPORTED && s.sourceUrl === sourceUrl);
    if (existing && (existing.kind !== 'list' || existing.presetId)) {
      throw new BadRequestException('Only imported lists can be updated this way.');
    }
    const record =
      existing ||
      this.repo.createSource(userId, {
        title: String(dto.title || '').trim().slice(0, 160) || listTypeLabel(listType),
        platform: LIST_PLATFORM_IMPORTED,
        contentScope: 'collection',
        sourceUrl,
        avatarUrl: entries[0].thumbnailUrl,
        queueDirection: 'oldest_first',
      });
    const { added } = this.repo.mirrorOrder(record, entries);
    this.repo.patchSource(userId, record.id, { fullyRead: true, lastSyncedAt: new Date().toISOString() });
    return { created: !existing, addedCount: added, source: this.source(userId, record.id) };
  }

  /* ---------- Changing a source ---------- */

  public updateSource(userId: string, id: string, patch: { title?: unknown; queueDirection?: string; isPinned?: unknown }): Source {
    this.requireSource(userId, id);
    const { title, queueDirection, isPinned } = patch || {};
    if (queueDirection !== undefined && queueDirection !== 'newest_first' && queueDirection !== 'oldest_first') {
      throw new BadRequestException('Choose newest first or oldest first.');
    }
    this.repo.patchSource(userId, id, {
      title: String(title ?? '').trim().slice(0, 160) || undefined,
      queueDirection: queueDirection as QueueDirection | undefined,
      isPinned: isPinned === undefined ? undefined : Boolean(isPinned),
    });
    return this.source(userId, id);
  }

  public deleteSource(userId: string, id: string) {
    this.requireSource(userId, id);
    this.repo.deleteSource(userId, id);
    this.sync.forget(id);
    return { deleted: true };
  }

  public resetSource(userId: string, id: string) {
    this.requireSource(userId, id);
    return { reset: this.progress.resetSource(userId, id), source: this.source(userId, id) };
  }

  public syncSource(userId: string, id: string): Source {
    const source = this.requireSource(userId, id);
    if (!source.canSync) throw new BadRequestException('This list has no page to read again. Import it once more to update it.');
    void this.sync.start(source);
    return this.source(userId, id);
  }

  public addVideos(userId: string, id: string, batchUrlsText: string) {
    const source = this.requireSource(userId, id);
    const entries = toVideoEntries(parseVideoLines(batchUrlsText));
    if (!entries.length) throw new BadRequestException('No video links were found.');
    const addedCount = this.repo.addVideos(source, entries, 'append', { manual: true });
    return { addedCount, skippedDuplicatesCount: entries.length - addedCount, source: this.source(userId, id) };
  }

  public removeVideo(userId: string, id: string, rowId: string) {
    if (!this.repo.removeVideo(userId, id, rowId)) throw new NotFoundException('This video was not found.');
    return { deleted: true, source: this.source(userId, id) };
  }

  /* ---------- Videos and progress ---------- */

  public open(userId: string, rowId: string) {
    const { card, videoKey } = this.requireVideo(userId, rowId);
    this.repo.clearFresh(userId, videoKey);
    const source = this.source(userId, card.sourceId);
    const { previous, next } = this.repo.neighbours(userId, card);
    const video = { ...card, isFresh: false };
    return { source, video, previous, next, preview: this.previewOf(video, source.kind === 'list' ? '' : source.teacher.name) };
  }

  private previewOf(video: VideoCard, creator: string) {
    const isYoutube = /^[\w-]{11}$/.test(video.videoId);
    return buildPendingLesson({
      id: '',
      title: video.title,
      creator,
      videoId: video.videoId,
      sourceUrl: video.url,
      platform: isYoutube ? 'YouTube' : video.platform,
      thumbnailUrl: video.thumbnailUrl,
      mediaKind: isYoutube ? 'youtube' : 'none',
      durationSeconds: video.durationSeconds,
      status: 'pending',
      studyNotes: video.notes,
    });
  }

  public setDone(userId: string, rowId: string, done: boolean) {
    if (typeof done !== 'boolean') throw new BadRequestException('Say whether the video is done.');
    const { card, videoKey } = this.requireVideo(userId, rowId);
    const completed = this.progress.setDone(userId, { videoKey, videoId: card.videoId }, done);
    this.afterProgress(userId, videoKey, { completed, changed: (card.status === 'done') !== done });
    const video = this.requireVideo(userId, rowId).card;
    return { video, totals: this.repo.totalsOf(userId, card.sourceId), next: this.repo.neighbours(userId, video).nextToStudy };
  }

  public updateVideo(userId: string, rowId: string, patch: { notes?: unknown; lessonId?: unknown }): VideoCard {
    const { card, videoKey } = this.requireVideo(userId, rowId);
    const lessonId = patch?.lessonId === undefined ? undefined : String(patch.lessonId || '');
    if (lessonId && !this.repo.ownsLesson(userId, lessonId)) throw new NotFoundException('This lesson was not found.');
    const notes = patch?.notes === undefined ? undefined : String(patch.notes ?? '').slice(0, 20000);
    this.progress.annotate(userId, { videoKey, videoId: card.videoId }, { notes, lessonId });
    return this.requireVideo(userId, rowId).card;
  }

  private identify(ref: { videoId?: string; url?: string }) {
    const identity = videoIdentity(ref);
    if (!identity) throw new BadRequestException('Name the video by its YouTube ID or its link.');
    return identity;
  }

  public getProgress(userId: string, ref: { videoId?: string; url?: string }) {
    const found = this.progress.find(userId, this.identify(ref).videoKey);
    if (!found) return null;
    const { status, watchedPct, positionSeconds, done } = found;
    return { status, watchedPct, positionSeconds, done };
  }

  public saveProgress(userId: string, report: ProgressReport) {
    const identity = this.identify(report || {});
    const { status, watchedPct, positionSeconds, done, justCompleted } = this.progress.record(userId, identity, report);
    this.afterProgress(userId, identity.videoKey, { completed: justCompleted, changed: justCompleted });
    return { status, watchedPct, positionSeconds, done, justCompleted };
  }

  private afterProgress(userId: string, videoKey: string, { completed, changed }: { completed: boolean; changed: boolean }): void {
    if (completed) {
      this.repo.clearFresh(userId, videoKey);
      this.progress.recordPractice(userId, videoKey);
    }
    const current = this.progress.find(userId, videoKey);
    if (!current || !this.events.isConnected(userId)) return;
    const { videoId, status, watchedPct } = current;
    this.events.emit(userId, { type: 'progress', videoKey, videoId, status, watchedPct });
    if (!changed) return;
    for (const id of this.repo.sourcesWithVideo(userId, videoKey)) this.sync.announce(this.requireSource(userId, id), 0);
  }
}
