import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ContentPlusEvents } from './content-plus.events';
import { ContentPlusFetchService } from './content-plus.fetch.service';
import { ContentPlusRepository } from './content-plus.repository';
import { ContentPlusSyncService, describeFailure } from './content-plus.sync.service';
import { SourceRecord } from './content-plus.types';

const TICK_MS = 30_000;
const MINUTE_MS = 60_000;
const OPEN_MS = MINUTE_MS;
const CONNECTED_MS = 10 * MINUTE_MS;
const AWAY_MS = 60 * MINUTE_MS;
const LONGEST_BACKOFF_MS = 6 * 60 * MINUTE_MS;
/** Spreads background checks out instead of sending them all in the same second. */
const BACKGROUND_CHECKS_PER_TICK = 3;

/** Keeps followed sources up to date while spending as few requests as possible. */
@Injectable()
export class ContentPlusFreshnessService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private pausedUntil = 0;
  private readonly busy = new Set<string>();
  private readonly failures = new Map<string, { count: number; at: number }>();

  constructor(
    private readonly repo: ContentPlusRepository,
    private readonly sync: ContentPlusSyncService,
    private readonly events: ContentPlusEvents,
    private readonly fetcher: ContentPlusFetchService,
    @Optional() private readonly now: () => number = Date.now,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Starts every check that is due. The returned promise ends with the last of them. */
  public async tick(): Promise<void> {
    if (this.fetcher.isLiveDisabled() || this.now() < this.pausedUntil) return;
    const due = this.repo
      .listAllSources()
      .map((source) => ({ source, open: this.events.isOpen(source.id), overdue: this.now() - this.dueAt(source) }))
      .filter(({ source, overdue }) => overdue >= 0 && this.isWatched(source))
      .sort((a, b) => b.overdue - a.overdue);
    const background = due.filter(({ open }) => !open).slice(0, BACKGROUND_CHECKS_PER_TICK);
    await Promise.all([...due.filter(({ open }) => open), ...background].map(({ source }) => this.refresh(source)));
  }

  private isWatched(source: SourceRecord): boolean {
    if (!source.canSync || this.busy.has(source.id) || this.sync.job(source.id).running) return false;
    // YouTube makes a new mix on every read, so it only grows when the learner asks for it.
    return source.listType !== 'mix' || !source.fullyRead;
  }

  private dueAt(source: SourceRecord): number {
    const interval =
      this.events.isOpen(source.id) || source.resumeToken ? OPEN_MS : this.events.isConnected(source.userId) ? CONNECTED_MS : AWAY_MS;
    const failed = this.failures.get(source.id);
    const checkedAt = (Date.parse(source.lastCheckedAt) || 0) + interval;
    if (!failed) return checkedAt;
    return Math.max(checkedAt, failed.at + Math.max(interval, Math.min(LONGEST_BACKOFF_MS, 2 ** failed.count * MINUTE_MS)));
  }

  private async refresh(source: SourceRecord): Promise<void> {
    this.busy.add(source.id);
    try {
      let signature = '';
      if (source.fullyRead && source.checkSignature) {
        signature = await this.sync.check(source);
        source.lastCheckedAt = new Date(this.now()).toISOString();
        this.repo.patchSource(source.userId, source.id, { lastCheckedAt: source.lastCheckedAt });
      }
      if (!signature || signature !== source.checkSignature) {
        const outcome = await this.sync.start(source, signature);
        if (!outcome.ok) return this.backOff(source, outcome.retryAfterSec);
      } else {
        this.sync.announce(source, 0);
      }
      this.failures.delete(source.id);
    } catch (err) {
      this.backOff(source, describeFailure(err).retryAfterSec);
    } finally {
      this.busy.delete(source.id);
    }
  }

  private backOff(source: SourceRecord, retryAfterSec: number): void {
    if (retryAfterSec > 0) {
      this.pausedUntil = this.now() + retryAfterSec * 1000;
      return;
    }
    this.failures.set(source.id, { count: (this.failures.get(source.id)?.count || 0) + 1, at: this.now() });
  }
}
