/* ==========================================================================
   CONTENT PLUS — API CLIENT
   The only place that talks to /api/content-plus. Loaded by the workspace and
   by the studio, so it also works where FlaptapWorkspace does not exist.
   Every method resolves to the parsed response body.
   ========================================================================== */
(function (global) {
  'use strict';

  const BASE = '/api/content-plus';
  const enc = encodeURIComponent;

  const headers = (extra) =>
    global.FlaptapWorkspace?.getAuthHeaders?.() ||
    global.FlaptapUtils.buildAuthHeaders({ authToken: localStorage.getItem('flaptap_auth_token') || '', extra });

  const request = (method, url, body, options = {}) =>
    global.FlaptapUtils.apiFetch(
      url,
      { method, ...options, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      { getHeaders: headers },
    );

  const send = (method, path, body, options) => request(method, `${BASE}${path}`, body, options);

  function query(params) {
    const set = Object.entries(params).filter(([, value]) => value !== undefined && value !== '' && value !== 'all');
    return set.length ? `?${new URLSearchParams(set)}` : '';
  }

  global.FlaptapContentPlusApi = {
    getOverview: () => send('GET', '/overview'),
    inspect: (url) => send('POST', '/inspect', { url }),
    follow: (items) => send('POST', '/follow', { items }),
    importList: (list) => send('POST', '/import', list),

    getSource: (id, params = {}) => send('GET', `/${enc(id)}${query(params)}`),
    getCollections: (id, { more = false } = {}) => send('GET', `/${enc(id)}/collections${more ? '?more=1' : ''}`),
    updateSource: (id, patch) => send('PATCH', `/${enc(id)}`, patch),
    syncSource: (id) => send('POST', `/${enc(id)}/sync`, {}),
    resetSource: (id, options) => send('POST', `/${enc(id)}/reset`, {}, options),
    unfollow: (id, options) => send('DELETE', `/${enc(id)}`, undefined, options),
    addVideos: (id, batchUrlsText) => send('POST', `/${enc(id)}/videos`, { batchUrlsText }),
    removeVideo: (id, rowId, options) => send('DELETE', `/${enc(id)}/videos/${enc(rowId)}`, undefined, options),

    openVideo: (rowId) => send('GET', `/videos/${enc(rowId)}/open`),
    setDone: (rowId, done) => send('PUT', `/videos/${enc(rowId)}/done`, { done }),
    updateVideo: (rowId, patch) => send('PATCH', `/videos/${enc(rowId)}`, patch),
    saveProgress: (report) => send('PUT', '/progress', report),

    getLesson: (lessonId) => request('GET', `/api/history/${enc(lessonId)}`),
    saveLessonNotes: (lessonId, studyNotes) => request('PUT', `/api/history/${enc(lessonId)}/notes`, { studyNotes }),
    createLesson: (video) => request('POST', '/api/tracks/media-hub/process', { ...video, allowInstantOpen: true }),

    /** The live stream needs the raw response, so it is not parsed here. */
    openEvents: (sourceId, signal) =>
      fetch(`${BASE}/events${query({ source: sourceId })}`, { headers: headers(), credentials: 'same-origin', signal }),
  };
})(window);
