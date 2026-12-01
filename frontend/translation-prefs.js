/* ==========================================================================
   FLAPTAP TRANSLATION PREFERENCES & DIALECT ENGINE (translation-prefs.js)
   Single source of truth across all Flaptap features:
   - Language + Dialect catalog (Arabic defaults to Egyptian `ar-eg`;
     English defaults to American `en-us`; plus Gulf, Levantine, Maghrebi,
     MSA, British, Australian, Canadian, Latin American, Spain, etc.)
   - Strict priority: Local Feature Override > Global Preference > `ar-eg`
   - Clean dual-select synchronization + cross-feature event bus
   ========================================================================== */

(function (global) {
  'use strict';

  const GLOBAL_STORAGE_KEY = 'flaptap_trans_lang';
  const LOCAL_MAP_STORAGE_KEY = 'flaptap_trans_local_v1';
  const CATALOG_CACHE_KEY = 'flaptap_languages_v2';
  const DEFAULT_TAG = 'ar-eg';

  const RTL_BASE_CODES = new Set(['ar', 'fa', 'he', 'ur', 'ps', 'sd', 'ug', 'yi', 'ckb', 'dv', 'bal', 'ks', 'syr', 'nqo']);

  const FALLBACK_LANGUAGES = [
    {
      code: 'ar',
      name: 'Arabic',
      native: 'العربية',
      rtl: true,
      defaultDialect: 'eg',
      dialects: [
        { id: 'eg', tag: 'ar-eg', name: 'Egyptian', native: 'مصري', isDefault: true },
        { id: 'msa', tag: 'ar-msa', name: 'Modern Standard', native: 'فصحى معاصرة' },
        { id: 'gulf', tag: 'ar-gulf', name: 'Gulf', native: 'خليجي' },
        { id: 'lev', tag: 'ar-lev', name: 'Levantine', native: 'شامي' },
        { id: 'maghreb', tag: 'ar-maghreb', name: 'Maghrebi', native: 'مغاربي' },
      ],
    },
    {
      code: 'en',
      name: 'English',
      native: 'English',
      defaultDialect: 'us',
      dialects: [
        { id: 'us', tag: 'en-us', name: 'American', native: 'American', isDefault: true },
        { id: 'uk', tag: 'en-uk', name: 'British', native: 'British' },
        { id: 'au', tag: 'en-au', name: 'Australian', native: 'Australian' },
        { id: 'ca', tag: 'en-ca', name: 'Canadian', native: 'Canadian' },
      ],
    },
    {
      code: 'es',
      name: 'Spanish',
      native: 'Español',
      defaultDialect: 'latam',
      dialects: [
        { id: 'latam', tag: 'es-latam', name: 'Latin American', native: 'Latinoamérica', isDefault: true },
        { id: 'es', tag: 'es-es', name: 'Spain', native: 'España' },
        { id: 'mx', tag: 'es-mx', name: 'Mexican', native: 'México' },
        { id: 'ar', tag: 'es-ar', name: 'Argentine', native: 'Rioplatense' },
      ],
    },
    {
      code: 'fr',
      name: 'French',
      native: 'Français',
      defaultDialect: 'fr',
      dialects: [
        { id: 'fr', tag: 'fr-fr', name: 'France', native: 'France', isDefault: true },
        { id: 'ca', tag: 'fr-ca', name: 'Canadian', native: 'Québécois' },
      ],
    },
    {
      code: 'pt',
      name: 'Portuguese',
      native: 'Português',
      defaultDialect: 'br',
      dialects: [
        { id: 'br', tag: 'pt-br', name: 'Brazilian', native: 'Brasil', isDefault: true },
        { id: 'pt', tag: 'pt-pt', name: 'European', native: 'Portugal' },
      ],
    },
    {
      code: 'de',
      name: 'German',
      native: 'Deutsch',
      defaultDialect: 'de',
      dialects: [
        { id: 'de', tag: 'de-de', name: 'Standard', native: 'Hochdeutsch', isDefault: true },
        { id: 'at', tag: 'de-at', name: 'Austrian', native: 'Österreichisch' },
        { id: 'ch', tag: 'de-ch', name: 'Swiss', native: 'Schweizerdeutsch' },
      ],
    },
    {
      code: 'zh',
      name: 'Chinese',
      native: '中文',
      defaultDialect: 'cn',
      dialects: [
        { id: 'cn', tag: 'zh-cn', name: 'Simplified Mandarin', native: '简体中文', isDefault: true },
        { id: 'tw', tag: 'zh-tw', name: 'Traditional', native: '繁體中文' },
      ],
    },
    { code: 'tr', name: 'Turkish', native: 'Türkçe' },
    { code: 'it', name: 'Italian', native: 'Italiano' },
    { code: 'ja', name: 'Japanese', native: '日本語' },
    { code: 'ko', name: 'Korean', native: '한국어' },
    { code: 'ru', name: 'Russian', native: 'Русский' },
    { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
    { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
    { code: 'nl', name: 'Dutch', native: 'Nederlands' },
    { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true },
    { code: 'fa', name: 'Persian', native: 'فارسی', rtl: true },
  ];

  let catalog = loadCachedCatalog() || FALLBACK_LANGUAGES.slice();
  let catalogPromise = null;

  function safeGet(key) {
    try {
      return localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  }

  function safeSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {}
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadCachedCatalog() {
    try {
      const raw = safeGet(CATALOG_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.languages) && parsed.languages.length > 0) {
        return parsed.languages;
      }
    } catch {}
    return null;
  }

  function setCatalog(languages) {
    if (!Array.isArray(languages) || languages.length === 0) return catalog;
    catalog = languages.slice();
    try {
      safeSet(CATALOG_CACHE_KEY, JSON.stringify({ ts: Date.now(), languages: catalog }));
    } catch {}
    return catalog;
  }

  function getCatalog() {
    return catalog;
  }

  async function ensureCatalog(fetcher) {
    if (catalogPromise) return catalogPromise;
    try {
      const raw = safeGet(CATALOG_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          Array.isArray(parsed?.languages) &&
          parsed.languages.length > 20 &&
          Date.now() - Number(parsed.ts || 0) < 24 * 60 * 60 * 1000
        ) {
          catalog = parsed.languages;
          return catalog;
        }
      }
    } catch {}

    const runFetch =
      typeof fetcher === 'function'
        ? () => fetcher('/api/languages', { method: 'GET' })
        : () => fetch('/api/languages', { credentials: 'same-origin' }).then((r) => r.json());

    catalogPromise = (async () => {
      try {
        const res = await runFetch();
        if (Array.isArray(res?.languages) && res.languages.length > 0) {
          setCatalog(res.languages);
          try {
            global.dispatchEvent(new CustomEvent('flaptap:languages-loaded'));
          } catch {}
        }
      } catch {} finally {
        catalogPromise = null;
      }
      return catalog;
    })();

    return catalogPromise;
  }

  function findLangEntry(baseCode) {
    const clean = String(baseCode || '').trim().toLowerCase();
    return (
      catalog.find((l) => String(l.code || '').toLowerCase() === clean) ||
      FALLBACK_LANGUAGES.find((l) => l.code === clean) ||
      null
    );
  }

  function parseTag(rawTag, explicitDialect) {
    const raw = String(rawTag || '').trim().toLowerCase();
    if (raw === 'none' || raw === 'off') {
      return {
        code: 'none',
        dialect: '',
        tag: 'none',
        name: 'Off',
        native: 'Off',
        dialectName: '',
        dialectNative: '',
        displayLabel: 'Off',
        shortLabel: 'Off',
        rtl: false,
        hasDialects: false,
        dialects: [],
      };
    }

    const parts = raw ? raw.split(/[-_:]/) : [];
    const baseCandidate = parts[0] || 'ar';
    const langEntry = findLangEntry(baseCandidate) || findLangEntry('ar') || FALLBACK_LANGUAGES[0];
    const dialects = Array.isArray(langEntry.dialects) ? langEntry.dialects : [];
    const rtl = Boolean(langEntry.rtl || RTL_BASE_CODES.has(langEntry.code));

    if (dialects.length > 0) {
      const dInput = String(explicitDialect || parts[1] || '').trim().toLowerCase();
      const alias =
        langEntry.code === 'ar' && dInput === 'standard'
          ? 'msa'
          : langEntry.code === 'en' && dInput === 'gb'
            ? 'uk'
            : dInput;
      const chosen =
        dialects.find((d) => d.id === alias) ||
        dialects.find((d) => d.id === langEntry.defaultDialect) ||
        dialects[0];
      return {
        code: langEntry.code,
        dialect: chosen.id,
        tag: chosen.tag || `${langEntry.code}-${chosen.id}`,
        name: langEntry.name,
        native: langEntry.native,
        dialectName: chosen.name,
        dialectNative: chosen.native,
        displayLabel: `${langEntry.name} · ${chosen.name}`,
        shortLabel: `${langEntry.code.toUpperCase()} · ${chosen.name}`,
        rtl,
        hasDialects: true,
        dialects,
      };
    }

    return {
      code: langEntry.code,
      dialect: 'standard',
      tag: langEntry.code,
      name: langEntry.name,
      native: langEntry.native,
      dialectName: '',
      dialectNative: langEntry.native,
      displayLabel: langEntry.name,
      shortLabel: langEntry.code.toUpperCase(),
      rtl,
      hasDialects: false,
      dialects: [],
    };
  }

  function composeTag(code, dialect) {
    return parseTag(code, dialect).tag;
  }

  function readLocalOverridesMap() {
    try {
      const raw = safeGet(LOCAL_MAP_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeLocalOverridesMap(map) {
    try {
      safeSet(LOCAL_MAP_STORAGE_KEY, JSON.stringify(map || {}));
    } catch {}
  }

  function getGlobalTag() {
    const raw = safeGet(GLOBAL_STORAGE_KEY);
    if (!raw || raw === 'none') return DEFAULT_TAG;
    return parseTag(raw).tag;
  }

  function setGlobalTag(rawTag) {
    const parsed = parseTag(rawTag);
    const next = parsed.code === 'none' ? DEFAULT_TAG : parsed.tag;
    safeSet(GLOBAL_STORAGE_KEY, next);
    try {
      global.dispatchEvent(
        new CustomEvent('flaptap:translation-prefs-changed', {
          detail: { featureId: 'global', tag: next, parsed: parseTag(next), isGlobal: true },
        }),
      );
    } catch {}
    return next;
  }

  function getLocalTag(featureId) {
    if (!featureId) return '';
    const map = readLocalOverridesMap();
    const raw = map[String(featureId)];
    if (!raw) return '';
    return parseTag(raw).tag;
  }

  function setLocalTag(featureId, rawTag, { allowNone = false } = {}) {
    if (!featureId) return setGlobalTag(rawTag);
    const parsed = parseTag(rawTag);
    if (parsed.code === 'none' && !allowNone) return getGlobalTag();
    const map = readLocalOverridesMap();
    map[String(featureId)] = parsed.tag;
    writeLocalOverridesMap(map);
    try {
      global.dispatchEvent(
        new CustomEvent('flaptap:translation-prefs-changed', {
          detail: { featureId: String(featureId), tag: parsed.tag, parsed, isGlobal: false },
        }),
      );
    } catch {}
    return parsed.tag;
  }

  function clearLocalTag(featureId) {
    if (!featureId) return getGlobalTag();
    const map = readLocalOverridesMap();
    delete map[String(featureId)];
    writeLocalOverridesMap(map);
    const globalTag = getGlobalTag();
    try {
      global.dispatchEvent(
        new CustomEvent('flaptap:translation-prefs-changed', {
          detail: {
            featureId: String(featureId),
            tag: globalTag,
            parsed: parseTag(globalTag),
            isGlobal: true,
          },
        }),
      );
    } catch {}
    return globalTag;
  }

  function resolve(featureId, fallbackOverrideTag) {
    const localRaw = featureId ? getLocalTag(featureId) : '';
    const globalTag = getGlobalTag();
    const effectiveRaw = localRaw || fallbackOverrideTag || globalTag;
    const parsed = parseTag(effectiveRaw);
    return {
      ...parsed,
      isLocal: Boolean(localRaw),
      localTag: localRaw,
      globalTag,
    };
  }

  function populateDualSelects(opts = {}) {
    const {
      langSelect,
      dialectSelect,
      resetBtn,
      scopeBadge,
      featureId,
      currentTag,
      includeOffOption = false,
      offLabel = 'Off',
      isGlobal = false,
    } = opts;

    const resolved = currentTag
      ? { ...parseTag(currentTag), isLocal: Boolean(featureId && getLocalTag(featureId)) }
      : isGlobal
        ? { ...parseTag(getGlobalTag()), isLocal: false }
        : resolve(featureId);

    if (langSelect) {
      const options = [];
      if (includeOffOption) {
        options.push(`<option value="none">${escapeHtml(offLabel)}</option>`);
      }
      for (const l of catalog) {
        options.push(
          `<option value="${escapeHtml(l.code)}">${escapeHtml(l.name)} (${escapeHtml(l.native)})</option>`,
        );
      }
      langSelect.innerHTML = options.join('');
      langSelect.value = resolved.code;
    }

    if (dialectSelect) {
      if (resolved.hasDialects && resolved.code !== 'none') {
        dialectSelect.hidden = false;
        dialectSelect.disabled = false;
        dialectSelect.innerHTML = resolved.dialects
          .map((d) => {
            const label =
              d.native && d.native !== d.name
                ? `${d.name} (${d.native})`
                : d.name;
            return `<option value="${escapeHtml(d.id)}">${escapeHtml(label)}</option>`;
          })
          .join('');
        dialectSelect.value = resolved.dialect;
      } else {
        dialectSelect.hidden = true;
        dialectSelect.disabled = true;
        dialectSelect.innerHTML = '';
      }
    }

    if (resetBtn) {
      resetBtn.hidden = isGlobal || !resolved.isLocal;
    }

    if (scopeBadge) {
      if (isGlobal) {
        scopeBadge.hidden = true;
      } else {
        scopeBadge.hidden = false;
        scopeBadge.textContent = resolved.isLocal ? 'Custom' : 'Global';
        scopeBadge.classList.toggle('is-local', resolved.isLocal);
      }
    }

    return resolved;
  }

  function bindDualSelects(opts = {}) {
    const {
      langSelect,
      dialectSelect,
      resetBtn,
      scopeBadge,
      featureId,
      includeOffOption = false,
      offLabel = 'Off',
      isGlobal = false,
      onChange,
    } = opts;

    const syncControls = (nextTag) =>
      populateDualSelects({
        langSelect,
        dialectSelect,
        resetBtn,
        scopeBadge,
        featureId,
        currentTag: nextTag,
        includeOffOption,
        offLabel,
        isGlobal,
      });

    const handleChange = () => {
      const code = langSelect?.value || 'ar';
      let nextTag = 'none';
      if (code !== 'none') {
        const entry = parseTag(code);
        const requestedDialect =
          dialectSelect && !dialectSelect.hidden && entry.dialects.some((d) => d.id === dialectSelect.value)
            ? dialectSelect.value
            : undefined;
        nextTag = composeTag(code, requestedDialect);
      }

      if (isGlobal) {
        setGlobalTag(nextTag);
      } else if (featureId) {
        setLocalTag(featureId, nextTag, { allowNone: includeOffOption });
      }
      const nextResolved = syncControls(nextTag);
      if (typeof onChange === 'function') {
        onChange(nextResolved);
      }
    };

    if (langSelect && langSelect.dataset.tpBound !== '1') {
      langSelect.dataset.tpBound = '1';
      langSelect.addEventListener('change', () => {
        // When switching language, reset dialect dropdown to that language's default first
        if (dialectSelect) dialectSelect.value = '';
        handleChange();
      });
    }

    if (dialectSelect && dialectSelect.dataset.tpBound !== '1') {
      dialectSelect.dataset.tpBound = '1';
      dialectSelect.addEventListener('change', handleChange);
    }

    if (resetBtn && resetBtn.dataset.tpBound !== '1') {
      resetBtn.dataset.tpBound = '1';
      resetBtn.addEventListener('click', () => {
        const nextTag = featureId ? clearLocalTag(featureId) : getGlobalTag();
        const nextResolved = syncControls(nextTag);
        if (typeof onChange === 'function') {
          onChange(nextResolved);
        }
      });
    }

    return syncControls();
  }

  global.FlaptapTranslationPrefs = {
    DEFAULT_TAG,
    FALLBACK_LANGUAGES,
    setCatalog,
    getCatalog,
    ensureCatalog,
    parseTag,
    composeTag,
    getGlobalTag,
    setGlobalTag,
    getLocalTag,
    setLocalTag,
    clearLocalTag,
    resolve,
    populateDualSelects,
    bindDualSelects,
  };
})(window);
