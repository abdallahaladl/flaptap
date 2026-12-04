import { Injectable, Logger, Optional } from '@nestjs/common';
import { createHash } from 'crypto';
import { getLanguage } from '../../core/ai/languages';
import { parseModelJsonObject } from '../../core/ai/parse-json.util';
import { buildShortsTrackerTranslationRules } from './channels.review.service';
import { classifyMediaUrl, extractYoutubeId, isBlockedNetworkHost } from '../../core/media/media-url';
import { TranscriptProviderGuard } from '../../core/media/transcript-provider-guard.service';
import { AntigravityService } from '../antigravity/antigravity.service';
import { buildDefaultStageItems } from './channels.catalog';
import { ChannelContentScope, ChannelVideoDrillItem } from './channels.types';

export interface ParsedChannelIdentity {
  handle: string;
  title: string;
  creator: string;
  platform: string;
  contentScope: ChannelContentScope;
  sourceUrl: string;
  singleVideoUrl?: string;
  youtubeChannelId?: string;
  youtubePlaylistId?: string;
}

export interface ParsedBatchVideoEntry {
  videoKey: string;
  videoId: string;
  sourceUrl: string;
  platform: string;
  isShort: boolean;
  title: string;
  description: string;
  thumbnailUrl: string;
  durationSeconds: number;
  publishedAt: string;
  items: ChannelVideoDrillItem[];
}

@Injectable()
export class ChannelsDiscoveryService {
  private readonly logger = new Logger(ChannelsDiscoveryService.name);

  constructor(
    private readonly antigravity: AntigravityService,
    @Optional()
    private readonly guard: TranscriptProviderGuard = new TranscriptProviderGuard(),
  ) {}

