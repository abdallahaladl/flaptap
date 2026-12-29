/* ==========================================================================
   CONTENT PLUS — LIST IMPORT PARSER (content-plus/list-import.js)
   Pure functions, no DOM and no network. Turns what a learner can take out of
   their own YouTube account (a copied page, a Google Takeout file, or plain
   links) into an ordered list of videos.
   ========================================================================== */
(function (global) {
  'use strict';

  const VIDEO_ID = '[A-Za-z0-9_-]{11}';
  const DURATION_RE = /(?:^|\s)((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\s|$)/;
  const LIST_TYPES = { WL: 'watch_later', LL: 'liked', LM: 'liked' };

  function decodeEntities(text) {
    return String(text || '')
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(Number(dec)))
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function safeCodePoint(code) {
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  }

  /** Reads the video, list, and position out of any YouTube watch or Shorts link. */
  function parseVideoLink(href) {
    let url;
    try {
      url = new URL(href, 'https://www.youtube.com');
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase();
    const isShortHost = host === 'youtu.be';
    if (!isShortHost && host !== 'youtube.com' && !host.endsWith('.youtube.com')) return null;

    const pathMatch = new RegExp(`^/(?:(shorts|live|embed)/)?(${VIDEO_ID})/?$`).exec(url.pathname);
    const isShort = pathMatch?.[1] === 'shorts';
    const fromPath = pathMatch && (pathMatch[1] || isShortHost) ? pathMatch[2] : '';
    const videoId = url.pathname === '/watch' ? url.searchParams.get('v') || '' : fromPath;
    if (!new RegExp(`^${VIDEO_ID}$`).test(videoId)) return null;

    return {
      videoId,
      isShort,
      listId: url.searchParams.get('list') || '',
      index: Number(url.searchParams.get('index')) || 0,
    };
  }

  function toSeconds(clock) {
    return clock.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  }

  /** Several links on the page point at one video: thumbnail, duration badge, title. */
  function mergeLinks(links) {
    const byId = new Map();
    links.forEach((link) => {
      const video = byId.get(link.videoId) || {
        videoId: link.videoId,
        title: '',
        durationSeconds: 0,
        isShort: false,
        index: 0,
      };
      const text = link.text.replace(/\s+/g, ' ').trim();
      const clock = DURATION_RE.exec(text);
      if (clock && !video.durationSeconds) video.durationSeconds = toSeconds(clock[1]);
      const title = clock && text.length <= clock[1].length + 14 ? '' : text;
      if (title.length > video.title.length) video.title = title;
      video.isShort = video.isShort || link.isShort;
      video.index = video.index || link.index;
      byId.set(link.videoId, video);
    });
    return Array.from(byId.values());
  }

  function dominantListId(links) {
    const counts = new Map();
    links.forEach((l) => l.listId && counts.set(l.listId, (counts.get(l.listId) || 0) + 1));
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  }

  function finish(links) {
    const listId = dominantListId(links);
    // On a playlist page every real row carries the list ID; recommendations do not.
    const rows = listId ? links.filter((l) => l.listId === listId) : links;
    const videos = mergeLinks(rows);
    if (videos.length && videos.every((v) => v.index > 0)) videos.sort((a, b) => a.index - b.index);
    return {
      listType: LIST_TYPES[listId] || '',
      videos: videos.map(({ index, ...video }) => video),
    };
  }

  function parseHtml(html) {
    const links = [];
    const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = anchorRe.exec(String(html || ''))) !== null) {
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match[1]);
      const link = href && parseVideoLink(decodeEntities(href[1] || href[2] || ''));
      if (link) links.push({ ...link, text: decodeEntities(match[2].replace(/<[^>]+>/g, ' ')) });
    }
    return finish(links);
  }

  /** Takeout playlist files are `Video ID,Timestamp` rows; the header is localized. */
  function parseTakeoutCsv(text) {
    const videos = [];
    const seen = new Set();
    String(text || '')
      .split(/\r?\n/)
      .forEach((line) => {
        const id = new RegExp(`^"?(${VIDEO_ID})"?\\s*,\\s*"?\\d{4}-\\d{2}-\\d{2}`).exec(line.trim())?.[1];
        if (!id || seen.has(id)) return;
        seen.add(id);
        videos.push({ videoId: id, title: '', durationSeconds: 0, isShort: false });
      });
    return { listType: '', videos };
  }

  function parseText(text) {
    const csv = parseTakeoutCsv(text);
    if (csv.videos.length) return csv;
    const links = (String(text || '').match(/(?:https?:\/\/)?(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\/[^\s<>"',]+/gi) || [])
      .map((raw) => parseVideoLink(/^https?:/i.test(raw) ? raw : `https://${raw}`))
      .filter(Boolean)
      .map((link) => ({ ...link, text: '' }));
    return finish(links);
  }

  /** Picks the richest representation available: rich HTML first, then text. */
  function parse({ html = '', text = '' } = {}) {
    const rich = html ? parseHtml(html) : { listType: '', videos: [] };
    return rich.videos.length ? rich : parseText(text || html);
  }

  const api = { parse, parseHtml, parseText, parseTakeoutCsv, parseVideoLink };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.FlaptapListImport = api;
})(typeof window === 'undefined' ? globalThis : window);
