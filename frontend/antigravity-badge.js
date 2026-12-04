/* ==========================================================================
   FLAPTAP GOOGLE ANTIGRAVITY READ-ONLY SHORTCUT BADGE (antigravity-badge.js)
   - Zero inline model/provider controls inside any feature.
   - Displays a quiet Antigravity icon + active model tooltip and navigates
     straight to the dedicated /antigravity Control Center on click.
   ========================================================================== */

(function (global) {
  'use strict';

  const STORAGE_CACHE_KEY = 'flaptap_antigravity_status_cache_v1';
  let inflightPromise = null;
  let cachedStatus = null;
  const listeners = new Set();

  try {
    const raw = localStorage.getItem(STORAGE_CACHE_KEY);
    if (raw) cachedStatus = JSON.parse(raw);
  } catch {}

  function antigravityIconSvg(size = 15) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3"></circle>
      <path d="M12 2v4"></path>
      <path d="M12 18v4"></path>
      <path d="m4.93 4.93 2.83 2.83"></path>
      <path d="m16.24 16.24 2.83 2.83"></path>
      <path d="M2 12h4"></path>
      <path d="M18 12h4"></path>
      <path d="m4.93 19.07 2.83-2.83"></path>
      <path d="m16.24 7.76 2.83-2.83"></path>
    </svg>`;
  }

  function fetchStatus(force = false) {
    if (!force && inflightPromise) return inflightPromise;
    inflightPromise = fetch('/api/antigravity/status', {
      method: 'GET',
      credentials: 'same-origin',
      headers: (() => {
        const tok = localStorage.getItem('flaptap_auth_token');
        return tok ? { Authorization: `Bearer ${tok}` } : {};
      })(),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data === 'object') {
          cachedStatus = data;
          try {
            localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(data));
          } catch {}
          notifyListeners();
        }
        return cachedStatus;
      })
      .catch(() => cachedStatus)
      .finally(() => {
        inflightPromise = null;
      });
    return inflightPromise;
  }

  function notifyListeners() {
    for (const fn of listeners) {
      try {
        fn(cachedStatus);
      } catch {}
    }
    syncSidebarPill();
  }

  function syncSidebarPill() {
    const modelEl = document.getElementById('sidebar-antigravity-model');
    const dotEl = document.getElementById('sidebar-antigravity-dot');
    if (modelEl && cachedStatus) {
      modelEl.textContent = cachedStatus.activeModelLabel || cachedStatus.activeModel || 'Google Antigravity';
    }
    if (dotEl && cachedStatus) {
      dotEl.classList.toggle('is-online', Boolean(cachedStatus.configured));
      dotEl.classList.toggle('is-offline', !cachedStatus.configured);
    }
  }

  function openControlCenter() {
    if (global.FlaptapRouter && typeof global.FlaptapRouter.navigate === 'function') {
      global.FlaptapRouter.navigate('antigravity');
      return;
    }
    global.location.assign('/antigravity');
  }

  function mount(container, options = {}) {
    if (!container) return null;
    const compact = options.compact !== false;
    const showLabel = options.showLabel !== undefined ? Boolean(options.showLabel) : !compact;
    const labelText = options.label || 'Antigravity';

    container.innerHTML = '';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ft-ag-shortcut-btn${compact ? ' is-compact' : ''}`;
    btn.setAttribute('aria-label', 'Configure Google Antigravity');
    btn.title = 'Open Google Antigravity Control Center';

    btn.innerHTML = `
      <span class="ft-ag-shortcut-icon">${antigravityIconSvg(compact ? 14 : 15)}</span>
      ${showLabel ? `<span class="ft-ag-shortcut-label">${escapeHtml(labelText)}</span>` : ''}
      <span class="ft-ag-shortcut-model"></span>
    `;

    const modelSpan = btn.querySelector('.ft-ag-shortcut-model');
    const syncBtn = (st) => {
      const modelLabel = st?.activeModelLabel || st?.activeModel || '';
      if (modelSpan) {
        modelSpan.textContent = modelLabel && !options.iconOnly ? modelLabel : '';
        modelSpan.hidden = !modelLabel || Boolean(options.iconOnly);
      }
      btn.title = modelLabel
        ? `Google Antigravity · ${modelLabel} — Click to configure`
        : 'Google Antigravity Control Center';
    };

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openControlCenter();
    });

    container.appendChild(btn);
    syncBtn(cachedStatus);
    listeners.add(syncBtn);

    if (!cachedStatus) {
      // Lazy non-blocking fetch after first paint
      setTimeout(() => fetchStatus(false), 120);
    }

    return {
      refresh: () => fetchStatus(true),
      destroy: () => {
        listeners.delete(syncBtn);
        container.innerHTML = '';
      },
    };
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  global.addEventListener('flaptap:antigravity-config-changed', (ev) => {
    if (ev?.detail && typeof ev.detail === 'object') {
      cachedStatus = { ...(cachedStatus || {}), ...ev.detail };
      try {
        localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(cachedStatus));
      } catch {}
      notifyListeners();
    } else {
      fetchStatus(true);
    }
  });

  global.addEventListener('storage', (ev) => {
    if (ev.key === STORAGE_CACHE_KEY && ev.newValue) {
      try {
        cachedStatus = JSON.parse(ev.newValue);
        notifyListeners();
      } catch {}
    }
  });

  global.addEventListener('DOMContentLoaded', () => {
    syncSidebarPill();
    setTimeout(() => fetchStatus(false), 300);
  });

  global.FlaptapAntigravityLink = {
    mount,
    openControlCenter,
    fetchStatus,
    getCachedStatus: () => cachedStatus,
  };
})(window);
