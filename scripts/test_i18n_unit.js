/** Every text exists in every language, every key a page asks for exists, and none is left unused. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const FRONTEND = path.join(__dirname, '../frontend');
const { TEXT, LANGUAGES, mount } = require('../frontend/shell/i18n.js');
const { PAGES } = require('../frontend/shell/routes.js');

const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
for (const [key, row] of Object.entries(TEXT)) {
  assert.strictEqual(row.length, LANGUAGES.length, `${key} has ${row.length} of ${LANGUAGES.length} languages`);
  row.forEach((text, i) => {
    assert(text.trim(), `${key} is empty in ${LANGUAGES[i]}`);
    for (const form of text.split('|')) assert.deepStrictEqual([...new Set(names(form))].sort(), [...new Set(names(row[0].split('|').at(-1)))].sort(), `${key} in ${LANGUAGES[i]} has other values`);
  });
}

// The pages built on this table. The older features and the studio keep their own texts.
const OWN = ['home', 'media-hub', 'speaking', 'vocabulary', 'progress', 'settings', 'phrase-library', 'shell'];
const files = ['index.html', ...OWN.flatMap((dir) => fs.readdirSync(path.join(FRONTEND, dir)).map((file) => `${dir}/${file}`))].filter(
  (file) => /\.(js|html)$/.test(file) && file !== 'shell/i18n.js',
);
/** An older feature may still borrow a name from this table in its page. */
const borrowed = fs
  .globSync('*/page.html', { cwd: FRONTEND })
  .map((file) => fs.readFileSync(path.join(FRONTEND, file), 'utf8'))
  .join('\n');
const source = files.map((file) => fs.readFileSync(path.join(FRONTEND, file), 'utf8')).join('\n');

const asked = new Set([
  ...[...(source + borrowed).matchAll(/data-i18n(?:-placeholder|-label)?="(\w+)"/g)].map((match) => match[1]),
  ...[...source.matchAll(/\bt\('(\w+)'/g)].map((match) => match[1]),
  ...Object.values(PAGES).map((page) => page.label),
]);
for (const key of asked) assert(TEXT[key], `a page asks for "${key}", which has no text`);
for (const key of Object.keys(TEXT)) assert(asked.has(key) || source.includes(`'${key}'`), `"${key}" is not used by any page`);

// The name in the sidebar is the name of the page.
for (const [section, page] of Object.entries(PAGES)) assert.strictEqual(TEXT[page.label][0], page.title, `${section} has two names`);

globalThis.document = { documentElement: {} };
globalThis.localStorage = { getItem: () => '' };
const { t } = mount(globalThis);
assert.strictEqual(t('daysUnit', { n: 1 }), '1 day');
assert.strictEqual(t('daysUnit', { n: 3 }), '3 days');
console.log('Translations: all checks passed.');
