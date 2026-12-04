import { Injectable, Logger } from '@nestjs/common';
import * as path from 'path';
import { TranscriptProviderGuard } from '../../core/media/transcript-provider-guard.service';
import { ChannelContentScope } from './channels.types';

export interface YoutubeChannelMeta {
  channelId: string;
  title: string;
  avatarUrl: string;
  handle: string;
}

export interface YoutubeShortRef {
  videoId: string;
  title: string;
  viewsText: string;
  thumbnailUrl: string;
  durationSeconds: number;
  isShort?: boolean;
}

export interface ShortsPage {
  shorts: YoutubeShortRef[];
  continuation: string;
}

export interface ResolvedYoutubeChannelShorts {
  meta: YoutubeChannelMeta;
  shorts: YoutubeShortRef[];
  continuation: string;
  hasMore: boolean;
}

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
const DEFAULT_CLIENT_VERSION = '2.20260401.01.00';
const INNERTUBE_CONTEXT = {
  client: { clientName: 'WEB', clientVersion: DEFAULT_CLIENT_VERSION, hl: 'en', gl: 'US' },
};
const SHORTS_TAB_PARAMS = 'EgZzaG9ydHPyBgUKA5oBAA==';
const VIDEOS_TAB_PARAMS = 'EgZ2aWRlb3PyBgQKAjoA';
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

export interface InnertubeClientConfig {
  clientVersion?: string;
  apiKey?: string;
}

function buildInnertubeContext(clientVersion?: string) {
  return {
    client: {
      clientName: 'WEB',
      clientVersion: clientVersion || DEFAULT_CLIENT_VERSION,
      hl: 'en',
      gl: 'US',
    },
  };
}

function walk(node: unknown, visit: (obj: Record<string, any>) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (node && typeof node === 'object') {
    visit(node as Record<string, any>);
    for (const child of Object.values(node as Record<string, unknown>)) walk(child, visit);
  }
}

function textOf(value: any): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value.simpleText === 'string') return value.simpleText;
  if (typeof value.content === 'string') return value.content;
  if (Array.isArray(value.runs)) return value.runs.map((r: any) => String(r?.text || '')).join('');
  return '';
}

