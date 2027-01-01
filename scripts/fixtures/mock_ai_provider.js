'use strict';
/**
 * A stand-in AI provider on this machine: OpenAI Chat, OpenAI Responses, Anthropic and Gemini.
 * The first path segment picks a personality (for example /strict/v1/chat/completions).
 * Used by the engine unit suite and for manual checks; it never contacts the internet.
 *
 *   node scripts/fixtures/mock_ai_provider.js 4599
 */
const http = require('http');

const KEY = 'test-key-1234567890';
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
const fail = (res, status, message, headers) => json(res, status, { error: { message, type: 'invalid_request_error' } }, headers);

/** A complete lesson, so a whole feature can be tried without a real provider. */
const DIALOGUE = {
  title: 'Coffee Before Work', speakerStyle: 'Relaxed weekday morning', cefrLevel: 'B1', pacingWpm: 160,
  summary: 'Two friends grab coffee before work.', focusTips: ['Link "grab a".', 'Tap the T in "water".'],
  sentences: ['Hey, do you want to grab a coffee before work?', 'Sure, I could really use one right now.',
    'What are you getting, the usual latte?', 'I think I will just get a bottle of water today.',
    'No way, you never skip your morning coffee!', 'I know, but I am trying to cut back a little.'],
  connectedSpeech: [{ exactPhrase: 'want to', spokenIpa: '/ˈwɑnə/', phenomenon: 'Schwa Reduction', mechanics: 'Drop the T and relax the vowel.', sentenceIndex: 1 },
    { exactPhrase: 'bottle of water', spokenIpa: '/ˈbɑɾəl ə ˈwɑɾɚ/', phenomenon: 'Flap-T', mechanics: 'Tap the tongue once for each T.', sentenceIndex: 4 },
    { exactPhrase: 'grab a', spokenIpa: '/ˈɡræbə/', phenomenon: 'Linking', mechanics: 'Carry the B into the next vowel.', sentenceIndex: 1 },
    { exactPhrase: 'cut back', spokenIpa: '/kʌʔ bæk/', phenomenon: 'Glottal Stop', mechanics: 'Hold the T, do not release it.', sentenceIndex: 6 }],
  expressions: [{ phrase: 'could really use', meaning: 'would like very much', register: 'Conversational', usageNote: 'Say it about something you need.', sentenceIndex: 2 },
    { phrase: 'cut back', meaning: 'to reduce how much', register: 'Conversational', usageNote: 'Often followed by "on".', sentenceIndex: 6 }],
  vocabulary: [{ term: 'usual', ipa: '/ˈjuʒuəl/', partOfSpeech: 'noun', definition: 'what you always order', sentenceIndex: 3 },
    { term: 'skip', ipa: '/skɪp/', partOfSpeech: 'verb', definition: 'to not do something', sentenceIndex: 5 },
    { term: 'latte', ipa: '/ˈlɑteɪ/', partOfSpeech: 'noun', definition: 'coffee with hot milk', sentenceIndex: 3 },
    { term: 'grab', ipa: '/ɡræb/', partOfSpeech: 'verb', definition: 'to get quickly', sentenceIndex: 1 }],
};

/** Phrases found in the text the browser suite pastes. */
const EXTRACTION = {
  title: 'Planning the Launch', summary: 'A team decides when to ship.', speakerStyle: 'Friendly team meeting',
  items: [
    { term: 'circle back', surface: 'circle back', category: 'phrasal_verbs', partOfSpeech: 'phrasal_verb', register: 'casual', cefr: 'B2', frequency: 'very common', ipa: '/ˈsɝkəl bæk/', meaning: 'talk about it again later', localizedMeaning: 'نرجع للموضوع', contextTranslation: 'خلينا نرجع للموضوع بكرة.', usageNote: 'Said to pause a topic politely.', spokenNote: '', example: 'Can we circle back on Friday?', exampleTranslation: 'ممكن نرجع للموضوع يوم الجمعة؟' },
    { term: 'on the same page', surface: 'on the same page', category: 'idioms', partOfSpeech: 'idiom', register: 'casual', cefr: 'B2', frequency: 'very common', ipa: '/ɑn ðə seɪm peɪdʒ/', meaning: 'agreeing about something', localizedMeaning: 'متفقين', contextTranslation: 'المهم نكون متفقين.', usageNote: 'Common in meetings.', spokenNote: '', example: 'Let us get on the same page.', exampleTranslation: 'خلينا نتفق.' },
  ],
};

