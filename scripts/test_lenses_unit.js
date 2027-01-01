#!/usr/bin/env node
/**
 * Flaptap — Lenses Unit Test Suite (100% offline, scripted model, temp SQLite)
 * Verifies:
 *  - Quote grounding, coverage merging and how lines are shared out between requests
 *  - One request finds, files and explains; items are stored while the answer is still being written
 *  - Every expression of a video belongs to one section only
 *  - A finished range is never requested twice; an answer that stops early only costs the rest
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

const lensDir = path.join(dist, 'modules/playroom/lenses');
const timing = require(path.join(lensDir, 'lens-timing.util.js'));
const { LensTaskPool, LensTaskPriority } = require(path.join(lensDir, 'lens-task-pool.js'));
const { LensClaims, onePerExpression } = require(path.join(lensDir, 'lens-claims.js'));
const { buildExtractPrompt } = require(path.join(lensDir, 'lens.prompt.js'));
const { JsonItemStream } = require(path.join(dist, 'core/ai/json-item-stream.js'));
const { partsFor } = require(path.join(dist, 'core/ai/request-planner.js'));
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

/** Answers lens prompts like the real model would, a few characters at a time, and records every request. */
class ScriptedAi {
  constructor() {
    this.reads = [];
    this.cards = 0;
    this.limits = { parallel: 4, scarce: false };
    this.fail = null;
    this.answer = null;
    this.cutAfter = 0;
    this.inOnePiece = false;
  }

  workLimits() {
    return this.limits;
  }

