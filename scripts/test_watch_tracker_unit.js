/** Watch tracker: only video that really played counts. Run: npm run test:watch-tracker:unit */
const assert = require('node:assert/strict');
const test = require('node:test');
const { createRanges } = require('../frontend/content-plus/watch-tracker.js');

const play = (ranges, ...times) => times.forEach((t) => ranges.sample(t));
const total = (taken) => taken.reduce((sum, [a, b]) => sum + b - a, 0);

test('continuous playback becomes one range', () => {
  const ranges = createRanges();
  play(ranges, 0, 1, 2, 3, 4);
  assert.deepEqual(ranges.take(), [[0, 4]]);
});

test('skipping ahead does not count the skipped part', () => {
  const ranges = createRanges();
  play(ranges, 0, 1, 2, 300, 301);
  assert.deepEqual(ranges.take(), [[0, 2], [300, 301]]);
});

test('a repeated line counts once', () => {
  const ranges = createRanges();
  play(ranges, 10, 11, 12, 10, 11, 12, 10, 11, 12);
  assert.equal(total(ranges.take()), 2);
});

test('playing at 2x still counts as watched', () => {
  const ranges = createRanges();
  play(ranges, 0, 2, 4, 6);
  assert.deepEqual(ranges.take(), [[0, 6]]);
});

test('a pause and a jump start a new stretch', () => {
  const ranges = createRanges();
  play(ranges, 0, 1, 2);
  ranges.lift();
  play(ranges, 4, 5);
  assert.deepEqual(ranges.take(), [[0, 2], [4, 5]]);
});

test('taking a report empties it but keeps the playhead', () => {
  const ranges = createRanges();
  play(ranges, 0, 1);
  ranges.take();
  play(ranges, 2);
  assert.deepEqual(ranges.take(), [[1, 2]]);
});
