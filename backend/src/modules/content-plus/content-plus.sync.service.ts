import { HttpException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'crypto';
import { ContentPlusChannelService } from './content-plus.channel.service';
import { ContentPlusEvents } from './content-plus.events';
import { ContentPlusFeedsService, FeedSnapshot } from './content-plus.feeds.service';
import { ContentPlusFetchService } from './content-plus.fetch.service';
import { describeLink, toVideoEntries, youtubeEntries } from './content-plus.links';
import { YoutubeListRef, channelListRef, parseYoutubeListRef } from './content-plus.lists';
import { ContentPlusPlaylistService, PlaylistSnapshot, YoutubeVideoRef } from './content-plus.playlist.service';
import { ContentPlusRepository } from './content-plus.repository';
import { ChannelScope, SourceRecord, SyncState } from './content-plus.types';

export interface SyncOutcome {
  ok: boolean;
  /** Set when the whole provider asked for a pause, not just this source. */
  retryAfterSec: number;
}

interface Job {
  state: SyncState['state'];
  error: string;
  addedCount: number;
  running: Promise<SyncOutcome> | null;
}

const IDLE: Job = { state: 'idle', error: '', addedCount: 0, running: null };

function signatureOf(ids: string[], totalCount = 0): string {
  return createHash('sha1').update(`${totalCount}|${ids.join(',')}`).digest('hex');
}

const idsOf = (videos: YoutubeVideoRef[]) => videos.map((video) => video.videoId);

export function describeFailure(err: any): { code: string; message: string; retryAfterSec: number } {
  const body = err instanceof HttpException ? (err.getResponse() as any) : null;
  return {
    code: String(body?.code || ''),
    message: String(body?.message || err?.message || 'Reading this source failed.'),
    retryAfterSec: body?.code === 'rate_limited' ? Number(body.retryAfterSec) || 60 : 0,
  };
}

/** Reads sources and stores what they hold. Each source has its own job; the shared guard takes turns between them. */
@Injectable()
export class ContentPlusSyncService {
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly repo: ContentPlusRepository,
    private readonly fetcher: ContentPlusFetchService,
    private readonly channels: ContentPlusChannelService,
    private readonly playlists: ContentPlusPlaylistService,
    private readonly feeds: ContentPlusFeedsService,
    private readonly events: ContentPlusEvents,
  ) {}

  public job(sourceId: string): Readonly<Job> {
    return this.jobs.get(sourceId) || IDLE;
  }

  public stateOf(sourceId: string, totalVideos: number): SyncState {
    const { state, error, addedCount } = this.job(sourceId);
    return { state, error, addedCount, totalVideos };
  }

  public forget(sourceId: string): void {
    this.jobs.delete(sourceId);
  }

  /** Starts a read, or joins the one that is already running. */
  public start(source: SourceRecord, signature = ''): Promise<SyncOutcome> {
    const current = this.jobs.get(source.id);
    if (current?.running) return current.running;
    const job: Job = { ...IDLE, state: 'running' };
    this.jobs.set(source.id, job);
    job.running = this.run(source, job, signature);
    this.announce(source);
    return job.running;
  }

  /** One small request that tells whether anything changed since the last read. */
  public async check(source: SourceRecord): Promise<string> {
    if (source.kind === 'feed') return signatureOf((await this.readFeed(source)).entries.map((entry) => entry.url));
    if (source.contentScope === 'all' && source.youtubeChannelId) {
      return signatureOf(await this.channels.readLatestIds(source.youtubeChannelId));
    }
    const { items, meta } = await this.playlists.read(await this.listOf(source), { maxPages: 1 });
    return signatureOf(idsOf(items), meta.totalCount);
  }

  public announce(source: SourceRecord, added = this.job(source.id).addedCount): void {
    if (!this.events.isConnected(source.userId)) return;
    const totals = this.repo.totalsOf(source.userId, source.id);
    this.events.emit(source.userId, {
      type: 'source',
      sourceId: source.id,
      totals,
      added,
      sync: this.stateOf(source.id, totals.videos),
      lastCheckedAt: source.lastCheckedAt,
    });
  }

  private async run(source: SourceRecord, job: Job, signature: string): Promise<SyncOutcome> {
    let outcome: SyncOutcome = { ok: true, retryAfterSec: 0 };
    try {
      const finished = source.kind === 'feed' ? await this.syncFeed(source, job) : await this.syncYoutube(source, job, signature);
      job.state = finished ? 'idle' : 'paused';
      if (!finished) job.error = 'This is a long list. Reading goes on by itself in a few minutes.';
    } catch (err) {
      const { code, message, retryAfterSec } = describeFailure(err);
      job.state = err instanceof UnprocessableEntityException ? 'error' : 'paused';
      job.error =
        source.kind === 'channel' && code === 'playlist_unavailable' ? 'This channel has nothing in this section.' : message;
      // A saved place in a list expires after a while, so the next try starts at the top.
      if (source.resumeToken && job.state === 'error') this.repo.patchSource(source.userId, source.id, { resumeToken: '' });
      outcome = { ok: false, retryAfterSec };
    }
    job.running = null;
    const latest = this.repo.findSource(source.userId, source.id);
    if (latest) this.announce(latest);
    return outcome;
  }

  private finish(source: SourceRecord, patch: { checkSignature: string; avatarUrl?: string }): void {
    const now = new Date().toISOString();
    this.repo.patchSource(source.userId, source.id, {
      ...patch,
      fullyRead: true,
      resumeToken: '',
      lastSyncedAt: now,
      lastCheckedAt: now,
    });
  }

  private readFeed(source: SourceRecord): Promise<FeedSnapshot> {
    const target = describeLink(source.sourceUrl);
    return target.type === 'creator'
      ? this.feeds.readCreator(source.sourceUrl, source.platform)
      : this.feeds.readFeed(source.sourceUrl);
  }

  private async syncFeed(source: SourceRecord, job: Job): Promise<boolean> {
    const feed = await this.readFeed(source);
    job.addedCount = this.repo.addVideos(source, toVideoEntries(feed.entries, source.platform), 'newer', { fresh: source.fullyRead });
    this.finish(source, {
      checkSignature: signatureOf(feed.entries.map((entry) => entry.url)),
      avatarUrl: source.avatarUrl || feed.avatarUrl,
    });
    return true;
  }

  /** The YouTube list behind a source. Channels are looked up once to learn their ID. */
  private async listOf(source: SourceRecord): Promise<YoutubeListRef> {
    if (source.kind !== 'channel') {
      const ref = parseYoutubeListRef(source.sourceUrl);
      if (ref) return ref;
      throw new UnprocessableEntityException('This playlist has no valid YouTube link. Remove it and add it again.');
    }
    if (!source.youtubeChannelId) {
      const target = describeLink(source.sourceUrl);
      const page = await this.channels.readPage(target.type === 'channel' ? target.path : `/${source.handle}`);
      source.youtubeChannelId = page.channelId;
      this.repo.patchSource(source.userId, source.id, {
        youtubeChannelId: page.channelId,
        handle: page.handle || undefined,
        avatarUrl: page.avatarUrl || undefined,
      });
    }
    return channelListRef(source.youtubeChannelId, source.contentScope as ChannelScope);
  }

  /** Returns false when the read stopped early to leave room for other sources. */
  private async syncYoutube(source: SourceRecord, job: Job, checkedSignature: string): Promise<boolean> {
    const ref = await this.listOf(source);
    const isChannel = source.kind === 'channel';
    // Without a signature this source was last read by Study Radar, which mixed up the parts of a channel.
    const readsNewestOnly = isChannel && source.fullyRead && Boolean(source.checkSignature);
    const from = readsNewestOnly ? '' : source.resumeToken;
    const known = this.repo.knownKeys(source.id);
    let firstPage: YoutubeVideoRef[] | null = null;
    // Nothing can be newer than the known videos when there are none, or when this read starts below them.
    let metKnown = !known.size || Boolean(from);
    const add = (items: YoutubeVideoRef[], placement: 'append' | 'newer' | 'older', fresh: boolean) => {
      job.addedCount += this.repo.addVideos(source, this.entriesOf(source, items), placement, { fresh });
    };

    const snapshot = await this.playlists.read(ref, {
      from,
      onPage: (items) => {
        firstPage = firstPage || items;
        const firstKnown = items.findIndex((item) => known.has(item.videoId));
        const newest = metKnown ? 0 : firstKnown < 0 ? items.length : firstKnown;
        metKnown = metKnown || firstKnown >= 0;
        if (readsNewestOnly) return !metKnown;
        if (isChannel) {
          add(items.slice(0, newest), 'newer', source.fullyRead);
          add(items.slice(newest), 'older', false);
        } else {
          add(items, 'append', source.fullyRead);
        }
        this.announce(source);
        return this.fetcher.hasRoomForLongRead();
      },
    });

    if (readsNewestOnly) {
      add(snapshot.items, 'newer', true);
    } else if (!snapshot.complete) {
      this.repo.patchSource(source.userId, source.id, { resumeToken: snapshot.continuation });
      return false;
    } else if (!from && ref.access !== 'mix') {
      this.repo.mirrorOrder(source, this.entriesOf(source, snapshot.items), { prune: !isChannel && this.looksWhole(snapshot) });
    }

    // A read that went on from the middle has not seen the top, so the next check reads it all once more.
    const signature =
      checkedSignature ||
      (from ? '' : source.contentScope === 'all' ? await this.check(source) : signatureOf(idsOf(firstPage || []), snapshot.meta.totalCount));
    this.finish(source, {
      checkSignature: signature,
      avatarUrl: isChannel ? undefined : source.avatarUrl || snapshot.items[0]?.thumbnailUrl,
    });
    return true;
  }

  private entriesOf(source: SourceRecord, items: YoutubeVideoRef[]) {
    // The list of one part of a channel holds only that part, which is surer than what a row says.
    const isShort = { shorts: true, videos: false, live: false }[source.contentScope as string];
    return youtubeEntries(isShort === undefined || source.kind !== 'channel' ? items : items.map((item) => ({ ...item, isShort })));
  }

  /**
   * YouTube's count includes hidden videos, so a small gap is normal. A large one means a cut-off
   * answer, and removing videos on that would drop ones that are still in the playlist.
   */
  private looksWhole({ items, meta }: PlaylistSnapshot): boolean {
    return items.length > 0 && items.length >= meta.totalCount / 2;
  }
}
