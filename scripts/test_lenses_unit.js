#!/usr/bin/env node
/**
 * Flaptap — Lenses Unit Test Suite (100% offline, scripted model, temp SQLite)
 * Verifies:
 *  - Quote grounding, coverage merging, chunking and overlap rules
 *  - A finished range is never requested twice, including by a wider or simultaneous run
 *  - Failed requests stay uncovered; a used-up quota stops the run at once
 *  - Item counts agree across the chip, the list and every filter
 *  - Lens library: custom lenses, built-in edits, reset, and user isolation
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dist = path.resolve(__dirname, '../backend/dist');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaptap-lenses-'));
process.env.FLAPTAP_SQLITE_PATH = path.join(tempDir, 'test.sqlite');

const lensDir = path.join(dist, 'modules/tracks/media-hub/lenses');
const timing = require(path.join(lensDir, 'lens-timing.util.js'));
const { LensTaskPool, LensTaskPriority } = require(path.join(lensDir, 'lens-task-pool.js'));
const { LensRepository } = require(path.join(lensDir, 'lens.repository.js'));
const { LensService, toLensLines } = require(path.join(lensDir, 'lens.service.js'));
const { BUILTIN_LENSES, LENS_COLORS, currentColor } = require(path.join(lensDir, 'lens.catalog.js'));
const { SqliteService } = require(path.join(dist, 'core/database/sqlite.service.js'));
const { HistoryRepository } = require(path.join(dist, 'core/database/history.repository.js'));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

/** `count` ten-second lines, each reading "alpha N beta gamma". */
function makeSentences(count) {
  return Array.from({ length: count }, (_, i) => {
    const words = ['Alpha', String(i), 'beta', 'gamma.'].map((word, w) => ({
      i: i * 4 + w, word, clean: word, startMs: i * 10_000 + w * 2_000, endMs: i * 10_000 + w * 2_000 + 1_500,
    }));
    return {
      index: i + 1, text: words.map((w) => w.word).join(' '), words,
      startMs: words[0].startMs, endMs: words[3].endMs,
      startSec: words[0].startMs / 1000, endSec: words[3].endMs / 1000,
    };
  });
}

/** Answers lens prompts like the real model would, and records every request. */
class ScriptedAi {
  constructor() {
    this.detects = [];
    this.cards = 0;
    this.fail = null;
  }

  workLimits() {
    return { parallel: 4, scarce: false };
  }

  async executeChat(_userId, { systemPrompt, userPrompt, textOnly, signal }) {
    assert.strictEqual(textOnly, true, 'lens prompts must run without agent tools');
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (signal?.aborted) throw Object.assign(new Error('Request cancelled.'), { name: 'AbortError' });
    if (systemPrompt.includes('DETECTION only')) {
      this.detects.push(userPrompt);
      const failure = this.fail?.(userPrompt);
      if (failure) throw new Error(failure);
      if (userPrompt.includes('ALREADY FOUND')) return { content: '{"m":[]}' };
      const lines = [...userPrompt.matchAll(/^\[(\d+)\]/gm)].map((m) => Number(m[1]));
      const m = lines.map((i) => ({ i, q: 'beta gamma', l: 'B2', r: 'casual', k: 'kind' }));
      return { content: JSON.stringify({ m: [...m, { i: 1, q: 'invented words', l: 'B1' }, { i: 999, q: 'beta' }] }) };
    }
    this.cards += 1;
    return { content: '```json\n{"cards":[{"n":1,"meaning":"A pair.","gloss":"g","explain":"e","alt":["x"]}]}\n```' };
  }
}

function finished(service, userId, runId) {
  return new Promise((resolve) => {
    const events = [];
    service.subscribe(userId, runId, (event) => {
      events.push(event);
      if (event.type === 'done') resolve({ run: event.run, events });
    });
  });
}