function decodeHtml(s: string): string {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractThumbFromRenderer(renderer: Record<string, any>, videoId: string): string {
  const fromEndpoint =
    renderer.onTap?.innertubeCommand?.reelWatchEndpoint?.thumbnail?.thumbnails?.[0]?.url;
  if (typeof fromEndpoint === 'string' && fromEndpoint.startsWith('http')) {
    return fromEndpoint;
  }
  const fromVm =
    renderer.thumbnailViewModel?.thumbnailViewModel?.image?.sources?.[0]?.url ||
    renderer.thumbnailViewModel?.image?.sources?.[0]?.url ||
    renderer.contentImage?.thumbnailViewModel?.image?.sources?.[0]?.url ||
    renderer.thumbnail?.thumbnails?.[0]?.url;
  if (typeof fromVm === 'string' && fromVm.startsWith('http')) {
    return fromVm;
  }
  return `https://i.ytimg.com/vi/${videoId}/oar2.jpg`;
}

function resolveTabScope(json: unknown, targetTab = 'shorts'): unknown {
  if (!json || typeof json !== 'object') return json;
  const root = json as Record<string, any>;

  if (Array.isArray(root.onResponseReceivedActions) && root.onResponseReceivedActions.length > 0) {
    return root.onResponseReceivedActions;
  }

  const tabs = root.contents?.twoColumnBrowseResultsRenderer?.tabs;
  if (Array.isArray(tabs) && tabs.length > 0) {
    const pickedTab =
      tabs.find((t: any) => {
        const tr = t?.tabRenderer;
        if (!tr) return false;
        const url = String(tr.endpoint?.commandMetadata?.webCommandMetadata?.url || '').toLowerCase();
        const title = String(tr.title || '').toLowerCase();
        if (targetTab === 'videos') {
          return Boolean(tr.selected) || title === 'videos' || url.endsWith('/videos');
        }
        return Boolean(tr.selected) || title === 'shorts' || url.endsWith('/shorts');
      }) || tabs[0];
    if (pickedTab?.tabRenderer?.content) {
      return pickedTab.tabRenderer.content;
    }
  }

  return json;
}

function resolveShortsScope(json: unknown): unknown {
  return resolveTabScope(json, 'shorts');
}

function extractContinuationFromRenderer(contRenderer: Record<string, any>): string {
  const direct =
    contRenderer.continuationEndpoint?.continuationCommand?.token ||
    contRenderer.continuationCommand?.token;
  if (typeof direct === 'string' && direct) return direct;

  const commands = contRenderer.continuationEndpoint?.commandExecutorCommand?.commands;
  if (Array.isArray(commands)) {
    for (const cmd of commands) {
      const token = cmd?.continuationCommand?.token;
      if (typeof token === 'string' && token) return token;
    }
  }
  return '';
}

/** Parses Shorts items + pagination continuation token from ytInitialData or innertube browse JSON. */
export function parseShortsPage(json: unknown): ShortsPage {
  const shorts: YoutubeShortRef[] = [];
  const seen = new Set<string>();
  let continuation = '';

  const scope = resolveShortsScope(json);

  walk(scope, (obj) => {
    const renderer =
      obj.shortsLockupViewModel ||
      obj.reelItemRenderer ||
      obj.playlistVideoRenderer ||
      obj.lockupViewModel;
    if (renderer && typeof renderer === 'object') {
      const videoId = String(
        renderer.videoId ||
          renderer.contentId ||
          renderer.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
          renderer.rendererContext?.commandContext?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
          renderer.inlinePlayerData?.onVisible?.innertubeCommand?.watchEndpoint?.videoId ||
          '',
      );
      if (VIDEO_ID_RE.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const rawTitle =
          textOf(renderer.overlayMetadata?.primaryText) ||
          textOf(renderer.metadata?.lockupMetadataViewModel?.title) ||
          textOf(renderer.title) ||
          textOf(renderer.headline) ||
          textOf(renderer.accessibilityText) ||
          '';
        const viewsText = textOf(renderer.overlayMetadata?.secondaryText) || '';
        const lengthSeconds = Number(renderer.lengthSeconds) || 0;
        shorts.push({
          videoId,
          title: String(rawTitle).trim() || `Short · ${videoId}`,
          viewsText: String(viewsText).trim(),
          thumbnailUrl: extractThumbFromRenderer(renderer, videoId),
          durationSeconds: lengthSeconds > 0 ? lengthSeconds : 45,
        });
      }
    }

    if (obj.continuationItemRenderer && typeof obj.continuationItemRenderer === 'object') {
      const token = extractContinuationFromRenderer(obj.continuationItemRenderer);
      if (token) continuation = token;
    }
  });

  return { shorts, continuation };
}

function parseDurationText(raw: string): number {
  const parts = String(raw || '').trim().split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1 && parts[0] > 0) return parts[0];
  return 0;
}

