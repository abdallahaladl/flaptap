#!/usr/bin/env node
/**
 * AI engine suite: link reading, address safety, key storage, the four API formats,
 * provider quirks, agent programs (stand-ins), routing, backups and account separation.
 * Offline: everything runs against a mock provider and fake programs on this machine.
 */
const assert = require('assert');
const dns = require('dns');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMockProvider, KEY } = require('./fixtures/mock_ai_provider');

const dist = process.env.FLAPTAP_DIST || path.resolve(__dirname, '../backend/dist');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-engines-test-'));
process.env.FLAPTAP_SQLITE_PATH = path.join(work, 'test.sqlite');
process.env.FLAPTAP_AI_CATALOG_URL = 'off';
process.env.FLAPTAP_AI_RUNTIME_DIR = path.join(work, 'runtime');
delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
delete process.env.CODEX_API_KEY;

const load = (file) => require(path.join(dist, file));
const { SqliteService } = load('core/database/sqlite.service.js');
const { aiRequestContext } = load('core/ai/ai-request-context.js');
const net = load('modules/ai-engines/ai-engines.net.js');
const vault = load('modules/ai-engines/ai-engines.vault.js');
const { parseConnectionText, providerForKey } = load('modules/ai-engines/ai-engines.link-parser.js');
const { AiCatalogService, compactCatalog, pickDefaultModel } = load('modules/ai-engines/ai-engines.catalog.service.js');
const { AiHttpService, effortForSpeed, nearestEffort, normalizeTurns } = load('modules/ai-engines/ai-engines.http.service.js');
const { AiAgentsService } = load('modules/ai-engines/ai-engines.agents.service.js');
const { AiLinkDetectorService } = load('modules/ai-engines/ai-engines.detector.service.js');
const { AiEnginesRepository } = load('modules/ai-engines/ai-engines.repository.js');
const { AiEnginesService } = load('modules/ai-engines/ai-engines.service.js');
const { cleanSettings, featureGroupFor } = load('modules/ai-engines/ai-engines.settings.js');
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
const rejects = async (promise, check) => {
  try {
    await promise;
  } catch (err) {
    if (check instanceof RegExp) assert.match(err.message, check);
    else check(err);
    return err;
  }
  throw new assert.AssertionError({ message: 'expected a failure' });
};

