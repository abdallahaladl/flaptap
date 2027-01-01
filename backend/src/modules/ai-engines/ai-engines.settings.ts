import { CliKind } from './ai-engines.agents.service';
import { AiSettingField, AiSpeed } from './ai-engines.types';

export const SPEEDS: AiSpeed[] = ['fast', 'balanced', 'deep', 'custom'];

/** Places in the app that can be pointed at their own engine. Matched by the start of a request's feature name. */
export const FEATURE_GROUPS: Array<{ id: string; label: string; help: string; match: string[] }> = [
  { id: 'chat', label: 'AI Chat', help: 'Conversations in AI Chat.', match: ['ai-chat'] },
  { id: 'lesson', label: 'Lesson coach', help: 'Coach notes, reviews, questions and tests on a lesson.', match: ['media-hub'] },
  { id: 'translate', label: 'Translations', help: 'Sentence and phrase translations.', match: ['media-hub:translate', 'learning-library:translate'] },
  { id: 'words', label: 'Word lookup', help: 'Definitions when you tap a word.', match: ['word-lookup', 'learning-library:word-lookup'] },
  { id: 'lenses', label: 'Lenses', help: 'Finding terms and idioms across a transcript.', match: ['lenses'] },
  { id: 'generate', label: 'Dialogues and Phonetics', help: 'New practice lessons.', match: ['street-talk', 'phonetics'] },
  { id: 'phrases', label: 'Phrase Miner and Builder', help: 'Phrase guides and phrase batches.', match: ['american-extractor', 'learning-library'] },
  { id: 'images', label: 'Reading images', help: 'Text inside photos and screenshots. Needs a model that can see images.', match: ['american-extractor:vision-ocr'] },
  { id: 'radar', label: 'Content Plus', help: 'Past requests of the earlier Study Radar. Content Plus itself uses no AI.', match: ['channels'] },
  { id: 'speaking', label: 'Think Aloud', help: 'Speaking prompts and feedback.', match: ['think-aloud'] },
];

export function featureGroupFor(feature: string): string {
  let best = '';
  let length = -1;
  for (const group of FEATURE_GROUPS) {
    for (const prefix of group.match) {
      const hit = feature === prefix || feature.startsWith(`${prefix}:`);
      if (hit && prefix.length > length) {
        best = group.id;
        length = prefix.length;
      }
    }
  }
  return best;
}

const MODEL: AiSettingField = { key: 'model', label: 'Model', group: 'model', type: 'model', default: '' };
const EFFORT: AiSettingField = {
  key: 'effort',
  label: 'Effort',
  help: 'Used when Speed is set to Custom. Only the values this model really offers are listed.',
  group: 'model',
  type: 'effort',
  default: '',
};
const PREFERENCES: AiSettingField = {
  key: 'systemInstructions',
  label: 'Your instructions',
  help: 'Added to every request on this engine.',
  placeholder: 'Example: keep explanations short and use everyday examples.',
  group: 'answers',
  type: 'textarea',
  default: '',
};
const WEB = (help: string): AiSettingField => ({
  key: 'webAccess', label: 'Web search', help, group: 'tools', type: 'toggle', default: false,
});
const TIMEOUT = (seconds: number): AiSettingField => ({
  key: 'timeoutSec',
  label: 'Stop waiting after',
  help: 'Counts only while nothing is arriving, so long answers are not cut off.',
  group: 'limits', type: 'number', min: 15, max: 600, step: 5, unit: 'seconds', default: seconds,
});
const PARALLEL: AiSettingField = {
  key: 'maxParallel',
  label: 'Requests at once',
  help: 'Extra requests wait their turn. Long extractions leave one place free, so quick answers never queue behind them.',
  group: 'limits', type: 'number', min: 1, max: 8, step: 1, default: 6,
};
const CONNECTION = (help: string): AiSettingField => ({
  key: 'connectionId', label: 'Runs on', help, group: 'connection', type: 'connection', default: '',
});

