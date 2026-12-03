import { Injectable, Logger } from '@nestjs/common';
import * as path from 'path';
import { TranscriptProviderGuard } from '../../core/media/transcript-provider-guard.service';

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
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const INNERTUBE_CONTEXT = {
  client: { clientName: 'WEB', clientVersion: '2.20240814.00.00', hl: 'en', gl: 'US' },
};
const SHORTS_TAB_PARAMS = 'EgZzaG9ydHPyBgUKA5oBAA==';
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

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
    renderer.thumbnail?.thumbnails?.[0]?.url;
  if (typeof fromVm === 'string' && fromVm.startsWith('http')) {
    return fromVm;
  }
  return `https://i.ytimg.com/vi/${videoId}/oar2.jpg`;
}

/** Parses Shorts items + continuation token from ytInitialData or innertube browse JSON. */
export function parseShortsPage(json: unknown): ShortsPage {
  const shorts: YoutubeShortRef[] = [];
  const seen = new Set<string>();
  let continuation = '';

  walk(json, (obj) => {
    const renderer =
      obj.shortsLockupViewModel || obj.reelItemRenderer || obj.playlistVideoRenderer;
    if (renderer && typeof renderer === 'object') {
      const videoId = String(
        renderer.videoId ||
          renderer.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
          renderer.inlinePlayerData?.onVisible?.innertubeCommand?.watchEndpoint?.videoId ||
          '',
      );
      if (VIDEO_ID_RE.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const rawTitle =
          textOf(renderer.overlayMetadata?.primaryText) ||
          textOf(renderer.title) ||
          textOf(renderer.headline) ||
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

    const token =
      obj.continuationEndpoint?.continuationCommand?.token ||
      obj.continuationCommand?.token;
    if (typeof token === 'string' && token) {
      continuation = token;
    }
  });

  return { shorts, continuation };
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
      youtube: { minSpacingMs: 650, jitterMs: 250, maxPer10Min: 60, maxPerHour: 240 },
    },
  });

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

  /** One page of Shorts (newest first). Pass `continuation` to load older Shorts. */
  public async fetchShortsPage(channelId: string, continuation = ''): Promise<ShortsPage> {
    if (this.isLiveDisabled() || !channelId) {
      return { shorts: [], continuation: '' };
    }

    const body = continuation
      ? { context: INNERTUBE_CONTEXT, continuation }
      : { context: INNERTUBE_CONTEXT, browseId: channelId, params: SHORTS_TAB_PARAMS };

    const res = await this.request(
      `shorts_${channelId}_${continuation.slice(-12) || 'tab'}`,
      (signal) =>
        fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
          method: 'POST',
          signal,
          headers: {
            'User-Agent': UA,
            'Content-Type': 'application/json',
            'Accept-Language': 'en-US,en;q=0.9',
            Origin: 'https://www.youtube.com',
            Cookie: 'CONSENT=YES+1; SOCS=CAI',
          },
          body: JSON.stringify(body),
        }),
    );

    if (!res.ok) {
      this.logger.warn(`Shorts browse failed (${res.status}) for ${channelId}`);
      return { shorts: [], continuation: '' };
    }

    let parsed = parseShortsPage(await res.json());

    // Fallback to UUSH auto-playlist if Shorts tab params returned nothing on initial page
    if (!continuation && parsed.shorts.length === 0) {
      const plRes = await this.request(`shorts_uush_${channelId}`, (signal) =>
        fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
          method: 'POST',
          signal,
          headers: {
            'User-Agent': UA,
            'Content-Type': 'application/json',
            'Accept-Language': 'en-US,en;q=0.9',
            Origin: 'https://www.youtube.com',
            Cookie: 'CONSENT=YES+1; SOCS=CAI',
          },
          body: JSON.stringify({
            context: INNERTUBE_CONTEXT,
            browseId: shortsPlaylistBrowseId(channelId),
          }),
        }),
      );
      if (plRes.ok) {
        parsed = parseShortsPage(await plRes.json());
      }
    }

    return parsed;
  }
}
