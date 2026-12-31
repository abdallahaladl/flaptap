import { Injectable } from '@nestjs/common';
import { decodeXml } from '../content-plus/content-plus.feeds.service';
import { ContentPlusFetchService } from '../content-plus/content-plus.fetch.service';
import { Discovery, DiscoveryKind } from './home.types';

const FEEDS: Array<{ kind: DiscoveryKind; source: string; feed: string }> = [
  { kind: 'word', source: 'Merriam-Webster', feed: 'https://www.merriam-webster.com/wotd/feed/rss2' },
  { kind: 'listen', source: 'NPR Planet Money', feed: 'https://feeds.npr.org/510289/podcast.xml' },
  { kind: 'read', source: 'Language Log', feed: 'https://languagelog.ldc.upenn.edu/nll/?feed=rss2' },
];
const KEEP_MS = 3 * 60 * 60_000;
const RETRY_MS = 15 * 60_000;

/** The newest entry of a feed, or null when it holds none that can be opened. */
export function newestEntry(xml: string): Pick<Discovery, 'title' | 'url' | 'publishedAt'> | null {
  let newest: ReturnType<typeof newestEntry> = null;
  for (const [, block] of String(xml || '').matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const field = (name: string) => decodeXml(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block)?.[1] || '');
    const date = new Date(field('pubDate'));
    const title = field('title');
    // A podcast episode may have no page of its own, only its recording.
    const url = field('link') || /<enclosure[^>]+url=["']([^"']+)["']/i.exec(block)?.[1] || '';
    if (!title || !/^https?:\/\//i.test(url) || Number.isNaN(date.getTime())) continue;
    const entry = { title, url: url.replace(/&amp;/g, '&'), publishedAt: date.toISOString() };
    if (!newest || entry.publishedAt > newest.publishedAt) newest = entry;
  }
  return newest;
}

/**
 * "English today" on Home: one word, one episode and one article, straight from their
 * publishers. A feed that does not answer is left out; nothing is ever made up for it.
 */
@Injectable()
export class HomeDiscoveriesService {
  private readonly known = new Map<string, Discovery>();
  private readonly checkAfter = new Map<string, number>();
  private refreshing: Promise<unknown> | null = null;

  constructor(private readonly fetcher: ContentPlusFetchService) {}

  /** Answers from memory at once and refreshes behind it; only the very first call waits. */
  async list(now = Date.now()): Promise<Discovery[]> {
    const isStale = FEEDS.some(({ feed }) => (this.checkAfter.get(feed) || 0) <= now);
    if (isStale && !this.fetcher.isLiveDisabled()) {
      this.refreshing ||= this.refresh(now).finally(() => (this.refreshing = null));
      if (!this.known.size) await this.refreshing;
    }
    return FEEDS.flatMap(({ feed }) => this.known.get(feed) ?? []);
  }

  private refresh(now: number) {
    const stale = FEEDS.filter(({ feed }) => (this.checkAfter.get(feed) || 0) <= now);
    return Promise.all(
      stale.map(async ({ kind, source, feed }) => {
        this.checkAfter.set(feed, now + RETRY_MS);
        try {
          const entry = newestEntry(await this.fetcher.getFeed(feed));
          if (!entry) return;
          this.known.set(feed, { kind, source, ...entry });
          this.checkAfter.set(feed, now + KEEP_MS);
        } catch {
          // Kept as it was; the next visit after the pause tries again.
        }
      }),
    );
  }
}
