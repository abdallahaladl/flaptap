/** One list of pages serves the browser and the server, and every address ever used still works. */
const assert = require('assert');
const path = require('path');
const { renderFrontendPage } = require('../backend/dist/core/config/frontend-assets');
const { forwardAddress, resolveFrontendEntryFile, routes } = require('../backend/dist/core/config/frontend-routes');

const ROOT = path.join(__dirname, '..');
const { PAGES } = routes;
const forward = (address) => {
  const url = new URL(address, 'http://flaptap.test');
  return forwardAddress(url.pathname, url.searchParams);
};

// Every page has one address, one name of at most 15 characters, and answers with the app.
const paths = Object.values(PAGES).map((page) => page.path);
assert.strictEqual(new Set(paths).size, paths.length, 'two pages share an address');
for (const [section, page] of Object.entries(PAGES)) {
  assert(page.title.length <= 15, `${page.title} is too long for the sidebar`);
  assert.strictEqual(routes.resolve(page.path).section, section, page.path);
  assert.strictEqual(forward(page.path), null, `${page.path} must not redirect`);
  assert.strictEqual(resolveFrontendEntryFile(page.path), 'index.html', page.path);
  for (const tab of page.tabs || []) assert.strictEqual(PAGES[tab].hub, section, `${tab} belongs to ${section}`);
  for (const [pattern, view] of Object.entries(page.views || {})) {
    const id = pattern.includes(':id') ? 'a b/1' : '';
    const found = routes.resolve(routes.buildPath(section, view, id));
    assert.deepStrictEqual([found.section, found.view, found.id], [section, view, id], `${section} ${pattern}`);
  }
}

// Old addresses forward to the new ones and keep their query.
const moved = {
  '/history': '/progress',
  '/history?track=playroom&cache=coach': '/progress?track=playroom&cache=coach',
  '/activity': '/progress',
  '/lessons': '/playroom',
  '/media?url=x': '/playroom?url=x',
  '/media-hub': '/playroom',
  '/shadowing': '/playroom',
  '/dialogues': '/dialogue',
  '/phonetics': '/pronunciation',
  '/spontaneous': '/think',
  '/think-aloud/sessions': '/think/sessions',
  '/miner': '/extractor',
  '/phrase-miner/library': '/extractor/library',
  '/extractor/note/n1': '/extractor/library/n1',
  '/phrases/library/n1': '/extractor/library/n1',
  '/builder/browse?domain=business': '/library/browse?domain=business',
  '/radar': '/max',
  '/radar/ch_1': '/max/ch_1',
  '/plus': '/max',
  '/plus/ch_1': '/max/ch_1',
  '/content-plus': '/max',
  '/plus/review': '/vocabulary/review',
  '/channels/bank': '/vocabulary',
  '/antigravity': '/ai-engines/antigravity',
  '/ai/cht_1': '/chat/cht_1',
  '/?section=vocabulary&view=flashcards': '/vocabulary',
  '/?section=history': '/progress',
  '/index.html': '/',
};
for (const [from, to] of Object.entries(moved)) {
  assert.strictEqual(forward(from), to, from);
  assert.strictEqual(forward(to), null, `${to} must be the last stop`);
}

// Files and unknown addresses are never answered with a page.
for (const address of ['/content-max/content-max.css', '/ai-chat/index.js', '/icons.svg', '/nowhere', '/max/a/b', '/vocabulary/x']) {
  assert.strictEqual(resolveFrontendEntryFile(address), null, address);
}
assert.strictEqual(resolveFrontendEntryFile('/studio'), 'studio.html');

// The page has a panel for every section, the sidebar links only to real pages, and nothing is orphaned.
const html = renderFrontendPage(path.join(ROOT, 'frontend'), 'index.html');
for (const [section, page] of Object.entries(PAGES)) {
  if (!page.tabs) assert(html.includes(`id="section-${section}"`), `index.html has no panel for ${section}`);
}
const linked = [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*data-route-section="([^"]+)"/g)];
assert(linked.length >= 14, 'sidebar and tabs link to every page');
for (const [, href, section] of linked) assert.strictEqual(routes.resolve(href)?.section, section, `link to ${section}`);
const reachable = new Set(linked.map(([, , section]) => section));
for (const section of Object.keys(PAGES)) assert(reachable.has(section), `nothing links to ${section}`);

console.log('Routes: all checks passed.');
