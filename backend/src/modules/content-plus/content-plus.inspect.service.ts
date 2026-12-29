import { Injectable } from '@nestjs/common';
import { ChannelPage, ChannelTab, CollectionsPage, ContentPlusChannelService } from './content-plus.channel.service';
import { ContentPlusFeedsService, FeedSnapshot } from './content-plus.feeds.service';
import { LinkTarget } from './content-plus.links';
import { YoutubeListRef, listTypeLabel, parseYoutubeListRef } from './content-plus.lists';
import { ContentPlusPlaylistService, PlaylistMeta } from './content-plus.playlist.service';
import { ChannelScope, CollectionKind, CollectionRef } from './content-plus.types';

type CollectionTab = 'courses' | 'podcasts' | 'playlists';

const CACHE_MS = 10 * 60 * 1000;
const MAX_CACHED = 300;
/** Courses and podcasts come first: the same list also shows up as a plain playlist. */
const COLLECTION_TABS: CollectionTab[] = ['courses', 'podcasts', 'playlists'];

export const CHANNEL_SCOPES: Array<{ key: ChannelScope; label: string }> = [
  { key: 'videos', label: 'Videos' },
  { key: 'shorts', label: 'Shorts' },
  { key: 'live', label: 'Live' },
  { key: 'all', label: 'Everything' },
];

export interface ListFacts {
  title: string;
  creator: string;
  handle: string;
  channelId: string;
  thumbnailUrl: string;
  count: number | null;
  kind: CollectionKind;
}

interface ChannelCollections {
  items: Map<string, CollectionRef>;
  /** Tabs that still have a page to read, with the token of that page. */
  open: Map<CollectionTab, string>;
  loading: Promise<void> | null;
}

/** Looks at a link without following it. Answers are remembered for ten minutes. */
@Injectable()
export class ContentPlusInspectService {
  private readonly cache = new Map<string, { expiresAt: number; value: unknown }>();

  constructor(
    private readonly channels: ContentPlusChannelService,
    private readonly playlists: ContentPlusPlaylistService,
    private readonly feeds: ContentPlusFeedsService,
  ) {}

  private async remember<T>(key: string, read: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.value as Promise<T>;
    const value = read();
    this.put(key, value);
    try {
      return await value;
    } catch (err) {
      this.cache.delete(key);
      throw err;
    }
  }

  private put(key: string, value: unknown): void {
    this.cache.delete(key);
    this.cache.set(key, { expiresAt: Date.now() + CACHE_MS, value });
    if (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value!);
  }

  public channel(path: string): Promise<ChannelPage> {
    return this.remember(`channel:${path.toLowerCase()}`, async () => {
      const page = await this.channels.readPage(path);
      this.put(`channel:/channel/${page.channelId.toLowerCase()}`, page);
      return page;
    });
  }

  public scopesOf(channel: ChannelPage): Array<{ key: ChannelScope; label: string }> {
    const shown = CHANNEL_SCOPES.filter(({ key }) => key === 'all' || channel.tabs[key] !== undefined);
    return shown.length > 1 ? shown : CHANNEL_SCOPES;
  }

  public feed(target: Extract<LinkTarget, { type: 'feed' | 'creator' }>): Promise<FeedSnapshot> {
    return this.remember(`feed:${target.url}`, () =>
      target.type === 'feed' ? this.feeds.readFeed(target.url) : this.feeds.readCreator(target.url, target.platform),
    );
  }

  /** Facts about a list. One already seen on a channel page costs no request. */
  public list(ref: YoutubeListRef): Promise<ListFacts> {
    return this.remember(`list:${ref.listId}`, async () => {
      const { meta, items } = await this.playlists.read(ref, { maxPages: 1 });
      return this.factsOf(ref, meta, items[0]?.thumbnailUrl || '');
    });
  }

  private factsOf(ref: YoutubeListRef, meta: PlaylistMeta, thumbnailUrl: string): ListFacts {
    return {
      title: meta.title || `YouTube ${listTypeLabel(ref.listType)}`,
      creator: meta.ownerName,
      handle: meta.ownerHandle,
      channelId: meta.ownerChannelId,
      thumbnailUrl,
      count: meta.totalCount || null,
      kind: 'playlist',
    };
  }

  /** The playlists, courses, and podcasts of a channel read so far; `more` reads the next pages. */
  public async collections(channel: ChannelPage, opts: { more?: boolean; first?: ChannelTab | '' } = {}) {
    const state = await this.remember<ChannelCollections>(`collections:${channel.channelId}`, async () => {
      const fresh: ChannelCollections = {
        items: new Map(),
        open: new Map(COLLECTION_TABS.filter((tab) => channel.tabs[tab] !== undefined).map((tab) => [tab, ''])),
        loading: null,
      };
      await this.readOpenTabs(channel, fresh);
      return fresh;
    });
    if (opts.more && state.open.size) {
      state.loading = state.loading || this.readOpenTabs(channel, state).finally(() => (state.loading = null));
      await state.loading;
    }
    const firstKind = { courses: 'course', podcasts: 'podcast', playlists: 'playlist' }[opts.first as string];
    const items = [...state.items.values()].sort((a, b) => Number(b.kind === firstKind) - Number(a.kind === firstKind));
    return { items, hasMore: state.open.size > 0 };
  }

  private async readOpenTabs(channel: ChannelPage, state: ChannelCollections): Promise<void> {
    for (const [tab, token] of [...state.open]) {
      const page: CollectionsPage = await this.channels.readCollections(channel, tab, token);
      for (const item of page.items) {
        if (state.items.has(item.listId)) continue;
        state.items.set(item.listId, item);
        const ref = parseYoutubeListRef(item.url)!;
        const facts: ListFacts = {
          title: item.title,
          creator: channel.title,
          handle: channel.handle,
          channelId: channel.channelId,
          thumbnailUrl: item.thumbnailUrl,
          count: item.count,
          kind: item.kind,
        };
        this.put(`list:${ref.listId}`, Promise.resolve(facts));
      }
      if (page.continuation && page.continuation !== token) state.open.set(tab, page.continuation);
      else state.open.delete(tab);
    }
  }
}
