import { Injectable } from '@nestjs/common';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { isBlockedNetworkHost } from '../../core/media/media-url';
import { ContentPlusFetchService, parseDurationText } from './content-plus.fetch.service';
import { VideoInput } from './content-plus.types';

const execFileAsync = promisify(execFile);
const MAX_FEED_ITEMS = 80;
const MAX_CREATOR_ITEMS = 40;

export interface FeedSnapshot {
  title: string;
  handle: string;
  avatarUrl: string;
  /** Newest first, as feeds and creator pages list them. */
  entries: VideoInput[];
}

const EMPTY_FEED: FeedSnapshot = { title: '', handle: '', avatarUrl: '', entries: [] };

export function decodeXml(value: string): string {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (entity, hex, decimal) => {
      const code = hex ? parseInt(hex, 16) : Number(decimal);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isoDate(raw: string): string {
  const date = new Date(raw.trim());
  return raw.trim() && !Number.isNaN(date.getTime()) ? date.toISOString() : '';
}

/**
 * Pure offline parser for RSS 2.0 and Atom feeds (Podcasts, YouTube Atom, Substack, etc.).
 */
export function parseRssFeedXml(xml: string, feedUrl: string): FeedSnapshot {
  const source = String(xml || '');
  const isAtom = /<feed[\s>]/i.test(source) && /<entry[\s>]/i.test(source);
  const headerSlice = source.split(/<(?:item|entry)[\s>]/i)[0] || source;

  const feedTitle = decodeXml(
    (/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i.exec(headerSlice)?.[1] || ''),
  );
  const avatarUrl =
    /<itunes:image[^>]+href=["']([^"']+)["']/i.exec(headerSlice)?.[1] ||
    /<image>[\s\S]*?<url>([\s\S]*?)<\/url>/i.exec(headerSlice)?.[1] ||
    '';

  const entries: VideoInput[] = [];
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

    entries.push({
      url: itemUrl.trim(),
      title: title || 'Episode',
      description: description.slice(0, 260),
      thumbnailUrl: thumb || '',
      durationSeconds: parseDurationText(decodeXml(durRaw)),
      publishedAt: isoDate(pubRaw),
      isShort: /\/shorts\//i.test(itemUrl),
    });
  }

  return {
    title: feedTitle || 'Podcast Feed',
    handle: '',
    avatarUrl: decodeXml(avatarUrl),
    entries: entries.slice(0, MAX_FEED_ITEMS),
  };
}

/**
 * Pure offline parser for `yt-dlp --flat-playlist --dump-single-json` output
 * across TikTok, Instagram, Vimeo, Twitch, X, and YouTube.
 */
export function parseYtDlpFlatPlaylistJson(
  rawJson: string,
  fallbackPlatform: string,
): FeedSnapshot {
  let data: any = null;
  try {
    data = JSON.parse(String(rawJson || '{}'));
  } catch {
    return EMPTY_FEED;
  }
  if (!data || typeof data !== 'object') {
    return EMPTY_FEED;
  }

  const rawEntries = Array.isArray(data.entries)
    ? data.entries
    : data.webpage_url || data.url
      ? [data]
      : [];

  const isShortPlatform = /shorts|tiktok|instagram|reels/i.test(fallbackPlatform);
  const entries: VideoInput[] = [];

  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const rawUrl = String(item.webpage_url || item.url || item.original_url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;

    const thumb =
      String(item.thumbnail || '').trim() ||
      (Array.isArray(item.thumbnails) && item.thumbnails.length
        ? String(item.thumbnails[item.thumbnails.length - 1]?.url || '')
        : '');
    const dur = Math.round(Number(item.duration)) || 0;
    let publishedAt = '';
    if (typeof item.upload_date === 'string' && /^\d{8}$/.test(item.upload_date)) {
      const y = item.upload_date.slice(0, 4);
      const m = item.upload_date.slice(4, 6);
      const d = item.upload_date.slice(6, 8);
      publishedAt = `${y}-${m}-${d}T12:00:00.000Z`;
    } else if (Number.isFinite(Number(item.timestamp)) && Number(item.timestamp) > 0) {
      publishedAt = new Date(Number(item.timestamp) * 1000).toISOString();
    }

    entries.push({
      url: rawUrl,
      title: String(item.title || item.fulltitle || item.description || 'Video').trim().slice(0, 140),
      description: String(item.description || '').trim().slice(0, 240),
      thumbnailUrl: thumb,
      durationSeconds: dur,
      publishedAt,
      isShort: isShortPlatform || /\/(shorts|reel|reels)\//i.test(rawUrl) || (dur > 0 && dur <= 95),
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
    avatarUrl,
    entries,
  };
}

/** Reads podcast feeds, and the public pages of creators on platforms other than YouTube. */
@Injectable()
export class ContentPlusFeedsService {
  constructor(private readonly fetcher: ContentPlusFetchService) {}

  public async readFeed(url: string): Promise<FeedSnapshot> {
    return parseRssFeedXml(await this.fetcher.getFeed(url), url);
  }

  public async readCreator(url: string, platform: string): Promise<FeedSnapshot> {
    if (isBlockedNetworkHost(new URL(url).hostname)) throw new Error('This address is not public.');
    const args = ['--flat-playlist', '--dump-single-json', '--no-warnings', '--ignore-errors', '--playlist-end', String(MAX_CREATOR_ITEMS), '--', url];
    const json = await this.fetcher.guarded('external', `creator_${url}`, async () => {
      try {
        return (await execFileAsync('yt-dlp', args, { timeout: 18000, maxBuffer: 8 * 1024 * 1024 })).stdout;
      } catch (err: any) {
        throw new Error(/429|rate.?limit/i.test(String(err?.message)) ? 'HTTP 429 rate_limited' : `${platform} did not return its videos.`);
      }
    });
    return parseYtDlpFlatPlaylistJson(json, platform);
  }
}
