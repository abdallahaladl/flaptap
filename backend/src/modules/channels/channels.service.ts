import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SqliteService } from '../../core/database/sqlite.service';
import { VocabularyService } from '../vocabulary/vocabulary.service';
import { CHANNEL_CATEGORIES, STARTER_CHANNEL_PRESETS, SUPPORTED_CHANNEL_PLATFORMS } from './channels.catalog';
import { ChannelsDiscoveryService } from './channels.discovery.service';
import { ChannelsRepository } from './channels.repository';
import { ChannelsYoutubeService, YoutubeShortRef } from './channels.youtube.service';
import {
  AddChannelVideosDto,
  AddVideoWordDto,
  AiExtractVideoWordsDto,
  ChannelVideoDrillItem,
  CreateChannelDto,
  ToggleVideoItemDto,
  UpdateChannelDto,
} from './channels.types';

@Injectable()
export class ChannelsService {
  constructor(
    private readonly repo: ChannelsRepository,
    private readonly discovery: ChannelsDiscoveryService,
    private readonly youtube: ChannelsYoutubeService,
    private readonly sqlite: SqliteService,
    private readonly vocabulary: VocabularyService,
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
    return this.repo.getOverview(userId);
  }

  listChannels(userId: string) {
    return this.repo.listChannels(userId);
  }

  getChannel(
    userId: string,
    channelId: string,
    query: { status?: string; q?: string; page?: number; limit?: number },
  ) {
    const detail = this.repo.getChannelDetail(userId, channelId, query);
    if (!detail) throw new NotFoundException('Channel not found.');
    return detail;
  }

  private mapYoutubeShortsToEntries(shorts: YoutubeShortRef[], platform: string) {
    return this.discovery.parseVideosInput({
      defaultPlatform: platform || 'YouTube Shorts',
      videos: shorts.map((s) => ({
        sourceUrl: `https://www.youtube.com/shorts/${s.videoId}`,
        title: s.title,
        description: s.viewsText ? `${s.viewsText} · YouTube Short` : 'YouTube Short',
        thumbnailUrl: s.thumbnailUrl,
        durationSeconds: s.durationSeconds || 45,
      })),
    });
  }

  async createChannel(userId: string, dto: CreateChannelDto) {
    const identity = this.discovery.parseChannelIdentity({
      title: dto.title,
      handle: dto.handle,
      sourceUrl: dto.sourceUrl,
      platform: dto.platform,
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
    let newestFirstEntries = false;

    const isYoutubeTarget =
      /youtube/i.test(identity.platform) ||
      /youtube\.com|youtu\.be/i.test(identity.sourceUrl) ||
      identity.handle.startsWith('@');

    if (videos.length === 0 && isYoutubeTarget) {
      try {
        const ytResolved = await this.youtube.resolveAndFetchShorts(
          {
            channelId: identity.youtubeChannelId,
            handle: identity.handle,
            sourceUrl: identity.sourceUrl,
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
      } catch (err: any) {
        // Non-fatal: fall through to RSS / empty channel with retryable sync
      }
    }

    if (videos.length === 0) {
      videos = await this.discovery.tryDiscoverLiveChannelFeed(identity);
    }

    return this.repo.createChannel(userId, {
      handle: resolvedHandle,
      title: resolvedTitle || identity.title,
      creator: resolvedTitle || identity.creator,
      platform: identity.platform,
      sourceUrl: identity.sourceUrl,
      avatarUrl: resolvedAvatar,
      category: dto.category,
      description: dto.description,
      targetLanguage: dto.targetLanguage,
      queueDirection: dto.queueDirection,
      youtubeChannelId,
      shortsContinuation,
      hasMoreShorts,
      newestFirstEntries,
      videos,
    });
  }

  async syncChannel(userId: string, channelId: string) {
    const meta = this.repo.getChannelSyncMeta(userId, channelId);
    if (!meta) throw new NotFoundException('Channel not found.');

    const resolved = await this.youtube.resolveAndFetchShorts(
      {
        channelId: meta.youtubeChannelId,
        handle: meta.handle,
        sourceUrl: meta.sourceUrl,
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

    const shouldSetContinuation = !meta.shortsContinuation && Boolean(resolved.continuation);
    this.repo.updateChannelSyncMeta(userId, channelId, {
      youtubeChannelId: resolved.meta.channelId || meta.youtubeChannelId,
      avatarUrl: resolved.meta.avatarUrl,
      handle: resolved.meta.handle,
      ...(shouldSetContinuation
        ? { shortsContinuation: resolved.continuation, hasMoreShorts: resolved.hasMore }
        : {}),
    });

    return {
      addedCount,
      channel: this.repo.getChannelDetail(userId, channelId)!,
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
