/* ==========================================================================
   CONTENT MAX — ADD
   One field for everything: a link, a handle, a copied YouTube page, a Takeout
   file or many links. What was found unfolds right under the field.
   ========================================================================== */
(function (global) {
  'use strict';

  const P = global.FlaptapContentMaxParts;
  const api = global.FlaptapContentMaxApi;
  const parser = global.FlaptapListImport;
  const { esc, text, icon, number, plural } = P;

  const PENDING_KEY = 'flaptap_max_pending';
  const FIRST_ROWS = 5;
  const MAX_FILE_BYTES = 12 * 1024 * 1024;
  const commandKey = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+';

  const COPY = {
    label: 'Paste a YouTube channel, playlist, course, video or any feed',
    labelShort: 'Paste a YouTube link or feed',
    paste: 'Paste',
    clear: 'Clear',
    find: 'Find',
    privateHint: 'Add a private list, like Watch Later',
    looking: 'Looking it up',
    gate: 'Sign in to follow this and keep your place.',
    playlists: 'Playlists and courses',
    showMore: (n) => `Show ${n} more`,
    moreLater: 'This channel has more. You can see them all after you follow it.',
    follow: (n) => (n > 1 ? `Follow ${n}` : 'Follow'),
    following: 'Following',
    busy: 'One moment',
    followed: (sources) => (sources.length === 1 ? `Following ${sources[0].title}` : `Following ${sources.length} more`),
    notFollowed: 'These could not be followed:',
    nothingToFollow: 'There is nothing to follow here yet.',
    open: 'Open in studio',
    save: 'Save for later',
    saved: 'Saved for later',
    video: { video: 'Video', short: 'Short' },
    listFound: (n) => `${plural(n, 'video')} found`,
    andMore: (n) => `and ${number(n)} more`,
    listName: 'Name this list',
    listTypes: { watch_later: 'Watch Later', liked: 'Liked videos' },
    privateTitle: 'Private lists take one more step',
    privateBody: 'Only you can see this list, so its link does not open here. Copy the page instead. You never share your password.',
    privateSteps: [
      'Open the list on YouTube and scroll to the end, so every video loads.',
      `Select the whole page and copy it: ${commandKey}A, then ${commandKey}C.`,
      'Come back and paste it in the field above.',
    ],
    privatePhone: 'On a phone: set the playlist to Unlisted in YouTube and paste its link. It then also updates by itself.',
    file: 'Choose a Takeout file',
    emptyFile: 'No YouTube videos were found in that file. Choose the CSV of one playlist from the Takeout playlists folder.',
    largeFile: 'That file is too large to be a YouTube list.',
    offline: 'You are offline. Connect and try again.',
  };

  /** A copied page, a Takeout file or several links. One link alone is not a list. */
  function readList({ html = '', text: plain = '' }) {
    const parsed = parser.parse({ html, text: plain });
    return parsed.videos.length > 1 ? parsed : null;
  }

  const looksLikeLink = (value) => /^(?:https?:\/\/|www\.|@[\w.-]{2,})\S*$/i.test(value) || /^[\w-]+(?:\.[\w-]+)+\/\S*$/.test(value);

  /** /shorts, /streams and so on name the part of a channel the person was looking at. */
  function firstChoice(url, options) {
    if (/\/(?:playlists|courses|podcasts)\/?(?:[?#]|$)/i.test(url)) return undefined;
    const part = /\/(shorts|streams|live)\/?(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
    const wanted = { shorts: 'shorts', streams: 'live', live: 'live' }[part] || 'videos';
    const free = options.filter((option) => !option.followedId && option.count !== 0);
    return free.find((option) => option.key === wanted) || free[0];
  }

  /** @param {{ onFollowed: (sources: object[]) => void }} hooks */
  function create({ onFollowed }) {
    let host = null;
    let panel = { state: 'closed' };
    let request = 0;

    const field = () => host.querySelector('.command-input');
    const panelHost = () => host.querySelector('.cm-found');

    /* ---- Drawing ---- */

    function mount(into) {
      host = into;
      const short = global.matchMedia('(max-width: 640px)').matches;
      host.innerHTML = `
        <form class="command-form" novalidate>
          <div class="command-input-wrap">
            ${icon('link')}
            <input class="command-input" type="text" inputmode="url" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false"
              placeholder="${esc(short ? COPY.labelShort : COPY.label)}" aria-label="${esc(COPY.label)}">
            <button type="button" class="apple-input-action" data-act="paste">${text(COPY.paste)}</button>
            <button type="button" class="apple-input-clear" data-act="clear" aria-label="${COPY.clear}" hidden>${icon('x')}</button>
          </div>
          <button type="submit" class="btn-vox apple-cta-pill" hidden>${text(COPY.find)}</button>
        </form>
        <div class="cm-found" aria-live="polite"></div>`;
      draw();
    }

    function syncField() {
      const filled = Boolean(field().value.trim());
      host.querySelector('[data-act="paste"]').hidden = filled;
      host.querySelector('[data-act="clear"]').hidden = !filled;
      // Once something was found, its own button is the next step.
      host.querySelector('[type="submit"]').hidden = !filled || !['closed', 'message'].includes(panel.state);
    }

    function setField(value) {
      field().value = value;
      syncField();
    }

    function show(next) {
      panel = next;
      draw();
    }

    function draw() {
      const views = { closed: closedHtml, busy: busyHtml, message: messageHtml, private: privateHtml, video: videoHtml, choose: chooseHtml, list: listHtml };
      P.swap(panelHost(), views[panel.state]());
      syncField();
    }

    const closedHtml = () => `<button type="button" class="cm-quiet" data-act="private">${text(COPY.privateHint)}</button>`;
    const busyHtml = () => `<p class="cm-status"><span class="cm-spin" aria-hidden="true"></span>${text(COPY.looking)}</p>`;
    const messageHtml = () => `<p class="cm-status" role="alert">${text(panel.message)}</p>`;

    const headHtml = ({ title, byline, picture }) => `
      <header class="cm-found-head">
        ${picture}
        <div class="cm-text"><strong>${text(title)}</strong><p>${text(byline)}</p></div>
      </header>`;

    function actionHtml(act, label, { className = 'btn-vox', disabled = false } = {}) {
      return `<button type="button" class="${className}" data-act="${act}"${disabled || panel.busy ? ' disabled' : ''}>${text(panel.busy === act ? COPY.busy : label)}</button>`;
    }

    function privateHtml() {
      return `
        <div class="cm-private">
          <strong>${text(COPY.privateTitle)}</strong>
          <p>${text(panel.message || COPY.privateBody)}</p>
          <ol>${COPY.privateSteps.map((step) => `<li>${text(step)}</li>`).join('')}</ol>
          <p>${text(COPY.privatePhone)}</p>
          ${panel.error ? `<p class="cm-warn" role="alert">${text(panel.error)}</p>` : ''}
          <label class="btn-secondary"><input type="file" class="visually-hidden" accept=".csv,.txt,.html,.htm">${text(COPY.file)}</label>
        </div>`;
    }

    function videoHtml() {
      const { found } = panel;
      const videoId = parser.parseVideoLink(found.url)?.videoId || '';
      return `
        ${headHtml({
          title: found.title,
          byline: [COPY.video[found.kind], found.creator].filter(Boolean).join(' by '),
          picture: `<span class="cm-thumb is-small">${P.thumbImage('', videoId)}</span>`,
        })}
        <div class="cm-actions">
          <a class="btn-vox" href="${text(global.FlaptapPlayroom.url({ from: 'content-max', url: found.url }))}">${text(COPY.open)}</a>
          ${actionHtml('save', COPY.save, { className: 'btn-secondary' })}
        </div>`;
    }

    function optionHtml({ key, label, count, followedId }) {
      const id = `o:${key}`;
      const words = `${text(label)}${count == null ? '' : `<span>${number(count)}</span>`}`;
      return followedId
        ? `<li data-id="${esc(id)}"><a class="cm-option" href="${P.sourceHref(followedId)}" data-act="open">${words}<em>${text(COPY.following)}</em></a></li>`
        : `<li data-id="${esc(id)}"><button type="button" class="cm-option" data-act="pick" aria-pressed="${panel.picked.has(id)}">${words}</button></li>`;
    }

    function collectionHtml(item) {
      const id = `c:${item.listId}`;
      const about = [P.COPY.kinds[item.kind], item.count == null ? '' : plural(item.count, 'video')].filter(Boolean).join(', ');
      const words = `<span class="cm-thumb is-small">${P.thumbImage(item.thumbnailUrl)}</span><span class="cm-text"><strong>${text(item.title)}</strong><span>${text(about)}</span></span>`;
      return item.followedId
        ? `<li data-id="${esc(id)}"><a class="cm-pick" href="${P.sourceHref(item.followedId)}" data-act="open">${words}<em>${text(COPY.following)}</em></a></li>`
        : `<li data-id="${esc(id)}"><button type="button" class="cm-pick" role="checkbox" aria-checked="${panel.picked.has(id)}" data-act="pick">${words}<span class="cm-mark">${icon('check')}</span></button></li>`;
    }

    function chooseHtml() {
      const { found, picked, all, failed = [] } = panel;
      const { options, collections } = found;
      const only = options.length === 1 && !collections.length ? options[0] : null;
      const shown = all ? collections : collections.slice(0, FIRST_ROWS);
      const rest = collections.length - shown.length;
      const kind = P.COPY.kinds[found.kind] || P.COPY.kinds.feed;
      const byline = [found.creator && found.creator !== found.title ? `${kind} by ${found.creator}` : kind, only?.count ? plural(only.count, 'video') : ''];
      const follow = only?.followedId
        ? `<a class="btn-secondary" href="${P.sourceHref(only.followedId)}" data-act="open">${text(COPY.following)}</a>`
        : actionHtml('follow', COPY.follow(picked.size), { disabled: !picked.size });
      return `
        ${headHtml({ title: found.title, byline: byline.filter(Boolean).join(', '), picture: P.avatar({ ...found, square: found.kind !== 'channel' }) })}
        ${!only && options.length ? `<ul class="cm-options">${options.map(optionHtml).join('')}</ul>` : ''}
        ${shown.length ? `<h2 class="cm-label">${text(COPY.playlists)}</h2><ul class="cm-picks">${shown.map(collectionHtml).join('')}</ul>` : ''}
        ${rest > 0 ? `<button type="button" class="cm-quiet" data-act="showAll">${text(COPY.showMore(rest))}</button>` : ''}
        ${rest <= 0 && found.hasMoreCollections ? `<p class="cm-status">${text(COPY.moreLater)}</p>` : ''}
        ${failed.length ? `<div class="cm-warn" role="alert">${text(COPY.notFollowed)}<ul>${failed.map((item) => `<li>${text(item.message)}</li>`).join('')}</ul></div>` : ''}
        ${options.length || collections.length ? `<div class="cm-actions">${follow}</div>` : `<p class="cm-status">${text(found.message || COPY.nothingToFollow)}</p>`}`;
    }

    function listHtml() {
      const { list, name } = panel;
      const known = COPY.listTypes[list.listType];
      const found = COPY.listFound(list.videos.length);
      const titles = list.videos.filter((video) => video.title).slice(0, 3);
      const rest = titles.length ? list.videos.length - titles.length : 0;
      return `
        ${headHtml({ title: known || found, byline: known ? found : P.COPY.kinds.list, picture: P.avatar({ title: known || P.COPY.kinds.list, square: true }) })}
        ${titles.length ? `<ol class="cm-preview">${titles.map((video) => `<li>${text(video.title)}</li>`).join('')}</ol>` : ''}
        ${rest ? `<p class="cm-status">${text(COPY.andMore(rest))}</p>` : ''}
        ${known ? '' : `<input class="cm-field" name="list" maxlength="160" autocomplete="off" aria-label="${COPY.listName}" placeholder="${COPY.listName}" value="${esc(name)}">`}
        <div class="cm-actions">${actionHtml('import', COPY.follow(1))}</div>`;
    }

    /* ---- Finding ---- */

    const signedIn = () =>
      global.FlaptapWorkspace.requireAuthBeforeAction({ type: 'section', section: 'content-max' }, COPY.gate);

    async function find(value) {
      const url = value.trim();
      if (!url) return void close();
      const list = readList({ text: url });
      if (list) return void show({ state: 'list', list, name: '' });
      if (!global.FlaptapWorkspace.getUser()) sessionStorage.setItem(PENDING_KEY, url);
      if (!signedIn()) return undefined;
      const mine = (request += 1);
      show({ state: 'busy' });
      try {
        const { inspection } = await api.inspect(url);
        if (mine === request) show(viewOf({ options: [], collections: [], ...inspection }, url));
      } catch (error) {
        if (mine === request) show({ state: 'message', message: navigator.onLine ? error.message : COPY.offline });
      }
      return undefined;
    }

    function viewOf(found, typed) {
      if (found.kind === 'private_list') return { state: 'private', message: found.message };
      if (found.kind === 'unsupported') return { state: 'message', message: found.message };
      if (COPY.video[found.kind]) return { state: 'video', found };
      const first = firstChoice(typed, found.options);
      return { state: 'choose', found, all: false, picked: new Set(first ? [`o:${first.key}`] : []) };
    }

    /** Row id → what the server needs to follow it. */
    function followable({ found }) {
      const direct = found.options.map(({ key }) => [
        `o:${key}`,
        { url: found.url, kind: found.kind, title: found.title, ...(['list', 'feed'].includes(key) ? {} : { scope: key }) },
      ]);
      return new Map([...direct, ...found.collections.map(({ listId, url, kind, title }) => [`c:${listId}`, { url, kind, title }])]);
    }

    async function followPicked() {
      const items = followable(panel);
      const { sources, failed = [] } = await api.follow([...panel.picked].map((id) => items.get(id)));
      const urls = new Set(failed.map((item) => item.url));
      return { sources, failed, picked: new Set([...panel.picked].filter((id) => urls.has(items.get(id).url))) };
    }

    const saveVideo = async () => {
      const { url, kind, title } = panel.found;
      return { ...(await api.follow([{ url, kind, title }])), message: COPY.saved };
    };

    const importList = async () => {
      const { list, name } = panel;
      const { source } = await api.importList({ listType: list.listType || 'custom', title: name.trim(), videos: list.videos });
      return { sources: [source] };
    };

    /** The button says it is working; the panel closes when all is done and stays when something failed. */
    async function run(act, work) {
      if (panel.busy || !signedIn()) return;
      const session = panel;
      session.busy = act;
      draw();
      try {
        const { sources, message, failed = [], picked } = await work();
        session.busy = '';
        if (sources.length) {
          P.toast(message || COPY.followed(sources));
          onFollowed(sources);
        }
        if (panel !== session) return;
        if (failed.length && picked) show({ ...session, failed, picked });
        else if (failed.length) show({ state: 'message', message: failed[0].message });
        else close({ clear: true });
      } catch (error) {
        session.busy = '';
        P.toast(error.message);
        if (panel === session) draw();
      }
    }

    function close({ clear = false } = {}) {
      request += 1;
      const inside = panelHost().contains(document.activeElement);
      if (clear) field().value = '';
      if (inside) field().focus({ preventScroll: true });
      show({ state: 'closed' });
    }

    /* ---- Paste, drop, files ---- */

    /** True when the pasted or dropped content was a whole list. */
    function take(content, name = '') {
      const list = readList(content);
      if (list) show({ state: 'list', list, name });
      return Boolean(list);
    }

    async function pasteFromClipboard() {
      let html = '';
      try {
        const [item] = await navigator.clipboard.read();
        if (item?.types.includes('text/html')) html = await (await item.getType('text/html')).text();
      } catch {
        /* Not every browser gives the rich copy; the plain text below is enough for links. */
      }
      const plain = await global.FlaptapUtils.readClipboardText();
      if (take({ html, text: plain })) return;
      if (!plain) return void field().focus();
      setField(plain.slice(0, 2000));
      await find(plain);
    }

    async function takeFile(file) {
      if (file.size > MAX_FILE_BYTES) return void show({ state: 'private', error: COPY.largeFile });
      const content = await file.text();
      const name = file.name.replace(/(?:[- ]videos)?\.\w+$/i, '');
      const isPage = /\.html?$/i.test(file.name);
      if (!take({ html: isPage ? content : '', text: content }, name)) show({ state: 'private', error: COPY.emptyFile });
      return undefined;
    }

    function onPaste(event) {
      if (event.target !== field()) return;
      const plain = event.clipboardData.getData('text/plain').trim();
      if (take({ html: event.clipboardData.getData('text/html'), text: plain })) event.preventDefault();
      else if (looksLikeLink(plain)) setTimeout(() => void find(field().value));
    }

    function onDrop(event) {
      event.preventDefault();
      host.classList.remove('is-over');
      const { dataTransfer } = event;
      if (dataTransfer.files[0]) return void takeFile(dataTransfer.files[0]);
      const plain = dataTransfer.getData('text/plain').trim();
      if (take({ html: dataTransfer.getData('text/html'), text: plain }) || !plain) return undefined;
      setField(plain);
      return void find(plain);
    }

    const actions = {
      paste: () => void pasteFromClipboard(),
      clear: () => {
        close({ clear: true });
        field().focus();
      },
      private: () => show({ state: 'private' }),
      pick: (button) => {
        const { id } = button.closest('[data-id]').dataset;
        if (!panel.picked.delete(id)) panel.picked.add(id);
        draw();
      },
      showAll: () => {
        const next = `c:${panel.found.collections[FIRST_ROWS].listId}`;
        panel.all = true;
        draw();
        panelHost().querySelector(`[data-id="${CSS.escape(next)}"] :is(a, button)`)?.focus({ preventScroll: true });
      },
      follow: () => void run('follow', followPicked),
      save: () => void run('save', saveVideo),
      import: () => void run('import', importList),
    };

    function listen() {
      host.addEventListener('paste', onPaste);
      host.addEventListener('drop', onDrop);
      host.addEventListener('input', (e) => {
        if (e.target === field()) close();
        else if (e.target.name === 'list') panel.name = e.target.value;
      });
      host.addEventListener('change', (e) => e.target.files?.[0] && void takeFile(e.target.files[0]));
      host.addEventListener('submit', (e) => {
        e.preventDefault();
        void find(field().value);
      });
      host.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && panel.state !== 'closed') close();
        if (e.key === 'Enter' && e.target.name === 'list') actions.import();
      });
      host.addEventListener('dragover', (e) => {
        e.preventDefault();
        host.classList.add('is-over');
      });
      host.addEventListener('dragleave', (e) => !host.contains(e.relatedTarget) && host.classList.remove('is-over'));
    }

    return {
      actions,
      mount(into) {
        panel = { state: 'closed' };
        mount(into);
        listen();
      },
      /** Picks up the link that was pasted before signing in. */
      resume() {
        const url = sessionStorage.getItem(PENDING_KEY);
        if (!url) return;
        sessionStorage.removeItem(PENDING_KEY);
        setField(url);
        void find(url);
      },
    };
  }

  global.FlaptapContentMaxAdd = { create, readList };
})(window);
