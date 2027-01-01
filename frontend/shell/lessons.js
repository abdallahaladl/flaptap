/* ==========================================================================
   LESSONS
   The learner's lessons, kept once for every page that shows them: Playroom,
   Speaking, Home and Settings. Also draws the lesson card and deletes lessons.
   ========================================================================== */
(function (global) {
  'use strict';

  const { t } = global.FlaptapI18n;
  const { escapeHtml, formatDuration } = global.FlaptapUtils;
  const shell = () => global.FlaptapShell;

  const PLATFORMS = {
    youtube: 'YouTube',
    tiktok: 'TikTok',
    instagram: 'Instagram',
    twitter: 'X',
    apple_podcasts: 'Apple Podcasts',
    podcast_rss: 'Podcast',
    vimeo: 'Vimeo',
    soundcloud: 'SoundCloud',
    ted: 'TED',
    loom: 'Loom',
    direct_audio: 'Audio',
    direct_video: 'Video',
    uploaded_audio: 'Upload',
    uploaded_video: 'Upload',
    other: 'Web',
  };

  let items = [];
  let loading = null;
  let isLoaded = false;

  const isMedia = (item) => item.track === 'playroom';
  const trackName = (track) =>
    t(track === 'street_talk' ? 'navDialogue' : track === 'phonetics' ? 'navPronunciation' : 'trackVideo');
  const platformOf = (item) => String(item.platform || (item.videoId ? 'youtube' : '')).toLowerCase();
  const sourceName = (item) => (isMedia(item) && PLATFORMS[platformOf(item)]) || trackName(item.track);
  const studioUrl = (item) => global.FlaptapPlayroom.url({ from: global.FlaptapRouter.getCurrentRoute().section, lessonId: item.id });
  const doneOf = (item) => ({
    done: Number(item.itemProgress?.doneItems) || 0,
    total: Number(item.itemProgress?.totalItems) || 0,
  });

  function announce() {
    shell().emit('flaptap:lessons-changed');
  }

  /** Reads the lessons once; `refresh` reads them again. */
  function load({ refresh = false } = {}) {
    if (!shell().state.user) {
      items = [];
      isLoaded = false;
      return Promise.resolve(items);
    }
    if (isLoaded && !refresh) return Promise.resolve(items);
    loading ||= shell()
      .apiFetch('/api/history', { method: 'GET' })
      .then((found) => {
        items = Array.isArray(found) ? found : [];
        isLoaded = true;
        announce();
        return items;
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  }

  /** Uploaded files have an id too. Only a YouTube one may be sent to YouTube. */
  const youtubePicture = (videoId) =>
    /^[\w-]{11}$/.test(videoId || '') ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';
  const pictureOf = (item) => item.thumbnailUrl || youtubePicture(item.videoId);

  function cardHtml(item) {
    const picture = pictureOf(item);
    const { done, total } = doneOf(item);
    const isDone = Boolean(item.isCompleted);
    const share = isDone ? 100 : total ? Math.round((done / total) * 100) : 0;
    const progress = isDone ? t('completedLabel') : done ? t('doneOfTotal', { done, total }) : '';
    return `
      <article class="lesson-card${isDone ? ' is-done' : ''}" data-lesson-id="${escapeHtml(item.id)}">
        <div class="lesson-card-media">
          ${
            isMedia(item) && picture
              ? `<img src="${escapeHtml(picture)}" alt="" loading="lazy" decoding="async" />`
              : `<span class="lesson-card-cover">${global.FlaptapIcon(item.track === 'phonetics' ? 'mouth' : item.track === 'street_talk' ? 'message-square' : 'audio-lines')}</span>`
          }
          ${Number(item.durationSeconds) > 0 ? `<span class="lesson-card-time ltr-num">${escapeHtml(formatDuration(item.durationSeconds))}</span>` : ''}
          ${share ? `<span class="lesson-card-bar"><span style="inline-size:${share}%"></span></span>` : ''}
        </div>
        <div class="lesson-card-body">
          <h3 class="lesson-card-title"><a href="${studioUrl(item)}" dir="auto">${escapeHtml(item.title)}</a></h3>
          <p class="lesson-card-meta">
            <span dir="auto">${escapeHtml([sourceName(item), item.creator].filter(Boolean).join(' · '))}</span>
            ${progress ? `<span class="lesson-card-progress">${escapeHtml(progress)}</span>` : ''}
          </p>
        </div>
        <button type="button" class="icon-action icon-action--sm lesson-card-delete" data-delete-lesson="${escapeHtml(item.id)}" aria-label="${escapeHtml(t('delete'))}: ${escapeHtml(item.title)}" title="${escapeHtml(t('delete'))}">${global.FlaptapIcon('trash')}</button>
      </article>`;
  }

  async function remove(id) {
    const lesson = items.find((item) => item.id === id);
    if (!lesson) return;
    await global.FlaptapConfirm.confirmAction({
      title: 'Delete this lesson?',
      message: 'Deletes the lesson with its transcript, analyses, translations, notes and progress. This cannot be undone.',
      detail: lesson.title,
      checkboxes: [
        { id: 'removeLinkedVocab', label: 'Also delete the words saved from it', checked: false },
        { id: 'cascadeLinkedNotes', label: 'Also delete its Phrase Miner guides', checked: false },
      ],
      confirmLabel: t('delete'),
      tone: 'danger',
      onConfirm: async (options = {}) => {
        await shell().apiFetch(`/api/lifecycle/purge/lesson/${encodeURIComponent(id)}`, {
          method: 'POST',
          body: JSON.stringify({
            removeLinkedVocab: Boolean(options.removeLinkedVocab),
            cascadeLinkedNotes: Boolean(options.cascadeLinkedNotes),
          }),
        });
        shell().purgeClientData({ feature: lesson.track || 'playroom', ids: [id] });
        if (options.removeLinkedVocab) shell().emit('flaptap:vocabulary-changed');
        void shell().refreshStats();
        shell().showToast('Lesson deleted');
      },
      onError: (error) => shell().showToast(error?.message || 'The lesson could not be deleted.'),
    });
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-delete-lesson]');
    if (button) void remove(button.dataset.deleteLesson);
  });

  global.addEventListener('flaptap:auth-changed', () => {
    items = [];
    isLoaded = false;
    void load().catch(() => {});
    announce();
  });
  global.addEventListener('flaptap:data-purged', ({ detail }) => {
    const about = ['all', 'lessons', 'playroom', 'street_talk', 'phonetics'];
    if (shell().state.user && (detail.resetAll || about.includes(detail.feature))) void load({ refresh: true }).catch(() => {});
  });

  global.FlaptapLessons = {
    load,
    remove,
    cardHtml,
    pictureOf,
    youtubePicture,
    isMedia,
    trackName,
    platformOf,
    sourceName,
    studioUrl,
    doneOf,
    all: () => items,
    isLoaded: () => isLoaded,
  };
})(window);
