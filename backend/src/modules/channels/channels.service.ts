import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SqliteService } from '../../core/database/sqlite.service';
import { VocabularyService } from '../vocabulary/vocabulary.service';
import { CHANNEL_CATEGORIES, STARTER_CHANNEL_PRESETS, SUPPORTED_CHANNEL_PLATFORMS } from './channels.catalog';
import { ChannelsDiscoveryService } from './channels.discovery.service';
import { ChannelsPlatformService } from './channels.platform.service';
import { ChannelsRepository } from './channels.repository';
import { ChannelsReviewService } from './channels.review.service';
import { ChannelsYoutubeService, YoutubeShortRef } from './channels.youtube.service';
import {
  AddChannelVideosDto,
  AddVideoWordDto,
  AiExtractVideoWordsDto,
  BulkReviewActionDto,
  ChannelReviewAiOptions,
  ChannelReviewItemKind,
  ChannelReviewMasteryRating,
  ChannelReviewStatus,
  ChannelSyncState,
  ChannelVideoDrillItem,
  CreateChannelDto,
  LogReviewDto,
  QuickAddReviewItemDto,
  ToggleVideoItemDto,
  UpdateChannelDto,
  UpdateReviewItemDto,
} from './channels.types';

const AUTO_SYNC_RETRY_MS = 10 * 60 * 1000;
const SYNC_MAX_RUNTIME_MS = 20 * 60 * 1000;

@Injectable()
export class ChannelsService {
  private readonly syncJobs = new Map<string, ChannelSyncState>();
  private readonly syncQueue: Array<{ userId: string; channelId: string }> = [];
  private syncDraining = false;

  constructor(
    private readonly repo: ChannelsRepository,
    private readonly discovery: ChannelsDiscoveryService,
    private readonly youtube: ChannelsYoutubeService,
    private readonly sqlite: SqliteService,
    private readonly vocabulary: VocabularyService,
    private readonly review: ChannelsReviewService,
    @Optional()
    private readonly platformSvc: ChannelsPlatformService = new ChannelsPlatformService(),
  ) {}

  getConfig() {
    return {
      categories: CHANNEL_CATEGORIES,
      platforms: SUPPORTED_CHANNEL_PLATFORMS,
      presets: STARTER_CHANNEL_PRESETS.map((p) => ({
        id: p.id,
        handle: p.handle,
        title: p.title,
        creator: p.creator,
        platform: p.platform,
        sourceUrl: p.sourceUrl,
        accentColor: p.accentColor,
        category: p.category,
        badge: p.badge,
        description: p.description,
        queueDirection: p.queueDirection,
        videosCount: p.videosCount,
        wordsCount: p.wordsCount,
      })),
    };
  }

  getOverview(userId: string) {
    const overview = this.repo.getOverview(userId);
    this.maybeAutoSync(userId, overview.channels);
    return {
      ...overview,
      channels: overview.channels.map((c) => ({ ...c, sync: this.getSyncState(c.id) })),
    };
  }

  listChannels(userId: string) {
    const channels = this.repo.listChannels(userId);
    this.maybeAutoSync(userId, channels);
    return channels.map((c) => ({ ...c, sync: this.getSyncState(c.id) }));
  }

  getChannel(
    userId: string,
    channelId: string,
    query: { status?: string; q?: string; page?: number; limit?: number },
  ) {
    const detail = this.repo.getChannelDetail(userId, channelId, query);
    if (!detail) throw new NotFoundException('Channel not found.');
    if (detail.hasMoreShorts || (!detail.fullSyncCompleted && detail.youtubeChannelId)) {
      this.startFullSync(userId, channelId, { auto: true });
    }
    return { ...detail, sync: this.getSyncState(channelId) };
  }

  getReviewSummary(userId: string) {
    return this.review.getSummary(userId);
  }

  listReview(userId: string, query: Record<string, any>) {
    return this.review.list(userId, query);
  }

  getVideoReview(userId: string, channelId: string, videoId: string) {
    const res = this.review.getVideoReview(userId, channelId, videoId);
    if (!res) throw new NotFoundException('Video not found.');
    return res;
  }

  queueVideoReview(
    userId: string,
    channelId: string,
    videoId: string,
    force = false,
    aiOpts?: ChannelReviewAiOptions,
  ) {
    const queued = this.review.queueVideoReview(userId, channelId, videoId, force, aiOpts);
    return { queued, status: queued ? ('pending' as ChannelReviewStatus) : undefined };
  }

  queuePendingReviews(
    userId: string,
    channelId = '',
    aiOpts?: ChannelReviewAiOptions,
  ) {
    const queued = this.review.queuePendingForUser(userId, channelId, aiOpts);
    return { queued, summary: this.review.getSummary(userId) };
  }