  public parseChannelIdentity(input: {
    title?: string;
    handle?: string;
    sourceUrl?: string;
    platform?: string;
    contentScope?: ChannelContentScope;
  }): ParsedChannelIdentity {
    const rawUrl = String(input.sourceUrl || '').trim();
    const rawHandle = String(input.handle || '').trim();
    const rawTitle = String(input.title || '').trim();

    let detectedPlatform = String(input.platform || '').trim();
    let contentScope: ChannelContentScope = input.contentScope || 'shorts';
    let handle = rawHandle;
    let title = rawTitle;
    let sourceUrl = rawUrl;
    let singleVideoUrl: string | undefined;
    let youtubeChannelId: string | undefined;
    let youtubePlaylistId: string | undefined;

    // Handle bare @handle input inside sourceUrl field (respecting explicitly chosen platform)
    if (rawUrl.startsWith('@') && !rawUrl.includes('/')) {
      handle = handle || rawUrl;
      const cleanH = rawUrl.replace(/^@/, '');
      if (/tiktok/i.test(detectedPlatform)) {
        sourceUrl = `https://www.tiktok.com/@${cleanH}`;
        contentScope = 'shorts';
      } else if (/instagram/i.test(detectedPlatform)) {
        sourceUrl = `https://www.instagram.com/${cleanH}/`;
        contentScope = 'shorts';
      } else if (/^x$/i.test(detectedPlatform)) {
        sourceUrl = `https://x.com/${cleanH}`;
        contentScope = 'videos';
      } else if (/twitch/i.test(detectedPlatform)) {
        sourceUrl = `https://www.twitch.tv/${cleanH}`;
        contentScope = 'videos';
      } else if (/vimeo/i.test(detectedPlatform)) {
        sourceUrl = `https://vimeo.com/${cleanH}`;
        contentScope = 'videos';
      } else if (detectedPlatform === 'YouTube' || input.contentScope === 'videos') {
        sourceUrl = `https://www.youtube.com/@${cleanH}/videos`;
        detectedPlatform = detectedPlatform || 'YouTube';
        contentScope = input.contentScope || 'videos';
      } else {
        sourceUrl = `https://www.youtube.com/@${cleanH}/shorts`;
        detectedPlatform = detectedPlatform || 'YouTube Shorts';
        contentScope = input.contentScope || 'shorts';
      }
    }

    if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
      try {
        const parsed = new URL(sourceUrl);
        if (!isBlockedNetworkHost(parsed.hostname)) {
          const host = parsed.hostname.toLowerCase();
          const pathLower = parsed.pathname.toLowerCase();
          const pathParts = parsed.pathname.split('/').filter(Boolean);

          const listParam = parsed.searchParams.get('list');
          if (listParam && /^[A-Za-z0-9_-]{10,}$/.test(listParam)) {
            youtubePlaylistId = listParam;
          }

          if (host.includes('youtube.com') || host.includes('youtu.be')) {
            const ytVid = extractYoutubeId(sourceUrl);
            const isShortsPath = pathLower.includes('/shorts');
            const isVideosPath = pathLower.includes('/videos');
            if (youtubePlaylistId && !ytVid) {
              detectedPlatform = detectedPlatform || 'YouTube Playlist';
              if (!input.contentScope) contentScope = 'playlist';
            } else if (isShortsPath) {
              detectedPlatform = detectedPlatform || 'YouTube Shorts';
              if (!input.contentScope) contentScope = 'shorts';
            } else if (isVideosPath) {
              detectedPlatform = detectedPlatform || 'YouTube';
              if (!input.contentScope) contentScope = 'videos';
            } else {
              detectedPlatform = detectedPlatform || (input.contentScope === 'videos' ? 'YouTube' : 'YouTube Shorts');
              if (!input.contentScope) contentScope = detectedPlatform === 'YouTube' ? 'videos' : 'shorts';
            }

            const handlePart = pathParts.find((p) => p.startsWith('@'));
            if (handlePart && !handle) {
              handle = decodeURIComponent(handlePart);
            }
            const channelIdx = pathParts.findIndex((p) => p.toLowerCase() === 'channel');
            if (channelIdx >= 0 && pathParts[channelIdx + 1]) {
              youtubeChannelId = pathParts[channelIdx + 1];
            }
            const cIdx = pathParts.findIndex((p) => ['c', 'user'].includes(p.toLowerCase()));
            if (cIdx >= 0 && pathParts[cIdx + 1] && !handle) {
              handle = `@${decodeURIComponent(pathParts[cIdx + 1])}`;
            }

            if (ytVid) {
              singleVideoUrl = sourceUrl;
            }
          } else if (host.includes('tiktok.com')) {
            detectedPlatform = detectedPlatform || 'TikTok';
            contentScope = 'shorts';
            const handlePart = pathParts.find((p) => p.startsWith('@'));
            if (handlePart && !handle) handle = decodeURIComponent(handlePart);
            if (pathParts.includes('video')) {
              singleVideoUrl = sourceUrl;
            }
          } else if (host.includes('instagram.com') || host.includes('instagr.am')) {
            detectedPlatform = detectedPlatform || 'Instagram';
            contentScope = 'shorts';
            if (['reel', 'reels', 'p'].includes((pathParts[0] || '').toLowerCase())) {
              singleVideoUrl = sourceUrl;
            } else if (pathParts[0] && !handle) {
              handle = `@${pathParts[0].replace(/^@/, '')}`;
            }
          } else if (host.includes('x.com') || host.includes('twitter.com')) {
            detectedPlatform = detectedPlatform || 'X';
            contentScope = 'videos';
            if (pathParts[0] && !['i', 'home', 'explore', 'search'].includes(pathParts[0].toLowerCase())) {
              if (!handle) handle = `@${pathParts[0].replace(/^@/, '')}`;
            }
            if (pathParts.includes('status')) {
              singleVideoUrl = sourceUrl;
            }
          } else if (host.includes('facebook.com') || host.includes('fb.watch') || host === 'fb.com') {
            detectedPlatform = detectedPlatform || 'Facebook';
            contentScope = pathLower.includes('reel') ? 'shorts' : 'videos';
            if (pathParts[0] && !['watch', 'reel', 'share', 'video'].includes(pathParts[0].toLowerCase()) && !handle) {
              handle = `@${pathParts[0].replace(/^@/, '')}`;
            }
            if (pathLower.includes('/reel/') || pathLower.includes('/videos/') || host.includes('fb.watch')) {
              singleVideoUrl = sourceUrl;
            }
          } else if (host.includes('vimeo.com')) {
            detectedPlatform = detectedPlatform || 'Vimeo';
            contentScope = 'videos';
            if (pathParts[0] && /^\d+$/.test(pathParts[0])) {
              singleVideoUrl = sourceUrl;
            } else if (pathParts[0] && !handle) {
              handle = `@${pathParts[0].replace(/^@/, '')}`;
            }
          } else if (host.includes('twitch.tv')) {
            detectedPlatform = detectedPlatform || 'Twitch';
            contentScope = 'videos';
            if (pathParts[0] && !['videos', 'directory'].includes(pathParts[0].toLowerCase()) && !handle) {
              handle = `@${pathParts[0].replace(/^@/, '')}`;
            }
            if (pathLower.includes('/videos/') || pathLower.includes('/clip/')) {
              singleVideoUrl = sourceUrl;
            }
          } else if (host.includes('ted.com')) {
            detectedPlatform = detectedPlatform || 'TED';
            contentScope = 'videos';
            if (pathLower.includes('/talks/')) singleVideoUrl = sourceUrl;
          } else if (host.includes('threads.net')) {
            detectedPlatform = detectedPlatform || 'Threads';
            contentScope = 'shorts';
            const handlePart = pathParts.find((p) => p.startsWith('@'));
            if (handlePart && !handle) handle = decodeURIComponent(handlePart);
          } else if (host.includes('linkedin.com')) {
            detectedPlatform = detectedPlatform || 'LinkedIn';
            contentScope = 'videos';
            if (pathParts[1] && !handle) handle = `@${pathParts[1].replace(/^@/, '')}`;
          } else if (host.includes('soundcloud.com')) {
            detectedPlatform = detectedPlatform || 'SoundCloud';
            contentScope = 'feed';
            if (pathParts[0] && !handle) handle = `@${pathParts[0].replace(/^@/, '')}`;
          } else if (
            /\.(rss|xml)(?:$|\?)/i.test(pathLower) ||
            /\/(rss|feed)(\/|$)/i.test(pathLower) ||
            host.includes('substack.com') ||
            host.includes('transistor.fm') ||
            host.includes('buzzsprout.com') ||
            host.includes('podbean.com') ||
            host.includes('libsyn.com') ||
            host.includes('megaphone.fm') ||
            host.includes('simplecast.com') ||
            host.includes('anchor.fm') ||
            host.includes('podcasts.apple.com')
          ) {
            detectedPlatform = detectedPlatform || 'Podcast RSS';
            contentScope = 'feed';
            if (!handle) {
              handle = `@${host.replace(/^www\./, '').split('.')[0]}`;
            }
          } else if (!detectedPlatform) {
            detectedPlatform = 'Custom';
            contentScope = 'videos';
          }
        }
      } catch {
        // Ignore malformed URL
      }
    }

