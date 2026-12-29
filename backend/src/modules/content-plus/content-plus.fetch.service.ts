import { HttpException, Injectable, Optional } from '@nestjs/common';
import * as path from 'path';
import { isBlockedNetworkHost } from '../../core/media/media-url';
import { TranscriptProviderGuard, TranscriptProviderKey } from '../../core/media/transcript-provider-guard.service';

export type Json = Record<string, any>;

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
const DEFAULT_CLIENT_VERSION = '2.20260401.01.00';
const YOUTUBE_HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+1; SOCS=CAI',
};
const FEED_HEADERS = { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' };
/** A long first read stops at this share of the 10-minute budget, so freshness checks always get through. */
const LONG_READ_SHARE = 0.7;

export function walk(node: unknown, visit: (obj: Json) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (node && typeof node === 'object') {
    visit(node as Json);
    for (const child of Object.values(node)) walk(child, visit);
  }
}

export function textOf(value: any): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value.simpleText === 'string') return value.simpleText;
  if (typeof value.content === 'string') return value.content;
  if (Array.isArray(value.runs)) return value.runs.map((r: any) => String(r?.text || '')).join('');
  return '';
}

/** Reads `90`, `4:05` and `1:02:03` as seconds; anything else is 0. */
export function parseDurationText(raw: string): number {
  const text = String(raw || '').trim();
  if (!/^\d+(?::\d{1,2}){0,2}$/.test(text)) return 0;
  return text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

function unreachable(detail: string): HttpException {
  return new HttpException({ code: 'youtube_unreachable', message: detail }, 503);
}

/**
 * The only door from Content Plus to the network. One guard with its own budget paces every
 * request, so following channels never uses up the budget that lessons need for captions.
 */
@Injectable()
export class ContentPlusFetchService {
  private readonly guard: TranscriptProviderGuard;
  private clientVersion = DEFAULT_CLIENT_VERSION;
  private apiKey = '';

  constructor(@Optional() guard?: TranscriptProviderGuard) {
    this.guard =
      guard ||
      new TranscriptProviderGuard({
        stateFilePath: path.resolve(__dirname, '../../../../data/channels-guard-state.json'),
        policies: {
          youtube: { minSpacingMs: 450, jitterMs: 180, maxPer10Min: 120, maxPerHour: 600 },
          external: { minSpacingMs: 500, jitterMs: 180, maxPer10Min: 40, maxPerHour: 160 },
        },
      });
  }

  public isLiveDisabled(): boolean {
    return this.guard.isLiveFetchDisabled();
  }

  public hasRoomForLongRead(): boolean {
    const youtube = this.guard.getStatusSnapshot().providers.youtube;
    return (
      youtube.state === 'ready' &&
      youtube.callsLast10m < youtube.maxPer10Min * LONG_READ_SHARE &&
      youtube.callsLastHour < youtube.maxPerHour * LONG_READ_SHARE
    );
  }

  /** Runs any outbound work inside the shared budget. */
  public guarded<T>(provider: TranscriptProviderKey, targetKey: string, run: () => Promise<T>): Promise<T> {
    return this.guard.execute<T>({
      provider,
      targetKey,
      isRateLimitError: (err: any) => /\b429\b|rate.?limit/i.test(String(err?.message || '')),
      run,
    });
  }

  public async postInnertube(
    endpoint: 'browse' | 'next',
    payload: Json,
    targetKey: string,
    unavailable: () => HttpException,
  ): Promise<Json> {
    const key = this.apiKey ? `&key=${encodeURIComponent(this.apiKey)}` : '';
    const body = await this.youtube(targetKey, unavailable, `https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false${key}`, {
      method: 'POST',
      headers: {
        ...YOUTUBE_HEADERS,
        'Content-Type': 'application/json',
        'X-YouTube-Client-Name': '1',
        'X-YouTube-Client-Version': this.clientVersion,
        Origin: 'https://www.youtube.com',
      },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: this.clientVersion, hl: 'en', gl: 'US' } },
        ...payload,
      }),
    });
    try {
      return JSON.parse(body);
    } catch {
      throw unreachable('YouTube sent an answer that could not be read. Try again shortly.');
    }
  }

  /** Reads a YouTube page or feed as text. Pages also tell which web client YouTube expects now. */
  public async getYoutube(url: string, targetKey: string, unavailable: () => HttpException): Promise<string> {
    const text = await this.youtube(targetKey, unavailable, url, { headers: YOUTUBE_HEADERS });
    this.clientVersion = /"INNERTUBE_CLIENT_VERSION":"([^"]+)"/.exec(text)?.[1] || this.clientVersion;
    this.apiKey = /"INNERTUBE_API_KEY":"([^"]+)"/.exec(text)?.[1] || this.apiKey;
    return text;
  }

  public async getFeed(url: string): Promise<string> {
    const { hostname } = new URL(url);
    if (isBlockedNetworkHost(hostname)) throw new Error('This address is not public.');
    return this.guarded('external', `feed_${url}`, async () => {
      const res = await this.request(url, { headers: FEED_HEADERS }, 9000);
      if (!res.ok) throw new Error(`The feed answered with an error (${res.status}).`);
      return res.body;
    });
  }

  private async youtube(targetKey: string, unavailable: () => HttpException, url: string, init: RequestInit): Promise<string> {
    let res: { ok: boolean; status: number; body: string };
    try {
      res = await this.guarded('youtube', targetKey, () => this.request(url, init, 14000));
    } catch (err) {
      if (err instanceof HttpException) throw err;
      throw unreachable('YouTube did not respond. Check your connection and try again.');
    }
    if ([400, 403, 404].includes(res.status)) throw unavailable();
    if (!res.ok) throw unreachable(`YouTube returned an error (${res.status}). Try again shortly.`);
    return res.body;
  }

  private async request(url: string, init: RequestInit, timeoutMs: number) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 429) throw new Error('HTTP 429 rate_limited');
    return { ok: res.ok, status: res.status, body: await res.text() };
  }
}
