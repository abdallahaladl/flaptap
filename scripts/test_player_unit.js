#!/usr/bin/env node
/**
 * Flaptap — Player Unit Test Suite (100% offline, simulated time)
 * Verifies the media clock that drives the word highlight:
 *  - It follows the voice closely when the player's readings arrive late or in steps
 *  - It never runs backwards, survives stalls, and follows seeks and speed changes at once
 */

'use strict';

const assert = require('assert');
const { create } = require('../frontend/player/media-clock.js');

const FRAME = 1 / 60;

/** Plays `seconds` of video; `report(truth, frame)` is what the player says. Returns the worst errors after warm-up. */
function play({ rate = 1, seconds = 10, report }) {
  let now = 0;
  const clock = create(() => now);
  let late = 0;
  let early = 0;
  let last = -Infinity;
  for (let frame = 0; frame * FRAME < seconds; frame += 1) {
    now = frame * FRAME;
    const truth = now * rate;
    const shown = clock.read(report(truth, frame), rate);
    assert.ok(shown >= last, 'The clock ran backwards');
    last = shown;
    if (now < 1.5) continue;
    late = Math.max(late, truth - shown);
    early = Math.max(early, shown - truth);
  }
  return { late, early };
}

const tests = {
  'exact readings pass through unchanged'() {
    const { late, early } = play({ report: (truth) => truth });
    assert.ok(late < 1e-9 && early < 1e-9);
  },
  'readings that only change every 250 ms stay within one frame'() {
    for (const rate of [0.5, 0.75, 1, 2]) {
      const step = 0.25 * rate;
      const { late, early } = play({ rate, report: (truth) => Math.floor(truth / step + 1e-9) * step });
      assert.ok(late <= FRAME * rate + 1e-9 && early < 1e-9, `rate ${rate}: late ${late}, early ${early}`);
    }
  },
  'readings that arrive late by a varying amount are never shown early'() {
    const delays = [0.02, 0.09, 0.005, 0.14, 0.03, 0.06];
    const { late, early } = play({ report: (truth, frame) => Math.max(0, truth - delays[frame % delays.length]) });
    assert.ok(late <= 0.006 && early < 1e-9, `late ${late}, early ${early}`);
  },
  'a stalled player is never led by more than 0.4 s'() {
    let now = 0;
    const clock = create(() => now);
    clock.read(5);
    now = 3;
    assert.ok(clock.read(5) <= 5.4 + 1e-9);
  },
  'a seek back, a reset and a speed change take effect at once'() {
    let now = 0;
    const clock = create(() => now);
    clock.read(20);
    now = 0.1;
    assert.strictEqual(clock.read(8), 8);
    now = 0.2;
    assert.strictEqual(clock.read(8.1, 0.5), 8.1);
    clock.reset();
    assert.strictEqual(clock.read(3, 0.5), 3);
  },
};

for (const [name, run] of Object.entries(tests)) {
  run();
  console.log(`  ✓ ${name}`);
}
console.log(`\n${Object.keys(tests).length} player tests passed.`);
