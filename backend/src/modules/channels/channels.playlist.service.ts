import { HttpException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { YoutubeListRef, listTypeLabel } from './channels.lists';
import {
  ChannelsYoutubeService,
  YoutubeShortRef,
  parseDurationText,
  playlistBrowseId,
  textOf,
  walk,
} from './channels.youtube.service';

export interface PlaylistMeta {
  title: string;
  ownerName: string;
  ownerHandle: string;
  description: string;
  /** Item count shown by YouTube, 0 when unknown. Includes hidden (private / deleted) videos. */
  totalCount: number;
}

export interface PlaylistPage {
  items: YoutubeShortRef[];
  continuation: string;
}

export interface PlaylistSnapshot {
  meta: PlaylistMeta;
  items: YoutubeShortRef[];
  /** True only when every page was read, which is what makes pruning safe. */
  complete: boolean;
}

/** YouTube caps playlists at 5,000 videos and serves 100 per page. */
const MAX_PLAYLIST_PAGES = 60;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const HIDDEN_TITLE_RE = /^\[(?:private|deleted) video\]$/i;

type Json = Record<string, any>;

function videoRendererOf(node: any): Json | null {
  if (!node || typeof node !== 'object') return null;
  const lockup = node.lockupViewModel;
  if (lockup) return lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' ? lockup : null;
  return node.playlistVideoRenderer || node.playlistPanelVideoRenderer || null;
}

function lastUrl(images: any): string {
  const url = Array.isArray(images) && images.length ? String(images[images.length - 1]?.url || '') : '';
  return url.startsWith('//') ? `https:${url}` : url;
}

function lockupDuration(lockup: Json): number {
  let seconds = 0;
  walk(lockup.contentImage, (obj) => {
    if (!seconds && obj.thumbnailBadgeViewModel) seconds = parseDurationText(textOf(obj.thumbnailBadgeViewModel.text));
  });
  return seconds;
}

function toVideoRef(renderer: Json): YoutubeShortRef | null {
  const videoId = String(renderer.videoId || renderer.contentId || '');
  if (!VIDEO_ID_RE.test(videoId) || renderer.isPlayable === false) return null;

  const title = (textOf(renderer.title) || textOf(renderer.metadata?.lockupMetadataViewModel?.title)).trim();
  if (HIDDEN_TITLE_RE.test(title)) return null;

  const openUrl = String(renderer.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '');
  const isShort = Boolean(renderer.navigationEndpoint?.reelWatchEndpoint) || openUrl.startsWith('/shorts/');
  const durationSeconds =
    Number(renderer.lengthSeconds) || parseDurationText(textOf(renderer.lengthText)) || lockupDuration(renderer);

  return {
    videoId,
    title: title || `Video · ${videoId}`,
    viewsText: '',
    thumbnailUrl:
      lastUrl(renderer.thumbnail?.thumbnails) ||
      lastUrl(renderer.contentImage?.thumbnailViewModel?.image?.sources) ||
      `https://i.ytimg.com/vi/${videoId}/${isShort ? 'oar2' : 'hqdefault'}.jpg`,
    durationSeconds: durationSeconds || (isShort ? 45 : 300),
    isShort,
  };
}

function continuationToken(node: any): string {
  const endpoint = node?.continuationItemRenderer?.continuationEndpoint;
  const candidates = [endpoint, ...(endpoint?.commandExecutorCommand?.commands || [])];
  for (const candidate of candidates) {
    const token = candidate?.continuationCommand?.token;
    if (typeof token === 'string' && token) return token;
  }
  return '';
}

/**
 * Parses one playlist page from innertube JSON.
 *
 * A playlist page also carries a second continuation for the "recommended playlists"
 * shelf below the list. Only a token sitting next to the videos is followed; the outer
 * one is used solely for the newer lockup layout, which has no dedicated list renderer.
 */
export function parsePlaylistPage(json: unknown): PlaylistPage {
  const items: YoutubeShortRef[] = [];
  const seen = new Set<string>();
  let siblingToken = '';
  let outerToken = '';
  let hasListRenderer = false;

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      const holdsVideos = node.some((child) => videoRendererOf(child));
      for (const child of node) {
        const renderer = videoRendererOf(child);
        if (renderer) {
          const ref = toVideoRef(renderer);
          if (ref && !seen.has(ref.videoId)) {
            seen.add(ref.videoId);
            items.push(ref);
          }
          continue;
        }
        const token = continuationToken(child);
        if (token && holdsVideos) siblingToken = siblingToken || token;
        else if (token) outerToken = outerToken || token;
        else visit(child);
      }
      return;
    }
    if (node && typeof node === 'object') {
      if ('playlistVideoListRenderer' in node) hasListRenderer = true;
      for (const child of Object.values(node)) visit(child);
    }
  };

  const root = json as Json;
  visit(root?.contents || root?.onResponseReceivedActions || root?.onResponseReceivedEndpoints || {});
  return { items, continuation: siblingToken || (hasListRenderer ? '' : outerToken) };
}

function parseCount(text: string): number {
  return Number(/^([\d,]+)\s+(?:videos?|songs?|episodes?|tracks?)/i.exec(text.trim())?.[1]?.replace(/,/g, '')) || 0;
}

