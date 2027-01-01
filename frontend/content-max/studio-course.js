/* ==========================================================================
   CONTENT MAX — COURSE CONTROLS IN THE STUDIO
   When a video was opened from Content Max, the top bar shows its place in
   the list: previous, list, next, done. The studio itself stays the same.
   ========================================================================== */
(function (global) {
  'use strict';

  const END_KEY = 'flaptap_course_end';
  const PAGE_SIZE = 50;
  const YT_ENDED = 0;
  /** A saved spot this close to either end is not worth jumping to. */
  const RESUME_EDGE_SEC = 5;

  const COPY = {
    previous: 'Previous video (J)',
    next: 'Next video (K)',
    done: 'Done, go to the next video (U)',
    undo: 'Mark as not done (U)',
    list: 'Videos in this list',
    earlier: 'Show earlier videos',
    later: 'Show more videos',
    finished: 'That was the last video in this list',
    fresh: 'New',
    getTitle: 'Study this video line by line',
    getHelp: 'Get its transcript to shadow, translate and save words. You can also just watch.',
    getAction: 'Get transcript',
    getting: 'Getting transcript',
  };

  const END_CHOICES = [
    { id: 'stay', icon: 'flow-pause', label: 'Stop', help: 'Stay on this video' },
    { id: 'next', icon: 'next', label: 'Play the next video', help: 'Keep going through the list' },
    { id: 'repeat', icon: 'repeat', label: 'Repeat this video', help: 'Good for Shorts' },
  ];

  const el = (id) => document.getElementById(id);
  const { escapeHtml, formatDuration } = global.FlaptapUtils;
  const icon = (name) => global.FlaptapIcon(name);
  const api = () => global.FlaptapContentMaxApi;
  const toast = (message) => global.FlaptapStudioBridge?.showToast(message);

  const course = { source: null, video: null, previous: null, next: null };
  const list = { videos: [], first: 1, last: 1, pages: 1 };
  let busy = false;

  const isOpen = () => Boolean(course.video);
  const endAction = () => {
    const saved = localStorage.getItem(END_KEY);
    return END_CHOICES.some((choice) => choice.id === saved) ? saved : 'stay';
  };

  /* ---- Opening ---- */

  function resumeAt({ positionSeconds, durationSeconds, status }) {
    const inside = positionSeconds > RESUME_EDGE_SEC && positionSeconds < durationSeconds - RESUME_EDGE_SEC;
    return status === 'progress' && inside ? positionSeconds : 0;
  }

  async function fetchLesson(id) {
    try {
      return await api().getLesson(id);
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  /** Resolves a row to what the studio can show: its lesson when there is one, otherwise the plain video. */
  async function load(rowId) {
    const opened = await api().openVideo(rowId);
    const lesson = opened.video.lessonId ? await fetchLesson(opened.video.lessonId) : null;
    Object.assign(course, { source: opened.source, video: opened.video, previous: opened.previous, next: opened.next });
    const item = lesson || { ...opened.preview, studyNotes: opened.video.notes };
    return { item, startAt: resumeAt(opened.video) };
  }

  function writeUrl(item) {
    const url = new URL(global.location.href);
    ['url', 'id', 't', 'force', 'pacing', 'autoreview'].forEach((key) => url.searchParams.delete(key));
    if (item.id) url.searchParams.set('id', item.id);
    url.searchParams.delete('plus');
    url.searchParams.set('video', course.video.id);
    global.history.replaceState({}, '', url);
  }

  /** Shorts are for watching first; longer videos are for studying, so their transcript loads by itself. */
  function wantsTranscript(item) {
    return !item.id && !course.video.isShort;
  }

  function afterShown(item) {
    writeUrl(item);
    render();
    // A video opened from its list, or from a bare link, leads back to that list.
    if (['content-max', 'playroom'].includes(global.FlaptapPlayroom.arrival().from)) {
      global.FlaptapStudioBridge.setBack({ path: `/max/${encodeURIComponent(course.source.id)}`, title: course.source.title });
    }
    if (wantsTranscript(item)) void getTranscript({ quiet: true });
  }

  async function start(rowId) {
    const { item, startAt } = await load(rowId);
    global.FlaptapStudioBridge.showItem(item, { startAt });
    afterShown(item);
  }

  async function go(target, { play = true } = {}) {
    if (!target) return toast(COPY.finished);
    if (busy) return undefined;
    busy = true;
    try {
      await global.FlaptapWatchTracker.flush();
      const { item, startAt } = await load(target.id);
      if (global.FlaptapStudioBridge.canSwitchTo(item)) {
        global.FlaptapStudioBridge.showItem(item, { startAt, play });
        afterShown(item);
      } else {
        const { from } = global.FlaptapPlayroom.arrival();
        global.location.href = global.FlaptapPlayroom.url({ from, lessonId: item.id, url: course.video.url, video: course.video.id });
      }
    } catch (error) {
      toast(error.message);
    } finally {
      busy = false;
    }
    return undefined;
  }

  /* ---- Transcript on request ---- */

  async function getTranscript({ quiet = false } = {}) {
    const { id: rowId, url, title } = course.video;
    const { creator } = global.FlaptapStudioBridge.getItem();
    const button = document.querySelector('[data-course-act="transcript"]');
    if (button) Object.assign(button, { disabled: true, textContent: COPY.getting });
    try {
      const lesson = await api().createLesson({ url, title, creator, pacingMode: global.FlaptapStudioBridge.getPacingMode() });
      await api().updateVideo(rowId, { lessonId: lesson.id });
      if (course.video.id !== rowId) return;
      course.video.lessonId = lesson.id;
      if (course.video.notes && !lesson.studyNotes) {
        await api().saveLessonNotes(lesson.id, course.video.notes);
        lesson.studyNotes = course.video.notes;
      }
      global.FlaptapStudioBridge.showTranscript(lesson);
      writeUrl(lesson);
    } catch (error) {
      if (!quiet) toast(error.message);
      if (button?.isConnected) Object.assign(button, { disabled: false, textContent: COPY.getAction });
    }
  }

  /** The studio asks for this when a video has no lesson yet. */
  function emptyTranscriptHtml() {
    return `
      <div class="course-empty">
        <h2>${COPY.getTitle}</h2>
        <p>${COPY.getHelp}</p>
        <button type="button" class="btn-vox btn-sm" data-course-act="transcript">${COPY.getAction}</button>
      </div>`;
  }

  /** Notes on a video that has no lesson yet. */
  async function saveNotes(notes) {
    await api().updateVideo(course.video.id, { notes });
    course.video.notes = notes;
  }

  /* ---- Done ---- */

  async function setDone(video, done) {
    const result = await api().setDone(video.id, done);
    course.source.totals = result.totals;
    [course.video, course.previous, course.next, ...list.videos].forEach((entry) => {
      if (entry?.id === video.id) Object.assign(entry, result.video);
    });
    render();
    global.FlaptapPopup.sync();
  }

  async function toggleDone() {
    const { video } = course;
    const done = video.status !== 'done';
    global.FlaptapCheck.setState(el('course-done'), done, { label: done ? COPY.undo : COPY.done });
    try {
      await setDone(video, done);
      if (done && course.next) await go(course.next);
      else if (done) toast(COPY.finished);
    } catch (error) {
      render();
      toast(error.message);
    }
  }

  /* ---- The controls ---- */

  function render() {
    const { source, video } = course;
    const done = video.status === 'done';
    el('course-bar').hidden = false;
    el('course-place').innerHTML = `${icon('list')}<span class="ltr-num">${video.order} / ${source.totals.videos}</span>`;
    el('course-place').title = `${source.title}: ${source.totals.done} of ${source.totals.videos} done`;
    el('course-bar').style.setProperty('--done', source.totals.completionPct / 100);
    el('course-previous').disabled = !course.previous;
    el('course-next').disabled = !course.next;
    global.FlaptapCheck.setState(el('course-done'), done, { label: done ? COPY.undo : COPY.done });
  }

  /* ---- The list ---- */

  function rowHtml(video) {
    const current = video.id === course.video.id;
    const done = video.status === 'done';
    const share = done ? 100 : video.watchedPct;
    return `
      <li class="course-row${current ? ' is-current' : ''}">
        <button type="button" class="course-open" data-course-open="${escapeHtml(video.id)}"${current ? ' aria-current="true"' : ''}>
          <span class="course-thumb${video.isShort ? ' is-tall' : ''}">
            <img src="${escapeHtml(video.thumbnailUrl)}" alt="" loading="lazy" />
            <i style="--w:${share}%"></i>
          </span>
          <span class="course-text">
            <strong dir="auto">${escapeHtml(video.title)}</strong>
            <small><span class="ltr-num">${video.order}</span>${video.durationSeconds ? ` · <span class="ltr-num">${formatDuration(video.durationSeconds)}</span>` : ''}${video.isFresh ? ` · <b>${COPY.fresh}</b>` : ''}</small>
          </span>
        </button>
        ${global.FlaptapCheck.buttonHtml({ checked: done, size: 'sm', attrs: `data-course-check="${escapeHtml(video.id)}"`, label: done ? 'Mark as not done' : 'Mark as done' })}
      </li>`;
  }

  function moreHtml(edge, label, show) {
    return show ? `<button type="button" class="course-more" data-course-page="${edge}">${label}</button>` : '';
  }

  function drawList(root) {
    const { source } = course;
    const end = END_CHOICES.find((choice) => choice.id === endAction());
    root.innerHTML = `
      <header class="course-head">
        <div><strong dir="auto">${escapeHtml(source.title)}</strong><small class="ltr-num">${source.totals.done} of ${source.totals.videos} done</small></div>
        <button type="button" class="st-icon" id="course-end" aria-haspopup="menu" title="When a video ends: ${end.label}" aria-label="When a video ends: ${end.label}">${icon(end.icon)}</button>
      </header>
      <div class="course-scroll">
        ${moreHtml('first', COPY.earlier, list.first > 1)}
        <ol class="course-rows">${list.videos.map(rowHtml).join('')}</ol>
        ${moreHtml('last', COPY.later, list.last < list.pages)}
      </div>`;
  }

  async function loadList() {
    const { videos, pagination } = await api().getSource(course.source.id, { around: course.video.id, limit: PAGE_SIZE });
    Object.assign(list, { videos, first: pagination.page, last: pagination.page, pages: pagination.totalPages });
  }

  async function extendList(edge) {
    const page = edge === 'first' ? list.first - 1 : list.last + 1;
    const { videos } = await api().getSource(course.source.id, { page, limit: PAGE_SIZE });
    list[edge] = page;
    list.videos = edge === 'first' ? [...videos, ...list.videos] : [...list.videos, ...videos];
  }

  async function onListClick(e, root) {
    const openId = e.target.closest('[data-course-open]')?.dataset.courseOpen;
    const checkId = e.target.closest('[data-course-check]')?.dataset.courseCheck;
    const edge = e.target.closest('[data-course-page]')?.dataset.coursePage;
    try {
      if (openId) {
        global.FlaptapPopup.close();
        if (openId !== course.video.id) await go({ id: openId });
      } else if (checkId) {
        const video = list.videos.find((entry) => entry.id === checkId);
        await setDone(video, video.status !== 'done');
      } else if (edge) {
        const scroller = root.querySelector('.course-scroll');
        await extendList(edge);
        const { scrollTop, scrollHeight } = scroller;
        drawList(root);
        const redrawn = root.querySelector('.course-scroll');
        redrawn.scrollTop = edge === 'first' ? redrawn.scrollHeight - scrollHeight + scrollTop : scrollTop;
      } else if (e.target.closest('#course-end')) {
        chooseEnd();
      }
    } catch (error) {
      toast(error.message);
    }
  }

  function chooseEnd() {
    global.FlaptapPopup.choose({
      anchor: () => el('course-place'),
      title: 'When a video ends',
      options: END_CHOICES,
      value: endAction(),
      onPick: (id) => localStorage.setItem(END_KEY, id),
    });
  }

  async function openList() {
    try {
      await loadList();
    } catch (error) {
      return toast(error.message);
    }
    const root = document.createElement('div');
    root.className = 'course-list';
    root.addEventListener('click', (e) => void onListClick(e, root));
    global.FlaptapPopup.open({
      anchor: () => el('course-place'),
      label: COPY.list,
      className: 'fp-course',
      content: root,
      update: () => {
        const top = root.querySelector('.course-scroll')?.scrollTop;
        drawList(root);
        if (top !== undefined) root.querySelector('.course-scroll').scrollTop = top;
      },
    });
    root.querySelector('.is-current')?.scrollIntoView({ block: 'center' });
    root.querySelector('.is-current .course-open')?.focus({ preventScroll: true });
    return undefined;
  }

  const step = (delta) => go(delta < 0 ? course.previous : course.next);

  const toggleList = () => (global.FlaptapPopup.isOpen(el('course-place')) ? global.FlaptapPopup.close() : openList());

  /* ---- Events ---- */

  function onEnded() {
    if (endAction() === 'next') void go(course.next);
    else if (endAction() === 'repeat') global.FlaptapStudioBridge.replayVideo();
  }

  function onKeydown(e) {
    const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
    if (!isOpen() || typing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return;
    const action = { KeyJ: () => step(-1), KeyK: () => step(1), KeyU: toggleDone }[e.code];
    if (!action) return;
    e.preventDefault();
    void action();
  }

  function onWatchProgress({ detail }) {
    if (!isOpen() || detail.videoId !== course.video.videoId) return;
    const wasDone = course.video.status === 'done';
    Object.assign(course.video, { status: detail.status, watchedPct: detail.watchedPct, positionSeconds: detail.positionSeconds });
    if (!wasDone && detail.justCompleted) {
      course.source.totals.done += 1;
      course.source.totals.completionPct = Math.round((course.source.totals.done / course.source.totals.videos) * 1000) / 10;
    }
    render();
  }

  document.addEventListener('DOMContentLoaded', () => {
    el('course-previous').addEventListener('click', () => void step(-1));
    el('course-next').addEventListener('click', () => void step(1));
    el('course-place').addEventListener('click', () => void toggleList());
    el('course-done').addEventListener('click', () => void toggleDone());
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-course-act="transcript"]')) void getTranscript();
    });
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('flaptap:watch-progress', onWatchProgress);
    document.addEventListener('flaptap:playback-state', () => {
      if (isOpen() && global.studioState.ytPlayer?.getPlayerState?.() === YT_ENDED) onEnded();
    });
  });

  global.FlaptapStudioCourse = { start, step, emptyTranscriptHtml, isOpen, saveNotes };
})(window);