export const AGENT_FIELDS: Record<CliKind, AiSettingField[]> = {
  'claude-code': [
    MODEL,
    EFFORT,
    { key: 'fallbackModel', label: 'Backup model', help: 'Used by Claude Code when the main model is overloaded.', group: 'model', type: 'model', default: '' },
    PREFERENCES,
    WEB('Lets Claude search and read web pages. Always off for text that comes from a video or a user.'),
    CONNECTION('Your Claude sign-in, or one of your links that uses the Anthropic format.'),
    TIMEOUT(180),
    PARALLEL,
    { key: 'maxOutputTokens', label: 'Longest answer', help: '0 lets Claude Code decide.', group: 'limits', type: 'number', min: 0, max: 128000, step: 1000, unit: 'tokens', default: 0 },
    { key: 'maxBudgetUsd', label: 'Spending cap per request', help: '0 means no cap. Matters only when a key pays for the run.', group: 'limits', type: 'number', min: 0, max: 50, step: 0.05, unit: 'USD', default: 0 },
  ],
  codex: [
    MODEL,
    EFFORT,
    PREFERENCES,
    {
      key: 'verbosity', label: 'Answer length', group: 'answers', type: 'select', default: '',
      options: [{ value: '', label: 'Automatic' }, { value: 'low', label: 'Short' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'Long' }],
    },
    {
      key: 'reasoningSummary', label: 'Reasoning summary', group: 'advanced', type: 'select', default: '',
      options: [{ value: '', label: 'Automatic' }, { value: 'none', label: 'Off' }, { value: 'concise', label: 'Concise' }, { value: 'detailed', label: 'Detailed' }],
    },
    WEB('Lets Codex search the web. Always off for text that comes from a video or a user.'),
    CONNECTION('Your ChatGPT sign-in, or one of your links that uses the OpenAI Responses format.'),
    TIMEOUT(180),
    PARALLEL,
  ],
  opencode: [
    MODEL,
    EFFORT,
    PREFERENCES,
    WEB('Lets OpenCode search and read web pages. Always off for text that comes from a video or a user.'),
    CONNECTION('Your OpenCode sign-ins, or any one of your links.'),
    TIMEOUT(180),
    PARALLEL,
    { key: 'keepSessions', label: 'Keep a copy in OpenCode', help: 'Leaves each request in the OpenCode session list instead of deleting it.', group: 'advanced', type: 'toggle', default: false },
  ],
};

export const API_FIELDS: AiSettingField[] = [
  MODEL,
  EFFORT,
  { key: 'temperature', label: 'Creativity', help: 'Leave empty to let each feature choose. Skipped for models that do not accept it.', placeholder: 'Automatic', group: 'answers', type: 'number', min: 0, max: 2, step: 0.05, default: '' },
  { key: 'topP', label: 'Word choice range (top-p)', placeholder: 'Automatic', group: 'answers', type: 'number', min: 0.01, max: 1, step: 0.01, default: '' },
  PREFERENCES,
  {
    key: 'jsonMode', label: 'Structured answers', help: 'Automatic uses the strictest mode the model accepts.', group: 'answers', type: 'select', default: 'auto',
    options: [{ value: 'auto', label: 'Automatic' }, { value: 'object', label: 'JSON mode' }, { value: 'prompt', label: 'Ask in the prompt only' }],
  },
  { key: 'stream', label: 'Show answers as they are written', group: 'answers', type: 'toggle', default: true },
  WEB('Works with Claude, OpenAI, Gemini and OpenRouter links. Always off for text that comes from a video or a user.'),
  {
    key: 'vision', label: 'Can read images', help: 'Automatic follows what the provider says about the model.', group: 'tools', type: 'select', default: 'auto',
    options: [{ value: 'auto', label: 'Automatic' }, { value: 'on', label: 'Yes' }, { value: 'off', label: 'No' }],
  },
  TIMEOUT(90),
  { key: 'maxOutputTokens', label: 'Longest answer', help: '0 sizes each answer automatically.', group: 'limits', type: 'number', min: 0, max: 200000, step: 500, unit: 'tokens', default: 0 },
  { key: 'retries', label: 'Try again on short outages', group: 'limits', type: 'number', min: 0, max: 5, step: 1, unit: 'times', default: 2 },
  { key: 'refusalFallback', label: 'Let Anthropic switch model if Claude declines', help: 'Only for api.anthropic.com. The other Claude model is billed at its own price and named with the answer.', group: 'advanced', type: 'toggle', default: false },
  { key: 'extraHeaders', label: 'Extra headers', help: 'JSON object sent with every request.', placeholder: '{"X-Team": "study"}', group: 'advanced', type: 'json', default: '' },
  { key: 'extraQuery', label: 'Extra address parameters', help: 'JSON object, for example an API version.', placeholder: '{"api-version": "2026-10-01"}', group: 'advanced', type: 'json', default: '' },
  { key: 'extraBody', label: 'Extra request fields', help: 'JSON object merged into the request. Overrides everything above.', placeholder: '{"service_tier": "priority"}', group: 'advanced', type: 'json', default: '' },
];