  async executeChat(_userId, { systemPrompt, userPrompt, textOnly, signal, onDelta }) {
    assert.strictEqual(textOnly, true, 'lens prompts must run without agent tools');
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (signal?.aborted) throw Object.assign(new Error('Request cancelled.'), { name: 'AbortError' });
    if (systemPrompt.includes('You write study cards')) {
      this.cards += 1;
      const count = [...userPrompt.matchAll(/^\d+\. "/gm)].length;
      return { content: '```json\n' + JSON.stringify({ cards: Array.from({ length: count }, (_, i) => ({ n: i + 1, ...CARD })) }) + '\n```' };
    }
    this.reads.push(userPrompt);
    const failure = this.fail?.(userPrompt);
    if (failure) throw new Error(failure);
    const lines = [...userPrompt.matchAll(/^\[(\d+)\] (.*)$/gm)].map((m) => ({ i: Number(m[1]), text: m[2] }));
    const items = userPrompt.includes('SECOND READER') || userPrompt.includes('second reader')
      ? []
      : this.answer
        ? this.answer(lines, { systemPrompt, userPrompt })
        : [
            ...lines.map(({ i }, n) => ({ i, s: 'A', q: 'beta gamma', ...(n ? {} : { k: 'kind', l: 'B2', r: 'casual', ...CARD }) })),
            { i: 1, s: 'A', q: 'invented words', l: 'B1', ...CARD }, { i: 999, s: 'A', q: 'beta' },
          ];
    let content = JSON.stringify({ items });
    if (this.cutAfter) {
      content = content.slice(0, this.cutAfter);
      this.cutAfter = 0;
    }
    if (!this.inOnePiece) for (let at = 0; at < content.length; at += 37) onDelta(content.slice(at, at + 37));
    return { content };
  }
}

const CARD = { m: 'A pair.', g: 'g', e: 'e', p: '/p/', y: 'BEH', t: 't', x: 'x', z: 'z', a: ['x'] };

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

  await test('merges neighbouring ranges', () => {
    assert.deepStrictEqual(
      timing.mergeRanges([{ startMs: 5, endMs: 9 }, { startMs: 0, endMs: 5 }, { startMs: 20, endMs: 30 }]),
      [{ startMs: 0, endMs: 9 }, { startMs: 20, endMs: 30 }],
    );
  });

  await test('parts are contiguous, whole sentences and about the same size', () => {
    const lines = toLensLines({ sentences: makeSentences(100) });
    const parts = timing.splitPendingLines(lines, () => true, 3);
    assert.strictEqual(parts.length, 3);
    assert.strictEqual(parts[0].from, 0);
    assert.strictEqual(parts.at(-1).to, 99);
    parts.slice(1).forEach((part, i) => assert.strictEqual(part.from, parts[i].to + 1));
    parts.forEach((p) => assert.ok(Math.abs(p.to - p.from + 1 - 33) <= 1));
    const gap = timing.splitPendingLines(lines.slice(0, 9), (_l, i) => i !== 4, 1);
    assert.deepStrictEqual(gap.map((c) => [c.from, c.to]), [[0, 3], [5, 8]]);
  });

  await test('a short job is one request, a long one uses what the engine allows', () => {
    const engine = { parallel: 3, scarce: false };
    assert.strictEqual(partsFor(900, engine), 1);
    assert.strictEqual(partsFor(12_000, engine), 3);
    assert.strictEqual(partsFor(12_000, { parallel: 4, scarce: true }), 1, 'a counted quota gets one request');
    assert.strictEqual(partsFor(160_000, engine), 10, 'parts never get longer than a model answers well');
    assert.strictEqual(partsFor(6_000, { parallel: 1, scarce: false, maxOutputTokens: 4_000 }), 3);
  });

  await test('items are read out of an answer that is still being written', () => {
    const stream = new JsonItemStream();
    const text = 'Sure:\n```json\n{"items":[{"q":"a \\"b\\" }","a":["x"]},{"q":"two","n":{"deep":[{"no":1}]}},]}\n```';
    const seen = [];
    for (const ch of text) seen.push(...stream.push(ch));
    assert.deepStrictEqual(seen, [{ q: 'a "b" }', a: ['x'] }, { q: 'two', n: { deep: [{ no: 1 }] } }]);
    assert.ok(stream.started && stream.complete);
    const cut = new JsonItemStream();
    assert.strictEqual(cut.push('{"items":[{"q":"one"},{"q":"tw').length, 1);
    assert.strictEqual(cut.complete, false);
    const thinking = new JsonItemStream();
    assert.strictEqual(thinking.push('<think>{"items":[{"q":"draft"}]}').length, 0);
    assert.deepStrictEqual(thinking.push('</think>[{"q":"real"}]'), [{ q: 'real' }]);
    const other = new JsonItemStream();
    other.push('{"error":"no"}');
    assert.strictEqual(other.started, false, 'an answer without a list is not an empty list');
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
      pool.run(LensTaskPriority.Extract, job('first')),
      pool.run(LensTaskPriority.Review, job('recheck')),
      pool.run(LensTaskPriority.Interactive, job('click')),
    ]);
    assert.deepStrictEqual(order, ['first', 'click', 'recheck']);
  });

  console.log('One section per expression');
  const lensOf = (id) => BUILTIN_LENSES.find((l) => l.id === id);
  const mention = (lensId, termKey, startMs, endMs, lineStartMs = 0) => ({ id: `${lensId}-${startMs}`, lensId, termKey, startMs, endMs, lineStartMs });

  await test('the first section keeps an expression and its repeats', () => {
    const claims = new LensClaims(BUILTIN_LENSES);
    assert.ok(claims.claim(mention('idioms', 'keep in mind', 0, 900)));
    assert.ok(!claims.claim(mention('slang', 'keep in mind', 5000, 5900, 5000)));
    assert.ok(claims.claim(mention('idioms', 'keep in mind', 5000, 5900, 5000)));
    assert.strictEqual(claims.ownerOf('keep in mind'), 'idioms');
  });

  await test('items never share words, except an expression inside a whole statement', () => {
    const claims = new LensClaims(BUILTIN_LENSES);
    assert.ok(claims.claim(mention('opinions', 'this is a total game changer for me', 0, 3000)));
    assert.ok(claims.claim(mention('idioms', 'game changer', 1200, 2000)));
    assert.ok(!claims.claim(mention('vocabulary', 'changer', 1600, 2000)));
    assert.ok(!claims.claim(mention('slang', 'changer for me', 1600, 3000)));
    assert.ok(!claims.claim(mention('creator-moves', 'for me please', 2400, 3600)));
    assert.ok(claims.claim(mention('vocabulary', 'total', 900, 1190)));
  });

  await test('lessons stored with several sections per expression show one', () => {
    const shown = onePerExpression(BUILTIN_LENSES, [
      mention('linking', 'kind of crazy', 0, 900), mention('vocabulary', 'crazy', 600, 900), mention('slang', 'kind of crazy', 0, 900),
      mention('linking', 'want to', 2000, 2400),
    ]);
    assert.deepStrictEqual(shown.map((f) => [f.lensId, f.termKey]), [['slang', 'kind of crazy'], ['linking', 'want to']]);
  });

  await test('the prompt names every section once and asks for finished items', () => {
    const lines = toLensLines({ sentences: makeSentences(4) });
    const language = { code: 'ar', displayLabel: 'Arabic', promptStyle: 'clear Modern Standard Arabic' };
    const { system, user } = buildExtractPrompt({
      lenses: [lensOf('idioms'), lensOf('opinions')], lines, ref: { from: 1, to: 2 }, language, videoTitle: 'T',
      explained: [{ lensId: 'opinions', quote: 'beta' }], skip: ['gamma'],
    });
    assert.match(system, /^\[A\] Idioms: /m);
    assert.match(system, /^\[B\] Opinions: /m);
    assert.strictEqual(system.split('clear Modern Standard Arabic').length, 2, 'the language style is described once');
    assert.ok(system.length < 4_600, `the prompt stays short: ${system.length}`);
    assert.match(user, /EXPLAINED: B "beta"/);
    assert.match(user, /\(context\) Alpha 0[\s\S]*^\[1\] Alpha 1[\s\S]*\(context\) Alpha 3/m);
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
    assert.strictEqual(state.findings[7].kind, 'kind', 'a repeat keeps the tags of the first mention');
    assert.strictEqual(ai.cards, 0, 'finding and explaining is one stage');
    assert.strictEqual(ai.reads.length, 1, 'a short part of a video is one request');
    assert.strictEqual(done.itemCount, 1, 'an expression counts once, however often it is said');
    assert.strictEqual(state.activeRunId, null);
  });

  await test('a finished range costs nothing to run again', () => {
    const before = ai.reads.length;
    const { run, skippedMs } = start({ startMs: 0, endMs: 300_000 });
    assert.strictEqual(run, null);
    assert.ok(skippedMs > 200_000);
    assert.strictEqual(ai.reads.length, before);
  });

  await test('a wider run only requests what is missing', async () => {
    const before = ai.reads.length;
    const { run } = start({ startMs: 0, endMs: 9e9 });
    assert.strictEqual(start({ startMs: 0, endMs: 9e9 }).run, null, 'a second run cannot duplicate work in progress');
    await finished(service, 'ana', run.id);
    const requested = ai.reads.slice(before).join('\n');
    assert.ok(!/^\[\d+\] Alpha 5 /m.test(requested), 'finished lines are not sent again');
    assert.ok(/Alpha 89 /.test(requested));
    const state = service.getLessonState('ana', 'lesson');
    assert.strictEqual(state.findings.length, 90);
    assert.strictEqual(state.coverage.length, 1);
  });

  await test('items are stored and shown while the answer is still being written', async () => {
    addLesson('live');
    const { run } = start({ startMs: 0, endMs: 9e9 }, 'live');
    const { events } = await finished(service, 'ana', run.id);
    const first = events.findIndex((e) => e.type === 'items');
    assert.ok(first >= 0 && first < events.findIndex((e) => e.type === 'coverage'));
    assert.strictEqual(events[first].cards.length, 1, 'the explanation comes with the item');
    assert.strictEqual(events.at(-1).run.progress, 1);
  });

  await test('an engine that answers in one piece works the same', async () => {
    addLesson('whole');
    ai.inOnePiece = true;
    await finished(service, 'ana', start({ startMs: 0, endMs: 9e9 }, 'whole').run.id);
    ai.inOnePiece = false;
    assert.strictEqual(service.getLessonState('ana', 'whole').findings.length, 90);
  });

  await test('an answer that stops early keeps its items, and only the rest is asked for again', async () => {
    addLesson('cut');
    const before = ai.reads.length;
    ai.cutAfter = 1200;
    const { run } = await finished(service, 'ana', start({ startMs: 0, endMs: 300_000 }, 'cut').run.id);
    assert.strictEqual(run.status, 'completed');
    assert.strictEqual(ai.reads.length - before, 2);
    assert.ok(!/^\[1\] Alpha 0 /m.test(ai.reads.at(-1)), 'finished lines are not sent again');
    const state = service.getLessonState('ana', 'cut');
    assert.strictEqual(state.findings.length, 30);
    assert.strictEqual(state.coverage.length, 1);
  });

  await test('all sections are read in one request, and each expression lands in one of them', async () => {
    addLesson('many');
    const before = ai.reads.length;
    ai.answer = (lines) => lines.flatMap(({ i }) => [
      { i, s: 'A', q: 'beta gamma', k: 'idiom', l: 'B1', r: 'casual', ...CARD },
      { i, s: 'B', q: 'Beta Gamma', k: 'slang', l: 'B1', r: 'slang', ...CARD },
      { i, s: 'C', q: 'alpha', k: 'noun', l: 'A1', r: 'neutral', ...CARD },
      { i, s: 'C', q: 'gamma', k: 'noun', l: 'A1', r: 'neutral', ...CARD },
    ]);
    const lensIds = ['idioms', 'slang', 'vocabulary'];
    await finished(service, 'ana', start({ lensIds, startMs: 0, endMs: 60_000 }, 'many').run.id);
    const state = service.getLessonState('ana', 'many');
    assert.strictEqual(ai.reads.length - before, 1);
    assert.deepStrictEqual([...new Set(state.findings.map((f) => `${f.lensId}:${f.termKey}`))].sort(), ['idioms:beta gamma', 'vocabulary:alpha']);
    assert.deepStrictEqual(state.coverage.map((c) => c.lensId).sort(), lensIds);

    ai.answer = (lines, { userPrompt }) => {
      assert.match(userPrompt, /COLLECTED ELSEWHERE, leave out: .*beta gamma/i);
      return lines.map(({ i }) => ({ i, s: 'A', q: 'beta gamma', ...CARD }));
    };
    await finished(service, 'ana', start({ lensIds: ['linking'], startMs: 0, endMs: 60_000 }, 'many').run.id);
    ai.answer = null;
    assert.ok(!service.getLessonState('ana', 'many').findings.some((f) => f.lensId === 'linking'), 'a later extraction does not repeat it either');
  });

  await test('two mentions in one line are told apart, and a missing explanation is written once at the end', async () => {
    const words = 'so we go so fast'.split(' ').map((word, i) => ({ word, startMs: i * 1000, endMs: i * 1000 + 900 }));
    const one = [{ index: 1, text: 'so we go so fast', words, startMs: 0, endMs: 4900, startSec: 0, endSec: 4.9 }];
    history.saveItem({
      id: 'twice', userId: 'ana', track: 'youtube', title: 'Twice', sentences: one, chunks: [], createdAt: now,
      transcriptData: { raw: { words: [], canonicalSentences: one, sentences: one, fullText: 'so we go so fast' } },
    }, { userId: 'ana' });
    ai.answer = () => [{ i: 1, s: 'A', q: 'so' }, { i: 1, s: 'A', q: 'so' }, { i: 1, s: 'A', q: 'so' }];
    ai.cards = 0;
    await finished(service, 'ana', start({ startMs: 0, endMs: 9e9 }, 'twice').run.id);
    ai.answer = null;
    const state = service.getLessonState('ana', 'twice');
    assert.deepStrictEqual(state.findings.map((f) => f.startMs), [0, 3000]);
    assert.strictEqual(state.cards.length, 1);
    assert.strictEqual(ai.cards, 1);
  });

  await test('the estimate matches what a run sends', async () => {
    addLesson('plan');
    const input = { lensIds: ['fillers', 'vocabulary'], startMs: 0, endMs: 9e9 };
    const { requests, items } = service.estimateRun('ana', 'plan', input);
    assert.ok(items > 20);
    assert.strictEqual(start(input, 'plan').run.totalChunks, requests);
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  await test('a failed request stays open and only it is retried', async () => {
    addLesson('flaky');
    ai.fail = (prompt) => /^\[\d+\] Alpha 45 /m.test(prompt) && 'Temporary failure';
    const lensIds = ['fillers', 'vocabulary', 'idioms', 'slang', 'openers'];
    const first = await finished(service, 'ana', start({ lensIds, startMs: 0, endMs: 9e9 }, 'flaky').run.id);
    assert.strictEqual(first.run.status, 'partial');
    assert.strictEqual(first.run.failedChunks, 1);
    ai.fail = null;
    const second = await finished(service, 'ana', start({ lensIds, startMs: 0, endMs: 9e9 }, 'flaky').run.id);
    assert.strictEqual(second.run.status, 'completed');
    const coverage = service.getLessonState('ana', 'flaky').coverage;
    assert.strictEqual(coverage.length, lensIds.length, 'every section ends with one finished range');
  });

  await test('a used-up quota stops the run with its reason and no retries', async () => {
    addLesson('quota');
    ai.fail = () => 'Individual quota reached. Resets in 5h.';
    const before = ai.reads.length;
    const { run } = await finished(service, 'ana', start({ startMs: 0, endMs: 9e9 }, 'quota').run.id);
    ai.fail = null;
    assert.strictEqual(run.status, 'failed');
    assert.match(run.error, /quota/);
    assert.ok(ai.reads.length - before <= run.totalChunks);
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

  await test('thorough runs send a second reader after each part', async () => {
    addLesson('deep');
    const before = ai.reads.length;
    const { run } = await finished(service, 'ana', start({ startMs: 0, endMs: 9e9, depth: 'thorough' }, 'deep').run.id);
    assert.strictEqual(ai.reads.length - before, run.totalChunks * 2);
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
  window.FlaptapLensText = require('../frontend/lenses/text.js');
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