export function extractPlaylistMeta(json: unknown): PlaylistMeta {
  const root = (json || {}) as Json;
  const header = root.header?.playlistHeaderRenderer || {};
  const pageHeader = root.header?.pageHeaderRenderer || {};
  const meta = root.metadata?.playlistMetadataRenderer || {};

  let ownerName = textOf(header.ownerText).trim();
  let totalCount = parseCount(textOf(header.numVideosText));
  walk(pageHeader.content?.pageHeaderViewModel?.metadata, (obj) => {
    if (!ownerName && obj.avatarStackViewModel) {
      ownerName = textOf(obj.avatarStackViewModel.text).replace(/^by\s+/i, '').trim();
    }
    if (!totalCount && obj.text) totalCount = parseCount(textOf(obj.text));
  });

  let ownerHandle = '';
  walk(root.header, (obj) => {
    const base = String(obj.browseEndpoint?.canonicalBaseUrl || '');
    if (!ownerHandle && base.startsWith('/@')) ownerHandle = decodeURIComponent(base.slice(1));
  });

  return {
    title: String(meta.title || textOf(header.title) || pageHeader.pageTitle || '').trim(),
    ownerName,
    ownerHandle,
    description: String(meta.description || textOf(header.descriptionText) || '').trim().slice(0, 240),
    totalCount,
  };
}

/** YouTube answers private and missing playlists with HTTP 200 plus an error alert. */
export function playlistAlert(json: unknown): string {
  const alerts = (json as Json)?.alerts;
  if (!Array.isArray(alerts)) return '';
  for (const entry of alerts) {
    for (const alert of Object.values(entry || {}) as Json[]) {
      if (String(alert?.type || '').toUpperCase() === 'ERROR') {
        return textOf(alert.text) || 'YouTube could not open this playlist.';
      }
    }
  }
  return '';
}

export function playlistUnavailable(): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: 'playlist_unavailable',
    message:
      'YouTube says this playlist is private or does not exist. Set its visibility to Unlisted (or Public) on YouTube and try again, or import its videos instead.',
  });
}

export function personalListError(ref: YoutubeListRef): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: 'personal_list',
    listType: ref.listType,
    message: `${listTypeLabel(ref.listType)} is private to your YouTube account, so it cannot be followed by link. Import it instead.`,
  });
}

/** Reads YouTube playlists, albums, auto-lists, and mixes in their own order. */
@Injectable()
export class ChannelsPlaylistService {
  constructor(private readonly youtube: ChannelsYoutubeService) {}

  /**
   * Reads up to `maxPages`. `onPage` receives everything collected so far, so callers
   * can persist progress on long playlists.
   */
  public async fetch(
    ref: YoutubeListRef,
    opts: { maxPages?: number; onPage?: (items: YoutubeShortRef[], pages: number) => void } = {},
  ): Promise<PlaylistSnapshot> {
    if (ref.access === 'personal') throw personalListError(ref);
    if (ref.access === 'mix') return this.fetchMix(ref);

    const maxPages = Math.min(opts.maxPages || MAX_PLAYLIST_PAGES, MAX_PLAYLIST_PAGES);
    const first = await this.post('browse', { browseId: playlistBrowseId(ref.listId) }, `list_${ref.listId}`);
    const page = parsePlaylistPage(first);
    if (!page.items.length && playlistAlert(first)) throw playlistUnavailable();

    const meta = extractPlaylistMeta(first);
    const items: YoutubeShortRef[] = [];
    const seen = new Set<string>();
    const usedTokens = new Set<string>();
    const collect = (batch: YoutubeShortRef[]) => {
      for (const item of batch) {
        if (seen.has(item.videoId)) continue;
        seen.add(item.videoId);
        items.push(item);
      }
    };

    collect(page.items);
    let token = page.continuation;
    let pages = 1;
    opts.onPage?.(items, pages);

    while (token && !usedTokens.has(token) && pages < maxPages) {
      usedTokens.add(token);
      const next = parsePlaylistPage(
        await this.post('browse', { continuation: token }, `list_${ref.listId}_${token.slice(-16)}`),
      );
      if (!next.items.length) {
        token = '';
        break;
      }
      collect(next.items);
      token = next.continuation;
      pages += 1;
      opts.onPage?.(items, pages);
    }

    return { meta, items, complete: !token };
  }

  private async fetchMix(ref: YoutubeListRef): Promise<PlaylistSnapshot> {
    const json = await this.post(
      'next',
      { playlistId: ref.listId, ...(ref.seedVideoId ? { videoId: ref.seedVideoId } : {}) },
      `mix_${ref.listId}`,
    );
    const panel = (json as Json)?.contents?.twoColumnWatchNextResults?.playlist?.playlist;
    const items = parsePlaylistPage({ contents: panel?.contents }).items;
    if (!items.length) throw playlistUnavailable();
    return {
      meta: {
        title: textOf(panel.title) || textOf(panel.titleText) || 'YouTube Mix',
        ownerName: 'YouTube',
        ownerHandle: '',
        description: '',
        totalCount: 0,
      },
      items,
      complete: true,
    };
  }

  private async post(endpoint: 'browse' | 'next', payload: Json, targetKey: string): Promise<unknown> {
    let res: Response;
    try {
      res = await this.youtube.postInnertube(endpoint, payload, targetKey);
    } catch (err) {
      if (err instanceof HttpException) throw err;
      throw new HttpException(
        { code: 'youtube_unreachable', message: 'YouTube did not respond. Check your connection and try again.' },
        503,
      );
    }
    if ([400, 403, 404].includes(res.status)) throw playlistUnavailable();
    if (!res.ok) {
      throw new HttpException(
        { code: 'youtube_unreachable', message: `YouTube returned an error (${res.status}). Try again shortly.` },
        503,
      );
    }
    return res.json();
  }
}