/** Parses standard YouTube Videos / Playlist items + continuation token from ytInitialData or innertube browse JSON. */
export function parseYoutubeVideosPage(json: unknown): ShortsPage {
  const shorts: YoutubeShortRef[] = [];
  const seen = new Set<string>();
  let continuation = '';

  const scope = resolveTabScope(json, 'videos');

  walk(scope, (obj) => {
    const renderer =
      obj.videoRenderer ||
      obj.gridVideoRenderer ||
      obj.playlistVideoRenderer ||
      obj.lockupViewModel ||
      obj.shortsLockupViewModel ||
      obj.reelItemRenderer;
    if (renderer && typeof renderer === 'object') {
      const videoId = String(
        renderer.videoId ||
          renderer.contentId ||
          renderer.navigationEndpoint?.watchEndpoint?.videoId ||
          renderer.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
          renderer.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId ||
          renderer.rendererContext?.commandContext?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
          '',
      );
      if (VIDEO_ID_RE.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const rawTitle =
          textOf(renderer.title) ||
          textOf(renderer.metadata?.lockupMetadataViewModel?.title) ||
          textOf(renderer.overlayMetadata?.primaryText) ||
          textOf(renderer.headline) ||
          '';
        const viewsText =
          textOf(renderer.shortViewCountText) ||
          textOf(renderer.viewCountText) ||
          textOf(renderer.overlayMetadata?.secondaryText) ||
          '';
        const lenSec =
          Number(renderer.lengthSeconds) ||
          parseDurationText(textOf(renderer.lengthText)) ||
          0;
        const isShort = Boolean(
          obj.shortsLockupViewModel ||
            obj.reelItemRenderer ||
            renderer.onTap?.innertubeCommand?.reelWatchEndpoint,
        );
        const thumb =
          renderer.thumbnail?.thumbnails?.[renderer.thumbnail?.thumbnails?.length - 1]?.url ||
          renderer.thumbnailViewModel?.thumbnailViewModel?.image?.sources?.[0]?.url ||
          renderer.contentImage?.thumbnailViewModel?.image?.sources?.[0]?.url ||
          (isShort
            ? `https://i.ytimg.com/vi/${videoId}/oar2.jpg`
            : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);

        shorts.push({
          videoId,
          title: String(rawTitle).trim() || `${isShort ? 'Short' : 'Video'} · ${videoId}`,
          viewsText: String(viewsText).trim(),
          thumbnailUrl: String(thumb),
          durationSeconds: lenSec > 0 ? lenSec : isShort ? 45 : 360,
          isShort,
        });
      }
    }

    if (obj.continuationItemRenderer && typeof obj.continuationItemRenderer === 'object') {
      const token = extractContinuationFromRenderer(obj.continuationItemRenderer);
      if (token) continuation = token;
    }
  });

  return { shorts, continuation };
}

export function uploadsPlaylistBrowseId(channelId: string): string {
  return `VLUU${channelId.slice(2)}`;
}

export function playlistBrowseId(playlistId: string): string {
  return playlistId.startsWith('VL') ? playlistId : `VL${playlistId}`;
}

export function extractInnertubeConfigFromHtml(html: string): InnertubeClientConfig {
  const clientVersion = /"INNERTUBE_CLIENT_VERSION":"([^"]+)"/.exec(html)?.[1];
  const apiKey = /"INNERTUBE_API_KEY":"([^"]+)"/.exec(html)?.[1];
  return {
    clientVersion: clientVersion || undefined,
    apiKey: apiKey || undefined,
  };
}

export function extractChannelMetaFromHtml(html: string): Partial<YoutubeChannelMeta> {
  const out: Partial<YoutubeChannelMeta> = {};
  const canonical =
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/.exec(
      html,
    );
  const external = /"externalId":"(UC[A-Za-z0-9_-]{22})"/.exec(html);
  const browse = /"browseId":"(UC[A-Za-z0-9_-]{22})"/.exec(html);
  const id = canonical?.[1] || external?.[1] || browse?.[1];
  if (id) out.channelId = id;

  const title = /<meta property="og:title" content="([^"]*)"/.exec(html)?.[1];
  if (title) out.title = decodeHtml(title);

  const image = /<meta property="og:image" content="([^"]*)"/.exec(html)?.[1];
  if (image) out.avatarUrl = decodeHtml(image);

  const vanity = /"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"]+)"/.exec(html)?.[1];
  if (vanity) out.handle = decodeHtml(vanity);

  return out;
}

export function extractInitialDataFromHtml(html: string): unknown | null {
  const marker = 'var ytInitialData = ';
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const start = idx + marker.length;
  const end = html.indexOf(';</script>', start);
  if (end < 0) return null;
  try {
    return JSON.parse(html.slice(start, end));
  } catch {
    return null;
  }
}

