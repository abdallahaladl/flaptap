/** Turns whatever the learner pasted into something Content Plus understands (pure, no I/O). */
import { classifyMediaUrl, detectPlatformLabel, extractYoutubeId, isBlockedNetworkHost } from '../../core/media/media-url';
import { channelTabOf, ChannelTab } from './content-plus.channel.service';
import { YoutubeListRef, isSourcelessYoutubeLink, parseYoutubeListRef } from './content-plus.lists';
import { CHANNEL_ID_RE, YoutubeVideoRef } from './content-plus.playlist.service';
import { VideoEntry, VideoInput } from './content-plus.types';

export type LinkTarget =
  | { type: 'list'; ref: YoutubeListRef }
  | { type: 'channel'; path: string; part: ChannelTab | '' }
  | { type: 'video'; url: string; platform: string; isShort: boolean }
  | { type: 'feed'; url: string }
  | { type: 'creator'; url: string; platform: string; handle: string }
  | { type: 'unsupported'; message: string };

const NOT_A_LINK = 'Paste a full link, for example a YouTube channel, playlist, or video, or a podcast feed.';
const NOT_A_SOURCE = 'This YouTube link does not name a channel, playlist, or video. Copy it again and retry.';
/** First path segments youtube.com uses for its own pages, so they are never read as an old channel name. */
const YOUTUBE_PAGES = new Set([
  'about', 'account', 'ads', 'creators', 'embed', 'feed', 'feeds', 'gaming', 'hashtag', 'howyoutubeworks', 'kids',
  'live', 'movies', 'music', 'news', 'playlist', 'post', 'premium', 'redirect', 'results', 'shorts', 'sports', 't',
  'trending', 'watch', 'youtubei',
]);
const FEED_PLATFORMS = new Set(['Podcast', 'Podcast RSS', 'Substack']);
/** How each platform marks a link to one video. Everything else on it is a creator page. */
const SINGLE_VIDEO_PATHS: Record<string, RegExp> = {
  TikTok: /\/video\/|^\/t\//,
  Instagram: /^\/(?:[^/]+\/)?(?:reel|reels|p|tv)\/[^/]+/,
  X: /\/status\//,
  Facebook: /^\/(?:watch|reel|share|video)|\/videos\/\d/,
  Vimeo: /^\/(?:[^/]+\/)*\d+/,
  SoundCloud: /^\/[^/]+\/[^/]+/,
  Twitch: /\/videos?\/\d|\/clip\//,
};
const YOUTUBE_ID_RE = /^[\w-]{11}$/;

function toUrl(raw: string): URL | null {
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url : null;
  } catch {
    return null;
  }
}

function describeYoutubeLink(url: URL): LinkTarget {
  const parts = url.pathname.split('/').filter(Boolean);
  const [first = '', second = '', third = ''] = parts;
  const videoId = extractYoutubeId(url.href);
  if (videoId) {
    return { type: 'video', url: url.href, platform: 'YouTube', isShort: first === 'shorts' };
  }
  if (first === 'channel' && CHANNEL_ID_RE.test(second)) {
    return { type: 'channel', path: `/channel/${second}`, part: channelTabOf(third) };
  }
  if ((first === 'c' || first === 'user') && second) {
    return { type: 'channel', path: `/${first}/${second}`, part: channelTabOf(third) };
  }
  if (first.startsWith('@') || (first && !YOUTUBE_PAGES.has(first.toLowerCase()) && !isSourcelessYoutubeLink(url.href))) {
    return { type: 'channel', path: `/${first}`, part: channelTabOf(second) };
  }
  return { type: 'unsupported', message: NOT_A_SOURCE };
}

