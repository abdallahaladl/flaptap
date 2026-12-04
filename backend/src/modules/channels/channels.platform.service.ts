import { Injectable, Logger } from '@nestjs/common';
import { execFile } from 'child_process';
import * as path from 'path';
import { promisify } from 'util';
import { isBlockedNetworkHost } from '../../core/media/media-url';
import { TranscriptProviderGuard } from '../../core/media/transcript-provider-guard.service';

const execFileAsync = promisify(execFile);

export interface PlatformDiscoveredEntry {
  sourceUrl: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  durationSeconds: number;
  publishedAt: string;
  isShort: boolean;
}

export interface PlatformDiscoveryResult {
  title: string;
  handle: string;
  description: string;
  avatarUrl: string;
  entries: PlatformDiscoveredEntry[];
  blockedReason?: string;
}

function decodeXml(value: string): string {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseItunesDuration(raw: string): number {
  const clean = String(raw || '').trim();
  if (!clean) return 0;
  if (/^\d+$/.test(clean)) return Number(clean);
  const parts = clean.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

/**
 * Pure offline parser for RSS 2.0 and Atom feeds (Podcasts, YouTube Atom, Substack, etc.).
 */
export function parseRssFeedXml(xml: string, feedUrl: string): PlatformDiscoveryResult {
  const source = String(xml || '');
  const isAtom = /<feed[\s>]/i.test(source) && /<entry[\s>]/i.test(source);
  const headerSlice = source.split(/<(?:item|entry)[\s>]/i)[0] || source;

  const feedTitle = decodeXml(
    (/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i.exec(headerSlice)?.[1] || ''),
  );
  const feedDesc = decodeXml(
    (/<(?:description|subtitle)(?:\s[^>]*)?>([\s\S]*?)<\/(?:description|subtitle)>/i.exec(headerSlice)?.[1] || ''),
  );
  const avatarUrl =
    /<itunes:image[^>]+href=["']([^"']+)["']/i.exec(headerSlice)?.[1] ||
    /<image>[\s\S]*?<url>([\s\S]*?)<\/url>/i.exec(headerSlice)?.[1] ||
    '';

  const entries: PlatformDiscoveredEntry[] = [];
  const blockRx = isAtom ? /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi : /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;

  let match: RegExpExecArray | null;
  while ((match = blockRx.exec(source)) !== null) {
    const block = match[1];
    const title = decodeXml(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i.exec(block)?.[1] || '');
    const description = decodeXml(
      /<(?:description|summary|content:encoded|itunes:summary)(?:\s[^>]*)?>([\s\S]*?)<\/(?:description|summary|content:encoded|itunes:summary)>/i.exec(
        block,
      )?.[1] || '',
    );
    const enclosureUrl =
      /<enclosure[^>]+url=["']([^"']+)["']/i.exec(block)?.[1] ||
      /<media:content[^>]+url=["']([^"']+)["']/i.exec(block)?.[1] ||
      '';
    const linkHref =
      /<link[^>]+href=["']([^"']+)["'][^>]*>/i.exec(block)?.[1] ||
      decodeXml(/<link>([\s\S]*?)<\/link>/i.exec(block)?.[1] || '');
    const ytId = /<yt:videoId>([^<]+)<\/yt:videoId>/i.exec(block)?.[1]?.trim();

    const itemUrl =
      enclosureUrl ||
      (ytId ? `https://www.youtube.com/watch?v=${ytId}` : '') ||
      linkHref ||
      feedUrl;

    if (!itemUrl || !/^https?:\/\//i.test(itemUrl)) continue;

    const thumb =
      /<itunes:image[^>]+href=["']([^"']+)["']/i.exec(block)?.[1] ||
      /<media:thumbnail[^>]+url=["']([^"']+)["']/i.exec(block)?.[1] ||
      decodeXml(avatarUrl);
    const pubRaw =
      /<(?:pubDate|published|updated)>([\s\S]*?)<\/(?:pubDate|published|updated)>/i.exec(block)?.[1] || '';
    const durRaw = /<itunes:duration>([\s\S]*?)<\/itunes:duration>/i.exec(block)?.[1] || '';
    const durationSeconds = parseItunesDuration(decodeXml(durRaw)) || 360;

    let publishedAt = new Date().toISOString();
    if (pubRaw.trim()) {
      const parsedDate = new Date(pubRaw.trim());
      if (!Number.isNaN(parsedDate.getTime())) publishedAt = parsedDate.toISOString();
    }

    entries.push({
      sourceUrl: itemUrl.trim(),
      title: title || 'Episode',
      description: description.slice(0, 260),
      thumbnailUrl: thumb || '',
      durationSeconds,
      publishedAt,
      isShort: /\/shorts\//i.test(itemUrl),
    });
  }

  return {
    title: feedTitle || 'Podcast Feed',
    handle: '',
    description: feedDesc.slice(0, 240),
    avatarUrl: decodeXml(avatarUrl),
    entries: entries.slice(0, 80),
  };
}

/**
 * Pure offline parser for `yt-dlp --flat-playlist --dump-single-json` output
 * across TikTok, Instagram, Vimeo, Twitch, X, and YouTube.
 */
export function parseYtDlpFlatPlaylistJson(
  rawJson: string,
  fallbackPlatform: string,
): PlatformDiscoveryResult {
  let data: any = null;
  try {
    data = JSON.parse(String(rawJson || '{}'));
  } catch {
    return { title: '', handle: '', description: '', avatarUrl: '', entries: [] };
  }
  if (!data || typeof data !== 'object') {
    return { title: '', handle: '', description: '', avatarUrl: '', entries: [] };
  }

  const rawEntries = Array.isArray(data.entries)
    ? data.entries
    : data.webpage_url || data.url
      ? [data]
      : [];

  const isShortPlatform = /shorts|tiktok|instagram|reels/i.test(fallbackPlatform);
  const entries: PlatformDiscoveredEntry[] = [];

  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const rawUrl = String(item.webpage_url || item.url || item.original_url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;

    const thumb =
      String(item.thumbnail || '').trim() ||
      (Array.isArray(item.thumbnails) && item.thumbnails.length
        ? String(item.thumbnails[item.thumbnails.length - 1]?.url || '')
        : '');
    const dur = Number(item.duration) || (isShortPlatform ? 45 : 240);
    let publishedAt = new Date().toISOString();
    if (typeof item.upload_date === 'string' && /^\d{8}$/.test(item.upload_date)) {
      const y = item.upload_date.slice(0, 4);
      const m = item.upload_date.slice(4, 6);
      const d = item.upload_date.slice(6, 8);
      publishedAt = `${y}-${m}-${d}T12:00:00.000Z`;
    } else if (Number.isFinite(Number(item.timestamp)) && Number(item.timestamp) > 0) {
      publishedAt = new Date(Number(item.timestamp) * 1000).toISOString();
    }

    entries.push({
      sourceUrl: rawUrl,
      title: String(item.title || item.fulltitle || item.description || 'Video').trim().slice(0, 140),
      description: String(item.description || '').trim().slice(0, 240),
      thumbnailUrl: thumb,
      durationSeconds: Math.max(10, Math.round(dur)),
      publishedAt,
      isShort: isShortPlatform || /\/(shorts|reel|reels)\//i.test(rawUrl) || dur <= 95,
    });
  }

  const rawTitle = String(data.channel || data.uploader || data.title || '').trim();
  const rawUploaderId = String(data.uploader_id || data.channel_id || '').trim();
  const handle = rawUploaderId
    ? rawUploaderId.startsWith('@')
      ? rawUploaderId
      : `@${rawUploaderId}`
    : '';
  const avatarUrl =
    Array.isArray(data.thumbnails) && data.thumbnails.length
      ? String(data.thumbnails[data.thumbnails.length - 1]?.url || '')
      : '';

  return {
    title: rawTitle,
    handle,
    description: String(data.description || '').trim().slice(0, 240),
    avatarUrl,
    entries,
  };
}

@Injectable()
export class ChannelsPlatformService {
  private readonly logger = new Logger(ChannelsPlatformService.name);
  private readonly guard = new TranscriptProviderGuard({
    stateFilePath: path.resolve(__dirname, '../../../../data/channels-guard-state.json'),
    policies: {
      external: { minSpacingMs: 500, jitterMs: 180, maxPer10Min: 40, maxPerHour: 160 },
    },
  });

  public isLiveDisabled(): boolean {
    return this.guard.isLiveFetchDisabled();
  }

  public async fetchRssFeed(feedUrl: string): Promise<PlatformDiscoveryResult> {
    if (this.isLiveDisabled() || !feedUrl) {
      return { title: '', handle: '', description: '', avatarUrl: '', entries: [] };
    }
    try {
      const parsed = new URL(feedUrl);
      if (isBlockedNetworkHost(parsed.hostname)) {
        return { title: '', handle: '', description: '', avatarUrl: '', entries: [], blockedReason: 'Host blocked' };
      }
      const xml = await this.guard.execute({
        provider: 'external',
        targetKey: `rss_${parsed.hostname}`,
        isRateLimitError: (err: any) => /429/.test(String(err?.message || '')),
        run: async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 9000);
          try {
            const res = await fetch(feedUrl, {
              signal: controller.signal,
              headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
            });
            if (res.status === 429) throw new Error('HTTP 429 rate_limited');
            if (!res.ok) return '';
            return await res.text();
          } finally {
            clearTimeout(timer);
          }
        },
      });
      return parseRssFeedXml(xml, feedUrl);
    } catch (err: any) {
      this.logger.warn(`RSS discovery failed for ${feedUrl}: ${err?.message || err}`);
      return { title: '', handle: '', description: '', avatarUrl: '', entries: [], blockedReason: String(err?.message || 'RSS fetch failed') };
    }
  }

  public async discoverWithYtDlp(
    sourceUrl: string,
    platform: string,
    maxItems = 40,
  ): Promise<PlatformDiscoveryResult> {
    if (this.isLiveDisabled() || !sourceUrl) {
      return { title: '', handle: '', description: '', avatarUrl: '', entries: [] };
    }
    try {
      const parsed = new URL(sourceUrl);
      if (isBlockedNetworkHost(parsed.hostname)) {
        return { title: '', handle: '', description: '', avatarUrl: '', entries: [], blockedReason: 'Host blocked' };
      }
      const stdout = await this.guard.execute({
        provider: 'external',
        targetKey: `ytdlp_${platform}_${parsed.hostname}`,
        isRateLimitError: (err: any) => /429|rate limit/i.test(String(err?.message || '')),
        run: async () => {
          const { stdout: out } = await execFileAsync(
            'yt-dlp',
            [
              '--flat-playlist',
              '--dump-single-json',
              '--no-warnings',
              '--ignore-errors',
              '--playlist-end',
              String(Math.max(1, Math.min(80, maxItems))),
              sourceUrl,
            ],
            { timeout: 18000, maxBuffer: 8 * 1024 * 1024 },
          );
          return out || '{}';
        },
      });
      return parseYtDlpFlatPlaylistJson(stdout, platform);
    } catch (err: any) {
      const msg = String(err?.message || 'Platform discovery unavailable');
      this.logger.warn(`Platform yt-dlp discovery skipped for ${sourceUrl}: ${msg}`);
      return {
        title: '',
        handle: '',
        description: '',
        avatarUrl: '',
        entries: [],
        blockedReason: msg,
      };
    }
  }
}