const expression = (text, meaning, ipa) => ({
  expression: text, patternSlots: [], localizedMeaning: 'معنى', categoryId: 'conversational_patterns', register: 'Everyday Spoken', tone: 'easy', level: 'Everyday native', cefr: 'B2', ipa,
  spokenForm: text, phoneticBreakdown: 'Link the words.', coreMeaning: meaning, textbookEquivalent: 'I will consider it', nativeContext: 'Friends making plans', mistakesToAvoid: 'Do not add "to".',
  variations: [], combinations: [], usagePatterns: [], relatedExpressions: [],
  examples: [{ speakerContext: 'Group chat', sentence: `Yeah, ${text}.`, translation: 'أيوه.', explanation: 'Relaxed.' }, { speakerContext: 'At work', sentence: `Honestly, ${text}.`, translation: 'بصراحة.', explanation: 'Friendly.' }],
});
const GENERATION = { items: [
  expression('let me sleep on it', 'I will decide tomorrow', '/lɛt mi slip ɑn ɪt/'),
  expression('count me in', 'I want to join', '/kaʊnt mi ɪn/'),
  expression('it slipped my mind', 'I forgot', '/ɪt slɪpt maɪ maɪnd/'),
] };

/** Explains a few words of every numbered transcript line under the first section, as the extraction prompt asks. */
function lensItems(text) {
  const lines = [...text.matchAll(/\\n\[(\d+)\] (.*?)(?=\\n)/g)].map((m) => ({ i: Number(m[1]), words: m[2].replace(/\\"/g, '').split(/\s+/) }));
  const sections = [...text.matchAll(/\\n\[([A-Z]+)\] /g)].map((m) => m[1]);
  const items = lines.filter(({ words }) => words.length > 2).map(({ i, words }, n) => ({
    i, s: sections[n % sections.length] || 'A', q: words.slice(0, 3).join(' ').replace(/[.,?!]+$/, ''), k: 'phrase', l: ['A2', 'B1', 'B2', 'C1'][n % 4], r: 'casual',
    m: 'what the speaker says here', g: 'معنى العبارة', e: 'بيستخدمها المتكلم هنا بشكل طبيعي في الكلام اليومي.', p: '/ɪn ðə moʊmənt/', y: 'in thuh MOH-munt',
    t: 'وصّل الكلمات ببعض.', x: 'I said it the same way yesterday.', z: 'قلتها بنفس الطريقة امبارح.', a: ['another way', 'one more way'],
  }));
  return JSON.stringify({ items });
}

function answerFor(body) {
  const text = JSON.stringify(body);
  if (/American English video transcripts into study items/.test(text)) return lensItems(text);
  if (/spoken American English dialogue lesson for/.test(text)) return JSON.stringify(DIALOGUE);
  if (/study guide of American English/.test(text)) return JSON.stringify(EXTRACTION);
  if (/REUSABLE FRAMES/.test(text)) return JSON.stringify(GENERATION);
  if (/OUTPUT FORMAT REQUIREMENT/.test(text)) return '{"ok":true,"answer":"mock"}';
  return 'Hello from the mock provider.';
}

function createMockProvider() {
  const requests = [];
  const counts = {};
  /** Set lists[mode] to change what a personality offers while it runs. */
  const lists = {};
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        return fail(res, 400, 'bad json');
      }
      const url = new URL(req.url, 'http://mock');
      const mode = url.pathname.split('/')[1];
      const path = url.pathname.slice(mode.length + 1);
      const key =
        (req.headers.authorization || '').replace(/^Bearer /, '') || req.headers['x-api-key'] || req.headers['x-goog-api-key'] || req.headers['api-key'] || '';
      const seen = { mode, path, method: req.method, query: Object.fromEntries(url.searchParams), headers: req.headers, body };
      requests.push(seen);
      counts[mode] = (counts[mode] || 0) + 1;

      if (mode === 'web') {
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end('<html><body>Welcome</body></html>');
      }
      if (mode === 'redirect') {
        res.writeHead(302, { location: 'https://elsewhere.example/v1' });
        return res.end();
      }
      if (mode === 'hang') return undefined;
      if (!/^\/v\d/.test(path)) return fail(res, 404, 'Not found');
      if (mode !== 'open' && key !== KEY) return fail(res, 401, 'Invalid API key provided.');

      const gemini = path.match(/\/models\/([^/:]+):(\w+)$/);
      if (req.method === 'GET' && path.endsWith('/models')) {
        if (lists[mode]) return json(res, 200, { data: lists[mode] });
        if (mode === 'nolist') return fail(res, 404, 'Not found');
        if (mode === 'gemini') {
          return json(res, 200, { models: [
            { name: 'models/gemini-4-carbon', displayName: 'Gemini 4 Carbon', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1000000, outputTokenLimit: 65536, thinking: true },
            { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] },
          ] });
        }
        if (mode === 'claude') {
          return json(res, 200, { data: [{ type: 'model', id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', max_input_tokens: 1000000, max_tokens: 128000,
            capabilities: { image_input: { supported: true }, structured_outputs: { supported: true }, thinking: { supported: true },
              effort: { supported: true, low: { supported: true }, medium: { supported: true }, high: { supported: true }, max: { supported: true } } } }], has_more: false });
        }
        return json(res, 200, { object: 'list', data: [
          { id: 'mock-large', object: 'model', name: 'Mock Large', context_length: 200000, supported_parameters: ['temperature', 'reasoning', 'response_format'], architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
          { id: 'mock-small', object: 'model', name: 'Mock Small', architecture: { input_modalities: ['text'], output_modalities: ['text'] } },
          { id: 'mock-embedding-1', object: 'model' },
        ] });
      }

      const isChat = path.endsWith('/chat/completions');
      const isResponses = path.endsWith('/responses');
      const isMessages = path.endsWith('/messages');
      if (!isChat && !isResponses && !isMessages && !gemini) return fail(res, 404, 'No such route');
      if (mode === 'chatonly' && !isChat) return fail(res, 404, 'No such route');
      if (mode === 'claude' && !isMessages) return fail(res, 404, 'No such route');
      if (mode === 'gemini' && !gemini) return fail(res, 404, 'No such route');
      if (!gemini && !body.model) return fail(res, 400, 'you must provide a model parameter');

      // Personalities that make life difficult.
      if (mode === 'strict') {
        if (body.temperature !== undefined) return fail(res, 400, "Unsupported parameter: 'temperature' is not supported with this model.");
        if (body.max_tokens !== undefined && isChat) return fail(res, 400, "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.");
        if (body.reasoning_effort === 'high') return fail(res, 400, "Invalid value: 'high' for reasoning_effort. Supported values are: 'low' and 'medium'.");
        if (body.response_format) return fail(res, 400, 'response_format is not supported');
        if (body.stream_options) return fail(res, 400, 'stream_options is not allowed');
      }
      if (mode === 'vague' && (body.temperature !== undefined || body.response_format)) return fail(res, 400, 'Bad Request');
      if (mode === 'quota') return fail(res, 429, 'You exceeded your current quota, please check your plan and billing details.');
      if (mode === 'flaky' && counts[mode] % 3 !== 0) return fail(res, 503, 'Overloaded', { 'retry-after-ms': '20' });
      if (mode === 'refuse') {
        return json(res, 200, { type: 'message', role: 'assistant', content: [], stop_reason: 'refusal', usage: { input_tokens: 3, output_tokens: 0 } });
      }

      const short = mode === 'short' && (body.max_tokens || body.max_completion_tokens || 0) < 6000;
      const thinks = mode === 'think';
      const text = short ? '{"ok":tr' : answerFor(body);
      const pieces = text.match(/[\s\S]{1,9}/g) || [''];
      const streaming = body.stream === true || gemini?.[2] === 'streamGenerateContent';
      const events = [];

      if (isChat) {
        const usage = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18, completion_tokens_details: { reasoning_tokens: 2 }, prompt_tokens_details: { cached_tokens: 4 } };
        const finish = short ? 'length' : 'stop';
        const all = thinks ? ['<thi', 'nk>secret plan</th', 'ink>\n\n', ...pieces] : pieces;
        if (!streaming) return json(res, 200, { choices: [{ message: { role: 'assistant', content: all.join('') }, finish_reason: finish }], usage });
        for (const p of all) events.push([null, { choices: [{ index: 0, delta: { content: p } }] }]);
        if (mode === 'midfail') events.push([null, { error: { message: 'Provider returned error', code: 502 } }]);
        else {
          events.push([null, { choices: [{ index: 0, delta: {}, finish_reason: finish }] }]);
          events.push([null, { choices: [], usage }]);
          events.push([null, '[DONE]']);
        }
      } else if (isResponses) {
        const response = { id: 'resp_1', created_at: 1, model: body.model, status: 'completed', output: [{ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] }], usage: { input_tokens: 11, output_tokens: 7, total_tokens: 18, output_tokens_details: { reasoning_tokens: 2 }, input_tokens_details: { cached_tokens: 4 } } };
        if (!streaming) return json(res, 200, response);
        const item = { id: 'msg_1', type: 'message', role: 'assistant', status: 'in_progress', content: [] };
        events.push(['response.created', { type: 'response.created', response: { id: 'resp_1', created_at: 1, model: body.model, status: 'in_progress', output: [] } }]);
        events.push(['response.output_item.added', { type: 'response.output_item.added', output_index: 0, item }]);
        for (const p of pieces) events.push(['response.output_text.delta', { type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: p }]);
        events.push(['response.output_item.done', { type: 'response.output_item.done', output_index: 0, item: { ...item, status: 'completed', content: response.output[0].content } }]);
        events.push(['response.completed', { type: 'response.completed', response }]);
      } else if (isMessages) {
        const tool = (body.tools || []).find((t) => t.name === 'StructuredOutput');
        const answered = JSON.stringify(body.messages).includes('tool_result');
        const usage = { input_tokens: 7, cache_read_input_tokens: 4, output_tokens: 7, output_tokens_details: { thinking_tokens: 2 } };
        if (!streaming) return json(res, 200, { type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text }], stop_reason: 'end_turn', usage });
        events.push(['message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } }]);
        if (tool && !answered) {
          events.push(['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu_1', name: 'StructuredOutput', input: {} } }]);
          events.push(['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"answer":"structured"}' } }]);
        } else {
          events.push(['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }]);
          for (const p of pieces) events.push(['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } }]);
        }
        events.push(['content_block_stop', { type: 'content_block_stop', index: 0 }]);
        if (mode !== 'cut') {
          events.push(['message_delta', { type: 'message_delta', delta: { stop_reason: tool && !answered ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 7, output_tokens_details: { thinking_tokens: 2 } } }]);
          events.push(['message_stop', { type: 'message_stop' }]);
        }
      } else {
        const usageMetadata = { promptTokenCount: 11, candidatesTokenCount: 5, thoughtsTokenCount: 2, cachedContentTokenCount: 4, totalTokenCount: 18 };
        if (!streaming) return json(res, 200, { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata });
        events.push([null, { candidates: [{ content: { parts: [{ text: 'hidden thought', thought: true }] } }] }]);
        pieces.forEach((p, i) => events.push([null, { candidates: [{ content: { parts: [{ text: p }] }, ...(i === pieces.length - 1 ? { finishReason: 'STOP' } : {}) }], usageMetadata }]));
      }

      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const [name, data] of events) {
        res.write(`${name ? `event: ${name}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);
        if (mode === 'slow') await new Promise((r) => setTimeout(r, 120));
      }
      return res.end();
    });
  });
  return { server, requests, lists, key: KEY };
}

module.exports = { createMockProvider, KEY };

if (require.main === module) {
  const port = Number(process.argv[2]) || 4599;
  createMockProvider().server.listen(port, '127.0.0.1', () => console.log(`Mock AI provider on http://127.0.0.1:${port}/any/v1`));
}