  rateReviewItem(userId: string, itemId: string, rating: ChannelReviewMasteryRating) {
    const allowed: ChannelReviewMasteryRating[] = ['again', 'hard', 'good', 'easy'];
    if (!allowed.includes(rating)) {
      throw new BadRequestException('Invalid mastery rating.');
    }
    const item = this.repo.rateReviewItem(userId, itemId, rating);
    if (!item) throw new NotFoundException('Review item not found.');
    return { item, summary: this.review.getSummary(userId) };
  }

  deleteReviewItem(userId: string, itemId: string) {
    const deleted = this.repo.deleteReviewItem(userId, itemId);
    if (!deleted) throw new NotFoundException('Review item not found.');
    return { deleted: true, summary: this.review.getSummary(userId) };
  }

  logReviewItem(userId: string, itemId: string, dto: LogReviewDto = {}) {
    const result = this.repo.logReviewItem(userId, itemId, dto);
    if (!result) throw new NotFoundException('Review item not found.');
    this.recordPracticeAndStreak(userId, result.item.videoId || itemId, 1);
    return result;
  }

  undoReviewItem(userId: string, itemId: string) {
    const result = this.repo.undoReviewItem(userId, itemId);
    if (!result) throw new NotFoundException('Review item not found.');
    return result;
  }

  updateReviewItem(userId: string, itemId: string, dto: UpdateReviewItemDto) {
    const item = this.repo.updateReviewItem(userId, itemId, dto || {});
    if (!item) throw new NotFoundException('Review item not found.');
    return { item, summary: this.review.getSummary(userId) };
  }

  bulkReviewAction(userId: string, dto: BulkReviewActionDto) {
    const allowed = ['log_review', 'favorite', 'unfavorite', 'delete'];
    if (!allowed.includes(String(dto?.action || ''))) {
      throw new BadRequestException('Invalid bulk review action.');
    }
    const res = this.repo.bulkReviewAction(userId, dto.ids || [], dto.action);
    if (dto.action === 'log_review' && res.affected > 0) {
      this.recordPracticeAndStreak(userId, 'study_bank_bulk', res.affected);
    }
    return res;
  }

  quickAddReviewItem(userId: string, dto: QuickAddReviewItemDto) {
    const text = String(dto?.text || '').trim();
    if (!text) throw new BadRequestException('An idiom or expression is required.');
    let channelId = String(dto.channelId || '').trim();
    let videoId = String(dto.videoId || '').trim();
    if (!channelId || !videoId) {
      const target = this.repo.findOrCreateQuickCaptureVideo(userId);
      channelId = target.channelId;
      videoId = target.videoId;
    } else {
      this.getVideo(userId, channelId, videoId);
    }
    const examples =
      dto.exampleEn && dto.exampleEn.trim()
        ? [{ en: dto.exampleEn.trim(), tr: String(dto.exampleTr || '').trim() }]
        : [];
    const item = this.repo.addManualReviewItem(userId, channelId, videoId, {
      kind: dto.kind || 'idiom',
      text,
      ipa: String(dto.ipa || '').trim(),
      meaning: String(dto.meaning || '').trim(),
      translation: String(dto.translation || '').trim(),
      userNote: String(dto.userNote || '').trim(),
      examples,
      startSec: Number(dto.startSec) || 0,
      endSec: Number(dto.startSec) || 0,
      source: 'manual',
    });
    return { item, summary: this.review.getSummary(userId) };
  }

  updateVideoNotes(userId: string, channelId: string, videoId: string, notes: string) {
    const video = this.repo.updateVideoNotes(userId, channelId, videoId, notes);
    if (!video) throw new NotFoundException('Video not found.');
    return { video };
  }

  saveReviewItemToVault(userId: string, itemId: string) {
    const item = this.repo.getReviewItemById(userId, itemId);
    if (!item) throw new NotFoundException('Review item not found.');
    this.vocabulary.save(
      {
        term: item.text,
        ipa: item.ipa,
        partOfSpeech: item.kind,
        definition: item.meaning || item.translation || item.text,
        translation: item.translation,
        contextSentence: item.examples?.[0]?.en || item.contextSentence,
        lessonTitle: `${item.channelTitle} · #${item.videoOrderNumber}`,
      },
      { userId, guestToken: null } as any,
    );
    return { saved: true, item };
  }

  addManualReviewItem(
    userId: string,
    channelId: string,
    videoId: string,
    body: {
      text: string;
      kind?: ChannelReviewItemKind;
      translation?: string;
      meaning?: string;
      ipa?: string;
      exampleEn?: string;
      exampleTr?: string;
      startSec?: number;
    },
  ) {
    const text = String(body?.text || '').trim();
    if (!text) throw new BadRequestException('An idiom or phrase is required.');
    this.getVideo(userId, channelId, videoId);
    const examples =
      body.exampleEn && body.exampleEn.trim()
        ? [{ en: body.exampleEn.trim(), tr: String(body.exampleTr || '').trim() }]
        : [];
    const item = this.repo.addManualReviewItem(userId, channelId, videoId, {
      kind: body.kind || 'idiom',
      text,
      ipa: String(body.ipa || '').trim(),
      meaning: String(body.meaning || '').trim(),
      translation: String(body.translation || '').trim(),
      examples,
      startSec: Number(body.startSec) || 0,
      endSec: Number(body.startSec) || 0,
      source: 'manual',
    });
    return { item };
  }

