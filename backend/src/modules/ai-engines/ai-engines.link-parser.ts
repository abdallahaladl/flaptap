import { AiAuthStyle, AiWireFormat } from './ai-engines.types';

export interface ParsedLink {
  url: string;
  apiKey: string;
  model: string;
  /** Free text left when the paste is just a provider name. */
  name: string;
  /** The variable a pasted .env line used, such as DEEPSEEK_API_KEY. */
  env: string;
  format?: AiWireFormat;
  authStyle?: AiAuthStyle;
}

const KEY_PREFIXES: Array<{ re: RegExp; providerId: string }> = [
  { re: /^sk-ant-/, providerId: 'anthropic' },
  { re: /^sk-or-/, providerId: 'openrouter' },
  { re: /^(AIza[\w-]{20,}|AQ\.[\w-]{20,})/, providerId: 'google' },
  { re: /^gsk_/, providerId: 'groq' },
  { re: /^xai-/, providerId: 'xai' },
  { re: /^csk-/, providerId: 'cerebras' },
  { re: /^pplx-/, providerId: 'perplexity' },
  { re: /^nvapi-/, providerId: 'nvidia' },
  { re: /^hf_/, providerId: 'huggingface' },
  { re: /^fw_/, providerId: 'fireworks-ai' },
  { re: /^tgp_v1_/, providerId: 'togetherai' },
  { re: /^cpk_/, providerId: 'chutes' },
  { re: /^rqsty-/, providerId: 'requesty' },
  { re: /^vck_/, providerId: 'vercel' },
  { re: /^oc_sk_/, providerId: 'opencode-go' },
  { re: /^sk-(proj|svcacct|admin)-/, providerId: 'openai' },
];

const KEY_SHAPE =
  /\b(sk-[A-Za-z0-9_-]{12,}|AIza[\w-]{20,}|gsk_\w{12,}|xai-[\w-]{12,}|csk-[\w-]{12,}|pplx-[\w-]{12,}|nvapi-[\w-]{12,}|hf_\w{12,}|fw_\w{12,}|tgp_v1_[\w-]{12,}|cpk_[\w.-]{12,}|rqsty-[\w+/=-]{12,}|AQ\.[\w-]{20,}|vck_\w{12,}|oc_(?:sk_)?\w{12,})/;

/** Endpoint endings people copy from docs. The base link is what comes before them. */
const ENDPOINTS: Array<{ re: RegExp; format?: AiWireFormat }> = [
  { re: /\/chat\/completions$/i, format: 'openai-chat' },
  { re: /\/responses$/i, format: 'openai-responses' },
  { re: /\/messages(\/count_tokens)?$/i, format: 'anthropic' },
  { re: /\/models\/[^/]+:(stream)?generateContent$/i, format: 'gemini' },
  { re: /\/(completions|embeddings|models)$/i },
];

export function providerForKey(apiKey: string): string {
  return KEY_PREFIXES.find((p) => p.re.test(apiKey))?.providerId || '';
}

export function stripEndpoint(raw: string): { url: string; format?: AiWireFormat; model?: string } {
  let url = raw.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  for (const { re, format } of ENDPOINTS) {
    if (!re.test(url)) continue;
    const model = format === 'gemini' ? url.match(/\/models\/([^/:]+):/)?.[1] : undefined;
    url = url.replace(re, '').replace(/\/+$/, '');
    return { url, format, model };
  }
  return { url };
}

/**
 * Reads whatever was pasted: a link, a key, a provider name, a curl command,
 * an .env block or a JSON config. Nothing here touches the network.
 */
export function parseConnectionText(raw: string): ParsedLink {
  const text = String(raw || '').replace(/\\\r?\n/g, ' ').trim();
  const out: ParsedLink = { url: '', apiKey: '', model: '', name: '', env: '' };
  if (!text) return out;

  const header = (name: string) =>
    text.match(new RegExp(`${name}\\s*:\\s*["']?([^"'\\s\\\\,}]+)`, 'i'))?.[1] || '';
  const usable = (v: string) =>
    v && !/[$<>{}]|your[_-]?(api)?[_-]?key|\.\.\.|x{6,}/i.test(v) ? v.replace(/^["']|["',;]+$/g, '') : '';

  const urls = [...text.matchAll(/https?:\/\/[^\s"'`<>\\)]+/gi)].map((m) => m[0].replace(/[,;.]+$/, ''));
  const apiLike = urls.find((u) => ENDPOINTS.some((e) => e.re.test(u.replace(/[?#].*$/, '').replace(/\/+$/, ''))));
  const picked = apiLike || urls.find((u) => /\/v\d|api/i.test(u)) || urls[0] || '';
  if (picked) {
    const base = stripEndpoint(picked);
    out.url = base.url;
    out.format = base.format;
    out.model = base.model || '';
    // Google's quick start puts the key in the address.
    const inQuery = picked.match(/[?&](?:key|api_key|api-key)=([^&\s]+)/i)?.[1] || '';
    out.apiKey = usable(decodeURIComponent(inQuery));
  } else {
    const bare = text.match(/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/\S*)?$/i)?.[0];
    const local = text.match(/^(?:localhost|127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/\S*)?$/i)?.[0];
    if (local || bare) {
      const base = stripEndpoint(local ? `http://${local}` : `https://${bare}`);
      out.url = base.url;
      out.format = base.format;
      out.model = base.model || '';
    }
  }

  if (!out.apiKey) {
    const bearer = text.match(/authorization\s*["']?\s*:\s*["']?\s*bearer\s+([^"'\s\\,}]+)/i)?.[1] || '';
    const xApi = header('x-api-key');
    const goog = header('x-goog-api-key');
    const azure = text.match(/(?:^|[\s"'])api-key["']?\s*:\s*["']?([^"'\s\\,}]+)/i)?.[1] || '';
    const named = text.match(/(?:api[_-]?key|auth[_-]?token|token)["']?\s*[:=]\s*["']?([^\s"',;}]+)/i)?.[1] || '';
    if (usable(bearer)) Object.assign(out, { apiKey: usable(bearer), authStyle: 'bearer' });
    else if (usable(goog)) Object.assign(out, { apiKey: usable(goog), authStyle: 'x-goog-api-key' });
    else if (usable(xApi)) Object.assign(out, { apiKey: usable(xApi), authStyle: 'x-api-key' });
    else if (usable(azure)) Object.assign(out, { apiKey: usable(azure), authStyle: 'api-key' });
    else out.apiKey = usable(text.match(KEY_SHAPE)?.[1] || '') || usable(named);
  }

  if (!out.model) {
    const model = text.match(/["']?\bmodel["']?\s*[:=]\s*["']([^"']+)["']/i)?.[1] || '';
    out.model = usable(model);
  }

  out.env = text.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:KEY|TOKEN)\b/)?.[0] || '';
  if (!out.url) {
    // "DeepSeek sk-…" names the provider next to the key.
    const rest = (out.apiKey ? text.replace(out.apiKey, ' ') : text).replace(/\b(my|the|api|key|token|is)\b/gi, out.apiKey ? ' ' : '$&');
    const name = (out.apiKey ? rest.replace(/["'`:=,;]+/g, ' ') : rest).replace(/\s+/g, ' ').trim();
    out.name = !out.env && name.length <= 40 && !/[\n=:{}]/.test(name) ? name : '';
  }
  return out;
}