async function main() {
  console.log('Lens timing');
  const [line] = toLensLines({ sentences: makeSentences(1) });

  await test('grounds a quote to exact word boundaries, ignoring case and punctuation', () => {
    assert.deepStrictEqual(timing.groundQuote(line, 'BETA, gamma'), { startMs: 4000, endMs: 7500, quote: 'beta gamma' });
    assert.strictEqual(timing.groundQuote(line, 'eta gamma'), null);
    assert.strictEqual(timing.groundQuote(line, 'delta'), null);
    assert.strictEqual(timing.groundQuote(line, ''), null);
  });

  await test('picks the requested occurrence of a repeated word', () => {
    const words = ['so', 'and', 'so'].map((word, i) => ({ word, startMs: i * 100, endMs: i * 100 + 90 }));
    const repeated = { startMs: 0, endMs: 290, text: 'so and so', words };
    assert.strictEqual(timing.groundQuote(repeated, 'so', 1).startMs, 0);
    assert.strictEqual(timing.groundQuote(repeated, 'so', 2).startMs, 200);
  });

  await test('term keys keep names such as C++ and Node.js distinct', () => {
    assert.strictEqual(timing.toTermKey('  C++, '), 'c++');
    assert.strictEqual(timing.toTermKey('Node.js.'), 'node.js');
    assert.strictEqual(timing.toTermKey("Don't  Worry!"), "don't worry");
  });

  await test('merges coverage and keeps the longest of overlapping matches', () => {
    assert.deepStrictEqual(
      timing.mergeRanges([{ startMs: 5, endMs: 9 }, { startMs: 0, endMs: 5 }, { startMs: 20, endMs: 30 }]),
      [{ startMs: 0, endMs: 9 }, { startMs: 20, endMs: 30 }],
    );
    const kept = timing.dropOverlaps([{ startMs: 0, endMs: 5 }, { startMs: 3, endMs: 20 }], [{ startMs: 30, endMs: 40 }]);
    assert.deepStrictEqual(kept, [{ startMs: 3, endMs: 20 }]);
  });

  await test('chunks stay contiguous, sentence-aligned and within limits', () => {
    const lines = toLensLines({ sentences: makeSentences(100) });
    const chunks = timing.chunkPendingLines(lines, () => true, timing.CHUNK_LIMITS.standard);
    assert.strictEqual(chunks[0].from, 0);
    assert.strictEqual(chunks.at(-1).to, 99);
    chunks.slice(1).forEach((chunk, i) => assert.strictEqual(chunk.from, chunks[i].to + 1));
    assert.ok(chunks.length < timing.chunkPendingLines(lines, () => true, timing.CHUNK_LIMITS.thorough).length);
    const gap = timing.chunkPendingLines(lines.slice(0, 9), (_l, i) => i !== 4, timing.CHUNK_LIMITS.standard);
    assert.deepStrictEqual(gap.map((c) => [c.from, c.to]), [[0, 3], [5, 8]]);
  });

  await test('lines without word timing share their time by word length', () => {
    const [plain] = toLensLines({ sentences: [{ index: 1, text: 'one three', startSec: 1, endSec: 2 }] });
    assert.strictEqual(plain.words[0].startMs, 1000);
    assert.strictEqual(plain.words[1].endMs, 2000);
  });

  await test('the task pool respects its limit and runs urgent work first', async () => {
    const pool = new LensTaskPool(1);
    const order = [];
    let active = 0;
    const job = (name) => async () => {
      active += 1;
      assert.strictEqual(active, 1);
      await new Promise((resolve) => setTimeout(resolve, 2));
      order.push(name);
      active -= 1;
    };
    await Promise.all([
      pool.run(LensTaskPriority.Detect, job('first')),
      pool.run(LensTaskPriority.Recheck, job('recheck')),
      pool.run(LensTaskPriority.Interactive, job('click')),
    ]);
    assert.deepStrictEqual(order, ['first', 'click', 'recheck']);
  });

  console.log('Lens runs');
  const sqlite = new SqliteService();
  const history = new HistoryRepository(sqlite);
  const now = new Date().toISOString();
  for (const id of ['ana', 'bo']) insertUser(sqlite.db, id, now);
  const sentences = makeSentences(90);
  const addLesson = (id, userId = 'ana') =>
    history.saveItem({
      id, userId, track: 'youtube', title: 'Lesson', sentences, chunks: [], createdAt: now,
      transcriptData: { raw: { words: [], canonicalSentences: sentences, sentences, fullText: sentences.map((s) => s.text).join(' ') } },
    }, { userId });
  addLesson('lesson');
  const ai = new ScriptedAi();
  const repo = new LensRepository(sqlite);
  const service = new LensService(ai, history, repo);
  const start = (input, lesson = 'lesson') => service.startRun('ana', lesson, { lensIds: ['fillers'], ...input });

  await test('the first run finds, grounds and explains', async () => {
    const { run } = start({ startMs: 0, endMs: 300_000 });
    const { run: done } = await finished(service, 'ana', run.id);
    assert.strictEqual(done.status, 'completed');
    const state = service.getLessonState('ana', 'lesson');
    assert.strictEqual(state.findings.length, 30, 'one per line; invented quotes and lines are dropped');
    assert.strictEqual(state.cards.length, 1, 'repeated wording shares one explanation');
    assert.strictEqual(ai.cards, 1);
    assert.strictEqual(state.activeRunId, null);
  });

  await test('a finished range costs nothing to run again', () => {
    const before = ai.detects.length;
    const { run, skippedMs } = start({ startMs: 0, endMs: 300_000 });
    assert.strictEqual(run, null);
    assert.ok(skippedMs > 200_000);
    assert.strictEqual(ai.detects.length, before);
  });

  await test('a wider run only requests what is missing', async () => {
    const before = ai.detects.length;
    const { run } = start({ startMs: 0, endMs: 9e9 });
    assert.strictEqual(start({ startMs: 0, endMs: 9e9 }).run, null, 'a second run cannot duplicate work in progress');
    await finished(service, 'ana', run.id);
    const requested = ai.detects.slice(before).join('\n');
    assert.ok(!/^\[\d+\] Alpha 5 /m.test(requested), 'finished lines are not sent again');
    assert.ok(/Alpha 89 /.test(requested));
    const state = service.getLessonState('ana', 'lesson');
    assert.strictEqual(state.findings.length, 90);
    assert.strictEqual(state.coverage.length, 1);
  });

  await test('a failed request stays open and only it is retried', async () => {
    addLesson('flaky');
    ai.fail = (prompt) => /^\[\d+\] Alpha 45 /m.test(prompt) && 'Temporary failure';
    const first = await finished(service, 'ana', start({ startMs: 0, endMs: 9e9 }, 'flaky').run.id);
    assert.strictEqual(first.run.status, 'partial');
    assert.strictEqual(first.run.failedChunks, 1);
    ai.fail = null;
    const second = await finished(service, 'ana', start({ startMs: 0, endMs: 9e9 }, 'flaky').run.id);
    assert.strictEqual(second.run.status, 'completed');
    assert.strictEqual(second.run.totalChunks, 1);
  });

  await test('a used-up quota stops the run with its reason and no retries', async () => {
    addLesson('quota');
    ai.fail = () => 'Individual quota reached. Resets in 5h.';
    const before = ai.detects.length;
    const { run } = await finished(service, 'ana', start({ startMs: 0, endMs: 9e9 }, 'quota').run.id);
    ai.fail = null;
    assert.strictEqual(run.status, 'failed');
    assert.match(run.error, /quota/);
    assert.ok(ai.detects.length - before <= run.totalChunks);
    assert.strictEqual(service.getLessonState('ana', 'quota').coverage.length, 0);
  });

  await test('cancelling keeps finished work and leaves the rest open', async () => {
    addLesson('cancel');
    const { run } = start({ startMs: 0, endMs: 9e9, depth: 'thorough' }, 'cancel');
    const done = finished(service, 'ana', run.id);
    service.cancelRun('ana', run.id);
    assert.strictEqual((await done).run.status, 'cancelled');
    const resumed = await finished(service, 'ana', start({ startMs: 0, endMs: 9e9 }, 'cancel').run.id);
    assert.strictEqual(resumed.run.status, 'completed');
  });

  await test('thorough runs send a second reader after each request', async () => {
    addLesson('deep');
    const before = ai.detects.length;
    const { run } = await finished(service, 'ana', start({ startMs: 0, endMs: 9e9, depth: 'thorough' }, 'deep').run.id);
    assert.strictEqual(ai.detects.length - before, run.totalChunks * 2);
  });

  await test('clearing a lens opens its range again', () => {
    service.clearLens('ana', 'lesson', 'fillers');
    const state = service.getLessonState('ana', 'lesson');
    assert.strictEqual(state.findings.length + state.coverage.length, 0);
  });

  await test('other users cannot read or extract from the lesson', () => {
    assert.throws(() => service.getLessonState('bo', 'lesson'), /not found/i);
    assert.throws(() => service.startRun('bo', 'lesson', { lensIds: ['fillers'], startMs: 0, endMs: 1000 }), /not found/i);
  });

  console.log('Lens library');
  const spec = { goal: 'Find hedges.', include: ['maybe'], exclude: [], kinds: ['hedge'], granularity: 'phrase' };

  await test('custom lenses validate, save and stay private', () => {
    assert.throws(() => service.createLens('ana', { name: '', spec }), /name/);
    const lens = service.createLens('ana', { name: 'Hedges', color: 'javascript:1', idea: 'hedges', spec });
    assert.match(lens.color, /^#[0-9A-F]{6}$/);
    assert.ok(service.listLenses('ana').some((l) => l.id === lens.id));
    assert.ok(!service.listLenses('bo').some((l) => l.id === lens.id));
  });

  await test('cosmetic edits keep finished ranges; new instructions reopen them', () => {
    const revision = () => service.listLenses('ana').find((l) => l.id === 'fillers').revision;
    const original = revision();
    service.updateLens('ana', 'fillers', { name: 'Um and uh' });
    assert.strictEqual(revision(), original);
    service.updateLens('ana', 'fillers', { spec });
    assert.notStrictEqual(revision(), original);
    service.removeLens('ana', 'fillers');
    const restored = service.listLenses('ana').find((l) => l.id === 'fillers');
    assert.strictEqual(restored.revision, original);
    assert.strictEqual(restored.customized, false);
  });

  await test('known terms are normalized and reversible', () => {
    service.setKnownTerm('ana', 'Beta  Gamma!', true);
    assert.deepStrictEqual(service.getLessonState('ana', 'lesson').knownTerms, ['beta gamma']);
    service.setKnownTerm('ana', 'beta gamma', false);
    assert.deepStrictEqual(service.getLessonState('ana', 'lesson').knownTerms, []);
  });

  await test('chip, list and filter numbers all count items, and add up', async () => {
    const store = await openStore();
    const { view, known } = store.state;
    const shown = () => store.groupItems(store.getVisible()).length;
    const options = (set, field, values) => values.reduce((sum, v) => sum + store.countOption(set, field, v), 0);
    const agree = () => {
      assert.strictEqual(store.countsByLens().get('tech').shown, shown(), 'chip and list');
      if (!view.levels.size) assert.strictEqual(options('levels', 'cefr', store.LEVELS), shown(), 'levels add up');
      if (!view.registers.size) assert.strictEqual(options('registers', 'register', store.REGISTERS), shown(), 'styles add up');
    };

    assert.strictEqual(store.getVisible().length, 5);
    assert.strictEqual(shown(), 3, 'a repeated term is one item');
    agree();

    for (const level of store.LEVELS) {
      for (const register of store.REGISTERS) {
        view.levels.clear();
        view.registers.clear();
        store.toggleView('levels', level);
        agree();
        const promised = store.countOption('registers', 'register', register);
        store.toggleView('registers', register);
        agree();
        assert.strictEqual(shown(), promised, `${level} + ${register} shows what its pill promised`);
      }
    }

    store.updateView((v) => { v.levels.clear(); v.registers.clear(); v.hideKnown = true; });
    known.add('agent');
    store.updateView(() => {});
    assert.strictEqual(shown(), 2);
    agree();
    store.toggleView('hiddenLenses', 'tech');
    assert.strictEqual(shown(), 0);
  });

  await test('studied items count once per term, and a failed save is taken back', async () => {
    const store = await openStore();
    assert.deepStrictEqual(store.progress(), { done: 0, total: 3 });
    await store.setKnown('agent', true);
    assert.deepStrictEqual(store.progress('tech'), { done: 1, total: 3 });
    const offline = await openStore({ offline: true });
    await assert.rejects(offline.setKnown('agent', true));
    assert.deepStrictEqual(offline.progress(), { done: 0, total: 3 });
  });

  await test('repeat is off at first, then stays as it was left', async () => {
    const storage = {};
    const store = await openStore({ storage });
    assert.strictEqual(store.state.prefs.loop, false);
    store.setPref('loop', true);
    assert.strictEqual((await openStore({ storage })).state.prefs.loop, true);
  });

  await test('every built-in lens has a colour of its own, and first-palette colours move on', () => {
    const colors = BUILTIN_LENSES.map((l) => l.color);
    assert.strictEqual(new Set(colors).size, colors.length);
    colors.forEach((c) => assert.ok(LENS_COLORS.includes(c), c));
    assert.strictEqual(currentColor('#FFD60A'), '#FFC21A');
  });

  console.log(`\n${passed} lens tests passed.`);
}

/** The browser store on a small lesson: "agent" is said three times. */
async function openStore({ storage = {}, offline = false } = {}) {
  const finding = (id, termKey, cefr, register) => ({ id, lensId: 'tech', termKey, cefr, register, startMs: Number(id) * 1000, endMs: Number(id) * 1000 + 500 });
  const lesson = {
    findings: [
      finding('1', 'agent', 'B1', 'neutral'), finding('2', 'agent', 'B1', 'neutral'), finding('3', 'agent', 'B1', 'neutral'),
      finding('4', 'cloud', 'B1', 'professional'), finding('5', 'prompt', 'C1', 'professional'),
    ],
    cards: [], coverage: [], knownTerms: [], runs: [], activeRunId: null,
  };
  const window = {
    addEventListener: () => {},
    FlaptapStudioBridge: {
      getTranslationLanguage: () => 'ar',
      apiFetch: async (url) => {
        if (offline && url.endsWith('/known')) throw new Error('offline');
        return url.includes('/lessons/') ? lesson : { lenses: [{ id: 'tech', color: '#FFC21A' }] };
      },
    },
  };
  const source = fs.readFileSync(path.resolve(__dirname, '../frontend/lenses/store.js'), 'utf8');
  new Function('window', 'localStorage', source)(window, { getItem: (k) => storage[k] ?? null, setItem: (k, v) => (storage[k] = v) });
  await window.FlaptapLensStore.openLesson('lesson');
  return window.FlaptapLensStore;
}

/** Fills whatever columns the users table requires, so schema additions do not break this suite. */
function insertUser(db, id, now) {
  const columns = db.prepare('PRAGMA table_info(users)').all().filter((c) => c.name === 'id' || (c.notnull && c.dflt_value === null));
  const values = columns.map((c) => (c.name === 'id' ? id : /_at$/.test(c.name) ? now : `${c.name}-${id}`));
  db.prepare(`INSERT INTO users (${columns.map((c) => c.name).join(',')}) VALUES (${columns.map(() => '?').join(',')})`).run(...values);
}

main()
  .then(() => 0, (err) => {
    console.error(err);
    return 1;
  })
  .then((code) => {
    fs.rmSync(tempDir, { recursive: true, force: true });
    process.exit(code);
  });