  getSyncState(channelId: string): ChannelSyncState {
    const job = this.syncJobs.get(channelId);
    if (job) return { ...job };
    return {
      state: 'idle',
      pagesFetched: 0,
      addedCount: 0,
      totalVideos: 0,
      hasMore: false,
      error: '',
      startedAt: '',
      updatedAt: '',
    };
  }

  getSyncStatus(userId: string, channelId: string) {
    const meta = this.repo.getChannelSyncMeta(userId, channelId);
    if (!meta) throw new NotFoundException('Channel not found.');
    if (meta.hasMoreShorts) this.startFullSync(userId, channelId, { auto: true });
    return {
      ...this.getSyncState(channelId),
      hasMoreShorts: meta.hasMoreShorts,
      totalVideos: this.repo.getChannelVideoCount(userId, channelId),
    };
  }

  /** Starts the unlimited, resumable Shorts pull for one channel. */
  startFullSync(userId: string, channelId: string, opts: { auto?: boolean } = {}): ChannelSyncState {
    const existing = this.syncJobs.get(channelId);
    if (existing && (existing.state === 'running' || this.isQueued(channelId))) {
      return { ...existing };
    }
    if (
      opts.auto &&
      existing &&
      (existing.state === 'paused' || existing.state === 'error') &&
      Date.now() - new Date(existing.updatedAt || 0).getTime() < AUTO_SYNC_RETRY_MS
    ) {
      return { ...existing };
    }

    const state: ChannelSyncState = {
      state: 'running',
      pagesFetched: existing?.pagesFetched || 0,
      addedCount: existing?.addedCount || 0,
      totalVideos: this.repo.getChannelVideoCount(userId, channelId),
      hasMore: true,
      error: '',
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.syncJobs.set(channelId, state);

    if (!this.isQueued(channelId)) {
      this.syncQueue.push({ userId, channelId });
    }
    void this.drainSyncQueue();
    return { ...state };
  }

  private isQueued(channelId: string): boolean {
    return this.syncQueue.some((j) => j.channelId === channelId);
  }

  private maybeAutoSync(
    userId: string,
    channels: Array<{ id: string; hasMoreShorts: boolean; fullSyncCompleted?: boolean; youtubeChannelId?: string }>,
  ): void {
    for (const channel of channels) {
      if (!channel.hasMoreShorts && (channel.fullSyncCompleted || !channel.youtubeChannelId)) continue;
      this.startFullSync(userId, channel.id, { auto: true });
    }
  }

  private updateSyncJob(
    userId: string,
    channelId: string,
    patch: Partial<ChannelSyncState>,
  ): void {
    const current = this.syncJobs.get(channelId) || {
      state: 'running' as const,
      pagesFetched: 0,
      addedCount: 0,
      totalVideos: 0,
      hasMore: true,
      error: '',
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.syncJobs.set(channelId, {
      ...current,
      ...patch,
      totalVideos: this.repo.getChannelVideoCount(userId, channelId),
      updatedAt: new Date().toISOString(),
    });
  }

  private async drainSyncQueue(): Promise<void> {
    if (this.syncDraining) return;
    this.syncDraining = true;
    try {
      while (this.syncQueue.length > 0) {
        const job = this.syncQueue.shift()!;
        await this.runFullSync(job.userId, job.channelId);
      }
    } finally {
      this.syncDraining = false;
    }
  }

  /** Pulls every remaining page until YouTube has no continuation left. */
  private async runFullSync(userId: string, channelId: string): Promise<void> {
    const startedAt = Date.now();
    this.updateSyncJob(userId, channelId, { state: 'running', error: '', hasMore: true });
    let playlistMode = false;
    let emptyPagesInRow = 0;

    try {
      while (Date.now() - startedAt < SYNC_MAX_RUNTIME_MS) {
        const meta = this.repo.getChannelSyncMeta(userId, channelId);
        if (!meta) {
          this.updateSyncJob(userId, channelId, { state: 'error', error: 'Channel missing.', hasMore: false });
          return;
        }
        if (meta.fullSyncCompleted && !meta.hasMoreShorts) {
          this.updateSyncJob(userId, channelId, { state: 'done', hasMore: false });
          return;
        }

        let page: { shorts: YoutubeShortRef[]; continuation: string };
        let ytId = meta.youtubeChannelId;

        if (!ytId || !meta.shortsContinuation) {
          const resolved = await this.youtube.resolveAndFetchShorts(
            { channelId: ytId, handle: meta.handle, sourceUrl: meta.sourceUrl },
            1,
          );
          if (!resolved) {
            this.updateSyncJob(userId, channelId, {
              state: 'paused',
              error: 'YouTube did not return a Shorts page. Will retry later.',
              hasMore: true,
            });
            return;
          }
          ytId = resolved.meta.channelId || ytId;
          page = { shorts: resolved.shorts, continuation: resolved.continuation };
          this.repo.updateChannelSyncMeta(userId, channelId, {
            youtubeChannelId: ytId,
            avatarUrl: resolved.meta.avatarUrl,
            handle: resolved.meta.handle,
          });
        } else {
          page = playlistMode
            ? await this.youtube.fetchShortsPlaylistPage(ytId, meta.shortsContinuation)
            : await this.youtube.fetchShortsPage(ytId, meta.shortsContinuation);
        }

        const entries = this.mapYoutubeShortsToEntries(page.shorts, meta.platform);
        const { addedCount } = this.repo.insertVideosIntoChannel(
          userId,
          channelId,
          entries,
          'older',
        );

        let nextToken =
          page.continuation && page.continuation !== meta.shortsContinuation
            ? page.continuation
            : '';

        // If Shorts-tab continuation ended early or returned empty, try the VLUUSH playlist once
        // so channels with large back catalogs are never truncated at 48 items.
        const currentTotal = this.repo.getChannelVideoCount(userId, channelId);
        if ((!nextToken || page.shorts.length === 0) && !playlistMode && ytId) {
          const plInitial = await this.youtube.fetchShortsPlaylistPage(ytId, '');
          if (plInitial.shorts.length > 0) {
            playlistMode = true;
            const plEntries = this.mapYoutubeShortsToEntries(plInitial.shorts, meta.platform);
            const plInserted = this.repo.insertVideosIntoChannel(userId, channelId, plEntries, 'older');
            nextToken = plInitial.continuation || '';
            if (plInserted.addedCount > 0 || nextToken) {
              this.repo.updateChannelSyncMeta(userId, channelId, {
                youtubeChannelId: ytId,
                shortsContinuation: nextToken,
                hasMoreShorts: Boolean(nextToken),
                fullSyncCompleted: !nextToken,
              });
              const current = this.syncJobs.get(channelId);
              this.updateSyncJob(userId, channelId, {
                state: nextToken ? 'running' : 'done',
                pagesFetched: (current?.pagesFetched || 0) + 1,
                addedCount: (current?.addedCount || 0) + addedCount + plInserted.addedCount,
                hasMore: Boolean(nextToken),
                error: '',
              });
              if (!nextToken) return;
              continue;
            }
          }
        }

        if (page.shorts.length === 0) emptyPagesInRow += 1;
        else emptyPagesInRow = 0;

        const hasMoreShorts = Boolean(nextToken) && emptyPagesInRow < 2;

        this.repo.updateChannelSyncMeta(userId, channelId, {
          youtubeChannelId: ytId,
          shortsContinuation: hasMoreShorts ? nextToken : '',
          hasMoreShorts,
          fullSyncCompleted: !hasMoreShorts,
        });

        const current = this.syncJobs.get(channelId);
        this.updateSyncJob(userId, channelId, {
          state: hasMoreShorts ? 'running' : 'done',
          pagesFetched: (current?.pagesFetched || 0) + 1,
          addedCount: (current?.addedCount || 0) + addedCount,
          hasMore: hasMoreShorts,
          error: '',
        });

        if (!hasMoreShorts) return;
        if (currentTotal > 0 && addedCount === 0 && !nextToken) return;
      }

      this.updateSyncJob(userId, channelId, {
        state: 'paused',
        error: 'Long sync paused safely. It resumes automatically.',
        hasMore: true,
      });
    } catch (err: any) {
      const message = String(err?.message || 'Sync failed.');
      const paused = /429|rate|timed out|timeout|stalled|http 5\d\d|fetch failed|abort/i.test(message);
      this.updateSyncJob(userId, channelId, {
        state: paused ? 'paused' : 'error',
        error: paused
          ? 'YouTube rate limit or network pause reached. Sync will resume automatically.'
          : message,
        hasMore: true,
      });
    }
  }

  private mapYoutubeShortsToEntries(shorts: YoutubeShortRef[], platform: string) {
    return this.discovery.parseVideosInput({
      defaultPlatform: platform || 'YouTube Shorts',
      videos: shorts.map((s) => {
        const isShort = s.isShort !== undefined ? s.isShort : /shorts/i.test(platform);
        return {
          sourceUrl: isShort
            ? `https://www.youtube.com/shorts/${s.videoId}`
            : `https://www.youtube.com/watch?v=${s.videoId}`,
          title: s.title,
          description: s.viewsText
            ? `${s.viewsText} · ${isShort ? 'YouTube Short' : 'YouTube Video'}`
            : isShort
              ? 'YouTube Short'
              : 'YouTube Video',
          thumbnailUrl: s.thumbnailUrl,
          durationSeconds: s.durationSeconds || (isShort ? 45 : 300),
          isShort,
        };
      }),
    });
  }

  async createChannel(userId: string, dto: CreateChannelDto) {
    const identity = this.discovery.parseChannelIdentity({
      title: dto.title,
      handle: dto.handle,
      sourceUrl: dto.sourceUrl,
      platform: dto.platform,
      contentScope: dto.contentScope,
    });
    if (!identity.handle && !identity.title) {
      throw new BadRequestException('A channel name, @handle, or URL is required.');
    }

    let videos = this.discovery.parseVideosInput({
      batchUrlsText: dto.batchUrlsText,
      defaultPlatform: identity.platform,
      videos: dto.videos,
    });
    if (identity.singleVideoUrl && videos.length === 0) {
      videos = this.discovery.parseVideosInput({
        batchUrlsText: identity.singleVideoUrl,
        defaultPlatform: identity.platform,
      });
    }

    let youtubeChannelId = identity.youtubeChannelId || '';
    let shortsContinuation = '';
    let hasMoreShorts = false;
    let resolvedTitle = dto.title?.trim() || '';
    let resolvedHandle = identity.handle;
    let resolvedAvatar = '';
    let resolvedDescription = dto.description?.trim() || '';
    let newestFirstEntries = false;

    const isYoutubeTarget =
      /youtube/i.test(identity.platform) ||
      /youtube\.com|youtu\.be/i.test(identity.sourceUrl) ||
      Boolean(identity.youtubePlaylistId);

    if (videos.length === 0 && isYoutubeTarget) {
      try {
        const ytResolved = await this.youtube.resolveAndFetchChannelContent(
          {
            channelId: identity.youtubeChannelId,
            handle: identity.handle,
            sourceUrl: identity.sourceUrl,
            playlistId: identity.youtubePlaylistId,
            contentScope: identity.contentScope,
          },
          2,
        );
        if (ytResolved) {
          youtubeChannelId = ytResolved.meta.channelId || youtubeChannelId;
          resolvedAvatar = ytResolved.meta.avatarUrl || '';
          if (!resolvedTitle) resolvedTitle = ytResolved.meta.title || '';
          if (ytResolved.meta.handle) resolvedHandle = ytResolved.meta.handle;
          shortsContinuation = ytResolved.continuation || '';
          hasMoreShorts = ytResolved.hasMore;
          if (ytResolved.shorts.length > 0) {
            videos = this.mapYoutubeShortsToEntries(ytResolved.shorts, identity.platform);
            newestFirstEntries = true;
          }
        }
      } catch {
        // Non-fatal: fall through to RSS / empty channel with retryable sync
      }
    }

    if (videos.length === 0 && identity.contentScope === 'feed' && identity.sourceUrl) {
      const rss = await this.platformSvc.fetchRssFeed(identity.sourceUrl);
      if (rss.title && !resolvedTitle) resolvedTitle = rss.title;
      if (rss.avatarUrl && !resolvedAvatar) resolvedAvatar = rss.avatarUrl;
      if (rss.description && !resolvedDescription) resolvedDescription = rss.description;
      if (rss.entries.length > 0) {
        videos = this.discovery.parseVideosInput({
          defaultPlatform: identity.platform,
          videos: rss.entries,
        });
        newestFirstEntries = true;
      }
    }

    if (
      videos.length === 0 &&
      !isYoutubeTarget &&
      identity.platform !== 'Custom' &&
      identity.sourceUrl &&
      /^https?:\/\//i.test(identity.sourceUrl)
    ) {
      const discovered = await this.platformSvc.discoverWithYtDlp(identity.sourceUrl, identity.platform, 36);
      if (discovered.title && !resolvedTitle) resolvedTitle = discovered.title;
      if (discovered.handle && !dto.handle) resolvedHandle = discovered.handle;
      if (discovered.avatarUrl && !resolvedAvatar) resolvedAvatar = discovered.avatarUrl;
      if (discovered.description && !resolvedDescription) resolvedDescription = discovered.description;
      if (discovered.entries.length > 0) {
        videos = this.discovery.parseVideosInput({
          defaultPlatform: identity.platform,
          videos: discovered.entries,
        });
        newestFirstEntries = true;
      }
    }

    if (videos.length === 0 && isYoutubeTarget) {
      videos = await this.discovery.tryDiscoverLiveChannelFeed(identity);
    }

    const channel = this.repo.createChannel(userId, {
      handle: resolvedHandle,
      title: resolvedTitle || identity.title,
      creator: resolvedTitle || identity.creator,
      platform: identity.platform,
      sourceUrl: identity.sourceUrl,
      avatarUrl: resolvedAvatar,
      category: dto.category,
      description: resolvedDescription,
      targetLanguage: dto.targetLanguage,
      queueDirection: dto.queueDirection,
      contentScope: identity.contentScope,
      youtubeChannelId,
      shortsContinuation,
      hasMoreShorts,
      newestFirstEntries,
      videos,
    });

    if (channel.hasMoreShorts) this.startFullSync(userId, channel.id, { auto: true });
    return { ...channel, sync: this.getSyncState(channel.id) };
  }

  async syncChannel(userId: string, channelId: string) {
    const meta = this.repo.getChannelSyncMeta(userId, channelId);
    if (!meta) throw new NotFoundException('Channel not found.');

    if (meta.contentScope === 'feed' && meta.sourceUrl) {
      const rss = await this.platformSvc.fetchRssFeed(meta.sourceUrl);
      const entries = this.discovery.parseVideosInput({
        defaultPlatform: meta.platform,
        videos: rss.entries,
      });
      const { addedCount } = this.repo.insertVideosIntoChannel(userId, channelId, entries, 'newer');
      this.repo.updateChannelSyncMeta(userId, channelId, {
        avatarUrl: rss.avatarUrl || undefined,
        fullSyncCompleted: true,
        hasMoreShorts: false,
      });
      return {
        addedCount,
        channel: { ...this.repo.getChannelDetail(userId, channelId)!, sync: this.getSyncState(channelId) },
      };
    }

    const isYoutubeTarget = /youtube/i.test(meta.platform) || /youtube\.com|youtu\.be/i.test(meta.sourceUrl);
    if (!isYoutubeTarget && meta.platform !== 'Custom' && meta.sourceUrl) {
      const discovered = await this.platformSvc.discoverWithYtDlp(meta.sourceUrl, meta.platform, 40);
      const entries = this.discovery.parseVideosInput({
        defaultPlatform: meta.platform,
        videos: discovered.entries,
      });
      const { addedCount } = this.repo.insertVideosIntoChannel(userId, channelId, entries, 'newer');
      this.repo.updateChannelSyncMeta(userId, channelId, {
        avatarUrl: discovered.avatarUrl || undefined,
        fullSyncCompleted: true,
        hasMoreShorts: false,
      });
      return {
        addedCount,
        channel: { ...this.repo.getChannelDetail(userId, channelId)!, sync: this.getSyncState(channelId) },
      };
    }

    const resolved = await this.youtube.resolveAndFetchChannelContent(
      {
        channelId: meta.youtubeChannelId,
        handle: meta.handle,
        sourceUrl: meta.sourceUrl,
        contentScope: meta.contentScope,
      },
      1,
    );
    if (!resolved) {
      return {
        addedCount: 0,
        channel: this.repo.getChannelDetail(userId, channelId)!,
      };
    }

    const entries = this.mapYoutubeShortsToEntries(resolved.shorts, meta.platform);
    const { addedCount } = this.repo.insertVideosIntoChannel(userId, channelId, entries, 'newer');

    const needsBackfill = !meta.fullSyncCompleted || (!meta.shortsContinuation && Boolean(resolved.continuation));
    this.repo.updateChannelSyncMeta(userId, channelId, {
      youtubeChannelId: resolved.meta.channelId || meta.youtubeChannelId,
      avatarUrl: resolved.meta.avatarUrl,
      handle: resolved.meta.handle,
      ...(needsBackfill
        ? {
            shortsContinuation: resolved.continuation,
            hasMoreShorts: resolved.hasMore || !meta.fullSyncCompleted,
          }
        : {}),
    });

    const updatedMeta = this.repo.getChannelSyncMeta(userId, channelId);
    if (updatedMeta && (updatedMeta.hasMoreShorts || !updatedMeta.fullSyncCompleted)) {
      this.startFullSync(userId, channelId, { auto: false });
    }

    return {
      addedCount,
      channel: {
        ...this.repo.getChannelDetail(userId, channelId)!,
        sync: this.getSyncState(channelId),
      },
    };
  }

  async loadMoreShorts(userId: string, channelId: string) {
    const meta = this.repo.getChannelSyncMeta(userId, channelId);
    if (!meta) throw new NotFoundException('Channel not found.');

    let ytId = meta.youtubeChannelId;
    let token = meta.shortsContinuation;

    if (!ytId || !token) {
      const initial = await this.youtube.resolveAndFetchShorts(
        { channelId: ytId, handle: meta.handle, sourceUrl: meta.sourceUrl },
        1,
      );
      if (!initial) {
        return {
          addedCount: 0,
          hasMoreShorts: false,
          channel: this.repo.getChannelDetail(userId, channelId)!,
        };
      }
      ytId = initial.meta.channelId;
      const entries = this.mapYoutubeShortsToEntries(initial.shorts, meta.platform);
      const inserted = this.repo.insertVideosIntoChannel(userId, channelId, entries, 'older');
      this.repo.updateChannelSyncMeta(userId, channelId, {
        youtubeChannelId: ytId,
        shortsContinuation: initial.continuation,
        hasMoreShorts: initial.hasMore,
        avatarUrl: initial.meta.avatarUrl,
      });
      return {
        addedCount: inserted.addedCount,
        hasMoreShorts: initial.hasMore,
        channel: this.repo.getChannelDetail(userId, channelId)!,
      };
    }

    const page = await this.youtube.fetchShortsPage(ytId, token);
    const entries = this.mapYoutubeShortsToEntries(page.shorts, meta.platform);
    const inserted = this.repo.insertVideosIntoChannel(userId, channelId, entries, 'older');
    const nextToken = page.continuation && page.continuation !== token ? page.continuation : '';
    const hasMoreShorts = Boolean(nextToken) && page.shorts.length > 0;

    this.repo.updateChannelSyncMeta(userId, channelId, {
      shortsContinuation: nextToken,
      hasMoreShorts,
    });

    return {
      addedCount: inserted.addedCount,
      hasMoreShorts,
      channel: this.repo.getChannelDetail(userId, channelId)!,
    };
  }

  addPreset(userId: string, presetId: string) {
    const preset = STARTER_CHANNEL_PRESETS.find((p) => p.id === presetId);
    if (!preset) throw new NotFoundException('Starter channel not found.');
    const existing = this.repo.findChannelByPresetId(userId, preset.id);
    if (existing) return this.repo.getChannelDetail(userId, existing.id)!;

    const videos = this.discovery.parseVideosInput({
      defaultPlatform: preset.platform,
      videos: preset.videos.map((v) => ({
        sourceUrl: v.sourceUrl,
        title: v.title,
        description: v.description,
        durationSeconds: v.durationSeconds,
        publishedAt: v.publishedAt,
        words: v.words.map((w) => ({
          term: w.term,
          ipa: w.ipa,
          partOfSpeech: w.partOfSpeech,
          translation: w.translationAr,
          definition: w.definition,
          contextSentence: w.contextSentence,
          coachTip: w.coachTip,
        })),
      })),
    });

    return this.repo.createChannel(userId, {
      presetId: preset.id,
      handle: preset.handle,
      title: preset.title,
      creator: preset.creator,
      platform: preset.platform,
      sourceUrl: preset.sourceUrl,
      accentColor: preset.accentColor,
      category: preset.category,
      description: preset.description,
      queueDirection: preset.queueDirection,
      videos,
    });
  }

  updateChannel(userId: string, channelId: string, dto: UpdateChannelDto) {
    const res = this.repo.updateChannel(userId, channelId, dto || {});
    if (!res) throw new NotFoundException('Channel not found.');
    return res;
  }

  deleteChannel(userId: string, channelId: string) {
    const res = this.repo.deleteChannel(userId, channelId);
    if (!res.deleted) throw new NotFoundException('Channel not found.');
    return res;
  }

  resetChannel(userId: string, channelId: string) {
    this.getChannel(userId, channelId, { limit: 1 });
    const reset = this.repo.resetChannelProgress(userId, channelId);
    return { reset, channel: this.repo.getChannelDetail(userId, channelId)! };
  }

  addVideos(userId: string, channelId: string, dto: AddChannelVideosDto) {
    const channel = this.getChannel(userId, channelId, { limit: 1 });
    const entries = this.discovery.parseVideosInput({
      batchUrlsText: dto.batchUrlsText,
      defaultPlatform: channel.platform,
    });
    if (entries.length === 0) throw new BadRequestException('No valid video links found.');
    const result = this.repo.insertVideosIntoChannel(userId, channelId, entries);
    return { ...result, channel: this.repo.getChannelDetail(userId, channelId)! };
  }

  deleteVideo(userId: string, channelId: string, videoId: string) {
    if (!this.repo.deleteVideo(userId, channelId, videoId)) {
      throw new NotFoundException('Video not found.');
    }
    return { deleted: true };
  }

  getVideo(userId: string, channelId: string, videoId: string) {
    const video = this.repo.getVideoById(userId, channelId, videoId);
    if (!video) throw new NotFoundException('Video not found.');
    return video;
  }

  toggleItem(userId: string, channelId: string, videoId: string, dto: ToggleVideoItemDto) {
    const res = this.repo.updateVideoItems(userId, channelId, videoId, (items) =>
      items.map((it) => {
        if (dto.checkAll !== undefined) return { ...it, completed: !!dto.checkAll };
        if (it.id === dto.itemId) {
          return { ...it, completed: dto.completed !== undefined ? !!dto.completed : !it.completed };
        }
        return it;
      }),
    );
    if (!res) throw new NotFoundException('Video not found.');
    if (res.transitionedToDone) {
      this.recordPracticeAndStreak(userId, videoId, res.video.totalItems);
    }
    return {
      video: res.video,
      transitionedToDone: res.transitionedToDone,
      reviewQueued: false,
      channel: this.repo.getChannelDetail(userId, channelId, { limit: 1 })!,
    };
  }

  addVideoWord(userId: string, channelId: string, videoId: string, dto: AddVideoWordDto) {
    const term = String(dto?.term || '').trim();
    if (!term) throw new BadRequestException('A word is required.');
    const item: ChannelVideoDrillItem = {
      id: `w_${randomUUID().replace(/-/g, '').slice(0, 10)}`,
      kind: 'word',
      term,
      ipa: dto.ipa || '',
      partOfSpeech: dto.partOfSpeech || 'expression',
      translation: dto.translation || '',
      definition: dto.definition || '',
      contextSentence: dto.contextSentence || '',
      coachTip: dto.coachTip || '',
      completed: false,
    };
    const res = this.repo.updateVideoItems(userId, channelId, videoId, (items) => {
      if (items.some((i) => i.kind === 'word' && i.term.toLowerCase() === term.toLowerCase())) {
        return items;
      }
      const firstStage = items.findIndex((i) => i.kind === 'stage');
      const next = items.slice();
      next.splice(firstStage < 0 ? next.length : firstStage, 0, item);
      return next;
    });
    if (!res) throw new NotFoundException('Video not found.');
    if (dto.saveToVault) this.saveToVault(userId, res.video.title, item);
    return { video: res.video };
  }

  async extractWords(userId: string, channelId: string, videoId: string, dto: AiExtractVideoWordsDto) {
    const channel = this.getChannel(userId, channelId, { limit: 1 });
    const video = this.getVideo(userId, channelId, videoId);
    const words = await this.discovery.extractVideoTargetWordsWithAi({
      userId,
      videoTitle: video.title,
      videoDescription: video.description,
      channelTitle: channel.title,
      targetLanguage: dto.targetLanguage || channel.targetLanguage,
      hintText: dto.hintText,
      providerId: dto.providerId,
      modelId: dto.modelId,
      keyId: dto.keyId,
    });
    const res = this.repo.updateVideoItems(userId, channelId, videoId, (items) => {
      const known = new Set(items.filter((i) => i.kind === 'word').map((i) => i.term.toLowerCase()));
      const fresh: ChannelVideoDrillItem[] = words
        .filter((w) => w.term && !known.has(w.term.toLowerCase()))
        .map((w) => ({
          id: `w_${randomUUID().replace(/-/g, '').slice(0, 10)}`,
          kind: 'word' as const,
          term: w.term,
          ipa: w.ipa,
          partOfSpeech: w.partOfSpeech,
          translation: w.translation,
          definition: w.definition,
          contextSentence: w.contextSentence,
          coachTip: w.coachTip,
          completed: false,
        }));
      const firstStage = items.findIndex((i) => i.kind === 'stage');
      const next = items.slice();
      next.splice(firstStage < 0 ? next.length : firstStage, 0, ...fresh);
      return next;
    });
    return { video: res!.video, extracted: words.length };
  }

  private saveToVault(userId: string, lessonTitle: string, item: ChannelVideoDrillItem) {
    try {
      this.vocabulary.save(
        {
          term: item.term,
          ipa: item.ipa,
          partOfSpeech: item.partOfSpeech,
          definition: item.definition || item.translation || item.term,
          translation: item.translation,
          contextSentence: item.contextSentence,
          lessonTitle,
        },
        { userId, guestToken: null } as any,
      );
    } catch {
      /* vault save is best-effort */
    }
  }

  /** Mirrors Think Aloud: a finished video counts as a practice session and feeds the daily streak. */
  private recordPracticeAndStreak(userId: string, videoId: string, drills: number): void {
    const now = new Date().toISOString();
    this.sqlite.db
      .prepare(
        `INSERT INTO practice_logs (id, user_id, lesson_id, mode, drills_count, duration_sec, created_at)
         VALUES (?, ?, ?, 'channels', ?, 60, ?)`,
      )
      .run(`pl_${randomUUID().replace(/-/g, '').slice(0, 14)}`, userId, videoId, Math.max(1, drills), now);

    const user = this.sqlite.db
      .prepare('SELECT streak_days, last_practice_date FROM users WHERE id = ?')
      .get(userId) as Record<string, any> | undefined;
    if (!user) return;
    const today = now.slice(0, 10);
    const last = user.last_practice_date ? String(user.last_practice_date) : '';
    if (last === today) return;
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const nextStreak = last === yesterday ? Number(user.streak_days || 0) + 1 : 1;
    this.sqlite.db
      .prepare('UPDATE users SET streak_days = ?, last_practice_date = ? WHERE id = ?')
      .run(nextStreak, today, userId);
  }
}
