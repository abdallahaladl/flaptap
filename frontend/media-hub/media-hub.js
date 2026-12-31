/* ==========================================================================
   MEDIA HUB
   Turns a link or a file into a lesson, and lists every lesson.
   ========================================================================== */
(function (global) {
  'use strict';

  const Shell = global.FlaptapShell;
  const Lessons = global.FlaptapLessons;
  const { t, apiFetch, showToast, requireAuth } = Shell;
  const { choose } = global.FlaptapWidgets;
  const byId = (id) => document.getElementById(id);

  const PACING_KEY = 'flaptap_media_hub_pacing';
  const PAGE_SIZE = 24;
  const MAX_FILE_BYTES = 120 * 1024 * 1024;
  const SOURCES = {
    youtube: ['youtube'],
    podcast: ['apple_podcasts', 'podcast_rss', 'soundcloud', 'direct_audio'],
    social: ['tiktok', 'instagram', 'twitter', 'vimeo', 'ted', 'loom', 'direct_video', 'other'],
    uploaded: ['uploaded_audio', 'uploaded_video'],
  };

  const filters = { track: 'all', platform: 'all', status: 'all', query: '', page: 1 };
  let file = null;
  let knownLesson = null;
  let pagination = null;

  /* ---------- Opening a source -------------------------------------------- */

  const pacing = () => (localStorage.getItem(PACING_KEY) === 'normal' ? 'normal' : 'short');

  function setPacing(value) {
    localStorage.setItem(PACING_KEY, value);
    choose(byId('lessons-pacing-group').querySelectorAll('[data-pacing]'), (b) => b.dataset.pacing === value, 'aria-checked');
  }

  function showInput(name) {
    choose(document.querySelectorAll('[data-lessons-input]'), (tab) => tab.dataset.lessonsInput === name, 'aria-selected');
    document.querySelectorAll('[data-lessons-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.lessonsPanel !== name;
    });
  }

  function openLink(event) {
    event.preventDefault();
    const input = byId('youtube-url-input');
    const url = input.value.trim();
    if (!url) return input.focus();
    const query = new URLSearchParams({ url, pacing: pacing() });
    if (knownLesson && byId('force-reextract-checkbox').checked) query.set('force', '1');
    const href = `/studio?${query}`;
    if (requireAuth({ type: 'navigate', href })) global.location.assign(href);
  }

  function setFile(chosen) {
    if (chosen && chosen.size > MAX_FILE_BYTES) {
      showToast('This file is larger than 120 MB. Choose a smaller one.');
      return;
    }
    file = chosen || null;
    byId('lessons-upload-status').hidden = true;
    byId('lessons-file-selected').hidden = !file;
    byId('lessons-file-selected').textContent = file ? `${file.name} (${(file.size / 1048576).toFixed(1)} MB)` : '';
  }

  async function upload() {
    if (!file) return byId('lessons-file-input').click();
    if (!requireAuth({ type: 'upload_lesson' })) return;
    const status = byId('lessons-upload-status');
    const button = byId('upload-lesson-btn');
    const say = (text, isError = false) => {
      status.hidden = false;
      status.classList.toggle('is-error', isError);
      status.textContent = text;
    };
    button.disabled = true;
    say(`Uploading "${file.name}"...`);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('pacingMode', pacing());
      const res = await fetch('/api/tracks/media-hub/upload', { method: 'POST', body: form, credentials: 'same-origin' });
      const lesson = await res.json().catch(() => ({}));
      if (!res.ok || !lesson.id) throw new Error(lesson.message || `The upload failed (${res.status}).`);
      global.location.assign(Lessons.studioUrl(lesson));
    } catch (error) {
      say(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  let lookup = 0;
  /** Says so when the pasted link is already a lesson. */
  function checkKnownLink(url) {
    clearTimeout(lookup);
    knownLesson = null;
    byId('url-cache-banner').hidden = true;
    byId('force-reextract-checkbox').checked = false;
    if (!Shell.state.user || !/^https?:\/\/\S+\.\S+/.test(url)) return;
    lookup = setTimeout(async () => {
      try {
        const found = await apiFetch(`/api/tracks/media-hub/check-existing?url=${encodeURIComponent(url)}`, { method: 'GET' });
        if (!found.exists || !found.id || byId('youtube-url-input').value.trim() !== url) return;
        knownLesson = found;
        byId('url-cache-title').textContent = found.title || '';
        byId('url-cache-banner').hidden = false;
      } catch {}
    }, 280);
  }

  function showInputActions() {
    const hasText = Boolean(byId('youtube-url-input').value.trim());
    byId('lessons-paste-btn').hidden = hasText;
    byId('lessons-clear-url-btn').hidden = !hasText;
  }

  function setUrl(value) {
    const input = byId('youtube-url-input');
    input.value = value;
    input.focus();
    showInputActions();
    checkKnownLink(value.trim());
  }

  /* ---------- Lessons ----------------------------------------------------- */

  function matches(item) {
    const { done } = Lessons.doneOf(item);
    if (filters.track !== 'all' && item.track !== filters.track && !(filters.track === 'media_hub' && Lessons.isMedia(item))) return false;
    if (filters.platform !== 'all' && !SOURCES[filters.platform].includes(Lessons.platformOf(item))) return false;
    if (filters.status === 'done' && !item.isCompleted) return false;
    if (filters.status === 'progress' && (item.isCompleted || !done)) return false;
    if (filters.status === 'reviewed' && item.reviewStatus !== 'ready') return false;
    if (filters.status === 'pending' && item.reviewStatus === 'ready') return false;
    const query = filters.query.trim().toLowerCase();
    return !query || `${item.title} ${item.creator} ${item.sourceUrl}`.toLowerCase().includes(query);
  }

  function render() {
    const isGuest = !Shell.state.user;
    const all = Lessons.all();
    const found = all.filter(matches);
    const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
    filters.page = Math.min(pages, filters.page);
    const shown = found.slice((filters.page - 1) * PAGE_SIZE, filters.page * PAGE_SIZE);

    byId('library-auth-gate-card').hidden = !isGuest;
    byId('library-toolbar').hidden = !all.length;
    byId('library-count-label').textContent = isGuest || !Lessons.isLoaded() ? '' : String(found.length);
    byId('library-empty-state').hidden = isGuest || !Lessons.isLoaded() || all.length > 0;
    byId('history-grid').innerHTML =
      all.length && !found.length ? `<p class="list-note">${t('noMatches')}</p>` : shown.map(Lessons.cardHtml).join('');
    pagination.render({
      page: filters.page,
      pageSize: PAGE_SIZE,
      total: found.length,
      totalPages: pages,
      itemsCount: shown.length,
      visible: pages > 1,
    });
  }

  function filterBy(change) {
    Object.assign(filters, change, { page: 1 });
    render();
  }

  /* ---------- Page -------------------------------------------------------- */

  function bind() {
    const input = byId('youtube-url-input');
    const dropzone = byId('lessons-dropzone');
    const picker = byId('lessons-file-input');

    pagination = global.FlaptapPagination.createBar({
      barId: 'library-pagination',
      ariaLabel: 'Lesson pages',
      onPageChange: (page) => {
        filters.page = page;
        render();
        byId('library-toolbar').scrollIntoView({ block: 'start' });
      },
    });

    byId('video-lesson-form').addEventListener('submit', openLink);
    input.addEventListener('input', () => {
      showInputActions();
      checkKnownLink(input.value.trim());
    });
    byId('lessons-paste-btn').addEventListener('click', async () => {
      const text = await global.FlaptapUtils.readClipboardText();
      if (text?.trim()) setUrl(text.trim());
      else input.focus();
    });
    byId('lessons-clear-url-btn').addEventListener('click', () => setUrl(''));
    byId('open-cached-lesson-btn').addEventListener('click', () => global.location.assign(Lessons.studioUrl(knownLesson)));
    document.querySelectorAll('[data-lessons-input]').forEach((tab) => {
      tab.addEventListener('click', () => showInput(tab.dataset.lessonsInput));
    });
    byId('lessons-pacing-group').addEventListener('click', (event) => {
      const button = event.target.closest('[data-pacing]');
      if (button) setPacing(button.dataset.pacing);
    });

    dropzone.addEventListener('click', () => picker.click());
    ['dragover', 'dragleave', 'drop'].forEach((type) => {
      dropzone.addEventListener(type, (event) => {
        event.preventDefault();
        dropzone.classList.toggle('is-dragover', type === 'dragover');
        if (type === 'drop' && event.dataTransfer.files[0]) setFile(event.dataTransfer.files[0]);
      });
    });
    picker.addEventListener('change', () => picker.files[0] && setFile(picker.files[0]));
    byId('upload-lesson-btn').addEventListener('click', () => void upload());

    byId('library-track-filter').addEventListener('click', (event) => {
      const pill = event.target.closest('[data-filter]');
      if (!pill) return;
      choose(byId('library-track-filter').children, (b) => b === pill);
      filterBy({ track: pill.dataset.filter });
    });
    byId('library-platform-filter').addEventListener('change', (event) => filterBy({ platform: event.target.value }));
    byId('library-status-filter').addEventListener('change', (event) => filterBy({ status: event.target.value }));
    byId('library-search-input').addEventListener('input', (event) => filterBy({ query: event.target.value }));
    ['flaptap:lessons-changed', 'flaptap:ui-lang-changed'].forEach((name) => global.addEventListener(name, render));
    setPacing(pacing());
    showInputActions();
  }

  Shell.feature('media-hub', {
    async open() {
      if (!pagination) bind();
      render();
      await Lessons.load();
    },
    resume(action) {
      if (action.type !== 'upload_lesson') return;
      showInput('upload');
      if (file) return upload();
      showToast('Choose your file to continue.');
    },
  });
})(window);
