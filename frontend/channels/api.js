/* ==========================================================================
   CHANNELS — API TRANSPORT CLIENT (channels/api.js)
   Single responsibility: HTTP requests to /api/channels.
   ========================================================================== */
(function (global) {
  'use strict';

  const U = global.FlaptapUtils;

  function apiFetch(url, options = {}) {
    return U.apiFetch(url, options, {
      getHeaders: (extra) =>
        Object.assign(
          { 'Content-Type': 'application/json' },
          global.FlaptapWorkspace?.getAuthHeaders ? global.FlaptapWorkspace.getAuthHeaders() : {},
          extra || {},
        ),
    });
  }

  const json = (method, body) => ({ method, body: JSON.stringify(body || {}) });
  const base = '/api/channels';
  const enc = encodeURIComponent;

  global.FlaptapChannelsApi = {
    getConfig: () => apiFetch(`${base}/config`),
    getOverview: () => apiFetch(`${base}/overview`),
    getChannel(id, q = {}) {
      const qs = new URLSearchParams();
      if (q.status && q.status !== 'all') qs.set('status', q.status);
      if (q.q) qs.set('q', q.q);
      if (q.page) qs.set('page', String(q.page));
      if (q.limit) qs.set('limit', String(q.limit));
      const s = qs.toString();
      return apiFetch(`${base}/${enc(id)}${s ? `?${s}` : ''}`);
    },
    createChannel: (payload) => apiFetch(base, json('POST', payload)),
    addPreset: (presetId) => apiFetch(`${base}/presets/${enc(presetId)}`, json('POST')),
    updateChannel: (id, patch) => apiFetch(`${base}/${enc(id)}`, json('PATCH', patch)),
    deleteChannel: (id) => apiFetch(`${base}/${enc(id)}`, { method: 'DELETE' }),
    resetChannel: (id) => apiFetch(`${base}/${enc(id)}/reset`, json('POST')),
    syncChannel: (id) => apiFetch(`${base}/${enc(id)}/sync`, json('POST')),
    loadMoreShorts: (id) => apiFetch(`${base}/${enc(id)}/load-more`, json('POST')),
    addVideos: (id, batchUrlsText) => apiFetch(`${base}/${enc(id)}/videos`, json('POST', { batchUrlsText })),
    deleteVideo: (id, vid) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}`, { method: 'DELETE' }),
    toggleItem: (id, vid, body) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/toggle`, json('POST', body)),
    addWord: (id, vid, body) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/words`, json('POST', body)),
    extractWords: (id, vid, body) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/extract`, json('POST', body)),
  };
})(window);
