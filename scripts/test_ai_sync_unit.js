#!/usr/bin/env node
/**
 * Model sync and request planning: effort levels read from the providers' own lists, new, renamed and
 * withdrawn models, running without agent programs, exact names in results, and work sent side by side.
 * Offline: the provider is a mock on this machine.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMockProvider, KEY } = require('./fixtures/mock_ai_provider');

const dist = process.env.FLAPTAP_DIST || path.resolve(__dirname, '../backend/dist');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-sync-test-'));
process.env.FLAPTAP_SQLITE_PATH = path.join(work, 'test.sqlite');
process.env.FLAPTAP_AI_CATALOG_URL = 'off';
process.env.FLAPTAP_AI_RUNTIME_DIR = path.join(work, 'runtime');
process.env.FLAPTAP_AI_AGENTS = 'off';

const load = (file) => require(path.join(dist, file));
const { SqliteService } = load('core/database/sqlite.service.js');
const planner = load('core/ai/request-planner.js');
const { WordLookupService } = load('core/ai/word-lookup.service.js');
const { PlayroomAnalysisService } = load('modules/playroom/playroom.analysis.service.js');
const { PlayroomTranslationService } = load('modules/playroom/playroom.translation.service.js');
const { effortChoices, resolveEffort, sortEfforts } = load('modules/ai-engines/ai-engines.effort.js');
const { compareModels } = load('modules/ai-engines/ai-engines.changes.js');
const { AiCatalogService, compactCatalog } = load('modules/ai-engines/ai-engines.catalog.service.js');
const { AiHttpService } = load('modules/ai-engines/ai-engines.http.service.js');
const { AiAgentsService } = load('modules/ai-engines/ai-engines.agents.service.js');
const { AiLinkDetectorService } = load('modules/ai-engines/ai-engines.detector.service.js');
const { AiEnginesRepository } = load('modules/ai-engines/ai-engines.repository.js');
const { AiEnginesService } = load('modules/ai-engines/ai-engines.service.js');
const { AntigravityRepository } = load('modules/antigravity/antigravity.repository.js');
const { AntigravityService } = load('modules/antigravity/antigravity.service.js');

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  ✗ FAILED ${name}\n    ${String(err?.stack || err).split('\n').slice(0, 6).join('\n    ')}`);
  }
}

/** Shapes copied from the live lists of OpenRouter and OpenCode. */
const router = (id, extra = {}) => ({
  id, name: id.toUpperCase(), canonical_slug: extra.canonical || id, context_length: 100000, architecture: { input_modalities: ['text'], output_modalities: ['text'] },
  supported_parameters: ['reasoning', 'response_format', 'temperature'], pricing: { prompt: '0', completion: '0' }, reasoning: null, ...extra,
});
const gateway = (id, extra = {}) => ({
  id, name: id, type: 'chat', modalities: { input: ['text', 'image/png'], output: ['text'] },
  capabilities: { reasoning: { supported: true, toggle: false, effort: ['low', 'high', 'max'], default: { type: 'effort', value: 'high' } } },
  recommended_api: 'chat-completions', api: { 'chat-completions': { base_url: 'https://opencode.ai/inference/openai/v1' } }, ...extra,
});

