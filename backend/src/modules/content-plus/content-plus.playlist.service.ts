import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { ContentPlusFetchService, Json, parseDurationText, textOf, walk } from './content-plus.fetch.service';
import { YoutubeListRef, listTypeLabel } from './content-plus.lists';

export interface YoutubeVideoRef {
  videoId: string;
  title: string;
  thumbnailUrl: string;
  /** 0 when the page does not say. */
  durationSeconds: number;
  isShort: boolean;
}

export interface PlaylistMeta {
  title: string;
  ownerName: string;
  ownerHandle: string;
  ownerChannelId: string;
  description: string;
  /** Item count shown by YouTube, 0 when unknown. Includes hidden (private / deleted) videos. */
  totalCount: number;
}

export interface PlaylistPage {
  items: YoutubeVideoRef[];
  continuation: string;
  /** Rows that hold a video, hidden ones included. 0 on a list with videos means YouTube changed its page. */
  rowCount: number;
}

export interface PlaylistSnapshot {
  meta: PlaylistMeta;
  items: YoutubeVideoRef[];
  /** True only when every page was read, which is what makes pruning safe. */
  complete: boolean;
  /** Token of the first page that was not read. */
  continuation: string;
}

export interface PlaylistReadOptions {
  maxPages?: number;
  /** Goes on from an earlier read instead of starting at the top. */
  from?: string;
  /** Receives each page as it arrives. Returning false stops the read there. */
  onPage?: (items: YoutubeVideoRef[]) => boolean | void;
}

/** YouTube caps playlists at 5,000 videos and serves 100 per page. */
const MAX_PLAYLIST_PAGES = 60;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
export const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
const HIDDEN_TITLE_RE = /^\[(?:private|deleted) video\]$/i;

function videoRendererOf(row: any): Json | null {
  // Lists of Shorts put every video inside one more layer.
  const node = row?.richItemRenderer?.content || row;
  if (!node || typeof node !== 'object') return null;
  const lockup = node.lockupViewModel;
  if (lockup) return lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' ? lockup : null;
  return (
    node.playlistVideoRenderer || node.playlistPanelVideoRenderer || node.shortsLockupViewModel || node.reelItemRenderer || null
  );
}

