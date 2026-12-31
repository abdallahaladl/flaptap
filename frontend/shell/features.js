/* ==========================================================================
   FEATURES
   Loads a page's own styles and scripts the first time it is opened. The files
   are listed in index.html, one <template data-feature="..."> per feature; the
   server unpacks the one that belongs to the address, so the first page needs
   no second trip.
   ========================================================================== */
(function (global) {
  'use strict';

  const features = new Map();
  const files = new Map();
  const addressOf = (el) => el.getAttribute('src') || el.getAttribute('href');

  /** Files the page already carries never load twice. */
  function adoptPageFiles() {
    document.querySelectorAll('script[src], link[rel="stylesheet"]').forEach((el) => {
      if (!files.has(addressOf(el))) files.set(addressOf(el), Promise.resolve());
    });
  }

  /** Styles go before adaptive.css, which has to stay last; scripts go where their template is. */
  function loadFile(source, template) {
    const address = addressOf(source);
    const place = source.localName === 'link' ? document.querySelector('link[href^="/adaptive.css"]') : template;
    if (!files.has(address)) {
      files.set(
        address,
        new Promise((resolve, reject) => {
          const el = document.createElement(source.localName);
          for (const { name, value } of source.attributes) el.setAttribute(name, value);
          // Keeps the scripts of one feature in the order they are listed.
          if (el.localName === 'script') el.async = false;
          el.onload = resolve;
          el.onerror = () => {
            el.remove();
            files.delete(address);
            reject(new Error('This page could not be loaded. Check your connection and try again.'));
          };
          place.before(el);
        }),
      );
    }
    return files.get(address);
  }

  /** Resolves with the feature behind a section once its files are in place. */
  async function load(section) {
    const template = document.querySelector(`template[data-feature~="${section}"]`);
    if (template && !('loaded' in template.dataset)) {
      adoptPageFiles();
      await Promise.all([...template.content.children].map((file) => loadFile(file, template)));
      template.dataset.loaded = '';
    }
    return features.get(section);
  }

  /**
   * A feature says how its page opens and closes.
   * @param {string} section
   * @param {{ open?: (route: object) => unknown, close?: () => void, resume?: (action: object) => unknown }} feature
   */
  const register = (section, feature) => features.set(section, feature);

  global.FlaptapFeatures = { register, load, get: (section) => features.get(section) };

  /* Features that keep their own controllers. */
  register('american-extractor', {
    open: (route) => global.FlaptapAmericanExtractor.init(route),
    resume: (action) => global.FlaptapAmericanExtractor.resumePending(action.payload),
  });
  register('learning-library', {
    open: (route) => global.FlaptapLearningLibrary.init(route),
    resume: (action) => global.FlaptapLearningLibrary.resumeGeneration(action.payload),
  });
  register('think-aloud', {
    open: (route) => global.FlaptapThinkAloud.init(route),
    close: () => global.FlaptapThinkAloud.onDeactivate?.(),
    resume: (action) => global.FlaptapThinkAloud.resumePending(action),
  });
  register('content-plus', {
    open: (route) => global.FlaptapContentPlus.init(route),
    close: () => global.FlaptapContentPlus.onDeactivate?.(),
  });
  register('ai-chat', {
    open: (route) => global.FlaptapAiChat.mountFullPage({ threadId: route.noteId }),
    close: () => global.FlaptapAiChat.unmountFullPage(),
  });
  register('ai-engines', { open: (route) => global.FlaptapAiEnginesPage.init(route) });
})(window);