export function shortsPlaylistBrowseId(channelId: string): string {
  return `VLUUSH${channelId.slice(2)}`;
}

/**
 * Pulls a channel's YouTube Shorts list using public YouTube web pages and
 * innertube browse endpoints (no API key needed). All outbound requests pass
 * through TranscriptProviderGuard (spacing, budgets, persisted cooldown).
 */
@Injectable()
export class ChannelsYoutubeService {
  private readonly logger = new Logger(ChannelsYoutubeService.name);
  private readonly guard = new TranscriptProviderGuard({
    stateFilePath: path.resolve(__dirname, '../../../../data/channels-guard-state.json'),
    policies: {
      youtube: { minSpacingMs: 450, jitterMs: 180, maxPer10Min: 120, maxPerHour: 600 },
    },
  });
  private innertubeCfg: InnertubeClientConfig = {};

  public isLiveDisabled(): boolean {
    return this.guard.isLiveFetchDisabled();
  }

  private async request(
    targetKey: string,
    run: (signal: AbortSignal) => Promise<Response>,
  ): Promise<Response> {
    return this.guard.execute<Response>({
      provider: 'youtube',
      targetKey,
      isRateLimitError: (err: any) => /429/.test(String(err?.message || '')),
      run: async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 14000);
        try {
          const res = await run(controller.signal);
          if (res.status === 429) throw new Error('HTTP 429 rate_limited');
          return res;
        } finally {
          clearTimeout(timer);
        }
      },
    });
  }

  private buildChannelShortsUrl(input: {
    channelId?: string;
    handle?: string;
    sourceUrl?: string;
  }): string {
    if (input.channelId && CHANNEL_ID_RE.test(input.channelId)) {
      return `https://www.youtube.com/channel/${input.channelId}/shorts`;
    }
    const cleanHandle = String(input.handle || '').replace(/^@/, '').trim();
    if (cleanHandle) {
      return `https://www.youtube.com/@${encodeURIComponent(cleanHandle)}/shorts`;
    }
    const rawUrl = String(input.sourceUrl || '').trim();
    if (rawUrl && /^https?:\/\/(www\.|m\.)?youtube\.com\//i.test(rawUrl)) {
      try {
        const u = new URL(rawUrl);
        const basePath = u.pathname.replace(/\/(videos|shorts|streams|playlists|featured|community|about)\/?$/i, '');
        return `https://www.youtube.com${basePath.replace(/\/$/, '')}/shorts`;
      } catch {
        // fall through
      }
    }
    return '';
  }

  /**
   * Resolves channel metadata and pulls page 1 (+ up to `maxPages - 1` older pages)
   * of the channel's YouTube Shorts tab in newest-first order.
   */
  public async resolveAndFetchShorts(
    input: { channelId?: string; handle?: string; sourceUrl?: string },
    maxPages = 2,
  ): Promise<ResolvedYoutubeChannelShorts | null> {
    if (this.isLiveDisabled()) return null;

    const shortsUrl = this.buildChannelShortsUrl(input);
    if (!shortsUrl) return null;

    const res = await this.request(
      `channel_shorts_${input.channelId || input.handle || 'url'}`,
      (signal) =>
        fetch(shortsUrl, {
          signal,
          headers: {
            'User-Agent': UA,
            'Accept-Language': 'en-US,en;q=0.9',
            Cookie: 'CONSENT=YES+1; SOCS=CAI',
          },
        }),
    );

    if (!res.ok) {
      this.logger.warn(`Channel Shorts HTML returned ${res.status} for ${shortsUrl}`);
      return null;
    }

    const html = await res.text();
    const extractedCfg = extractInnertubeConfigFromHtml(html);
    if (extractedCfg.clientVersion || extractedCfg.apiKey) {
      this.innertubeCfg = { ...this.innertubeCfg, ...extractedCfg };
    }
    const htmlMeta = extractChannelMetaFromHtml(html);
    const channelId =
      htmlMeta.channelId ||
      (input.channelId && CHANNEL_ID_RE.test(input.channelId) ? input.channelId : '');
    if (!channelId) return null;

    const meta: YoutubeChannelMeta = {
      channelId,
      title: htmlMeta.title || (input.handle ? input.handle.replace(/^@/, '') : 'YouTube Channel'),
      avatarUrl: htmlMeta.avatarUrl || '',
      handle: htmlMeta.handle || (input.handle ? (input.handle.startsWith('@') ? input.handle : `@${input.handle}`) : ''),
    };

    let page = { shorts: [] as YoutubeShortRef[], continuation: '' };
    const initialData = extractInitialDataFromHtml(html);
    if (initialData) {
      page = parseShortsPage(initialData);
    }

    if (page.shorts.length === 0) {
      page = await this.fetchShortsPage(channelId, '');
    }

    const allShorts: YoutubeShortRef[] = [];
    const seenIds = new Set<string>();
    const appendUnique = (items: YoutubeShortRef[]) => {
      for (const item of items) {
        if (!seenIds.has(item.videoId)) {
          seenIds.add(item.videoId);
          allShorts.push(item);
        }
      }
    };

    appendUnique(page.shorts);
    let continuation = page.continuation;

    let pagesLoaded = 1;
    while (continuation && pagesLoaded < Math.max(1, maxPages)) {
      const next = await this.fetchShortsPage(channelId, continuation);
      if (next.shorts.length === 0) {
        continuation = '';
        break;
      }
      appendUnique(next.shorts);
      continuation = next.continuation === continuation ? '' : next.continuation;
      pagesLoaded += 1;
    }

    return {
      meta,
      shorts: allShorts,
      continuation,
      hasMore: Boolean(continuation),
    };
  }

  private browseUrl(): string {
    const key = this.innertubeCfg.apiKey
      ? `&key=${encodeURIComponent(this.innertubeCfg.apiKey)}`
      : '';
    return `https://www.youtube.com/youtubei/v1/browse?prettyPrint=false${key}`;
  }

  private browseHeaders(): Record<string, string> {
    return {
      'User-Agent': UA,
      'Content-Type': 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
      'X-YouTube-Client-Name': '1',
      'X-YouTube-Client-Version': this.innertubeCfg.clientVersion || DEFAULT_CLIENT_VERSION,
      Origin: 'https://www.youtube.com',
      Cookie: 'CONSENT=YES+1; SOCS=CAI',
    };
  }

  /** One page of Shorts (newest first). Pass `continuation` to load older Shorts. */
  public async fetchShortsPage(channelId: string, continuation = ''): Promise<ShortsPage> {
    if (this.isLiveDisabled() || !channelId) {
      return { shorts: [], continuation: '' };
    }

    const ctx = buildInnertubeContext(this.innertubeCfg.clientVersion);
    const body = continuation
      ? { context: ctx, continuation }
      : { context: ctx, browseId: channelId, params: SHORTS_TAB_PARAMS };

    const res = await this.request(
      `shorts_${channelId}_${continuation.slice(-12) || 'tab'}`,
      (signal) =>
        fetch(this.browseUrl(), {
          method: 'POST',
          signal,
          headers: this.browseHeaders(),
          body: JSON.stringify(body),
        }),
    );

    if (!res.ok) {
      this.logger.warn(`Shorts browse failed (${res.status}) for ${channelId}`);
      throw new Error(`YouTube Shorts browse HTTP ${res.status}`);
    }

    let parsed = parseShortsPage(await res.json());

    // Fallback to UUSH auto-playlist if Shorts tab params returned nothing on initial page
    if (!continuation && parsed.shorts.length === 0) {
      parsed = await this.fetchShortsPlaylistPage(channelId, '');
    }

    return parsed;
  }

  /** Fetches a page from the channel's UUSH auto-generated Shorts playlist. */
  public async fetchShortsPlaylistPage(channelId: string, continuation = ''): Promise<ShortsPage> {
    if (this.isLiveDisabled() || !channelId) {
      return { shorts: [], continuation: '' };
    }
    const ctx = buildInnertubeContext(this.innertubeCfg.clientVersion);
    const body = continuation
      ? { context: ctx, continuation }
      : { context: ctx, browseId: shortsPlaylistBrowseId(channelId) };

    const plRes = await this.request(
      `shorts_uush_${channelId}_${continuation.slice(-12) || 'init'}`,
      (signal) =>
        fetch(this.browseUrl(), {
          method: 'POST',
          signal,
          headers: this.browseHeaders(),
          body: JSON.stringify(body),
        }),
    );
    if (!plRes.ok) {
      return { shorts: [], continuation: '' };
    }
    return parseShortsPage(await plRes.json());
  }

  public async fetchVideosPage(channelId: string, continuation = ''): Promise<ShortsPage> {
    if (this.isLiveDisabled() || !channelId) {
      return { shorts: [], continuation: '' };
    }
    const ctx = buildInnertubeContext(this.innertubeCfg.clientVersion);
    const body = continuation
      ? { context: ctx, continuation }
      : { context: ctx, browseId: channelId, params: VIDEOS_TAB_PARAMS };

    const res = await this.request(
      `videos_${channelId}_${continuation.slice(-12) || 'tab'}`,
      (signal) =>
        fetch(this.browseUrl(), {
          method: 'POST',
          signal,
          headers: this.browseHeaders(),
          body: JSON.stringify(body),
        }),
    );
    if (!res.ok) {
      throw new Error(`YouTube Videos browse HTTP ${res.status}`);
    }
    let parsed = parseYoutubeVideosPage(await res.json());
    if (!continuation && parsed.shorts.length === 0) {
      parsed = await this.fetchPlaylistPage(uploadsPlaylistBrowseId(channelId), '');
    }
    return parsed;
  }

  public async fetchPlaylistPage(playlistId: string, continuation = ''): Promise<ShortsPage> {
    if (this.isLiveDisabled() || !playlistId) {
      return { shorts: [], continuation: '' };
    }
    const ctx = buildInnertubeContext(this.innertubeCfg.clientVersion);
    const body = continuation
      ? { context: ctx, continuation }
      : { context: ctx, browseId: playlistBrowseId(playlistId) };

    const res = await this.request(
      `playlist_${playlistId}_${continuation.slice(-12) || 'init'}`,
      (signal) =>
        fetch(this.browseUrl(), {
          method: 'POST',
          signal,
          headers: this.browseHeaders(),
          body: JSON.stringify(body),
        }),
    );
    if (!res.ok) {
      return { shorts: [], continuation: '' };
    }
    return parseYoutubeVideosPage(await res.json());
  }

  private buildChannelVideosUrl(input: {
    channelId?: string;
    handle?: string;
    sourceUrl?: string;
  }): string {
    if (input.channelId && CHANNEL_ID_RE.test(input.channelId)) {
      return `https://www.youtube.com/channel/${input.channelId}/videos`;
    }
    const cleanHandle = String(input.handle || '').replace(/^@/, '').trim();
    if (cleanHandle) {
      return `https://www.youtube.com/@${encodeURIComponent(cleanHandle)}/videos`;
    }
    const rawUrl = String(input.sourceUrl || '').trim();
    if (rawUrl && /^https?:\/\/(www\.|m\.)?youtube\.com\//i.test(rawUrl)) {
      try {
        const u = new URL(rawUrl);
        const basePath = u.pathname.replace(/\/(videos|shorts|streams|playlists|featured|community|about)\/?$/i, '');
        return `https://www.youtube.com${basePath.replace(/\/$/, '')}/videos`;
      } catch {
        // fall through
      }
    }
    return '';
  }

  /**
   * Resolves a YouTube channel or playlist for any contentScope:
   * 'shorts' (default), 'videos', 'all' (combined), or 'playlist'.
   */
  public async resolveAndFetchChannelContent(
    input: {
      channelId?: string;
      handle?: string;
      sourceUrl?: string;
      playlistId?: string;
      contentScope?: ChannelContentScope;
    },
    maxPages = 2,
  ): Promise<ResolvedYoutubeChannelShorts | null> {
    if (this.isLiveDisabled()) return null;

    if (input.contentScope === 'playlist' && input.playlistId) {
      const page = await this.fetchPlaylistPage(input.playlistId, '');
      const items = page.shorts;
      return {
        meta: {
          channelId: input.channelId || '',
          title: input.handle ? input.handle.replace(/^@/, '') : 'YouTube Playlist',
          avatarUrl: items[0]?.thumbnailUrl || '',
          handle: input.handle || '@YouTubePlaylist',
        },
        shorts: items,
        continuation: page.continuation,
        hasMore: Boolean(page.continuation),
      };
    }

    if (input.contentScope === 'videos' || input.contentScope === 'all') {
      const videosUrl = this.buildChannelVideosUrl(input);
      if (videosUrl) {
        const res = await this.request(
          `channel_videos_${input.channelId || input.handle || 'url'}`,
          (signal) =>
            fetch(videosUrl, {
              signal,
              headers: {
                'User-Agent': UA,
                'Accept-Language': 'en-US,en;q=0.9',
                Cookie: 'CONSENT=YES+1; SOCS=CAI',
              },
            }),
        );
        if (res.ok) {
          const html = await res.text();
          const extractedCfg = extractInnertubeConfigFromHtml(html);
          if (extractedCfg.clientVersion || extractedCfg.apiKey) {
            this.innertubeCfg = { ...this.innertubeCfg, ...extractedCfg };
          }
          const htmlMeta = extractChannelMetaFromHtml(html);
          const channelId =
            htmlMeta.channelId ||
            (input.channelId && CHANNEL_ID_RE.test(input.channelId) ? input.channelId : '');
          if (channelId) {
            const meta: YoutubeChannelMeta = {
              channelId,
              title: htmlMeta.title || (input.handle ? input.handle.replace(/^@/, '') : 'YouTube Channel'),
              avatarUrl: htmlMeta.avatarUrl || '',
              handle: htmlMeta.handle || (input.handle ? (input.handle.startsWith('@') ? input.handle : `@${input.handle}`) : ''),
            };
            const initialData = extractInitialDataFromHtml(html);
            let page = initialData ? parseYoutubeVideosPage(initialData) : { shorts: [], continuation: '' };
            if (page.shorts.length === 0) {
              page = await this.fetchVideosPage(channelId, '');
            }
            const collected: YoutubeShortRef[] = [];
            const seen = new Set<string>();
            const pushUnique = (list: YoutubeShortRef[]) => {
              for (const it of list) {
                if (!seen.has(it.videoId)) {
                  seen.add(it.videoId);
                  collected.push(it);
                }
              }
            };
            pushUnique(page.shorts);
            let continuation = page.continuation;
            let pagesLoaded = 1;
            while (continuation && pagesLoaded < Math.max(1, maxPages)) {
              const next = await this.fetchVideosPage(channelId, continuation);
              if (!next.shorts.length) {
                continuation = '';
                break;
              }
              pushUnique(next.shorts);
              continuation = next.continuation === continuation ? '' : next.continuation;
              pagesLoaded += 1;
            }
            if (input.contentScope === 'all') {
              const shortsRes = await this.resolveAndFetchShorts({ channelId, handle: meta.handle, sourceUrl: input.sourceUrl }, 1);
              if (shortsRes?.shorts?.length) {
                pushUnique(shortsRes.shorts.map((s) => ({ ...s, isShort: true })));
              }
            }
            return {
              meta,
              shorts: collected,
              continuation,
              hasMore: Boolean(continuation),
            };
          }
        }
      }
    }

    return this.resolveAndFetchShorts(input, maxPages);
  }
}