async function main() {
  const { server, requests, lists } = createMockProvider();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const sqlite = new SqliteService();
  const catalog = new AiCatalogService(sqlite);
  catalog.use(compactCatalog({ openrouter: { id: 'openrouter', name: 'OpenRouter', npm: '@openrouter/ai-sdk-provider', env: [], models: {} } }));
  const http = new AiHttpService(catalog);
  const build = () => {
    const agents = new AiAgentsService(catalog);
    const engines = new AiEnginesService(new AiEnginesRepository(sqlite), catalog, http, agents, new AiLinkDetectorService(catalog, http));
    const runner = { resolveBinaryPath: () => { throw new Error('not installed'); } };
    const ai = new AntigravityService(runner, new AntigravityRepository(sqlite), {}, engines);
    return { engines, ai };
  };
  let { engines, ai } = build();
  const link = (user, mode, model, extra = {}) =>
    engines.createConnection(user, { label: `Link ${mode}`, baseUrl: `${base}/${mode}/v1`, format: 'openai-chat', authStyle: 'bearer', apiKey: KEY, model, ...extra }, true);
  const ask = { userPrompt: 'Hi', systemPrompt: 'Be brief.', feature: 'ai-chat:send' };
  const sentTo = (mode) => requests.filter((r) => r.mode === mode && r.method === 'POST');
  const fails = async (promise, pattern) => {
    const err = await promise.then(() => null, (e) => e);
    assert.ok(err, 'expected a failure');
    assert.match(err.message, pattern);
    return err;
  };

  console.log('\nEffort levels from the provider');
  await test('OpenRouter: levels, default, required thinking, budgets and models without thinking', () => {
    const read = (reasoning, more) => http.readModelList({ data: [router('a/b', { reasoning, ...more })] }, 'openrouter')[0];
    const full = read({ mandatory: true, default_effort: 'high', default_enabled: true, supported_efforts: ['max', 'high', 'low'] });
    assert.deepStrictEqual([effortChoices(full), full.defaultEffort, full.reasoningRequired], [['low', 'high', 'max'], 'high', true]);
    assert.deepStrictEqual(effortChoices(read(null, { supported_parameters: ['temperature'] })), []);
    assert.strictEqual(http.readModelList({ data: [router('a/b', { expiration_date: '2027-01-31' })] }, 'openrouter')[0].expiresAt, '2027-01-31');
  });
  await test('OpenCode: levels, default and vision; models that cannot chat are left out', () => {
    const found = http.readModelList({ data: [gateway('kimi'), gateway('vectors', { type: 'embedding', api: { embeddings: { base_url: 'https://opencode.ai/x' } }, recommended_api: 'embeddings' })] }, 'opencode');
    assert.deepStrictEqual(found.map((m) => m.id), ['kimi']);
    assert.deepStrictEqual([effortChoices(found[0]), found[0].defaultEffort, found[0].vision], [['low', 'high', 'max'], 'high', true]);
  });
  await test('an address in a model list is used only on the host the key belongs to', () => {
    const target = { name: 'x', providerId: 'opencode', baseUrl: 'https://opencode.ai/inference/openai/v1', format: 'openai-chat', authStyle: 'bearer', apiKey: KEY, allowPrivate: false };
    const at = (base_url) => http.readModelList({ data: [gateway('kimi', { api: { 'chat-completions': { base_url } } })] }, 'opencode', target)[0].baseUrl;
    assert.strictEqual(at('https://opencode.ai/inference/other/v1'), 'https://opencode.ai/inference/other/v1');
    assert.strictEqual(at('https://evil.example/v1'), undefined);
  });
  await test('an effort the model does not have is refused; presets take the closest real one', () => {
    const model = { id: 'm', name: 'M', efforts: ['low', 'high'] };
    assert.throws(() => resolveEffort('custom', 'ultra', model), (e) => e.code === 'unsupported' && /low, high/.test(e.message));
    assert.strictEqual(resolveEffort('custom', 'high', model), 'high');
    assert.ok(model.efforts.includes(resolveEffort('balanced', '', model)));
    assert.deepStrictEqual(sortEfforts(['max', 'none', 'high']), ['none', 'high', 'max']);
  });

  console.log('\nChanges in a model list');
  await test('new, removed, renamed, changed and ending models are told apart', () => {
    const m = (id, extra) => ({ id, name: id, efforts: ['low'], ...extra });
    const changes = compareModels(
      [m('keep'), m('gone'), m('old', { canonicalId: 'c1' }), m('levels')],
      [m('keep', { expiresAt: '2027-02-01' }), m('new'), m('fresh', { canonicalId: 'c1' }), m('levels', { efforts: ['low', 'high'] })], 'now');
    assert.deepStrictEqual(changes.map((c) => `${c.kind}:${c.modelId}${c.renamedTo ? `>${c.renamedTo}` : ''}`).sort(),
      ['added:new', 'changed:levels', 'expires:keep', 'removed:gone', 'renamed:old>fresh']);
    assert.deepStrictEqual(compareModels([], [m('a')], 'now'), [], 'a first list is not news');
  });

  console.log('\nRunning on API links alone');
  await test('without a link the reason is clear and no program is offered', async () => {
    assert.strictEqual(engines.getState('u1').activeEngineId, 'none');
    await fails(ai.executeChat('u1', ask), /Add an API link/);
  });
  lists.sync = [router('lab/one', { canonical: 'lab-one' }), router('lab/two')];
  let one;
  await test('the first link answers at once, with exact names and a stored snapshot', async () => {
    one = link('u1', 'sync', 'lab/one').engineId;
    assert.strictEqual(engines.getState('u1').activeEngineId, one);
    const res = await ai.executeChat('u1', ask);
    assert.deepStrictEqual([res.modelUsed, res.fallbackFrom], ['lab/one', undefined]);
    const facts = engines.describe(engines.plan('u1', 'ai-chat')[0]);
    assert.deepStrictEqual([facts.model, facts.effort, facts.effortSource], ['lab/one', '', 'fixed']);
    assert.ok((await engines.detail('u1', one)).card.syncedAt);
  });
  await test('sync finds a new model by itself, also after a restart', async () => {
    lists.sync = [...lists.sync, router('lab/three', { reasoning: { mandatory: false, supported_efforts: ['low', 'high'] } })];
    ({ engines, ai } = build());
    await engines.syncAll(0);
    const detail = await engines.detail('u1', one);
    assert.deepStrictEqual(detail.changes.map((c) => `${c.kind}:${c.modelId}`), ['added:lab/three']);
    assert.ok(detail.models.find((m) => m.id === 'lab/three').choices.includes('high'));
  });
  await test('a renamed or withdrawn model stops with its reason and is never replaced silently', async () => {
    lists.sync = [router('lab/one-v2', { canonical: 'lab-one' }), router('lab/three')];
    await engines.syncAll(0);
    const before = sentTo('sync').length;
    await fails(ai.executeChat('u1', ask), /renamed lab\/one to lab\/one-v2/);
    engines.updateEngine('u1', one, { settings: { model: 'lab/two' } }, true);
    await fails(ai.executeChat('u1', ask), /no longer offers lab\/two/);
    assert.strictEqual(sentTo('sync').length, before, 'nothing was sent');
    assert.ok(engines.describe(engines.plan('u1', 'ai-chat')[0]).issue);
  });
  await test('a failed check keeps the last good list and says so', async () => {
    lists.sync = 'broken';
    const real = http.listModels;
    http.listModels = async () => { throw new Error('Provider is down.'); };
    await engines.syncAll(0);
    http.listModels = real;
    lists.sync = [router('lab/three')];
    const { card, models } = await engines.detail('u1', one);
    assert.match(card.syncError || '', /down/);
    assert.ok(models.some((m) => m.id === 'lab/three'));
  });
  await test('an engine without quota rests while a backup answers, and the backup is named', async () => {
    const poor = link('u2', 'quota', 'mock-large').engineId;
    const rich = link('u2', 'any', 'mock-large').engineId;
    engines.activate('u2', poor);
    engines.updateState('u2', { fallback: [rich] });
    const first = await ai.executeChat('u2', ask);
    assert.ok(first.fallbackFrom, 'the answer says which engine it stands in for');
    const tried = sentTo('quota').length;
    const second = await ai.executeChat('u2', ask);
    assert.strictEqual(sentTo('quota').length, tried, 'the empty engine was not asked again');
    assert.ok(second.fallbackFrom);
  });
  await test('without a backup the empty engine is still asked, and its own words are shown', async () => {
    engines.updateState('u2', { fallback: [] });
    const err = await fails(ai.executeChat('u2', ask), /usage left|quota/i);
    assert.ok(planner.isHopeless(err));
  });

  console.log('\nPlanning requests');
  await test('size follows the reply limit and a counted quota', () => {
    assert.strictEqual(planner.itemsPerRequest(40, 75, { parallel: 3, scarce: false }), 40);
    assert.strictEqual(planner.itemsPerRequest(40, 75, { parallel: 3, scarce: false, maxOutputTokens: 1000 }), 8);
    assert.strictEqual(planner.itemsPerRequest(40, 75, { parallel: 2, scarce: true, maxOutputTokens: 64000 }), 120);
    assert.deepStrictEqual(planner.splitEvery([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  });
  await test('parts run side by side, keep their order and stop when more would be wasted', async () => {
    let now = 0;
    let most = 0;
    const work = async (n) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 30 - n * 5));
      now -= 1;
      return n * 10;
    };
    const { results } = await planner.runBatches([1, 2, 3, 4], { parallel: 2 }, work);
    assert.deepStrictEqual([results, most], [[10, 20, 30, 40], 2]);
    let sent = 0;
    const empty = await planner.runBatches([1, 2, 3, 4, 5, 6], { parallel: 2 }, async () => {
      sent += 1;
      throw Object.assign(new Error('Nothing left.'), { aiCode: 'quota' });
    });
    assert.ok(sent <= 2 && empty.firstError.message === 'Nothing left.');
    let tried = 0;
    await planner.runBatches([1, 2, 3], { parallel: 1 }, async () => { tried += 1; throw new Error('odd answer'); });
    assert.strictEqual(tried, 3, 'one bad answer does not stop the rest');
  });
  await test('two lookups of one word at the same moment are one request', async () => {
    let asked = 0;
    const service = new WordLookupService({
      isConfigured: () => true,
      chatJson: async () => {
        asked += 1;
        await new Promise((r) => setTimeout(r, 20));
        return { term: 'circle', definition: 'go around' };
      },
    });
    const req = { word: 'circle', contextSentence: 'We circle back.', title: 'T', targetLanguageCode: 'ar' };
    const both = await Promise.all([service.defineWordInContext({ ...req }), service.defineWordInContext({ ...req })]);
    assert.strictEqual(asked, 1);
    assert.strictEqual(both[0].definition, both[1].definition);
  });

  /** A long lesson, and an engine that notes how many requests ran at once. */
  const longLesson = (count) => {
    const sentences = Array.from({ length: count }, (_, i) => ({ id: `s${i + 1}`, index: i + 1, text: `We circle back to topic${i + 1} soon.`, startSec: i, endSec: i + 1 }));
    const item = { id: `long-${count}`, title: 'Long', sentences };
    const repo = new Proxy({ findById: () => item }, { get: (t, k) => t[k] || (() => item) });
    const seen = { sent: 0, now: 0, most: 0 };
    const engine = (answer) => {
      const run = async (prompt) => {
        seen.sent += 1;
        seen.most = Math.max(seen.most, ++seen.now);
        await new Promise((r) => setTimeout(r, 10));
        seen.now -= 1;
        return answer(prompt);
      };
      return {
        isConfigured: () => true, modelName: 'planned/model', unavailableMessage: () => 'No engine', workLimits: () => ({ parallel: 3, scarce: false }),
        chatJsonWithMeta: async (_system, prompt) => ({ data: await run(prompt), modelUsed: 'real/model' }),
        executeChat: async (_user, req) => ({ content: JSON.stringify(await run(req.userPrompt)), modelUsed: 'real/model', effortUsed: 'low' }),
      };
    };
    return { item, repo, seen, engine };
  };
  const quota = () => { throw Object.assign(new Error('Your balance is empty.'), { aiCode: 'quota' }); };
  await test('a long translation runs side by side, is complete and names the model that wrote it', async () => {
    const { item, repo, seen, engine } = longLesson(100);
    const all = Object.fromEntries(item.sentences.map((x) => [x.index, 'ترجمة']));
    const res = await new PlayroomTranslationService(engine(() => ({ translations: all, ...all })), repo).translate(item.id, 'ar');
    assert.deepStrictEqual([seen.sent, seen.most, Object.keys(res.translations).length, res.aiModel], [3, 3, 100, 'real/model']);
  });
  await test('a translation without quota stops early and says the real reason', async () => {
    const { item, repo, seen, engine } = longLesson(400);
    await fails(new PlayroomTranslationService(engine(quota), repo).translate(item.id, 'ar'), /balance is empty/);
    assert.ok(seen.sent <= 3, `${seen.sent} requests`);
  });
  await test('a long coach analysis keeps transcript order and stores model and effort apart', async () => {
    const { item, repo, seen, engine } = longLesson(250);
    const service = new PlayroomAnalysisService(engine((prompt) => {
      const n = Number(prompt.match(/topic(\d+)/)[1]);
      const overview = prompt.includes('leave out "overview"') ? {} : { overview: { summary: `part from ${n}`, cefrLevel: 'B2' } };
      return { ...overview, items: [{ i: n, q: `topic${n}`, k: 'word', c: 'B2', m: 'd' }] };
    }), repo, {});
    const res = await service.analyze(item.id, true);
    const found = res.analysis || res.aiAnalysis || res;
    assert.deepStrictEqual([found.aiModel, found.aiEffort, found.overview.summary], ['real/model', 'low', 'part from 1']);
    assert.ok(seen.sent >= 3 && seen.most > 1);
    const order = found.vocabulary.map((v) => v.sentenceIndex);
    assert.ok(order.length >= 3);
    assert.deepStrictEqual(order, [...order].sort((x, y) => x - y));
  });
  await test('a coach analysis without quota says the real reason', async () => {
    const { item, repo, engine } = longLesson(250);
    await fails(new PlayroomAnalysisService(engine(quota), repo, {}).analyze(item.id, true), /balance is empty/);
  });

  server.closeAllConnections();
  server.close();
  fs.rmSync(work, { recursive: true, force: true });
  if (failures.length) {
    console.log(`\n${failures.length} FAILED, ${passed} passed`);
    process.exit(1);
  }
  console.log(`\nAI sync and planning: ${passed} checks passed`);
  process.exit(0);
}

main().catch((err) => {
  console.error('FAILED', err);
  process.exit(1);
});