    if (handle && !handle.startsWith('@')) {
      handle = `@${handle}`;
    }

    if (!title) {
      if (handle) {
        title = handle
          .replace(/^@/, '')
          .replace(/[_.-]+/g, ' ')
          .replace(/([a-z])([A-Z])/g, '$1 $2')
          .trim();
        title = title.charAt(0).toUpperCase() + title.slice(1);
      } else {
        title = 'Creator Feed';
      }
    }

    if (!handle) {
      const slug = title
        .replace(/[^a-zA-Z0-9]+/g, '')
        .slice(0, 22);
      handle = `@${slug || 'CreatorFeed'}`;
    }

    if (!detectedPlatform) {
      detectedPlatform = 'YouTube Shorts';
    }

    return {
      handle,
      title,
      creator: handle,
      platform: detectedPlatform,
      contentScope,
      sourceUrl: sourceUrl || `https://www.youtube.com/${handle}/shorts`,
      singleVideoUrl,
      youtubeChannelId,
      youtubePlaylistId,
    };
  }

  /**
   * Parses raw multi-line batch input or structured video objects into normalized
   * channel video entries with deterministic videoKey and child drill items.
   *
   * Supported line formats in `batchUrlsText`:
   *   1. Plain URL:
   *      `https://www.youtube.com/shorts/Ka0p5tUUmgg`
   *   2. Pipe-separated metadata (`URL | Title | Word :: Arabic Meaning :: IPA`):
   *      `https://www.youtube.com/shorts/Ka0p5tUUmgg | Short #1: Figure it out | figure it out :: يكتشف الحل :: /ˈfɪɡjər ɪɾ ˈaʊt/`
   *   3. Markdown link:
   *      `[Figure it out Short](https://www.youtube.com/shorts/Ka0p5tUUmgg)`
   */
  public parseVideosInput(
    input: {
      batchUrlsText?: string;
      defaultPlatform?: string;
      existingCount?: number;
      videos?: Array<{
        sourceUrl: string;
        title?: string;
        description?: string;
        thumbnailUrl?: string;
        durationSeconds?: number;
        publishedAt?: string;
        isShort?: boolean;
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
    },
  ): ParsedBatchVideoEntry[] {
    const entries: ParsedBatchVideoEntry[] = [];
    const seenKeys = new Set<string>();
    let seqOffset = Number(input.existingCount) || 0;

    const pushEntry = (raw: {
      sourceUrl: string;
      title?: string;
      description?: string;
      thumbnailUrl?: string;
      durationSeconds?: number;
      publishedAt?: string;
      isShort?: boolean;
      words?: Array<{
        term: string;
        ipa?: string;
        partOfSpeech?: string;
        translation?: string;
        definition?: string;
        contextSentence?: string;
        coachTip?: string;
      }>;
    }) => {
      const cleanUrl = String(raw.sourceUrl || '').trim();
      if (!cleanUrl) return;

      const media = classifyMediaUrl(cleanUrl);
      const ytId = extractYoutubeId(cleanUrl);
      let videoKey = '';
      let videoId = '';
      let platform = input.defaultPlatform || 'YouTube Shorts';
      let canonicalUrl = cleanUrl;

      if (ytId) {
        videoKey = ytId;
        videoId = ytId;
        const isShorts =
          raw.isShort === true ||
          (/\/shorts\//i.test(cleanUrl) || (raw.isShort !== false && /shorts/i.test(platform)));
        platform = isShorts ? 'YouTube Shorts' : 'YouTube';
        canonicalUrl = isShorts
          ? `https://www.youtube.com/shorts/${ytId}`
          : `https://www.youtube.com/watch?v=${ytId}`;
      } else if (media) {
        videoKey = media.mediaId;
        videoId = media.mediaId;
        platform = media.platform === 'YouTube' ? 'YouTube Shorts' : media.platform;
        canonicalUrl = media.canonicalUrl;
      } else {
        const digest = createHash('sha1').update(cleanUrl, 'utf8').digest('hex').slice(0, 12);
        videoKey = `vid_${digest}`;
        videoId = videoKey;
        if (!/^https?:\/\//i.test(canonicalUrl)) {
          canonicalUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanUrl)}`;
        }
      }

      if (seenKeys.has(videoKey)) return;
      seenKeys.add(videoKey);
      seqOffset += 1;

      const isShort =
        raw.isShort !== undefined
          ? Boolean(raw.isShort)
          : /\/shorts\//i.test(canonicalUrl) ||
            /tiktok|instagram|reels|shorts/i.test(platform) ||
            (Number(raw.durationSeconds) > 0 && Number(raw.durationSeconds) <= 95);

      const explicitThumb = String(raw.thumbnailUrl || '').trim();
      const thumbnailUrl = explicitThumb || (ytId
        ? (isShort ? `https://i.ytimg.com/vi/${ytId}/oar2.jpg` : `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`)
        : '');

      const wordItems: ChannelVideoDrillItem[] = [];
      if (Array.isArray(raw.words)) {
        raw.words.forEach((w, idx) => {
          const term = String(w?.term || '').trim();
          if (!term) return;
          wordItems.push({
            id: `${videoKey}_word_${idx + 1}`,
            kind: 'word',
            term,
            ipa: String(w.ipa || '').trim() || '/—/',
            partOfSpeech: String(w.partOfSpeech || 'expression').trim(),
            translation: String(w.translation || '').trim(),
            definition:
              String(w.definition || '').trim() ||
              `Practice pronouncing and using "${term}" naturally on camera.`,
            contextSentence:
              String(w.contextSentence || '').trim() ||
              `Use "${term}" spontaneously in a sentence right now.`,
            coachTip:
              String(w.coachTip || '').trim() ||
              'Link the syllables smoothly and keep your jaw relaxed.',
            completed: false,
          });
        });
      }

      const stageItems = buildDefaultStageItems(videoKey);
      const allItems = [...wordItems, ...stageItems];

      const fallbackTitle =
        wordItems.length > 0
          ? `Short #${seqOffset} · "${wordItems.map((w) => w.term).join(' & ')}"`
          : `${isShort ? 'Short' : 'Video'} #${seqOffset} · ${ytId || videoKey}`;

      entries.push({
        videoKey,
        videoId,
        sourceUrl: canonicalUrl,
        platform,
        isShort,
        title: String(raw.title || '').trim() || fallbackTitle,
        description:
          String(raw.description || '').trim() ||
          (wordItems.length > 0
            ? `Target vocabulary: ${wordItems.map((w) => `${w.term}${w.translation ? ` (${w.translation})` : ''}`).join(' · ')}`
            : 'Short-form speaking & accent shadowing video.'),
        thumbnailUrl,
        durationSeconds: Math.max(10, Math.min(3600, Number(raw.durationSeconds) || 45)),
        publishedAt:
          raw.publishedAt ||
          new Date(Date.now() - Math.max(0, 1000 - seqOffset) * 60000).toISOString(),
        items: allItems,
      });
    };

    if (Array.isArray(input.videos)) {
      for (const v of input.videos) {
        pushEntry(v);
      }
    }

    const batchText = String(input.batchUrlsText || '').trim();
    if (batchText) {
      const lines = batchText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      for (const line of lines) {
        // Check Markdown `[Title](https://...)`
        const mdMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)(.*)$/i.exec(line);
        if (mdMatch) {
          const title = mdMatch[1].trim();
          const sourceUrl = mdMatch[2].trim();
          const tail = mdMatch[3].replace(/^[|\s-]+/, '').trim();
          const words = tail ? this.parseInlineWordsSpec(tail) : [];
          pushEntry({ sourceUrl, title, words });
          continue;
        }

        // Check pipe-separated `URL | Title | Word :: Translation :: IPA`
        if (line.includes('|')) {
          const parts = line.split('|').map((p) => p.trim()).filter(Boolean);
          const urlPartIdx = parts.findIndex((p) => /^https?:\/\//i.test(p) || /^[a-zA-Z0-9_-]{11}$/.test(p));
          if (urlPartIdx >= 0) {
            const sourceUrl = parts[urlPartIdx];
            const rest = parts.filter((_, idx) => idx !== urlPartIdx);
            const title = rest[0] || '';
            const wordsSpec = rest.slice(1).join(' ; ');
            const words = wordsSpec ? this.parseInlineWordsSpec(wordsSpec) : [];
            pushEntry({ sourceUrl, title, words });
            continue;
          }
        }

        // Extract one or more URLs from the line
        const urlMatches = line.match(/https?:\/\/[^\s,;]+/gi);
        if (urlMatches && urlMatches.length > 0) {
          if (urlMatches.length === 1) {
            const sourceUrl = urlMatches[0];
            const leftover = line.replace(sourceUrl, '').replace(/^[-–—:|\s]+|[-–—:|\s]+$/g, '').trim();
            pushEntry({
              sourceUrl,
              title: leftover || undefined,
            });
          } else {
            for (const u of urlMatches) {
              pushEntry({ sourceUrl: u });
            }
          }
          continue;
        }

        // Bare 11-char YouTube ID
        if (/^[a-zA-Z0-9_-]{11}$/.test(line)) {
          pushEntry({ sourceUrl: `https://www.youtube.com/shorts/${line}` });
        }
      }
    }

    return entries;
  }

  private parseInlineWordsSpec(raw: string): Array<{
    term: string;
    translation?: string;
    ipa?: string;
  }> {
    return raw
      .split(/[;،]+/)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .map((chunk) => {
        const sub = chunk.split(/::|—| - |:/).map((s) => s.trim());
        return {
          term: sub[0] || '',
          translation: sub[1] || '',
          ipa: sub[2] || '',
        };
      })
      .filter((w) => Boolean(w.term));
  }

  /**
   * Optional guarded YouTube Atom RSS discovery for channel_id (`UC...`) or playlist_id (`PL...`).
   * Strictly respects `TranscriptProviderGuard.isLiveFetchDisabled()` so zero network calls
   * occur in offline/test environments.
   */
  public async tryDiscoverLiveChannelFeed(identity: ParsedChannelIdentity): Promise<ParsedBatchVideoEntry[]> {
    if (this.guard.isLiveFetchDisabled()) {
      return [];
    }

    let feedUrl = '';
    let targetKey = '';
    if (identity.youtubeChannelId) {
      feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(identity.youtubeChannelId)}`;
      targetKey = `channel_rss_${identity.youtubeChannelId}`;
    } else if (identity.youtubePlaylistId) {
      feedUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(identity.youtubePlaylistId)}`;
      targetKey = `playlist_rss_${identity.youtubePlaylistId}`;
    }

    if (!feedUrl) return [];

    try {
      const xml = await this.guard.execute({
        provider: 'youtube',
        targetKey,
        isRateLimitError: (err: any) => String(err?.message || '').includes('429'),
        run: async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 6000);
          try {
            const res = await fetch(feedUrl, { signal: controller.signal });
            if (res.status === 429) throw new Error('HTTP 429 rate_limited');
            if (!res.ok) return '';
            return await res.text();
          } finally {
            clearTimeout(timer);
          }
        },
      });

      if (!xml || !xml.includes('<entry>')) return [];

      const entries: Array<{
        sourceUrl: string;
        title: string;
        publishedAt: string;
      }> = [];
      const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
      let match: RegExpExecArray | null;
      while ((match = entryRegex.exec(xml)) !== null) {
        const block = match[1];
        const vidMatch = /<yt:videoId>([^<]+)<\/yt:videoId>/.exec(block);
        const titleMatch = /<title>([^<]+)<\/title>/.exec(block);
        const pubMatch = /<published>([^<]+)<\/published>/.exec(block);
        if (vidMatch?.[1]) {
          const vid = vidMatch[1].trim();
          entries.push({
            sourceUrl: `https://www.youtube.com/shorts/${vid}`,
            title: this.decodeXmlEntities(titleMatch?.[1] || `Short · ${vid}`),
            publishedAt: pubMatch?.[1]?.trim() || new Date().toISOString(),
          });
        }
      }

      // Atom feed lists newest first; reverse so position_index #1 is oldest and #N is newest
      return this.parseVideosInput({
        defaultPlatform: identity.platform,
        videos: entries.reverse(),
      });
    } catch (err: any) {
      this.logger.warn(`Live RSS discovery skipped for ${identity.handle}: ${err?.message || err}`);
      return [];
    }
  }

  private decodeXmlEntities(str: string): string {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  /**
   * AI-powered Target Word, IPA, Arabic/Target-Language Translation & Camera Tip Extractor
   * for any Short/Video in a Channel.
   */
  public async extractVideoTargetWordsWithAi(params: {
    userId: string;
    videoTitle: string;
    videoDescription: string;
    channelTitle: string;
    targetLanguage: string;
    hintText?: string;
    transcriptText?: string;
    providerId?: string;
    modelId?: string;
    keyId?: string;
  }): Promise<
    Array<{
      term: string;
      ipa: string;
      partOfSpeech: string;
      translation: string;
      definition: string;
      contextSentence: string;
      coachTip: string;
    }>
  > {
    const langCode = String(params.targetLanguage || 'ar').trim() || 'ar';
    const lang = getLanguage(langCode);
    const isEnglishTarget = lang.code === 'en';

    const systemPrompt = [
      'You are an elite American English accent & spoken vocabulary coach for on-camera content creators.',
      'Given a short-form video title, description, optional transcript, or user hint, extract 2 to 3 high-value American spoken words, phrasal verbs, or idioms taught or featured in this Short.',
      ...(isEnglishTarget
        ? ['- "translation": Leave empty "" (or a brief 3-word plain English gloss).']
        : buildShortsTrackerTranslationRules(lang)),
      'Return STRICT JSON ONLY with shape:',
      '{"words":[{"term":"...","ipa":"/.../","partOfSpeech":"...","translation":"...","definition":"...","contextSentence":"...","coachTip":"..."}]}',
      'Rules:',
      '- "ipa": General American IPA with Flap-T /ɾ/, glottal stop /ʔ/, and rhotic R where applicable.',
      '- "coachTip": Concrete mouth mechanics, linking, or camera delivery tip in 1 concise sentence.',
    ].join('\n');

    const userPrompt = [
      `Channel: ${params.channelTitle}`,
      `Video Title: ${params.videoTitle}`,
      params.videoDescription ? `Description: ${params.videoDescription}` : '',
      params.hintText ? `Learner Focus / Hint: ${params.hintText}` : '',
      params.transcriptText ? `Transcript Excerpt:\n${params.transcriptText.slice(0, 1800)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const res = await this.antigravity.executeChat(params.userId, {
      systemPrompt,
      userPrompt,
      temperature: 0.35,
      json: true,
      feature: 'channels:discovery',
    });
    const rawText = res.content;

    let parsed: { words?: any[] } = { words: [] };
    try {
      parsed = parseModelJsonObject(rawText);
    } catch {
      parsed = { words: [] };
    }
    const list = Array.isArray(parsed?.words) ? parsed.words : [];

    return list
      .map((w) => ({
        term: String(w?.term || '').trim(),
        ipa: String(w?.ipa || '/—/').trim(),
        partOfSpeech: String(w?.partOfSpeech || 'expression').trim(),
        translation: String(w?.translation || '').trim(),
        definition: String(w?.definition || '').trim(),
        contextSentence: String(w?.contextSentence || '').trim(),
        coachTip: String(w?.coachTip || '').trim(),
      }))
      .filter((w) => Boolean(w.term))
      .slice(0, 5);
  }
}
