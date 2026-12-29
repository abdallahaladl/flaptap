import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { ContentPlusFetchService, Json, textOf, walk } from './content-plus.fetch.service';
import { decodeXml, parseRssFeedXml } from './content-plus.feeds.service';
import { CHANNEL_ID_RE, continuationToken, lastUrl, parseCount } from './content-plus.playlist.service';
import { ChannelScope, CollectionKind, CollectionRef } from './content-plus.types';

export type ChannelTab = ChannelScope | 'playlists' | 'courses' | 'podcasts';

export interface ChannelPage {
  channelId: string;
  title: string;
  handle: string;
  avatarUrl: string;
  /** Each part the channel shows, with the parameter YouTube wants for opening it. */
  tabs: Partial<Record<ChannelTab, string>>;
}

export interface CollectionsPage {
  items: CollectionRef[];
  continuation: string;
}

const TAB_BY_PATH: Record<string, ChannelTab> = {
  videos: 'videos',
  shorts: 'shorts',
  streams: 'live',
  playlists: 'playlists',
  courses: 'courses',
  podcasts: 'podcasts',
};
const TAB_KIND: Partial<Record<ChannelTab, CollectionKind>> = {
  courses: 'course',
  podcasts: 'podcast',
  playlists: 'playlist',
};
const LOCKUP_KIND: Record<string, CollectionKind> = {
  LOCKUP_CONTENT_TYPE_PLAYLIST: 'playlist',
  LOCKUP_CONTENT_TYPE_ALBUM: 'playlist',
  LOCKUP_CONTENT_TYPE_COURSE: 'course',
  LOCKUP_CONTENT_TYPE_PODCAST: 'podcast',
};
const PLAYLIST_ID_RE = /^(?:PL|OLAK5uy_|FL|UU)[A-Za-z0-9_-]{8,}$/;

export function channelTabOf(pathSegment: string): ChannelTab | '' {
  return TAB_BY_PATH[pathSegment.toLowerCase()] || '';
}

function channelNotFound(): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: 'channel_not_found',
    message: 'YouTube has no channel at this address. Open the channel on YouTube, copy its link, and try again.',
  });
}

function initialData(html: string): Json {
  const marker = 'var ytInitialData = ';
  const start = html.indexOf(marker);
  const end = html.indexOf(';</script>', start);
  if (start < 0 || end < 0) return {};
  try {
    return JSON.parse(html.slice(start + marker.length, end));
  } catch {
    return {};
  }
}

/** Reads a channel page: who it is and which parts it has. */
export function parseChannelPage(html: string): ChannelPage | null {
  const first = (...patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const hit = pattern.exec(html)?.[1];
      if (hit) return decodeXml(hit);
    }
    return '';
  };
  const channelId = first(
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/,
    /"externalId":"(UC[A-Za-z0-9_-]{22})"/,
    /"browseId":"(UC[A-Za-z0-9_-]{22})"/,
  );
  if (!channelId) return null;

  const tabs: ChannelPage['tabs'] = {};
  walk(initialData(html).contents, (obj) => {
    const tab = obj.tabRenderer;
    if (!tab) return;
    const url = String(tab.endpoint?.commandMetadata?.webCommandMetadata?.url || '');
    const key = channelTabOf(url.split('/').pop() || '');
    if (key) tabs[key] = String(tab.endpoint?.browseEndpoint?.params || '');
  });

  return {
    channelId,
    title: first(/<meta property="og:title" content="([^"]*)"/),
    handle: decodeURIComponent(first(/"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"]+)"/)),
    avatarUrl: first(/<meta property="og:image" content="([^"]*)"/),
    tabs,
  };
}

function collectionFrom(node: Json, fallback: CollectionKind): CollectionRef | null {
  const lockup = node.lockupViewModel;
  const legacy = node.gridPlaylistRenderer || node.playlistRenderer;
  const listId = String(lockup?.contentId || legacy?.playlistId || '');
  if (!PLAYLIST_ID_RE.test(listId)) return null;
  const lockupKind = lockup && LOCKUP_KIND[String(lockup.contentType || '')];
  if (lockup && !lockupKind) return null;

  let thumbnailUrl = lastUrl(legacy?.thumbnail?.thumbnails);
  let count = legacy ? Number(legacy.videoCount) || parseCount(textOf(legacy.videoCountText)) : 0;
  walk(lockup?.contentImage, (obj) => {
    if (!thumbnailUrl && obj.image?.sources) thumbnailUrl = lastUrl(obj.image.sources);
    if (!count && obj.thumbnailBadgeViewModel) count = parseCount(textOf(obj.thumbnailBadgeViewModel.text));
  });

  return {
    listId,
    // The Courses and Podcasts tabs know more than a plain playlist card inside them does.
    kind: fallback === 'playlist' ? lockupKind || fallback : fallback,
    title: (textOf(lockup?.metadata?.lockupMetadataViewModel?.title) || textOf(legacy?.title)).trim() || 'Playlist',
    count: count || null,
    thumbnailUrl,
    url: `https://www.youtube.com/playlist?list=${listId}`,
  };
}

/** Parses one page of a channel's Playlists, Courses, or Podcasts tab. */
export function parseCollectionsPage(json: unknown, tabKind: CollectionKind): CollectionsPage {
  const items = new Map<string, CollectionRef>();
  let continuation = '';
  walk(json, (obj) => {
    const item = collectionFrom(obj, tabKind);
    if (item && !items.has(item.listId)) items.set(item.listId, item);
    continuation = continuation || continuationToken(obj);
  });
  return { items: [...items.values()], continuation };
}

@Injectable()
export class ContentPlusChannelService {
  constructor(private readonly fetcher: ContentPlusFetchService) {}

  /** `path` is what follows youtube.com: `/@handle`, `/channel/UC…`, `/c/name`, or an old plain `/name`. */
  public async readPage(path: string): Promise<ChannelPage> {
    const html = await this.fetcher.getYoutube(`https://www.youtube.com${path}`, `channel_${path}`, channelNotFound);
    const page = parseChannelPage(html);
    if (!page || !CHANNEL_ID_RE.test(page.channelId)) throw channelNotFound();
    return page;
  }

  public async readCollections(
    channel: ChannelPage,
    tab: 'playlists' | 'courses' | 'podcasts',
    continuation = '',
  ): Promise<CollectionsPage> {
    const json = await this.fetcher.postInnertube(
      'browse',
      continuation ? { continuation } : { browseId: channel.channelId, params: channel.tabs[tab] },
      `${tab}_${channel.channelId}${continuation ? `_${continuation.slice(-16)}` : ''}`,
      channelNotFound,
    );
    return parseCollectionsPage(json, TAB_KIND[tab]!);
  }

  /** The newest 15 uploads of every type, in one small request. */
  public async readLatestIds(channelId: string): Promise<string[]> {
    const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    const xml = await this.fetcher.getYoutube(url, `atom_${channelId}`, channelNotFound);
    return parseRssFeedXml(xml, url).entries.map((entry) => entry.url);
  }
}
