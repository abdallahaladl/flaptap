/** Pages name the exact version of every script and stylesheet, so browsers keep unchanged files. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isCurrentAssetVersion, renderFrontendPage } = require('../backend/dist/core/config/frontend-assets');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-assets-'));
try {
  const script = path.join(dir, 'app.js');
  fs.writeFileSync(script, '1');
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    '<script src="/app.js"></script><script src="/missing.js"></script><script src="https://x.test/app.js"></script><a href="/plus">',
  );
  const versionIn = (html) => /"\/app\.js\?v=([^"]+)"/.exec(html)?.[1];

  const page = renderFrontendPage(dir, 'index.html');
  const first = versionIn(page);
  assert(first, 'a local script gets a version');
  assert(page.includes('"/missing.js"') && page.includes('"https://x.test/app.js"') && page.includes('"/plus"'));
  assert.strictEqual(isCurrentAssetVersion(script, first), true);
  for (const other of ['old', '', undefined, ['a']]) assert.strictEqual(isCurrentAssetVersion(script, other), false);

  fs.utimesSync(script, new Date(), new Date(Date.now() + 5000));
  assert.notStrictEqual(versionIn(renderFrontendPage(dir, 'index.html')), first, 'an edit changes the version');
  assert.strictEqual(isCurrentAssetVersion(script, first), false);

  const root = path.resolve(__dirname, '../frontend');
  for (const entry of ['index.html', 'studio.html']) {
    const bare = renderFrontendPage(root, entry).match(/(?:src|href)="\/[\w./-]+\.(?:js|css)"/g);
    assert.strictEqual(bare, null, `${entry} names a file that does not exist: ${bare}`);
  }
  console.log('Frontend assets: all checks passed.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