export function fieldsFor(kind: CliKind | 'api'): AiSettingField[] {
  return kind === 'api' ? API_FIELDS : AGENT_FIELDS[kind];
}

export function parseJsonObject(value: unknown): Record<string, any> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  const text = String(value ?? '').trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export class SettingError extends Error {}

/** Keeps only known settings, in range. Throws a readable message for a value that cannot be used. */
export function cleanSettings(kind: CliKind | 'api', input: Record<string, any>, base: Record<string, any> = {}): Record<string, any> {
  const out: Record<string, any> = {};
  for (const field of fieldsFor(kind)) {
    const raw = input[field.key] !== undefined ? input[field.key] : base[field.key];
    if (raw === undefined || raw === null) {
      out[field.key] = field.default;
      continue;
    }
    if (field.type === 'toggle') {
      out[field.key] = raw === true || raw === 'true' || raw === 1;
    } else if (field.type === 'number') {
      if (raw === '' && field.default === '') {
        out[field.key] = '';
        continue;
      }
      const n = Number(raw);
      if (raw === '' || !Number.isFinite(n)) {
        out[field.key] = field.default;
        continue;
      }
      out[field.key] = Math.min(field.max ?? n, Math.max(field.min ?? n, n));
    } else if (field.type === 'select') {
      out[field.key] = field.options?.some((o) => o.value === raw) ? raw : field.default;
    } else if (field.type === 'json') {
      const text = typeof raw === 'string' ? raw.trim() : JSON.stringify(raw);
      const parsed = parseJsonObject(text);
      if (!parsed) throw new SettingError(`${field.label} must be a JSON object, for example ${field.placeholder}.`);
      if (field.key !== 'extraBody' && Object.values(parsed).some((v) => typeof v === 'object')) {
        throw new SettingError(`${field.label} can only hold plain values.`);
      }
      if (field.key === 'extraHeaders') {
        for (const [name, value] of Object.entries(parsed)) {
          if (!/^[\w!#$%&'*+.^`|~-]+$/.test(name) || /[^\t\x20-\x7e]/.test(String(value))) {
            throw new SettingError(`"${name}" is not a valid header.`);
          }
          if (/^(host|content-length|transfer-encoding|connection)$/i.test(name)) {
            throw new SettingError(`The ${name} header is set automatically.`);
          }
        }
      }
      out[field.key] = text.slice(0, 8000);
    } else {
      const text = String(raw).trim().slice(0, field.type === 'textarea' ? 4000 : 200);
      // A leading dash would be read as a command-line option by an agent.
      if (['model', 'effort'].includes(field.type) && text && !/^[\w@~][\w@~.:/#+ ()[\]-]*$/.test(text)) {
        throw new SettingError(`"${text}" is not a valid ${field.label.toLowerCase()}.`);
      }
      out[field.key] = text;
    }
  }
  return out;
}
