/* ==========================================================================
   STUDY RADAR — ADD SOURCE SHEET (channels/source-sheet.js)
   One dialog for everything that can be tracked: follow a creator, playlist,
   or feed by link; import a private YouTube list; add single links to a source.
   Owns its host element, draft state, and events. The shell only gets onSaved.
   ========================================================================== */
(function (global) {
  'use strict';

  const api = global.FlaptapChannelsApi;
  const parser = global.FlaptapListImport;
  const esc = global.FlaptapUtils.escapeHtml;

  const PLATFORMS = ['Auto', 'YouTube Shorts', 'YouTube', 'TikTok', 'Instagram', 'Podcast RSS', 'X', 'Vimeo', 'Custom'];
  const SCOPES = [
    { id: 'shorts', label: 'Shorts' },
    { id: 'videos', label: 'Full Videos' },
    { id: 'all', label: 'Both' },
  ];
  const LISTS = [
    { id: 'watch_later', label: 'Watch Later', url: 'https://www.youtube.com/playlist?list=WL' },
    { id: 'liked', label: 'Liked Videos', url: 'https://www.youtube.com/playlist?list=LL' },
    { id: 'history', label: 'Watch History', url: 'https://www.youtube.com/feed/history' },
    { id: 'custom', label: 'Private playlist', url: 'https://www.youtube.com/feed/playlists' },
  ];
  const MAX_FILE_BYTES = 12 * 1024 * 1024;
  const PREVIEW_ROWS = 4;

  const listInfo = (id) => LISTS.find((l) => l.id === id) || LISTS[LISTS.length - 1];
  const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
  const commandKey = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+';

  /* ---------- Link detection (labels only; the server decides) ---------- */

  function detectYoutubeList(raw) {
    const value = raw.trim();
    if (/^(?:PL|UU|FL|OLAK5uy_|RD)[\w-]{14,}$/.test(value)) return describeListId(value);
    let url;
    try {
      url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      return null;
    }
    if (!/(^|\.)youtube\.com$|^youtu\.be$/i.test(url.hostname)) return null;
    if (/^\/feed\/history\/?$/.test(url.pathname)) return { label: 'Watch History', personal: 'history' };
    const id = url.searchParams.get('list') || '';
    return id ? describeListId(id) : null;
  }

  function describeListId(id) {
    if (id === 'WL') return { label: 'Watch Later', personal: 'watch_later' };
    if (id === 'LL' || id === 'LM') return { label: 'Liked Videos', personal: 'liked' };
    if (id.startsWith('TLPQ')) return { label: 'Play queue', personal: 'custom' };
    if (id.startsWith('OLAK5uy_')) return { label: 'YouTube album' };
    if (id.startsWith('RD') && !id.startsWith('RDCLAK')) return { label: 'YouTube mix', mix: true };
    if (id.startsWith('UU')) return { label: 'Channel uploads list' };
    return { label: 'YouTube playlist' };
  }

  function detectSourceLabel(raw, platform) {
    const val = String(raw || '').trim().toLowerCase();
    if (!val) {
      return platform === 'Auto'
        ? 'Works with creators, playlists, albums, mixes, TikTok, Instagram, X, Vimeo, and podcast feeds'
        : `Selected: ${platform}`;
    }
    if (val.includes('tiktok.com')) return 'Detected: TikTok creator';
    if (val.includes('instagram.com') || val.includes('instagr.am')) return 'Detected: Instagram profile';
    if (val.includes('/shorts') || (val.startsWith('@') && platform === 'Auto')) return 'Detected: YouTube Shorts';
    if (/youtube\.com\/.*\/videos/.test(val)) return 'Detected: YouTube channel videos';
    if (val.includes('youtube.com') || val.includes('youtu.be')) return 'Detected: YouTube channel';
    if (/(^|\/|\.)(x|twitter)\.com/.test(val)) return 'Detected: X profile';
    if (val.includes('vimeo.com')) return 'Detected: Vimeo creator';
    if (val.includes('twitch.tv')) return 'Detected: Twitch channel';
    if (/\.(rss|xml)|\/feed|substack\.com|transistor\.fm|buzzsprout\.com|podcasts\.apple\.com/.test(val)) {
      return 'Detected: Podcast or RSS feed';
    }
    return platform === 'Auto' ? 'Detected: Web source' : `Selected: ${platform}`;
  }

  /* ---------- Controller ---------- */

  function createController({ ICON, platformIcon, getConfig, getTargetLanguage, toast, onSaved }) {
    const freshDraft = () => ({
      tab: 'link',
      sourceUrl: '',
      platform: 'Auto',
      scope: '',
      order: '',
      category: '',
      title: '',
      batchUrlsText: '',
      listType: 'watch_later',
      listTitle: '',
      parsed: null,
      links: '',
    });

    let mode = '';
    let target = null;
    let draft = freshDraft();
    let busy = false;
    let error = null;
    let returnFocus = null;

    function host() {
      let el = document.getElementById('ch-sheet-host');
      if (el) return el;
      el = document.createElement('div');
      el.id = 'ch-sheet-host';
      el.className = 'ch-host';
      el.addEventListener('click', onClick);
      el.addEventListener('submit', onSubmit);
      el.addEventListener('input', onInput);
      el.addEventListener('paste', onPaste);
      el.addEventListener('change', onChange);
      el.addEventListener('keydown', onKeydown);
      el.addEventListener('dragover', (e) => {
        if (e.target.closest('.ch-drop')) e.preventDefault();
      });
      el.addEventListener('drop', onDrop);
      document.body.appendChild(el);
      return el;
    }

    const $ = (selector) => host().querySelector(selector);

    /* ----- Lifecycle ----- */

    function open(nextMode, opts = {}) {
      mode = nextMode;
      target = opts.channel || null;
      draft = freshDraft();
      if (opts.tab) draft.tab = opts.tab;
      if (mode === 'update') draft.listType = target.listType || 'custom';
      busy = false;
      error = null;
      returnFocus = document.activeElement;
      render(true);
    }

    function close() {
      if (!mode) return;
      mode = '';
      host().innerHTML = '';
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    }

    /* ----- Rendering ----- */

    function render(focus = false) {
      const body = mode === 'links' ? linksHtml() : mode === 'update' ? updateHtml() : addHtml();
      const existing = $('.ch-sheet');
      if (existing) {
        // Swap the content only, so the entrance animation does not replay on every change.
        const top = existing.scrollTop;
        existing.innerHTML = body;
        existing.scrollTop = top;
      } else {
        host().innerHTML = `<div class="ch-sheet-wrap" data-sheet-act="backdrop">
          <div class="ch-sheet ${mode === 'links' ? '' : 'ch-sheet-wide'}" role="dialog" aria-modal="true" aria-labelledby="ch-sheet-title" tabindex="-1">${body}</div>
        </div>`;
      }
      syncLinkForm();
      if (focus) ($('[data-autofocus]') || $('.ch-sheet')).focus({ preventScroll: true });
    }

    function errorHtml() {
      if (!error) return '';
      const importable = error.code === 'playlist_unavailable' || error.code === 'personal_list';
      return `<div class="ch-callout is-error" role="alert">
        <p>${esc(error.message)}</p>
        ${importable ? '<button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-sheet-act="import-instead">Import it instead</button>' : ''}
      </div>`;
    }

    function actionsHtml(label, busyLabel, disabled = false) {
      return `<div class="ch-sheet-actions">
        <button type="button" class="ch-btn ch-btn-ghost" data-sheet-act="close">Cancel</button>
        <button type="submit" class="ch-btn ch-btn-primary" ${busy || disabled ? 'disabled' : ''}>
          ${busy ? `<span class="ch-btn-spin"></span><span>${esc(busyLabel)}</span>` : esc(label)}
        </button>
      </div>`;
    }

    function addHtml() {
      const tab = (id, icon, label) =>
        `<button type="button" role="tab" aria-selected="${draft.tab === id}" class="${draft.tab === id ? 'active' : ''}" data-sheet-tab="${id}">${icon}<span>${label}</span></button>`;
      return `<h2 id="ch-sheet-title">Add a source</h2>
        <div class="ch-seg-toggle ch-sheet-tabs" role="tablist" aria-label="Source type">
          ${tab('link', ICON.link, 'By link')}${tab('lists', ICON.playlist, 'My private lists')}
        </div>
        ${draft.tab === 'lists' ? `<form id="ch-import-form" class="ch-form">${importHtml()}</form>` : linkHtml()}`;
    }

    function linkHtml() {
      const config = getConfig() || {};
      const categories = (config.categories || [])
        .map((c) => `<option value="${esc(c.id)}" ${draft.category === c.id ? 'selected' : ''}>${esc(c.label || c.id)}</option>`)
        .join('');
      const presets = (config.presets || [])
        .map(
          (p) => `<button type="button" class="ch-preset" style="--ch-accent:${esc(p.accentColor)}" data-sheet-preset="${esc(p.id)}">
            <strong>${esc(p.title)}</strong><small>${platformIcon(p.platform, 11)} ${esc(p.platform)} · ${esc(p.badge)}</small><span>${esc(p.description)}</span></button>`,
        )
        .join('');

      return `<form id="ch-create-form" class="ch-form">
          <input name="sourceUrl" data-autofocus value="${esc(draft.sourceUrl)}" placeholder="Paste a creator, playlist, or feed link, or type an @handle" aria-label="Source link or handle" autocomplete="off" spellcheck="false" required>
          <div class="ch-detect-badge" id="ch-create-detect-badge" aria-live="polite"></div>
          <div class="ch-callout" id="ch-personal-callout" hidden></div>
          ${errorHtml()}
          <div class="ch-plat-choices" data-creator-only>
            ${PLATFORMS.map(
              (p) =>
                `<button type="button" class="ch-pill-toggle ${draft.platform === p ? 'active' : ''}" data-sheet-plat="${esc(p)}" aria-pressed="${draft.platform === p}">${p === 'Auto' ? '' : platformIcon(p, 12)}<span>${esc(p)}</span></button>`,
            ).join('')}
          </div>
          <div class="ch-scope-row" data-creator-only data-youtube-only>
            <span>YouTube scope:</span>
            <div class="ch-seg-toggle">
              ${SCOPES.map((s) => `<button type="button" data-sheet-scope="${s.id}">${s.label}</button>`).join('')}
            </div>
          </div>
          <div class="ch-form-row">
            <select name="category" aria-label="Category">${categories}</select>
            <select name="order" aria-label="Queue order">
              <option value="newest_first"></option>
              <option value="oldest_first"></option>
            </select>
          </div>
          <details class="ch-advanced" ${draft.title || draft.batchUrlsText ? 'open' : ''}>
            <summary>More options</summary>
            <div class="ch-advanced-body">
              <input name="title" value="${esc(draft.title)}" placeholder="Custom name (optional)" aria-label="Custom name">
              <textarea name="batchUrlsText" data-creator-only rows="3" placeholder="Or paste specific video links, one per line" aria-label="Specific video links">${esc(draft.batchUrlsText)}</textarea>
            </div>
          </details>
          ${actionsHtml('Add source', 'Reading source…')}
        </form>
        ${presets ? `<h3 class="ch-sub">Starter creators</h3><div class="ch-presets">${presets}</div>` : ''}`;
    }

    function importHtml() {
      const info = listInfo(draft.listType);
      const updating = mode === 'update';
      const pills = updating
        ? ''
        : `<div class="ch-plat-choices" role="group" aria-label="List to import">
            ${LISTS.map(
              (l) =>
                `<button type="button" class="ch-pill-toggle ${draft.listType === l.id ? 'active' : ''}" data-sheet-list="${l.id}" aria-pressed="${draft.listType === l.id}"><span>${l.label}</span></button>`,
            ).join('')}
          </div>`;
      const count = draft.parsed?.videos.length || 0;
      const submitLabel = count ? `${updating ? 'Update with' : 'Import'} ${plural(count, 'video')}` : updating ? 'Update list' : 'Import list';

      return `<p class="ch-muted">YouTube only shows these lists to you, so Flaptap never asks for your login. You copy the page, and Flaptap reads the videos from it.</p>
        ${pills}
        <ol class="ch-steps">
          <li><span>Open <a href="${esc(info.url)}" target="_blank" rel="noopener">${esc(info.id === 'custom' ? 'your playlists' : info.label)} ${ICON.ext}</a> and scroll to the end so every video loads.</span></li>
          <li><span>Select the whole page and copy it: <kbd>${commandKey}A</kbd> then <kbd>${commandKey}C</kbd>.</span></li>
          <li><span>Paste it below with <kbd>${commandKey}V</kbd>.</span></li>
        </ol>
        ${dropHtml(count)}
        ${errorHtml()}
        ${!updating && draft.listType === 'custom' ? `<input name="listTitle" value="${esc(draft.listTitle)}" placeholder="List name, for example English Shadowing" aria-label="List name">` : ''}
        ${
          updating
            ? '<p class="ch-hint">New videos join in list order. Nothing you already have is removed, and your progress stays.</p>'
            : '<p class="ch-hint">Want a list that updates itself? Save videos to a playlist set to Unlisted, then add its link in the first tab.</p>'
        }
        ${actionsHtml(submitLabel, 'Importing…', !count)}`;
    }

    function dropHtml(count) {
      if (!count) {
        return `<div class="ch-drop">
          <textarea data-list-paste data-autofocus rows="3" placeholder="Paste the copied YouTube page here" aria-label="Paste the copied YouTube page"></textarea>
          <label class="ch-drop-file"><input type="file" data-list-file accept=".csv,.txt,.html,.htm"><span>or choose a Google Takeout file (video links only, no titles)</span></label>
        </div>`;
      }
      const rows = draft.parsed.videos
        .slice(0, PREVIEW_ROWS)
        .map((v, i) => `<li><b>${i + 1}</b><span><bdi>${esc(v.title || `Video ${v.videoId}`)}</bdi></span></li>`)
        .join('');
      return `<div class="ch-found" role="status">
        <div class="ch-found-head">${ICON.check}<strong>${plural(count, 'video')} found</strong>
          <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-sheet-act="clear-paste">Paste again</button></div>
        <ul>${rows}</ul>
        ${count > PREVIEW_ROWS ? `<small>and ${(count - PREVIEW_ROWS).toLocaleString('en-US')} more</small>` : ''}
      </div>`;
    }

    function updateHtml() {
      return `<h2 id="ch-sheet-title">Update ${esc(target.title)}</h2><form id="ch-import-form" class="ch-form">${importHtml()}</form>`;
    }

    function linksHtml() {
      return `<h2 id="ch-sheet-title">Add links to ${esc(target.title)}</h2>
        <p class="ch-muted">Paste one link per line (YouTube, TikTok, Instagram Reels, X, Vimeo, or direct media).</p>
        <form id="ch-links-form" class="ch-form">
          <textarea name="links" data-autofocus rows="5" placeholder="https://www.youtube.com/watch?v=…" aria-label="Links" required>${esc(draft.links)}</textarea>
          ${errorHtml()}
          ${actionsHtml('Add links', 'Adding…')}
        </form>`;
    }

    /** Adapts the link form to what was typed without rebuilding it, so focus and text survive. */
    function syncLinkForm() {
      const form = $('#ch-create-form');
      if (!form) return;
      const list = detectYoutubeList(draft.sourceUrl);
      const isYoutube = draft.platform === 'Auto' || draft.platform.includes('YouTube');

      $('#ch-create-detect-badge').textContent = list ? `Detected: ${list.label}` : detectSourceLabel(draft.sourceUrl, draft.platform);
      form.querySelectorAll('[data-creator-only]').forEach((el) => {
        el.hidden = Boolean(list) || (el.hasAttribute('data-youtube-only') && !isYoutube);
      });

      const callout = $('#ch-personal-callout');
      callout.hidden = !list?.personal && !list?.mix;
      callout.innerHTML = list?.personal
        ? `<p>${esc(list.label)} is private to your YouTube account, so a link cannot open it. You can import it in under a minute.</p>
           <button type="button" class="ch-btn ch-btn-ghost ch-btn-sm" data-sheet-act="import-instead">Import ${esc(list.label)}</button>`
        : list?.mix
          ? '<p>YouTube builds a new mix every time. Flaptap saves the current videos, and Sync adds the next ones.</p>'
          : '';

      const [newest, oldest] = form.elements.order.options;
      newest.textContent = list ? 'Last → First' : 'Newest → Oldest';
      oldest.textContent = list ? 'Playlist order' : 'Oldest → Newest';
      form.elements.order.value = draft.order || (list ? 'oldest_first' : 'newest_first');

      const scope = effectiveScope();
      form.querySelectorAll('[data-sheet-scope]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.sheetScope === scope);
        btn.setAttribute('aria-pressed', String(btn.dataset.sheetScope === scope));
      });
      form.querySelector('[type="submit"]').disabled = busy || Boolean(list?.personal);
    }

    function effectiveScope() {
      return draft.scope || (/\/videos\/?(?:$|\?)/i.test(draft.sourceUrl) ? 'videos' : 'shorts');
    }

    /* ----- Events ----- */

    function onClick(e) {
      const btn = e.target.closest('button, .ch-sheet-wrap');
      if (!btn) return;
      const data = btn.dataset;

      if (data.sheetTab && data.sheetTab !== draft.tab) {
        draft.tab = data.sheetTab;
        error = null;
        return render(true);
      }
      if (data.sheetPlat) {
        draft.platform = data.sheetPlat;
        host().querySelectorAll('[data-sheet-plat]').forEach((el) => {
          el.classList.toggle('active', el === btn);
          el.setAttribute('aria-pressed', String(el === btn));
        });
        return syncLinkForm();
      }
      if (data.sheetScope) {
        draft.scope = data.sheetScope;
        return syncLinkForm();
      }
      if (data.sheetList) {
        draft.listType = data.sheetList;
        return render();
      }
      if (data.sheetPreset) return void addPreset(data.sheetPreset);

      switch (data.sheetAct) {
        case 'backdrop':
          if (e.target === btn && !busy) close();
          return;
        case 'close':
          return close();
        case 'clear-paste':
          draft.parsed = null;
          return render(true);
        case 'import-instead':
          draft.listType = detectYoutubeList(draft.sourceUrl)?.personal || 'custom';
          draft.tab = 'lists';
          error = null;
          return render(true);
      }
    }

    function onInput(e) {
      const { name, value } = e.target;
      if (name && name in draft) draft[name] = value;
      if (name === 'sourceUrl') {
        if (error) {
          error = null;
          $('.ch-callout.is-error')?.remove();
        }
        syncLinkForm();
      }
    }

    function onChange(e) {
      if (e.target.matches('[data-list-file]')) {
        const file = e.target.files?.[0];
        if (file) void readFile(file);
      }
    }

    function onKeydown(e) {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        e.stopPropagation();
        return close();
      }
      if (e.key !== 'Tab') return;
      const items = Array.from($('.ch-sheet').querySelectorAll('a[href], button:not([disabled]), input, select, textarea, summary')).filter(
        (el) => el.offsetParent !== null,
      );
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (items.length && document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    }

    function onPaste(e) {
      if (!e.target.matches('[data-list-paste]')) return;
      e.preventDefault();
      acceptList(e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain'));
    }

    function onDrop(e) {
      if (!e.target.closest('.ch-drop')) return;
      e.preventDefault();
      const file = e.dataTransfer.files?.[0];
      if (file) void readFile(file);
      else acceptList(e.dataTransfer.getData('text/html'), e.dataTransfer.getData('text/plain'));
    }

    async function readFile(file) {
      if (file.size > MAX_FILE_BYTES) {
        error = { message: 'That file is too large to be a YouTube list.' };
        return render();
      }
      const text = await file.text();
      const isHtml = /\.html?$/i.test(file.name);
      acceptList(isHtml ? text : '', text, file.name);
    }

    function acceptList(html, text, fileName = '') {
      const parsed = parser.parse({ html, text });
      if (!parsed.videos.length) {
        error = {
          message: fileName
            ? 'No YouTube videos were found in that file. Choose the CSV of one playlist from the Takeout “playlists” folder.'
            : 'No YouTube videos were found in what you pasted. Copy the whole list page, not only its address.',
        };
        return render(true);
      }
      error = null;
      draft.parsed = parsed;
      if (mode === 'add') {
        if (parsed.listType) draft.listType = parsed.listType;
        if (fileName && !draft.listTitle) draft.listTitle = fileName.replace(/(?:[- ]videos)?\.\w+$/i, '');
      }
      render();
      $('[type="submit"]').focus({ preventScroll: true });
    }

    /* ----- Submit ----- */

    async function run(task) {
      if (busy) return;
      busy = true;
      error = null;
      const session = draft;
      render();
      try {
        const saved = await task();
        busy = false;
        if (session === draft && mode) close();
        onSaved(saved.channel, saved.message);
      } catch (err) {
        busy = false;
        if (session !== draft || !mode) return;
        if (err?.status === 401) return close();
        error = { code: err?.code || '', message: err?.message || 'Something went wrong. Try again.' };
        render();
      }
    }

    function onSubmit(e) {
      e.preventDefault();
      if (e.target.id === 'ch-create-form') return void submitLink(e.target);
      if (e.target.id === 'ch-import-form') return void submitImport();
      if (e.target.id === 'ch-links-form') return void submitLinks();
    }

    function submitLink(form) {
      draft.order = form.elements.order.value;
      draft.category = form.elements.category.value;
      const isList = Boolean(detectYoutubeList(draft.sourceUrl));
      const payload = {
        sourceUrl: draft.sourceUrl.trim(),
        title: draft.title.trim(),
        platform: isList || draft.platform === 'Auto' ? undefined : draft.platform,
        contentScope: isList ? undefined : effectiveScope(),
        category: draft.category,
        queueDirection: draft.order,
        batchUrlsText: isList ? '' : draft.batchUrlsText,
        targetLanguage: getTargetLanguage(),
      };
      return run(async () => {
        const { channel } = await api.createChannel(payload);
        return {
          channel,
          message: channel.alreadyFollowed ? `You already track ${channel.title}.` : `${channel.title} added to Study Radar.`,
        };
      });
    }

    function submitImport() {
      const videos = draft.parsed?.videos || [];
      if (!videos.length) return undefined;
      const payload = {
        channelId: target?.id,
        listType: draft.listType,
        title: draft.listType === 'custom' ? draft.listTitle.trim() : '',
        targetLanguage: getTargetLanguage(),
        videos,
      };
      return run(async () => {
        const { channel, addedCount } = await api.importList(payload);
        return {
          channel,
          message: addedCount ? `${plural(addedCount, 'video')} added to ${channel.title}.` : `${channel.title} is already up to date.`,
        };
      });
    }

    function submitLinks() {
      return run(async () => {
        const { channel, addedCount } = await api.addVideos(target.id, draft.links);
        return { channel, message: addedCount ? `${plural(addedCount, 'item')} added.` : 'Those links are already here.' };
      });
    }

    function addPreset(presetId) {
      return run(async () => {
        const { channel } = await api.addPreset(presetId);
        return { channel, message: `${channel.title} added.` };
      });
    }

    return { open, close, isOpen: () => Boolean(mode) };
  }

  global.FlaptapChannelsSourceSheet = { createController };
})(window);
