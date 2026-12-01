/* ==========================================================================
   FLAPTAP SOURCE PROVIDERS
   Resolves the original media source of a lesson into a clean, clickable
   "open on provider" link and ships monochrome brand icons for every
   platform the Studio can ingest. No network requests, no external assets.
   ========================================================================== */

(function (global) {
  'use strict';

  const STROKE = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';

  /* 24x24 monochrome marks. `currentColor` keeps them themed in light/dark. */
  const ICONS = {
    youtube: `<rect x="2.25" y="5.5" width="19.5" height="13" rx="4" ${STROKE}/><path d="M10.15 9.35a.62.62 0 0 1 .95-.52l4.1 2.62a.62.62 0 0 1 0 1.05l-4.1 2.62a.62.62 0 0 1-.95-.52Z" fill="currentColor"/>`,

    tiktok: `<path d="M16.7 3h-2.9v11.2a2.15 2.15 0 1 1-2.15-2.15c.2 0 .4.02.58.07V9.2a5.06 5.06 0 1 0 4.47 5.02V8.6a6.2 6.2 0 0 0 3.3 1.15V6.8a3.55 3.55 0 0 1-3.3-3.8Z" fill="currentColor"/>`,

    instagram: `<rect x="3" y="3" width="18" height="18" rx="5.3" ${STROKE}/><circle cx="12" cy="12" r="4.05" ${STROKE}/><circle cx="17.25" cy="6.8" r="1.15" fill="currentColor"/>`,

    x: `<path d="M17.4 3h2.9l-6.36 7.27L21.5 21h-5.86l-4.59-6-5.25 6H2.9l6.8-7.77L2.5 3h6.01l4.15 5.48L17.4 3Zm-1.03 16.2h1.62L7.7 4.7H5.96l10.41 14.5Z" fill="currentColor"/>`,

    apple_podcasts: `<circle cx="12" cy="12" r="9" ${STROKE}/><rect x="9.85" y="5.7" width="4.3" height="7.4" rx="2.15" fill="currentColor"/><path d="M7.9 11.2a4.1 4.1 0 0 0 8.2 0M12 15.3v1.9" ${STROKE}/>`,

    spotify: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7.1 9.4c3.2-1.05 6.6-.75 9.8.95" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M7.8 12.5c2.7-.8 5.5-.5 8.05.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M8.6 15.4c2.15-.55 4.3-.32 6.15.55" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,

    soundcloud: `<path d="M6.7 17.6h10a3.5 3.5 0 0 0 .25-6.98 4.85 4.85 0 0 0-9.25-1.32A3.6 3.6 0 0 0 6.7 17.6Z" ${STROKE}/><path d="M9.4 14.2v-1.9M11.6 14.6v-3.1M13.8 14.4v-2.3" ${STROKE}/>`,

    vimeo: `<path d="M21.5 7.2c-.1 1.95-1.45 4.55-4 7.8-2.6 3.4-4.85 5.1-6.65 5.1-1.1 0-2-.9-2.8-2.9L5.98 11.3c-.6-2-1.25-3-2.1-3-.2 0-.8.3-1.75.95L1.25 8.05c1.1-.9 2.2-1.9 3.3-2.9 1.3-1.15 2.3-1.75 3-1.8 1.6-.2 2.6 1 3 3.35.4 2.6.6 4.15.75 4.85.4 2 .95 3 1.6 3 .4 0 1-.6 1.8-1.8.75-1.15 1.15-2.05 1.25-2.8.1-.9-.3-1.4-1.3-1.4-.5 0-1 .1-1.5.35.9-3 2.65-4.5 5.15-4.4 1.85.05 2.65 1.35 2.55 3.4Z" fill="currentColor"/>`,

    ted: `<rect x="3" y="4.5" width="18" height="12" rx="2.6" ${STROKE}/><path d="M10.1 8.4v4.9l4.4-2.45Z" fill="currentColor"/><path d="M8.2 20h7.6" ${STROKE}/>`,

    loom: `<rect x="2.6" y="6.2" width="13.4" height="11.6" rx="3.2" ${STROKE}/><path d="M16 10.6 21.4 8v8L16 13.4Z" ${STROKE}/>`,

    substack: `<path d="M4.2 4.6h15.6M4.2 9.2h15.6M4.2 13.8h15.6M4.2 18.6 12 22l7.8-3.4" ${STROKE}/>`,

    podcast: `<circle cx="6.2" cy="17.8" r="1.55" fill="currentColor"/><path d="M5.2 11.2a7.6 7.6 0 0 1 7.6 7.6M5.2 5.4A13.4 13.4 0 0 1 18.6 18.8" ${STROKE}/>`,

    upload: `<path d="M12 15.2V4.2M8.1 8.1 12 4.2l3.9 3.9M4.5 15v3.2a1.6 1.6 0 0 0 1.6 1.6h11.8a1.6 1.6 0 0 0 1.6-1.6V15" ${STROKE}/>`,

    media: `<rect x="3" y="4.6" width="18" height="14.8" rx="3" ${STROKE}/><path d="M10.2 9.1v5.8l5-2.9Z" fill="currentColor"/>`,

    web: `<circle cx="12" cy="12" r="9" ${STROKE}/><path d="M3.2 12h17.6M12 3c2.45 2.5 3.9 5.6 3.9 9s-1.45 6.5-3.9 9c-2.45-2.5-3.9-5.6-3.9-9S9.55 5.5 12 3Z" ${STROKE}/>`,
  };

  const DEFAULT_ICON = 'web';

  /* Ordered most-specific first: the first matching provider wins. */
  const PROVIDERS = [
    { key: 'youtube', label: 'YouTube', match: /youtu\.?be|youtube/ },
    { key: 'tiktok', label: 'TikTok', match: /tiktok/ },
    { key: 'instagram', label: 'Instagram', match: /instagram|instagr\.am/ },
    { key: 'x', label: 'X / Twitter', match: /twitter|\bx\.com\b|\bx\/ twitter\b/ },
    { key: 'apple_podcasts', label: 'Apple Podcasts', match: /podcasts\.apple\.com|apple podcasts/ },
    { key: 'spotify', label: 'Spotify', match: /spotify/ },
    { key: 'soundcloud', label: 'SoundCloud', match: /soundcloud/ },
    { key: 'vimeo', label: 'Vimeo', match: /vimeo/ },
    { key: 'ted', label: 'TED', match: /ted\.com|\bted\b/ },
    { key: 'loom', label: 'Loom', match: /loom\.com|\bloom\b/ },
    { key: 'substack', label: 'Substack', match: /substack/ },
    {
      key: 'podcast',
      label: 'Podcast RSS',
      match: /podcast|\brss\b|\bfeed\b|anchor\.fm|buzzsprout|libsyn|simplecast|megaphone|podbean|overcast|pocketcasts|pca\.st|transistor\.fm|captivate\.fm|fireside\.fm|castbox\.fm/,
    },
    { key: 'upload', label: 'Uploaded Media', match: /uploaded/ },
    { key: 'media', label: 'Direct Media', match: /direct media|audio url|video url|\.(mp3|mp4|m4a|wav|webm|mov|ogg|opus|aac|flac|mkv)(\?|$)/ },
  ];

  function safeString(value) {
    return typeof value === 'string' ? value : value == null ? '' : String(value);
  }

  function hostnameOf(url) {
    try {
      return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  function sourceUrlOf(item) {
    if (!item) return '';
    const candidates = [item.sourceUrl, item.source_url, item.transcriptData?.sourceUrl, item.media?.sourceUrl];
    for (const raw of candidates) {
      const url = safeString(raw).trim();
      if (/^https?:\/\//i.test(url)) return url;
    }
    const videoId = safeString(item.videoId || item.video_id || item.media?.youtubeId).trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    }
    return '';
  }

  function detectProvider(item, url) {
    const platform = safeString(item?.platform).toLowerCase();
    const mediaKind = safeString(item?.mediaKind || item?.media?.mediaKind).toLowerCase();
    const host = hostnameOf(url);
    const haystack = `${host} ${platform} ${mediaKind}`;
    for (const provider of PROVIDERS) {
      if (provider.match.test(haystack)) return provider;
    }
    return { key: 'web', label: 'Web Media' };
  }

  function labelFor(item, provider) {
    const platform = safeString(item?.platform).trim();
    if (platform && !/^web (video|media)$/i.test(platform)) return platform;
    return provider.label;
  }

  function iconSvg(key, size = 15) {
    const mark = ICONS[key] || ICONS[DEFAULT_ICON];
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${mark}</svg>`;
  }

  /**
   * Resolve a lesson into its clickable source, or null when the media lives
   * only on this machine (uploaded files with no canonical URL).
   */
  function resolveSource(item) {
    const url = sourceUrlOf(item);
    if (!url) return null;
    const provider = detectProvider(item, url);
    return {
      url,
      key: provider.key,
      label: labelFor(item, provider),
      providerLabel: provider.label,
      host: hostnameOf(url),
      iconKey: ICONS[provider.key] ? provider.key : DEFAULT_ICON,
    };
  }

  global.FlaptapSourceProviders = {
    resolveSource,
    sourceUrlOf,
    detectProvider,
    iconSvg,
    iconKeys: Object.keys(ICONS),
  };
})(window);