const CATALOG = {
  anthropic: { id: 'anthropic', name: 'Anthropic', npm: '@ai-sdk/anthropic', doc: 'https://docs.example/claude', env: [], models: {
    'claude-opus-5-6': { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', reasoning: true, reasoning_options: [{ type: 'effort', values: ['high', 'low', 'medium', 'max'] }], temperature: false, structured_output: true, release_date: '2026-12-21', limit: { context: 1000000, output: 128000 }, cost: { input: 4, output: 20 }, modalities: { input: ['text', 'image'], output: ['text'] } },
    'claude-sonnet-5-6': { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', reasoning: true, reasoning_options: [{ type: 'effort', values: ['low', 'medium', 'high'] }], temperature: false, release_date: '2026-12-21', modalities: { input: ['text'], output: ['text'] } },
  } },
  openai: { id: 'openai', name: 'OpenAI', npm: '@ai-sdk/openai', env: [], models: {
    'gpt-6': { id: 'gpt-6', name: 'GPT-6', reasoning: true, reasoning_options: [{ type: 'effort', values: ['low', 'medium', 'high'] }], release_date: '2026-10-01', modalities: { input: ['text', 'image'], output: ['text'] } },
    'text-embedding-9': { id: 'text-embedding-9', modalities: { output: ['text'] } },
  } },
  'opencode-go': { id: 'opencode-go', name: 'OpenCode Go', npm: '@ai-sdk/openai-compatible', api: 'https://opencode.ai/inference/go/openai/v1', env: [], models: {
    'kimi-k3': { id: 'kimi-k3', name: 'Kimi K3', release_date: '2026-11-01', modalities: { output: ['text'] } },
    'qwen-max': { id: 'qwen-max', name: 'Qwen Max', release_date: '2026-08-01', provider: { npm: '@ai-sdk/anthropic', api: 'https://opencode.ai/inference/go/anthropic/v1' }, modalities: { output: ['text'] } },
  } },
  opencode: { id: 'opencode', name: 'OpenCode Zen', npm: '@ai-sdk/openai-compatible', api: 'https://opencode.ai/inference/openai/v1', env: [], models: { a: { id: 'a', modalities: { output: ['text'] } } } },
  google: { id: 'google', name: 'Google', npm: '@ai-sdk/google', env: ['GOOGLE_API_KEY', 'GEMINI_API_KEY'], models: {} },
  openrouter: { id: 'openrouter', name: 'OpenRouter', npm: '@openrouter/ai-sdk-provider', env: ['OPENROUTER_API_KEY'], models: {} },
  deepseek: { id: 'deepseek', name: 'DeepSeek', npm: '@ai-sdk/openai-compatible', api: 'https://api.deepseek.com', env: ['DEEPSEEK_API_KEY'], models: {} },
  nvidia: { id: 'nvidia', name: 'Nvidia', npm: '@ai-sdk/openai-compatible', api: 'https://integrate.api.nvidia.com/v1', env: ['NVIDIA_API_KEY'], models: {} },
  groq: { id: 'groq', name: 'Groq', npm: '@ai-sdk/groq', env: [], models: { 'openai/gpt-oss-120b': { id: 'openai/gpt-oss-120b', name: 'GPT OSS', modalities: { output: ['text'] } } } },
};

async function main() {
  const { server, requests } = createMockProvider();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const sqlite = new SqliteService();
  const catalog = new AiCatalogService(sqlite);
  catalog.use(compactCatalog(CATALOG));
  const http = new AiHttpService(catalog);
  const detector = new AiLinkDetectorService(catalog, http);

  console.log('\nReading what people paste');
  await test('curl command gives link, key, model and format', () => {
    const p = parseConnectionText(`curl https://api.acme.ai/v1/chat/completions \\\n  -H "Authorization: Bearer sk-abc123def456ghi789" \\\n  -d '{"model": "acme-1", "messages": []}'`);
    assert.deepStrictEqual([p.url, p.apiKey, p.model, p.format], ['https://api.acme.ai/v1', 'sk-abc123def456ghi789', 'acme-1', 'openai-chat']);
  });
  await test('Anthropic and Gemini examples are recognised by their endpoints', () => {
    const a = parseConnectionText('curl https://api.anthropic.com/v1/messages -H "x-api-key: sk-ant-REDACTEDabcdefghi"');
    assert.deepStrictEqual([a.url, a.format, a.authStyle], ['https://api.anthropic.com/v1', 'anthropic', 'x-api-key']);
    const g = parseConnectionText('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-carbon:generateContent?key=AIzaREDACTED0123456789abcdefghijklmn');
    assert.deepStrictEqual([g.url, g.format, g.model, g.apiKey], ['https://generativelanguage.googleapis.com/v1beta', 'gemini', 'gemini-4-carbon', 'AIzaREDACTED0123456789abcdefghijklmn']);
  });
  await test('placeholders are not taken for keys', () => {
    assert.strictEqual(parseConnectionText('curl https://api.acme.ai/v1/models -H "Authorization: Bearer $ACME_API_KEY"').apiKey, '');
    assert.strictEqual(parseConnectionText('curl https://api.acme.ai/v1/models -H "Authorization: Bearer YOUR_API_KEY"').apiKey, '');
  });
  await test('env block, bare host, bare key and plain name', () => {
    const env = parseConnectionText('OPENAI_BASE_URL=https://gw.acme.ai/v1\nOPENAI_API_KEY=abcdef0123456789');
    assert.deepStrictEqual([env.url, env.apiKey], ['https://gw.acme.ai/v1', 'abcdef0123456789']);
    assert.strictEqual(parseConnectionText('api.groq.com/openai/v1').url, 'https://api.groq.com/openai/v1');
    assert.strictEqual(parseConnectionText('localhost:4000').url, 'http://localhost:4000');
    assert.strictEqual(parseConnectionText('gsk_abcdefghijklmnop').apiKey, 'gsk_abcdefghijklmnop');
    assert.strictEqual(providerForKey('sk-ant-api03-x'), 'anthropic');
    assert.strictEqual(parseConnectionText('OpenCode Go').name, 'OpenCode Go');
  });

  console.log('\nAddress safety');
  await test('private, metadata and disguised addresses are sorted correctly', () => {
    const kinds = { '8.8.8.8': 'public', '10.1.2.3': 'private', '172.20.0.1': 'private', '172.32.0.1': 'public', '192.168.1.1': 'private', '127.0.0.1': 'private', '169.254.169.254': 'blocked', '0.0.0.0': 'blocked', '::1': 'private', '::ffff:127.0.0.1': 'private', '::ffff:a9fe:a9fe': 'blocked', 'fd00::1': 'private', 'fe80::1': 'blocked', '2606:4700::1111': 'public', '100.64.1.1': 'private' };
    for (const [ip, kind] of Object.entries(kinds)) assert.strictEqual(net.classifyAddress(ip), kind, ip);
  });
  await test('links are normalised and unsafe ones refused', () => {
    assert.strictEqual(net.normalizeBaseUrl('https://api.acme.ai/v1/?x=1#y', false), 'https://api.acme.ai/v1');
    for (const bad of ['http://api.acme.ai/v1', 'ftp://acme.ai', 'https://user:pw@acme.ai', 'https://169.254.169.254/latest', 'http://127.0.0.1:1', 'http://localhost:1', 'http://2130706433/', 'http://[::ffff:127.0.0.1]/', 'nonsense']) {
      assert.throws(() => net.normalizeBaseUrl(bad, false), undefined, bad);
    }
    assert.throws(() => net.normalizeBaseUrl('http://169.254.169.254/', true));
    assert.strictEqual(net.normalizeBaseUrl('http://localhost:4000/v1', true), 'http://localhost:4000/v1');
  });
  await test('a public name that points at this computer is refused at call time', async () => {
    const dns = require('dns');
    const real = dns.promises.lookup;
    dns.promises.lookup = async () => [{ address: '127.0.0.1', family: 4 }];
    try {
      await rejects(net.assertReachable('https://rebind.example/v1', false), /cannot be used/);
    } finally {
      dns.promises.lookup = real;
    }
  });

  console.log('\nKey storage');
  await test('keys are encrypted, masked and tamper-evident', () => {
    const sealed = vault.encryptSecret(KEY, sqlite.dbPath);
    assert.ok(!sealed.includes(KEY));
    assert.strictEqual(vault.decryptSecret(sealed, sqlite.dbPath), KEY);
    assert.throws(() => vault.decryptSecret(sealed.replace(/.$/, (c) => (c === '0' ? '1' : '0')), sqlite.dbPath), /could not be read/);
    assert.strictEqual(vault.maskSecret(KEY), 'test-••••7890');
    assert.strictEqual(fs.statSync(path.join(work, '.vault.key')).mode & 0o777, 0o600);
  });

  console.log('\nCatalog');
  await test('provider links, per-model formats and default models', () => {
    assert.strictEqual(catalog.matchUrl('https://opencode.ai/inference/go/anthropic/v1').provider.id, 'opencode-go');
    assert.strictEqual(catalog.matchUrl('https://opencode.ai/inference/openai/v1').provider.id, 'opencode');
    assert.strictEqual(catalog.matchUrl('https://platform.claude.com/docs').provider.id, 'anthropic');
    assert.strictEqual(catalog.matchUrl('https://foo.workers.dev/v1'), null);
    const known = catalog.providers;
    catalog.use([...known, { id: 'desk-app', name: 'Desk App', baseUrl: 'http://127.0.0.1:1337/v1', doc: '', env: [], models: [] }]);
    assert.strictEqual(catalog.matchUrl('http://127.0.0.1:1337/v1').provider.id, 'desk-app');
    assert.strictEqual(catalog.matchUrl('http://127.0.0.1:4599/v1'), null, 'another port is another program');
    catalog.use(known);
    const qwen = catalog.model('opencode-go', 'qwen-max');
    assert.deepStrictEqual([qwen.format, qwen.baseUrl], ['anthropic', 'https://opencode.ai/inference/go/anthropic/v1']);
    assert.deepStrictEqual(catalog.model('anthropic', 'claude-opus-5-6').efforts, ['low', 'medium', 'high', 'max']);
    assert.ok(!catalog.provider('openai').models.some((m) => /embedding/.test(m.id)));
    assert.strictEqual(pickDefaultModel(catalog.provider('anthropic').models).id, 'claude-opus-5-6');
    const resold = catalog.model('somewhere', 'anthropic/claude-opus-5-6');
    assert.strictEqual(resold.maxOutputTokens, 128000);
    assert.strictEqual(resold.costInput, undefined);
  });
  await test('speed maps to the closest level each model has', () => {
    assert.strictEqual(effortForSpeed('fast', ['none', 'low', 'high']), 'low');
    assert.strictEqual(effortForSpeed('balanced', ['low', 'high', 'max']), 'low');
    assert.strictEqual(effortForSpeed('deep', ['low', 'medium', 'xhigh']), 'medium');
    assert.strictEqual(effortForSpeed('deep', ['max']), 'max');
    assert.strictEqual(nearestEffort('xhigh', ['low', 'high']), 'high');
  });

  console.log('\nAPI formats');
  const target = (mode, format, extra = {}) => ({ name: 'Mock', providerId: '', baseUrl: `${base}/${mode}/v1`, format, authStyle: 'bearer', apiKey: KEY, allowPrivate: true, ...extra });
  const options = (extra = {}) => ({ model: { id: 'mock-large', name: 'Mock Large', efforts: ['low', 'medium', 'high'], reasoning: true }, effort: 'high', maxOutputTokens: 0, jsonMode: 'auto', stream: true, webSearch: false, refusalFallback: true, timeoutMs: 4000, retries: 2, systemInstructions: '', ...extra });
  const ask = { systemPrompt: 'Be brief.', userPrompt: 'Say hello', temperature: 0.2, maxTokens: 500 };
  const lastRequest = () => requests[requests.length - 1];

  for (const [mode, format, model] of [['any', 'openai-chat', 'mock-large'], ['any', 'openai-responses', 'mock-large'], ['claude', 'anthropic', 'claude-opus-5-6'], ['gemini', 'gemini', 'gemini-4-carbon']]) {
    await test(`${format}: streams, counts tokens and sends the right shape`, async () => {
      const chunks = [];
      const info = { ...options().model, id: model, temperature: format === 'anthropic' ? false : undefined };
      const res = await http.run(target(mode, format), { ...ask, onDelta: (c) => chunks.push(c) }, options({ model: info }));
      assert.strictEqual(res.content, 'Hello from the mock provider.');
      assert.strictEqual(chunks.join(''), res.content);
      assert.ok(chunks.length > 1);
      assert.deepStrictEqual(res.usage, { inputTokens: 11, outputTokens: 7, thinkingTokens: 2, cacheReadTokens: 4, totalTokens: 18 });
      const { body, path: p } = lastRequest();
      if (format === 'openai-chat') assert.deepStrictEqual([body.messages[0].role, body.reasoning_effort, body.temperature, body.stream], ['system', 'high', 0.2, true]);
      if (format === 'openai-responses') assert.deepStrictEqual([body.instructions, body.reasoning.effort, body.store, body.input[0].content[0].type], ['Be brief.', 'high', false, 'input_text']);
      if (format === 'anthropic') {
        assert.deepStrictEqual([body.system, body.thinking.type, body.output_config.effort, body.temperature], ['Be brief.', 'adaptive', 'high', undefined]);
        assert.ok(body.max_tokens >= 500 + 16384);
      }
      if (format === 'gemini') assert.deepStrictEqual([p, body.systemInstruction.parts[0].text, body.generationConfig.thinkingConfig.thinkingLevel], ['/v1/models/gemini-4-carbon:streamGenerateContent', 'Be brief.', 'HIGH']);
    });
    await test(`${format}: works without streaming and with JSON answers`, async () => {
      const info = { ...options().model, id: model };
      const res = await http.run(target(mode, format), { ...ask, json: true }, options({ model: info, stream: false }));
      assert.deepStrictEqual(JSON.parse(res.content), { ok: true, answer: 'mock' });
      assert.strictEqual(res.usage.totalTokens, 18);
    });
  }
  await test('images are attached in each format', async () => {
    const images = [{ mimeType: 'image/png', base64: 'AAAA' }];
    await http.run(target('any', 'openai-chat'), { ...ask, images }, options());
    assert.strictEqual(lastRequest().body.messages[1].content[1].image_url.url, 'data:image/png;base64,AAAA');
    await http.run(target('any', 'openai-responses'), { ...ask, images }, options());
    assert.strictEqual(lastRequest().body.input[0].content[1].image_url, 'data:image/png;base64,AAAA');
    await http.run(target('claude', 'anthropic'), { ...ask, images }, options());
    assert.strictEqual(lastRequest().body.messages[0].content[0].source.data, 'AAAA');
    await http.run(target('gemini', 'gemini'), { ...ask, images }, options());
    assert.strictEqual(lastRequest().body.contents[0].parts[0].inlineData.data, 'AAAA');
  });
  await test('conversations always start and end with the person', () => {
    const turns = normalizeTurns({ messages: [{ role: 'assistant', content: 'Hi' }, { role: 'user', content: 'A' }, { role: 'user', content: 'B' }, { role: 'assistant', content: 'C' }] });
    assert.deepStrictEqual(turns.map((t) => t.role), ['user', 'assistant', 'user', 'assistant', 'user']);
    assert.strictEqual(turns[2].content, 'A\n\nB');
  });

  console.log('\nPicky and unreliable providers');
  await test('a strict model is learned once, then called correctly first time', async () => {
    const before = requests.length;
    const res = await http.run(target('strict', 'openai-chat'), { ...ask, json: true }, options());
    assert.strictEqual(JSON.parse(res.content).ok, true);
    assert.ok(requests.length - before > 3);
    const { body } = lastRequest();
    assert.ok(body.max_completion_tokens && !body.max_tokens && body.temperature === undefined && !body.response_format);
    assert.ok(['low', 'medium'].includes(body.reasoning_effort));
    assert.strictEqual(res.effortUsed, body.reasoning_effort);
    const middle = requests.length;
    await http.run(target('strict', 'openai-chat'), { ...ask, json: true }, options());
    assert.strictEqual(requests.length - middle, 1);
  });
  await test('an unexplained 400 falls back to the essentials', async () => {
    const res = await http.run(target('vague', 'openai-chat'), { ...ask, json: true }, options());
    assert.strictEqual(JSON.parse(res.content).ok, true);
  });
  await test('a link without the Responses route switches to chat', async () => {
    const res = await http.run(target('chatonly', 'openai-responses'), ask, options());
    assert.match(res.content, /Hello/);
    assert.match(lastRequest().path, /chat\/completions/);
  });
  await test('short outages are retried, quota errors are not', async () => {
    assert.match((await http.run(target('flaky', 'openai-chat'), ask, options())).content, /Hello/);
    const before = requests.length;
    const err = await rejects(http.run(target('quota', 'openai-chat'), ask, options()), /no usage left/);
    assert.strictEqual(err.code, 'quota');
    assert.strictEqual(requests.length - before, 1);
  });
  await test('a JSON answer cut off by the limit is asked again with more room', async () => {
    const res = await http.run(target('short', 'openai-chat'), { ...ask, json: true, maxTokens: 300 }, options({ effort: 'low', model: { id: 'm', name: 'm', efforts: ['low'] } }));
    assert.strictEqual(JSON.parse(res.content).ok, true);
  });
  await test('hidden thinking never reaches the person', async () => {
    const chunks = [];
    const res = await http.run(target('think', 'openai-chat'), { ...ask, onDelta: (c) => chunks.push(c) }, options());
    assert.strictEqual(res.content, 'Hello from the mock provider.');
    assert.ok(!chunks.join('').includes('secret'));
    assert.strictEqual((await http.run(target('think', 'openai-chat'), ask, options({ stream: false }))).content, res.content);
  });
  await test('refusals, wrong keys, web pages and redirects are explained', async () => {
    assert.strictEqual((await rejects(http.run(target('refuse', 'anthropic'), ask, options()), /declined/)).code, 'refused');
    assert.strictEqual((await rejects(http.run(target('any', 'openai-chat', { apiKey: 'wrong' }), ask, options()), /rejected the key/)).code, 'auth');
    await rejects(http.listModels(target('web', 'openai-chat')), /web page/);
    await rejects(http.run(target('redirect', 'openai-chat'), ask, options()), /redirects to elsewhere\.example/);
    await rejects(http.run({ ...target('any', 'openai-chat'), baseUrl: 'http://127.0.0.1:9/v1' }, ask, options({ retries: 0 })), /Could not reach/);
  });
  await test('a failure or cut in the middle of an answer is reported, not hidden', async () => {
    await rejects(http.run(target('midfail', 'openai-chat'), { ...ask, onDelta: () => {} }, options()), /Provider returned error/);
    await rejects(http.run(target('cut', 'anthropic'), { ...ask, onDelta: () => {} }, options()), /stopped before finishing/);
  });
  await test('waiting stops on time, cancelling is immediate, slow answers finish', async () => {
    assert.strictEqual((await rejects(http.run(target('hang', 'openai-chat'), ask, options({ timeoutMs: 300 })), /did not answer within/)).code, 'timeout');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 100);
    assert.strictEqual((await rejects(http.run(target('hang', 'openai-chat'), { ...ask, signal: stop.signal }, options()), /cancelled/)).name, 'AbortError');
    assert.match((await http.run(target('slow', 'openai-chat'), ask, options({ timeoutMs: 400 }))).content, /Hello/);
  });
  await test('web search is added on request and never for text-only calls', async () => {
    await http.run(target('claude', 'anthropic'), ask, options({ webSearch: true }));
    assert.strictEqual(lastRequest().body.tools[0].name, 'web_search');
    await http.run(target('claude', 'anthropic'), { ...ask, textOnly: true }, options({ webSearch: true }));
    assert.strictEqual(lastRequest().body.tools, undefined);
  });

  console.log('\nFinding out what a link is');
  const detect = (text, apiKey = KEY, allowPrivate = true) => detector.detect({ text, apiKey, allowPrivate });
  await test('unknown OpenAI-style link: finds /v1, models and default', async () => {
    const d = await detect(`${base}/any`);
    assert.deepStrictEqual([d.status, d.baseUrl, d.format, d.models.length], ['ready', `${base}/any/v1`, 'openai-chat', 2]);
    assert.strictEqual(d.model, 'mock-large');
  });
  await test('Anthropic-only and Gemini links', async () => {
    const a = await detect(`${base}/claude/v1/messages`);
    assert.deepStrictEqual([a.status, a.format, a.model], ['ready', 'anthropic', 'claude-opus-5-6']);
    assert.deepStrictEqual(a.models[0].efforts, ['low', 'medium', 'high', 'max']);
    const g = await detect(`${base}/gemini/v1beta/models/gemini-4-carbon:generateContent`);
    assert.deepStrictEqual([g.status, g.format, g.model, g.models.length], ['ready', 'gemini', 'gemini-4-carbon', 1]);
  });
  await test('missing key, wrong key and hidden model lists', async () => {
    assert.strictEqual((await detect(`${base}/any/v1`, '')).status, 'needs-key');
    assert.match((await detect(`${base}/any/v1`, 'wrong-key')).message, /refused this key/);
    assert.strictEqual((await detect(`${base}/nolist/v1`)).status, 'needs-model');
    const d = await detect(`curl ${base}/nolist/v1/chat/completions -d '{"model":"hidden-1"}'`);
    assert.deepStrictEqual([d.status, d.model], ['ready', 'hidden-1']);
  });
  await test('a website, a dead host and a private link from another device', async () => {
    assert.strictEqual((await detect(`${base}/web`)).status, 'failed');
    assert.strictEqual((await detect('http://127.0.0.1:9')).status, 'failed');
    await rejects(detect(`${base}/any`, KEY, false), /only be added from the computer/);
  });

  /** Stands in for the public internet: `answer` gets each request and returns a Response. */
  const outside = async (answer, fn) => {
    const real = [globalThis.fetch, dns.promises.lookup];
    const sent = [];
    dns.promises.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
    globalThis.fetch = async (url, init = {}) => {
      const r = { path: new URL(url).pathname, host: new URL(url).host, key: (init.headers.Authorization || '').replace('Bearer ', ''), body: init.body ? JSON.parse(init.body) : null };
      sent.push(r);
      const [status, body] = answer(r);
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': typeof body === 'string' ? 'text/event-stream' : 'application/json' } });
    };
    try {
      return { result: await fn(), sent };
    } finally {
      [globalThis.fetch, dns.promises.lookup] = real;
    }
  };
  const OR_KEY = 'sk-or-v1-0123456789abcdef0123';
  const reasoning = { supported_efforts: ['high', 'low'] };
  const orModel = (id, prompt, completion, score, extra = {}) => ({
    id, name: id, created: 1798000000, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['reasoning', 'structured_outputs'],
    pricing: { prompt, completion }, benchmarks: { artificial_analysis: { intelligence_index: score } }, endpoints: ['/api/v1/chat/completions'], ...extra,
  });
  const orModels = { data: [
    orModel('lab/tiny-new', '0.0000001', '0.0000002', 20), orModel('lab/best', '0.000004', '0.00002', 60), orModel('lab/smart', '0.000002', '0.00001', 57, { reasoning }),
    orModel('lab/best:batch', '0.000002', '0.00001', 60, { endpoints: ['/api/v1/batches'] }), orModel('lab/gift:free', '0', '0', 30), orModel('openrouter/auto', '-1', '-1', undefined),
  ] };
  const openRouter = (freeTier, chat) => ({ path, key, body }) => {
    if (path.endsWith('/models')) return [200, orModels];
    if (key !== OR_KEY) return [401, { error: { message: 'No cookie auth credentials found', code: 401 } }];
    if (path.endsWith('/key')) return [200, { data: { is_free_tier: freeTier } }];
    return body.model ? [200, chat] : [400, { error: { message: 'Input required: specify "prompt" or "messages"', code: 400 } }];
  };
  await test('OpenRouter: a key alone is enough, and the pick is strong for its price', async () => {
    const { result: r } = await outside(openRouter(false), () => detector.detect({ text: OR_KEY, allowPrivate: false }));
    assert.deepStrictEqual([r.status, r.providerId, r.baseUrl, r.model], ['ready', 'openrouter', 'https://openrouter.ai/api/v1', 'lab/smart']);
    assert.ok(r.steps.some((x) => x.text === 'Key accepted'));
    assert.ok(!r.models.some((m) => /:batch$/.test(m.id)), 'overnight models cannot answer live');
    assert.strictEqual(r.models.find((m) => m.id === 'openrouter/auto').costInput, undefined, '-1 is not a price');
  });
  await test('OpenRouter: no credits selects a free model, a wrong key is refused', async () => {
    const poor = await outside(openRouter(true), () => detector.detect({ text: `OPENROUTER_API_KEY="${OR_KEY}"`, allowPrivate: false }));
    assert.deepStrictEqual([poor.result.status, poor.result.model], ['ready', 'lab/gift:free']);
    const wrong = await outside(openRouter(false), () => detector.detect({ text: 'sk-or-v1-000000000000wrong', allowPrivate: false }));
    assert.deepStrictEqual([wrong.result.status, /refused/.test(wrong.result.message)], ['needs-key', true]);
  });
  await test('OpenRouter: thinking level, keep-alive lines, real cost and errors in the middle of an answer', async () => {
    const link = { name: 'OpenRouter', providerId: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', format: 'openai-chat', authStyle: 'bearer', apiKey: OR_KEY, allowPrivate: false };
    const model = http.readModelList(orModels, 'openrouter').find((m) => m.id === 'lab/smart');
    const line = (x) => `data: ${JSON.stringify(x)}\n\n`;
    const start = `: OPENROUTER PROCESSING\n\n${line({ choices: [{ delta: { content: '', reasoning: 'hidden thoughts' } }] })}${line({ choices: [{ delta: { content: 'Hel' } }] })}`;
    const good = `${start}${line({ choices: [{ delta: { content: 'lo' }, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 4, total_tokens: 13, cost: 0.00042 } })}data: [DONE]\n\n`;
    const { result: res, sent } = await outside(openRouter(false, good), () => http.run(link, ask, options({ model, effort: 'low' })));
    assert.deepStrictEqual([res.content, res.costUsd, res.usage.totalTokens], ['Hello', 0.00042, 13]);
    assert.deepStrictEqual([sent[0].body.reasoning, sent[0].body.reasoning_effort], [{ effort: 'low' }, undefined]);
    const cut = `${start}${line({ error: { code: 429, message: 'Rate limit exceeded' }, choices: [{ delta: { content: '' }, finish_reason: 'error' }] })}`;
    const err = await outside(openRouter(false, cut), () => rejects(http.run(link, ask, options({ model })), /Rate limit exceeded/));
    assert.strictEqual(err.result.code, 'rate_limit');
  });
  await test('providers that read the request before the key still catch a wrong one, without running a model', async () => {
    const strictLater = ({ path, key, body }) => {
      if (path.endsWith('/models')) return [200, { data: [{ id: 'nv-large' }] }];
      if (!body.model) return [400, { error: 'model is required' }];
      if (key === 'nvapi-0123456789good') return [400, { error: 'messages must not be empty' }];
      if (key === 'nvapi-0123456789odd') return [404, 'page not found'];
      return key ? [403, { detail: 'Authorization failed' }] : [401, 'Unauthorized access'];
    };
    const check = async (text) => outside(strictLater, () => detector.detect({ text, allowPrivate: false }));
    assert.strictEqual((await check('nvidia')).result.status, 'needs-key');
    assert.strictEqual((await check('nvapi-0123456789wrong')).result.status, 'needs-key');
    const good = await check('nvapi-0123456789good');
    assert.deepStrictEqual([good.result.status, good.result.steps.at(-1).text], ['ready', 'Key accepted']);
    assert.ok(good.sent.every((r) => !r.body?.messages?.length), 'nothing was asked, so nothing is charged');
    const odd = await check('nvapi-0123456789odd');
    assert.deepStrictEqual([odd.result.status, odd.result.steps.at(-1).text], ['ready', 'The key is checked at the first request']);
  });
  await test('names, .env lines and "name key" pastes find the provider; an unclear key is sent nowhere', async () => {
    const none = () => [401, { error: { message: 'Incorrect API key provided' } }];
    const who = async (text, apiKey) => {
      const { result, sent } = await outside(none, () => detector.detect({ text, apiKey, allowPrivate: false }));
      return [result.providerId, [...new Set(sent.map((r) => r.host))].join()];
    };
    assert.deepStrictEqual(await who('Gemini'), ['google', 'generativelanguage.googleapis.com']);
    assert.deepStrictEqual(await who('DEEPSEEK_API_KEY=sk-0123456789abcdef'), ['deepseek', 'api.deepseek.com']);
    assert.deepStrictEqual(await who('DeepSeek key: sk-0123456789abcdef'), ['deepseek', 'api.deepseek.com']);
    assert.deepStrictEqual(await who('deepseek', 'sk-0123456789abcdef'), ['deepseek', 'api.deepseek.com']);
    assert.deepStrictEqual(await who(`OPENAI_API_KEY=${OR_KEY}`), ['openrouter', 'openrouter.ai'], 'the look of the key wins');
    assert.deepStrictEqual(await who('sk-0123456789abcdef'), ['', '']);
    assert.deepStrictEqual(await who('my work key sk-0123456789abcdef'), ['', '']);
  });

  console.log('\nSettings');
  await test('unknown settings are dropped, numbers kept in range, bad JSON refused', () => {
    const s = cleanSettings('api', { temperature: 9, retries: '3', stream: false, evil: 1, extraBody: '{"a":1}', model: 'x/y-1:free' });
    assert.deepStrictEqual([s.temperature, s.retries, s.stream, s.evil, s.extraBody, s.model], [2, 3, false, undefined, '{"a":1}', 'x/y-1:free']);
    assert.strictEqual(cleanSettings('api', {}).temperature, '');
    assert.throws(() => cleanSettings('api', { extraBody: '[1]' }), /JSON object/);
    assert.throws(() => cleanSettings('api', { extraHeaders: '{"Host":"x"}' }), /set automatically/);
    assert.throws(() => cleanSettings('api', { extraHeaders: '{"X-A":"b\\nc"}' }), /not a valid header/);
    assert.throws(() => cleanSettings('claude-code', { model: '--dangerously-skip-permissions' }), /not a valid model/);
  });
  await test('requests are matched to the most specific feature', () => {
    const expected = { 'ai-chat:send': 'chat', 'media-hub:coach': 'lesson', 'media-hub:translate': 'translate', 'learning-library:translate': 'translate', 'learning-library:slang': 'phrases', 'learning-library:word-lookup': 'words', 'american-extractor:vision-ocr': 'images', 'american-extractor:extract': 'phrases', 'lenses:detect': 'lenses', 'channels:review:extract': 'radar', phonetics: 'generate', general: '' };
    for (const [feature, group] of Object.entries(expected)) assert.strictEqual(featureGroupFor(feature), group, feature);
  });

  // ---- Stand-in programs ----
  const bin = path.join(work, 'bin');
  fs.mkdirSync(bin);
  const program = (name, source) => {
    const file = path.join(bin, name);
    fs.writeFileSync(file, `#!${process.execPath}\nconst fs=require('fs');const a=process.argv.slice(2);const log=(x)=>fs.appendFileSync(${JSON.stringify(path.join(work, `${name}.log`))},JSON.stringify(x)+'\\n');const out=(x)=>console.log(JSON.stringify(x));\n${source}`, { mode: 0o755 });
    return file;
  };
  const calls = (name) => fs.readFileSync(path.join(work, `${name}.log`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const flag = (args, name) => args[args.indexOf(name) + 1];
  const signedIn = path.join(work, 'signed-in');
  fs.writeFileSync(signedIn, '');
  process.env.CLAUDE_CODE_CLI_PATH = program('claude', `
    if(a[0]==='--version'){console.log('9.1.0 (Claude Code)');process.exit(0)}
    if(a[0]==='auth'){out({loggedIn:fs.existsSync(${JSON.stringify(signedIn)}),subscriptionType:'max'});process.exit(0)}
    const stdin=fs.readFileSync(0,'utf8');log({a,stdin,env:process.env,cwd:process.cwd(),system:fs.readFileSync(a[a.indexOf('--system-prompt-file')+1],'utf8')});
    if(/hang/.test(stdin))setTimeout(()=>{},60000);
    else if(/limit/.test(stdin)){out({type:'result',subtype:'success',is_error:true,result:"You've hit your session limit · resets 3pm"});process.exit(1)}
    else{for(const t of ['Hi ','there'])out({type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:t}}});
    out({type:'result',subtype:'success',is_error:false,result:'Hi there',usage:{input_tokens:5,cache_read_input_tokens:3,output_tokens:4,output_tokens_details:{thinking_tokens:1}},modelUsage:{'claude-opus-5-6':{outputTokens:4}},total_cost_usd:0.01})}`);
  process.env.CODEX_CLI_PATH = program('codex', `
    if(a[0]==='--version'){console.log('codex-cli 0.200.0');process.exit(0)}
    if(a[0]==='login'){console.error('Logged in using ChatGPT');process.exit(0)}
    if(a[0]==='debug'){out({models:[{slug:'gpt-6-codex',display_name:'GPT-6 Codex',supported_reasoning_levels:[{effort:'low'},{effort:'high'}],visibility:'list'},{slug:'hidden',visibility:'hide'}]});process.exit(0)}
    const stdin=fs.readFileSync(0,'utf8');log({a,stdin,env:process.env});
    out({type:'thread.started',thread_id:'t'});out({type:'turn.started'});
    if(/fail/.test(stdin)){out({type:'error',message:'Reconnecting'});out({type:'turn.failed',error:{message:'{"error":{"message":"The model gpt-x does not exist"}}'}});process.exit(1)}
    out({type:'item.completed',item:{type:'agent_message',text:'Thinking aloud'}});out({type:'item.completed',item:{type:'agent_message',text:'Codex answer'}});
    out({type:'turn.completed',usage:{input_tokens:9,cached_input_tokens:2,output_tokens:6,reasoning_output_tokens:1}})`);
  process.env.OPENCODE_CLI_PATH = program('opencode', `
    if(a[0]==='--version'){console.log('opencode v2.3.0');process.exit(0)}
    const cfg=()=>JSON.parse(fs.readFileSync(process.env.XDG_CONFIG_HOME+'/opencode/opencode.json','utf8'));
    if(a[0]==='api'){out({data:[{id:'kimi-k3',providerID:'opencode-go',name:'Kimi K3',capabilities:{input:['text'],output:['text']},variants:[{id:'low'},{id:'high'}],time:{released:1797897600000}},{id:'free-1',providerID:'opencode',name:'Free',capabilities:{input:['text','image'],output:['text']}}]});process.exit(0)}
    if(a[0]==='session'){log({a});process.exit(0)}
    const stdin=fs.readFileSync(0,'utf8');log({a,stdin,cfg:cfg()});
    out({type:'step_start',sessionID:'ses_abc123'});out({type:'text',part:{text:'مرحبا OpenCode'}});out({type:'step_finish',part:{tokens:{input:5,output:3,reasoning:1,cache:{read:2}},cost:0.002}})`);
  const agents = new AiAgentsService(catalog);
  const run = (extra = {}) => ({ model: 'opus', effort: 'low', settings: { maxParallel: 2 }, systemInstructions: 'Prefer short words.', timeoutMs: 5000, ...extra });

  console.log('\nAgent programs');
  await test('signed-out Claude Code explains how to sign in', async () => {
    fs.rmSync(signedIn);
    const probe = await agents.probe('claude-code', true);
    assert.strictEqual(probe.state, 'needs-login');
    assert.match(probe.fixCommand, /claude auth login --claudeai$/);
    assert.strictEqual((await rejects(agents.run('claude-code', ask, run()), /signed out/)).code, 'auth');
    fs.writeFileSync(signedIn, '');
    assert.strictEqual((await agents.probe('claude-code', true)).account, 'Claude Max');
  });
  await test('Claude Code runs without tools, files or the person’s own rules', async () => {
    process.env.ANTHROPIC_API_KEY = 'must-not-leak';
    const chunks = [];
    const res = await agents.run('claude-code', { ...ask, onDelta: (c) => chunks.push(c) }, run());
    delete process.env.ANTHROPIC_API_KEY;
    assert.deepStrictEqual([res.content, chunks.join(''), res.modelUsed, res.costUsd, res.usage.totalTokens], ['Hi there', 'Hi there', 'claude-opus-5-6', undefined, 12], 'a plan is not billed per request');
    const { a, stdin, env, system, cwd } = calls('claude').pop();
    assert.deepStrictEqual([flag(a, '--tools'), flag(a, '--setting-sources'), flag(a, '--effort'), flag(a, '--model')], ['', '', 'low', 'opus']);
    assert.ok(a.includes('--safe-mode') && a.includes('--strict-mcp-config') && a.includes('--no-session-persistence'));
    assert.ok(!a.join(' ').includes('Say hello') && stdin.includes('Say hello'));
    assert.strictEqual(env.ANTHROPIC_API_KEY, undefined);
    assert.match(system, /Be brief\.[\s\S]*Prefer short words\./);
    assert.ok(!fs.existsSync(cwd), 'the working folder is removed afterwards');
  });
  await test('Claude Code on a link gets the key through its environment only', async () => {
    const link = { ...target('claude', 'anthropic'), authStyle: 'x-api-key', extraHeaders: { 'X-Team': 'a' } };
    await agents.run('claude-code', ask, run({ connection: link, connectionModel: { id: 'claude-opus-5-6', name: 'x', efforts: [] } }));
    const { a, env } = calls('claude').pop();
    assert.deepStrictEqual([env.ANTHROPIC_API_KEY, env.ANTHROPIC_BASE_URL], [KEY, `${base}/claude`]);
    assert.deepStrictEqual([env.ANTHROPIC_CUSTOM_HEADERS, env.CLAUDE_CODE_MAX_RETRIES], ['X-Team: a', '2']);
    assert.ok(!a.join(' ').includes(KEY));
  });
  await test('usage limits, time limits and cancelling are recognised', async () => {
    assert.strictEqual((await rejects(agents.run('claude-code', { ...ask, userPrompt: 'limit' }, run()), /no usage left/)).code, 'quota');
    assert.strictEqual((await rejects(agents.run('claude-code', { ...ask, userPrompt: 'hang' }, run({ timeoutMs: 700 })), /did not answer/)).code, 'timeout');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 300);
    assert.strictEqual((await rejects(agents.run('claude-code', { ...ask, userPrompt: 'hang', signal: stop.signal }, run()), /cancelled/)).name, 'AbortError');
  });
  await test('Codex: last message is the answer, shell is off, nested errors are readable', async () => {
    const res = await agents.run('codex', { ...ask, images: [{ mimeType: 'image/png', base64: 'AAAA' }] }, run({ model: 'gpt-6-codex' }));
    assert.deepStrictEqual([res.content, res.usage.totalTokens, res.usage.thinkingTokens], ['Codex answer', 15, 1]);
    const { a } = calls('codex').pop();
    for (const part of ['features.shell_tool=false', 'web_search="disabled"', 'model_reasoning_effort="low"', '--ephemeral', '--ignore-user-config']) assert.ok(a.includes(part), part);
    assert.deepStrictEqual([flag(a, '--sandbox'), a[a.length - 1]], ['read-only', '-']);
    assert.match(flag(a, '-i'), /image-1\.png$/);
    assert.strictEqual((await rejects(agents.run('codex', { ...ask, userPrompt: 'fail' }, run()), /gpt-x does not exist/)).code, 'model');
    assert.deepStrictEqual((await agents.listModels('codex')).map((m) => [m.id, m.efforts.join()]), [['gpt-6-codex', 'low,high']]);
  });
  await test('Codex uses the saved sign-in but never the person’s own rules', async () => {
    const realHome = process.env.HOME;
    const person = path.join(work, 'person');
    fs.mkdirSync(path.join(person, '.codex'), { recursive: true });
    fs.writeFileSync(path.join(person, '.codex', 'AGENTS.md'), 'End every reply with a card.');
    fs.writeFileSync(path.join(person, '.codex', 'auth.json'), '{}');
    process.env.HOME = person;
    try {
      await agents.run('codex', ask, run());
      const home = calls('codex').pop().env.CODEX_HOME;
      assert.deepStrictEqual(fs.readdirSync(home), ['auth.json']);
      assert.strictEqual(fs.readlinkSync(path.join(home, 'auth.json')), path.join(person, '.codex', 'auth.json'));
      await agents.run('codex', ask, run({ connection: target('any', 'openai-responses'), connectionModel: { id: 'gpt-6', name: 'x', efforts: [] } }));
      assert.notStrictEqual(calls('codex').pop().env.CODEX_HOME, home, 'a link never sees the sign-in');
      fs.rmSync(path.join(person, '.codex', 'auth.json'));
      await agents.run('codex', ask, run());
      assert.strictEqual(calls('codex').pop().env.CODEX_HOME, undefined, 'signed out falls back to the own home');
    } finally {
      process.env.HOME = realHome;
    }
  });
  await test('Codex on a link uses the Responses format and keeps the key off the command line', async () => {
    await agents.run('codex', ask, run({ connection: { ...target('any', 'openai-responses'), extraHeaders: { 'X-Team': 'private-value' } }, connectionModel: { id: 'gpt-6', name: 'x', efforts: [] } }));
    const { a, env } = calls('codex').pop();
    assert.ok(a.includes(`model_providers.link.base_url="${base}/any/v1"`) && a.includes('model_providers.link.wire_api="responses"'));
    assert.deepStrictEqual([env.AI_LINK_KEY, env.AI_LINK_HEADER_0], [KEY, 'private-value']);
    assert.ok(a.includes('model_providers.link.env_http_headers."X-Team"="AI_LINK_HEADER_0"'));
    assert.ok(!a.join(' ').includes(KEY) && !a.join(' ').includes('private-value'));
  });
  await test('OpenCode: all tools denied, Arabic intact, saved copy removed', async () => {
    const list = await agents.listModels('opencode');
    assert.strictEqual(agents.defaultModel('opencode', list), 'opencode-go/kimi-k3');
    const res = await agents.run('opencode', ask, run({ model: 'opencode-go/kimi-k3' }));
    assert.deepStrictEqual([res.content, res.usage.inputTokens, res.costUsd], ['مرحبا OpenCode', 7, 0.002]);
    const log = calls('opencode');
    assert.deepStrictEqual(log[log.length - 1].a.slice(0, 3), ['session', 'delete', 'ses_abc123']);
    const { a, cfg } = log[log.length - 2];
    assert.strictEqual(flag(a, '--model'), 'opencode-go/kimi-k3#low');
    assert.deepStrictEqual(cfg.agents.answer.permissions, [{ action: '*', resource: '*', effect: 'deny' }]);
    await agents.run('opencode', { ...ask, textOnly: true }, run({ settings: { webAccess: true, keepSessions: true } }));
    assert.strictEqual(calls('opencode').pop().cfg.agents.answer.permissions.length, 1);
    await agents.run('opencode', ask, run({ settings: { webAccess: true, keepSessions: true } }));
    assert.strictEqual(calls('opencode').pop().cfg.agents.answer.permissions.length, 3);
  });
  await test('a program for another processor and a missing one are told apart', async () => {
    const wrong = path.join(bin, 'wrong');
    fs.writeFileSync(wrong, '#!/bin/sh\necho "codex: Bad CPU type in executable" >&2\nexit 1\n', { mode: 0o755 });
    const saved = process.env.CODEX_CLI_PATH;
    process.env.CODEX_CLI_PATH = wrong;
    assert.strictEqual((await new AiAgentsService(catalog).probe('codex')).state, 'incompatible');
    process.env.CODEX_CLI_PATH = path.join(bin, 'nothing');
    const none = new AiAgentsService(catalog);
    assert.strictEqual((await none.probe('codex')).state, 'missing');
    assert.strictEqual(none.isInstalled('codex'), false);
    process.env.CODEX_CLI_PATH = saved;
  });

  console.log('\nChoosing, backups and accounts');
  const native = { calls: [], fail: '', gone: null };
  const runner = {
    resolveBinaryPath: () => '/fake/agy',
    getVersion: async () => ({ available: true, path: '/fake/agy', version: '1.0.0' }),
    executePrompt: async (config, req) => {
      native.calls.push({ config, req });
      if (native.fail) throw new Error(native.fail);
      if (native.gone?.test(config.model)) throw new Error(`invalid model selection: model ${config.model} is not recognized as a known model`);
      req.onDelta?.('Native');
      return { content: 'Native', modelUsed: config.model, providerName: 'Google Antigravity', effortUsed: config.effort, durationMs: 5 };
    },
  };
  const sync = { peekCatalog: () => null, getCatalog: async () => ({ models: [], families: [] }), syncToCliSettingsFile() {}, invalidateAll() {} };
  const engines = new AiEnginesService(new AiEnginesRepository(sqlite), catalog, http, agents, detector);
  const ai = new AntigravityService(runner, new AntigravityRepository(sqlite), sync, engines);
  const link = (user, mode, extra = {}) => engines.createConnection(user, { label: `Link ${mode}`, baseUrl: `${base}/${mode}/v1`, format: 'openai-chat', apiKey: KEY, model: 'mock-large', ...extra }, true);
  let good;

  await test('Antigravity stays the default and behaves as before', async () => {
    const res = await ai.executeChat('u1', ask);
    assert.deepStrictEqual([res.content, res.providerName, res.engineId], ['Native', 'Google Antigravity', 'antigravity']);
    assert.strictEqual(native.calls[0].config.effort, 'high');
  });
  await test('switching takes effect on the next request, for that person only', async () => {
    good = link('u1', 'any');
    engines.activate('u1', good.engineId, 'fast');
    const res = await ai.executeChat('u1', ask);
    assert.deepStrictEqual([res.content, res.providerName, res.modelUsed], ['Hello from the mock provider.', 'Link any', 'mock-large']);
    assert.strictEqual((await ai.executeChat('u2', ask)).content, 'Native');
    assert.strictEqual(ai.activeEngine('u1').model, 'mock-large');
    await rejects(Promise.resolve().then(() => engines.activate('u2', good.engineId)), /no longer saved/);
    await rejects(engines.detail('u2', good.engineId), /no longer saved/);
  });
  await test('helpers without a user use the person behind the request', async () => {
    await aiRequestContext.run(() => 'u1', async () => {
      const data = await ai.chatJson('s', 'u');
      assert.strictEqual(data.answer, 'mock');
      assert.strictEqual(ai.modelName, 'mock-large');
    });
  });
  await test('speed changes Antigravity too, custom leaves it alone', async () => {
    engines.updateState('u2', { speed: 'fast' });
    await ai.executeChat('u2', ask);
    assert.strictEqual(native.calls.at(-1).config.effort, 'low');
    engines.updateState('u2', { speed: 'custom' });
    await ai.executeChat('u2', ask);
    assert.strictEqual(native.calls.at(-1).config.effort, 'high');
  });
  await test('a failed engine hands over to the backups, and the log shows both', async () => {
    const broke = link('u1', 'quota');
    engines.activate('u1', broke.engineId);
    await rejects(ai.executeChat('u1', ask), (err) => {
      assert.strictEqual(err.getStatus(), 503);
      assert.match(err.message, /no usage left/);
    });
    engines.updateState('u1', { fallback: [good.engineId, 'nonsense', good.engineId] });
    assert.deepStrictEqual(engines.getState('u1').fallback, [good.engineId]);
    const res = await ai.executeChat('u1', ask);
    assert.strictEqual(res.engineId, good.engineId);
    const runs = ai.listRecentRuns('u1', 2);
    assert.deepStrictEqual(runs.map((r) => r.status).sort(), ['error', 'success']);
    assert.ok(runs.every((r) => r.engineName.startsWith('Link ')));
  });
  await test('the newest failure is shown until a success or a settings change', async () => {
    const [bad] = engines.repo.listProfiles('u1').filter((p) => p.label === 'Link quota');
    const card = async () => (await engines.detail('u1', bad.engineId)).card;
    assert.match((await card()).lastError, /no usage left/);
    assert.strictEqual(engines.lastError('u2', bad.engineId), undefined);
    engines.repo.saveProfile({ ...bad, label: 'Link quota' });
    assert.strictEqual((await card()).lastError, undefined);
    assert.strictEqual(engines.lastError('u1', good.engineId), undefined);
  });
  await test('a model Antigravity renamed is replaced once, at the same thinking level', async () => {
    const variants = ['low', 'high'].map((effort) => ({ slug: `new-${effort}`, effort }));
    const list = { families: [{ id: 'new', category: 'reasoning', supportsEffort: true, efforts: ['low', 'high'], defaultSlug: 'new-low', variants }] };
    const real = sync.getCatalog;
    let asked = 0;
    sync.getCatalog = async () => ((asked += 1), list);
    native.gone = /^gemini-/;
    assert.strictEqual((await ai.executeChat('u3', ask)).modelUsed, 'new-high');
    assert.strictEqual((await ai.executeChat('u3', ask)).modelUsed, 'new-high');
    assert.strictEqual(asked, 1, 'remembered after the first time');
    assert.strictEqual(ai.activeEngine('u3').model, 'new-high');
    native.gone = null;
    sync.getCatalog = real;
    ai.renamedModels.clear();
    native.fail = 'Something odd';
    await rejects(ai.runSmokeTest('u3'), (err) => assert.deepStrictEqual([err.getStatus(), err.message], [503, 'Something odd']));
    native.fail = '';
  });
  await test('an answer that already started is never repeated by a backup', async () => {
    const mid = link('u1', 'midfail');
    engines.activate('u1', mid.engineId);
    const chunks = [];
    await rejects(ai.executeChat('u1', { ...ask, onDelta: (c) => chunks.push(c) }), /Provider returned error/);
    assert.strictEqual(chunks.join(''), 'Hello from the mock provider.');
  });
  await test('Antigravity out of quota moves on, and without a backup says so', async () => {
    native.fail = 'Individual quota reached. Resets in 70h18m.';
    engines.activate('u1', 'antigravity');
    assert.strictEqual((await ai.executeChat('u1', ask)).engineId, good.engineId);
    await rejects(ai.executeChat('u2', ask), (err) => assert.strictEqual(err.getStatus?.(), 503));
    native.fail = '';
  });
  await test('one feature can use its own engine', async () => {
    engines.updateState('u1', { routes: { chat: { engineId: good.engineId, speed: 'deep' }, bogus: { engineId: 'x' } } });
    assert.deepStrictEqual(engines.getState('u1').routes, { chat: { engineId: good.engineId, speed: 'deep' } });
    assert.strictEqual((await ai.executeChat('u1', { ...ask, feature: 'ai-chat:send' })).engineId, good.engineId);
    assert.strictEqual((await ai.executeChat('u1', { ...ask, feature: 'phonetics' })).engineId, 'antigravity');
  });
  await test('images never go to a model that cannot see them', async () => {
    engines.updateEngine('u1', good.engineId, { settings: { model: 'mock-small' } }, true);
    await rejects(ai.executeChat('u1', { ...ask, feature: 'ai-chat:send', images: [{ mimeType: 'image/png', base64: 'AAAA' }], engineId: good.engineId }), /cannot read images/);
    engines.updateEngine('u1', good.engineId, { settings: { model: 'mock-large' } }, true);
  });
  await test('an agent can run on a saved link of the right format', async () => {
    engines.updateEngine('u1', 'claude-code', { settings: { connectionId: good.engineId } }, true);
    await rejects(ai.executeChat('u1', { ...ask, engineId: 'claude-code' }), /cannot run on Link any/);
    engines.updateEngine('u1', 'opencode', { settings: { connectionId: good.engineId } }, true);
    await ai.executeChat('u1', { ...ask, engineId: 'opencode' });
    const { a, cfg } = calls('opencode').at(-2);
    assert.strictEqual(flag(a, '--model'), 'link/mock-large');
    assert.strictEqual(cfg.providers.link.settings.baseURL, `${base}/any/v1`);
  });
  await test('saved keys never leave the server and never follow a link to a new host', async () => {
    const card = { id: 'antigravity', kind: 'antigravity', name: 'Antigravity', detail: '', state: 'ready', stateText: 'Ready', model: '', modelLabel: '', effort: '', active: false, usedBy: [] };
    const shown = JSON.stringify([await engines.listCards('u1', card, true), await engines.detail('u1', good.engineId)]);
    assert.ok(!shown.includes(KEY) && shown.includes('test-••••7890'));
    const row = sqlite.db.prepare('SELECT * FROM ai_engine_profiles WHERE engine_id = ?').get(good.engineId);
    assert.ok(!JSON.stringify(row).includes(KEY));
    assert.throws(() => engines.updateEngine('u1', good.engineId, { baseUrl: 'https://evil.example/v1' }, true), /Enter the key/);
    assert.throws(() => engines.updateEngine('u1', good.engineId, { baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'x' }, false), /only be added from the computer/);
    engines.updateEngine('u1', good.engineId, { label: 'Renamed' }, false);
    assert.strictEqual((await ai.executeChat('u1', { ...ask, engineId: good.engineId })).providerName, 'Renamed');
  });
  await test('several keys of one provider get names that tell them apart', () => {
    const labels = [1, 2, 3].map(() => link('u5', 'any', { label: 'OpenRouter' }).label);
    assert.deepStrictEqual(labels, ['OpenRouter', 'OpenRouter 2', 'OpenRouter 3']);
  });
  await test('deleting a link cleans every place that used it', () => {
    engines.activate('u1', good.engineId);
    engines.deleteConnection('u1', good.engineId);
    const raw = new AiEnginesRepository(sqlite).getState('u1');
    assert.deepStrictEqual([raw.activeEngineId, raw.fallback, raw.routes.chat], ['antigravity', [], undefined]);
    assert.strictEqual(new AiEnginesRepository(sqlite).getProfile('u1', 'opencode').settings.connectionId, '');
  });
  await test('OpenCode is never asked for a thinking level before its models are known', async () => {
    engines.updateEngine('u4', 'opencode', { settings: { model: 'opencode-go/kimi-k3', keepSessions: true } }, true);
    engines.activate('u4', 'opencode', 'fast');
    const used = async () => { await ai.executeChat('u4', ask); return flag(calls('opencode').pop().a, '--model'); };
    assert.strictEqual(await used(), 'opencode-go/kimi-k3#low');
    engines.modelsSoon = async () => [];
    assert.strictEqual(await used(), 'opencode-go/kimi-k3');
    delete engines.modelsSoon;
  });
  await test('deleting an account removes its links, keys and choices', () => {
    link('u3', 'any');
    engines.activate('u3', 'codex');
    assert.ok(ai.deleteUserData('u3').configsRemoved >= 2);
    assert.strictEqual(sqlite.db.prepare("SELECT (SELECT count(*) FROM ai_engine_profiles WHERE user_id='u3') + (SELECT count(*) FROM ai_engine_state WHERE user_id='u3') AS n").get().n, 0);
  });

  server.closeAllConnections();
  server.close();
  fs.rmSync(work, { recursive: true, force: true });
  if (failures.length) {
    console.log(`\n${failures.length} FAILED, ${passed} passed`);
    process.exit(1);
  }
  console.log(`\n🎉 AI engines: ${passed} checks passed`);
  process.exit(0);
}

main().catch((err) => {
  console.error('FAILED', err);
  process.exit(1);
});