export function describeLink(raw: string): LinkTarget {
  const input = String(raw || '').trim();
  const ref = parseYoutubeListRef(input);
  if (ref) return { type: 'list', ref };
  if (/^@[^\s/]+$/.test(input)) return { type: 'channel', path: `/${input}`, part: '' };

  const url = toUrl(input);
  if (!url || isBlockedNetworkHost(url.hostname)) return { type: 'unsupported', message: NOT_A_LINK };
  const path = url.pathname.toLowerCase();
  const platform = detectPlatformLabel(url.hostname, path);
  if (platform === 'YouTube') return describeYoutubeLink(url);
  if (FEED_PLATFORMS.has(platform)) return { type: 'feed', url: url.href };

  const singleVideo = SINGLE_VIDEO_PATHS[platform];
  const name = url.pathname.split('/').filter(Boolean)[0] || '';
  if (singleVideo && name && !singleVideo.test(path)) {
    return { type: 'creator', url: url.href, platform, handle: `@${name.replace(/^@/, '')}` };
  }
  return name || url.search
    ? { type: 'video', url: url.href, platform, isShort: /tiktok|instagram/i.test(platform) }
    : { type: 'unsupported', message: `Paste the link of one video or creator on ${url.hostname}.` };
}

/** Same key for the same video everywhere, so its progress is shared between sources. */
export function videoIdentity(input: { videoId?: string; url?: string }): { videoKey: string; videoId: string } | null {
  const bareId = String(input.videoId || '').trim();
  const url = String(input.url || '').trim();
  const youtubeId = (YOUTUBE_ID_RE.test(bareId) && bareId) || extractYoutubeId(url);
  if (youtubeId) return { videoKey: youtubeId, videoId: youtubeId };
  const media = classifyMediaUrl(url);
  return media ? { videoKey: media.mediaId, videoId: media.mediaId } : null;
}

export function toVideoEntry(input: VideoInput, platform = 'YouTube'): VideoEntry | null {
  const identity = videoIdentity({ url: input.url });
  if (!identity) return null;
  const { videoKey, videoId } = identity;
  const isYoutube = YOUTUBE_ID_RE.test(videoKey);
  const isShort = input.isShort ?? (/\/shorts\//i.test(input.url) || /tiktok|instagram/i.test(input.url));
  return {
    videoKey,
    videoId,
    url: isYoutube ? `https://www.youtube.com/${isShort ? 'shorts/' : 'watch?v='}${videoId}` : input.url.trim(),
    platform: isYoutube ? (isShort ? 'YouTube Shorts' : 'YouTube') : classifyMediaUrl(input.url)?.platform || platform,
    isShort,
    // A title ending in the key marks one that a later read should replace.
    title: String(input.title || '').trim().slice(0, 300) || `${isShort ? 'Short' : 'Video'} · ${videoKey}`,
    description: String(input.description || '').trim(),
    thumbnailUrl:
      String(input.thumbnailUrl || '').trim() ||
      (isYoutube ? `https://i.ytimg.com/vi/${videoId}/${isShort ? 'oar2' : 'hqdefault'}.jpg` : ''),
    durationSeconds: Math.max(0, Math.round(Number(input.durationSeconds) || 0)),
    publishedAt: String(input.publishedAt || ''),
  };
}

export function toVideoEntries(inputs: VideoInput[], platform?: string): VideoEntry[] {
  const entries = new Map<string, VideoEntry>();
  for (const input of inputs) {
    const entry = toVideoEntry(input, platform);
    if (entry && !entries.has(entry.videoKey)) entries.set(entry.videoKey, entry);
  }
  return [...entries.values()];
}

export function youtubeEntries(videos: YoutubeVideoRef[]): VideoEntry[] {
  return toVideoEntries(videos.map(({ videoId, ...rest }) => ({ ...rest, url: `https://www.youtube.com/watch?v=${videoId}` })));
}

/**
 * Reads pasted lines: plain links, `Title https://…`, `https://… | Title`,
 * `[Title](https://…)`, or bare YouTube video IDs.
 */
export function parseVideoLines(text: string): VideoInput[] {
  const videos: VideoInput[] = [];
  for (const line of String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const markdown = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/i.exec(line);
    const links = line.match(/https?:\/\/[^\s,;|]+/gi) || [];
    if (markdown) videos.push({ title: markdown[1].trim(), url: markdown[2] });
    else if (links.length > 1) videos.push(...links.map((url) => ({ url })));
    else if (links.length) {
      const title = line.replace(links[0], '').split('|').map((part) => part.replace(/^[-–—:\s]+|[-–—:\s]+$/g, '')).find(Boolean);
      videos.push({ url: links[0], title });
    } else if (YOUTUBE_ID_RE.test(line)) videos.push({ url: `https://www.youtube.com/watch?v=${line}` });
  }
  return videos;
}
