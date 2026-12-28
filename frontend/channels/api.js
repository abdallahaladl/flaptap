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
    getReview(q = {}) {
      const qs = new URLSearchParams();
      if (q.channelId) qs.set('channelId', q.channelId);
      if (q.platform && q.platform !== 'all') qs.set('platform', q.platform);
      if (q.kind && q.kind !== 'all') qs.set('kind', q.kind);
      if (q.mastery && q.mastery !== 'all') qs.set('mastery', q.mastery);
      if (q.tier && q.tier !== 'all') qs.set('tier', q.tier);
      if (q.favorite) qs.set('favorite', '1');
      if (q.due) qs.set('due', '1');
      if (q.sort) qs.set('sort', q.sort);
      if (q.q) qs.set('q', q.q);
      if (q.page) qs.set('page', String(q.page));
      if (q.limit) qs.set('limit', String(q.limit));
      const s = qs.toString();
      return apiFetch(`${base}/review${s ? `?${s}` : ''}`);
    },
    getReviewSummary: () => apiFetch(`${base}/review/summary`),
    extractPendingReviews: (channelId, aiOpts = {}) =>
      apiFetch(`${base}/review/extract-pending`, json('POST', { channelId, ...aiOpts })),
    logReview: (itemId, body = {}) =>
      apiFetch(`${base}/review/${enc(itemId)}/log-review`, json('POST', body)),
    undoReview: (itemId) =>
      apiFetch(`${base}/review/${enc(itemId)}/undo-review`, json('POST')),
    updateReviewItem: (itemId, patch) =>
      apiFetch(`${base}/review/${enc(itemId)}`, json('PATCH', patch)),
    bulkReviewAction: (ids, action) =>
      apiFetch(`${base}/review/bulk`, json('POST', { ids, action })),
    quickAddReviewItem: (body) =>
      apiFetch(`${base}/review/quick-add`, json('POST', body)),
    rateReviewItem: (itemId, rating) =>
      apiFetch(`${base}/review/${enc(itemId)}/mastery`, json('PATCH', { rating })),
    saveReviewItemToVault: (itemId) =>
      apiFetch(`${base}/review/${enc(itemId)}/save-vocab`, json('POST')),
    deleteReviewItem: (itemId) =>
      apiFetch(`${base}/review/${enc(itemId)}`, { method: 'DELETE' }),
    syncAll: () => apiFetch(`${base}/sync-all`, json('POST')),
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
    importList: (payload) => apiFetch(`${base}/import`, json('POST', payload)),
    addPreset: (presetId) => apiFetch(`${base}/presets/${enc(presetId)}`, json('POST')),
    updateChannel: (id, patch) => apiFetch(`${base}/${enc(id)}`, json('PATCH', patch)),
    deleteChannel: (id) => apiFetch(`${base}/${enc(id)}`, { method: 'DELETE' }),
    resetChannel: (id) => apiFetch(`${base}/${enc(id)}/reset`, json('POST')),
    syncChannel: (id) => apiFetch(`${base}/${enc(id)}/sync`, json('POST')),
    getSyncStatus: (id) => apiFetch(`${base}/${enc(id)}/sync-status`),
    loadMoreShorts: (id) => apiFetch(`${base}/${enc(id)}/load-more`, json('POST')),
    addVideos: (id, batchUrlsText) => apiFetch(`${base}/${enc(id)}/videos`, json('POST', { batchUrlsText })),
    deleteVideo: (id, vid) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}`, { method: 'DELETE' }),
    toggleItem: (id, vid, body) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/toggle`, json('POST', body)),
    addWord: (id, vid, body) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/words`, json('POST', body)),
    extractWords: (id, vid, body) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/extract`, json('POST', body)),
    getVideoReview: (id, vid) => apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/review`),
    extractVideoReview: (id, vid, force, aiOpts = {}) =>
      apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/review`, json('POST', { force: Boolean(force), ...aiOpts })),
    addManualVideoReview: (id, vid, body) =>
      apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/review/manual`, json('POST', body)),
    saveVideoNotes: (id, vid, notes) =>
      apiFetch(`${base}/${enc(id)}/videos/${enc(vid)}/notes`, json('PATCH', { notes })),
  };
})(window);