export function lastUrl(images: any): string {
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

function toVideoRef(renderer: Json): YoutubeVideoRef | null {
  const onTap = renderer.onTap || renderer.rendererContext?.commandContext?.onTap;
  const reel = onTap?.innertubeCommand?.reelWatchEndpoint || renderer.navigationEndpoint?.reelWatchEndpoint;
  const videoId = String(renderer.videoId || renderer.contentId || reel?.videoId || '');
  if (!VIDEO_ID_RE.test(videoId) || renderer.isPlayable === false) return null;

  const title = (
    textOf(renderer.title) ||
    textOf(renderer.metadata?.lockupMetadataViewModel?.title) ||
    textOf(renderer.overlayMetadata?.primaryText) ||
    textOf(renderer.headline)
  ).trim();
  if (HIDDEN_TITLE_RE.test(title)) return null;

  const openUrl = String(renderer.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '');
  const isShort = Boolean(reel) || openUrl.startsWith('/shorts/');

  return {
    videoId,
    title: title || `Video · ${videoId}`,
    thumbnailUrl:
      lastUrl(renderer.thumbnail?.thumbnails) ||
      lastUrl(renderer.contentImage?.thumbnailViewModel?.image?.sources) ||
      lastUrl((renderer.thumbnailViewModel?.thumbnailViewModel || renderer.thumbnailViewModel)?.image?.sources) ||
      `https://i.ytimg.com/vi/${videoId}/${isShort ? 'oar2' : 'hqdefault'}.jpg`,
    durationSeconds:
      Number(renderer.lengthSeconds) || parseDurationText(textOf(renderer.lengthText)) || lockupDuration(renderer),
    isShort,
  };
}

export function continuationToken(node: any): string {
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
  const items: YoutubeVideoRef[] = [];
  const seen = new Set<string>();
  let siblingToken = '';
  let outerToken = '';
  let hasListRenderer = false;
  let rowCount = 0;

  const collect = (renderer: Json): void => {
    rowCount += 1;
    const ref = toVideoRef(renderer);
    if (!ref || seen.has(ref.videoId)) return;
    seen.add(ref.videoId);
    items.push(ref);
  };

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      const holdsVideos = node.some((child) => videoRendererOf(child));
      for (const child of node) {
        const renderer = videoRendererOf(child);
        if (renderer) {
          collect(renderer);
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
      const renderer = videoRendererOf(node);
      if (renderer) return collect(renderer);
      if ('playlistVideoListRenderer' in node) hasListRenderer = true;
      for (const child of Object.values(node)) visit(child);
    }
  };

  const root = json as Json;
  visit(root?.contents || root?.onResponseReceivedActions || root?.onResponseReceivedEndpoints || {});
  return { items, continuation: siblingToken || (hasListRenderer ? '' : outerToken), rowCount };
}

export function parseCount(text: string): number {
  return Number(/^([\d,]+)\s+(?:videos?|songs?|episodes?|tracks?|lessons?)/i.exec(text.trim())?.[1]?.replace(/,/g, '')) || 0;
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
  let ownerChannelId = '';
  walk(root.header, (obj) => {
    const base = String(obj.browseEndpoint?.canonicalBaseUrl || '');
    const id = String(obj.browseEndpoint?.browseId || '');
    if (!ownerHandle && base.startsWith('/@')) ownerHandle = decodeURIComponent(base.slice(1));
    if (!ownerChannelId && CHANNEL_ID_RE.test(id)) ownerChannelId = id;
  });

  return {
    title: String(meta.title || textOf(header.title) || pageHeader.pageTitle || '').trim(),
    ownerName,
    ownerHandle,
    ownerChannelId,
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

/** Told apart from an empty list, so a list never looks up to date when it could not be read. */
function layoutChanged(): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: 'youtube_layout_changed',
    message: 'YouTube changed how it shows this list, so its videos could not be read. Everything you saved is still here.',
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
export class ContentPlusPlaylistService {
  constructor(private readonly fetcher: ContentPlusFetchService) {}

  public async read(ref: YoutubeListRef, opts: PlaylistReadOptions = {}): Promise<PlaylistSnapshot> {
    if (ref.access === 'personal') throw personalListError(ref);
    if (ref.access === 'mix') return this.readMix(ref, opts);

    const items = new Map<string, YoutubeVideoRef>();
    const usedTokens = new Set<string>();
    let meta: PlaylistMeta = extractPlaylistMeta(null);
    let token = opts.from || '';
    let pages = 0;
    let wantsMore: boolean | void = true;

    do {
      usedTokens.add(token);
      const json = await this.fetcher.postInnertube(
        'browse',
        token ? { continuation: token } : { browseId: `VL${ref.listId}` },
        `list_${ref.listId}${token ? `_${token.slice(-16)}` : ''}`,
        playlistUnavailable,
      );
      const page = parsePlaylistPage(json);
      if (!token) {
        if (!page.items.length && playlistAlert(json)) throw playlistUnavailable();
        meta = extractPlaylistMeta(json);
        if (!page.rowCount && meta.totalCount) throw layoutChanged();
      }
      const fresh = page.items.filter((item) => !items.has(item.videoId));
      for (const item of fresh) items.set(item.videoId, item);
      pages += 1;
      token = page.items.length && !usedTokens.has(page.continuation) ? page.continuation : '';
      wantsMore = opts.onPage?.(fresh);
    } while (token && wantsMore !== false && pages < (opts.maxPages || MAX_PLAYLIST_PAGES));

    return { meta, items: [...items.values()], complete: !token, continuation: token };
  }

  private async readMix(ref: YoutubeListRef, opts: PlaylistReadOptions): Promise<PlaylistSnapshot> {
    const json = await this.fetcher.postInnertube(
      'next',
      { playlistId: ref.listId, ...(ref.seedVideoId ? { videoId: ref.seedVideoId } : {}) },
      `mix_${ref.listId}`,
      playlistUnavailable,
    );
    const panel = json?.contents?.twoColumnWatchNextResults?.playlist?.playlist;
    const items = parsePlaylistPage({ contents: panel?.contents }).items;
    if (!items.length) throw playlistUnavailable();
    opts.onPage?.(items);
    return {
      meta: {
        ...extractPlaylistMeta(null),
        title: textOf(panel.title) || textOf(panel.titleText) || 'YouTube Mix',
        ownerName: 'YouTube',
      },
      items,
      complete: true,
      continuation: '',
    };
  }
}
