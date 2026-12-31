import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AiCatalogService, isChatModelId } from './ai-engines.catalog.service';
import { effortForSpeed, fitToFormat, isBudget, nearestEffort, sortEfforts, thinkingRoom } from './ai-engines.effort';
import { classifyFailure, describeFailure, failureFromResponse, KEY_TROUBLE, readErrorText, safeFetch } from './ai-engines.net';
import {
  AiAuthStyle,
  AiEngineError,
  AiEngineRequest,
  AiEngineResult,
  AiMessage,
  AiModelInfo,
  AiUsage,
  AiWireFormat,
  emptyUsage,
} from './ai-engines.types';

export { effortForSpeed, nearestEffort };

export interface ApiTarget {
  name: string;
  providerId: string;
  baseUrl: string;
  format: AiWireFormat;
  authStyle: AiAuthStyle;
  apiKey: string;
  allowPrivate: boolean;
  extraHeaders?: Record<string, string>;
  extraQuery?: Record<string, string>;
}

export interface ApiCallOptions {
  model: AiModelInfo;
  effort: string;
  /** The person picked this exact effort, so a refusal is reported instead of worked around. */
  effortFixed?: boolean;
  /** Undefined leaves the choice to each feature. */
  temperature?: number;
  topP?: number;
  /** 0 sizes the reply automatically. */
  maxOutputTokens: number;
  jsonMode: 'auto' | 'object' | 'prompt';
  stream: boolean;
  webSearch: boolean;
  /** Ask Anthropic to retry a declined request on another Claude model. */
  refusalFallback: boolean;
  extraBody?: Record<string, unknown>;
  timeoutMs: number;
  retries: number;
  systemInstructions: string;
}

/** What one model on one link turned out not to accept. Remembered so the next call is right first time. */
interface Learned {
  drop: Set<string>;
  json?: 'object' | 'prompt';
  effort?: string;
  maxTokens?: number;
  tokenParam?: 'max_tokens' | 'max_completion_tokens';
  format?: AiWireFormat;
}

interface Reply {
  text: string;
  structured?: unknown;
  usage: AiUsage;
  costUsd?: number;
  finish: string;
  model?: string;
  upstream?: string;
}

const USER_AGENT = 'ai-client/1.0';
/** OpenRouter accepts every level for a model that publishes none in particular. */
const ALL_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
/** The request formats Flaptap speaks, by the names OpenCode gives them. */
const LISTED_APIS: Record<string, AiWireFormat> = {
  'chat-completions': 'openai-chat', responses: 'openai-responses', messages: 'anthropic', 'generate-content': 'gemini',
};
const isOpenRouter = (baseUrl: string) => /(^|\.)openrouter\.ai$/.test(new URL(baseUrl).hostname);
const JSON_RULE =
  'OUTPUT FORMAT REQUIREMENT: Return ONLY valid JSON with no markdown fences and no extra commentary.';

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AiEngineError('Request cancelled.', 'cancelled'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/** Joins consecutive turns of one speaker and makes sure the person speaks first and last. */
export function normalizeTurns(req: AiEngineRequest): AiMessage[] {
  const source: AiMessage[] =
    Array.isArray(req.messages) && req.messages.length > 0
      ? req.messages.map((m) => ({ ...m, content: String(m.content || '') }))
      : [{ role: 'user', content: String(req.userPrompt || '') }];
  const turns: AiMessage[] = [];
  for (const m of source) {
    if (!m.content.trim() && !m.images?.length) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === m.role) {
      last.content = `${last.content}\n\n${m.content}`.trim();
      if (m.images?.length) last.images = [...(last.images || []), ...m.images];
    } else {
      turns.push({ role: m.role, content: m.content, images: m.images?.length ? [...m.images] : undefined });
    }
  }
  if (turns.length === 0 || turns[0].role !== 'user') turns.unshift({ role: 'user', content: 'Continue.' });
  if (turns[turns.length - 1].role !== 'user') turns.push({ role: 'user', content: 'Continue.' });
  if (req.images?.length) {
    const last = turns[turns.length - 1];
    last.images = [...(last.images || []), ...req.images];
  }
  return turns;
}

export function composeSystem(req: AiEngineRequest, preferences: string): string {
  const parts: string[] = [];
  if (req.systemPrompt?.trim()) parts.push(req.systemPrompt.trim());
  if (preferences.trim()) parts.push(`USER PREFERENCES (follow unless they conflict with the task above):\n${preferences.trim()}`);
  if (req.json || req.jsonSchema) parts.push(JSON_RULE);
  return parts.join('\n\n');
}

/** Structured output rules are strict about open objects, so every object is closed first. */
function closeObjects(schema: any): any {
  if (Array.isArray(schema)) return schema.map(closeObjects);
  if (!schema || typeof schema !== 'object') return schema;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(schema)) out[k] = closeObjects(v);
  if (out.type === 'object' && out.properties) out.additionalProperties = false;
  return out;
}

/** Drops a leading <think> block from a stream, including one split across chunks. */
class ThinkFilter {
  private held = '';
  private mode: 'start' | 'thinking' | 'text' = 'start';

  push(chunk: string): string {
    if (this.mode === 'text') return chunk;
    this.held += chunk;
    if (this.mode === 'start') {
      const head = this.held.trimStart().toLowerCase();
      if (!head || '<think>'.startsWith(head.slice(0, 7))) {
        if (head.length < 7) return '';
        this.mode = 'thinking';
      } else {
        this.mode = 'text';
        return this.flush();
      }
    }
    const end = this.held.toLowerCase().indexOf('</think>');
    if (end < 0) return '';
    this.held = this.held.slice(end + 8).trimStart();
    this.mode = 'text';
    return this.flush();
  }

  flush(): string {
    if (this.mode === 'thinking') return '';
    const out = this.held;
    this.held = '';
    return out;
  }
}

/** Calls any provider that speaks one of the four common formats, and adapts when one is picky. */
@Injectable()
export class AiHttpService {
  private readonly learned = new Map<string, Learned>();
  private readonly sessionId = randomUUID();

  constructor(private readonly catalog: AiCatalogService) {}

  headers(target: ApiTarget, format: AiWireFormat): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    };
    const host = new URL(target.baseUrl).host;
    if (format === 'anthropic') h['anthropic-version'] = '2023-06-01';
    if (/(^|\.)opencode\.ai$/.test(host)) h['x-opencode-session'] = this.sessionId;

    const key = target.apiKey;
    if (key && target.authStyle !== 'none') {
      if (target.authStyle === 'bearer') h.Authorization = `Bearer ${key}`;
      else h[target.authStyle] = key;
      // Gateways that serve several formats behind one key usually want each format's own header.
      if (format === 'anthropic' && host !== 'api.anthropic.com') h['x-api-key'] = key;
      if (format === 'gemini' && host !== 'generativelanguage.googleapis.com') h['x-goog-api-key'] = key;
    }
    return { ...h, ...(target.extraHeaders || {}) };
  }

  private url(target: ApiTarget, baseUrl: string, path: string, query: Record<string, string> = {}): string {
    const url = new URL(`${baseUrl.replace(/\/+$/, '')}${path}`);
    for (const [k, v] of Object.entries({ ...(target.extraQuery || {}), ...query })) url.searchParams.set(k, v);
    return url.toString();
  }

  /** The provider's live model list, enriched with catalog facts it does not publish itself. */
  async listModels(target: ApiTarget, timeoutMs = 12_000): Promise<AiModelInfo[]> {
    const query: Record<string, string> =
      target.format === 'anthropic' ? { limit: '1000' } : target.format === 'gemini' ? { pageSize: '1000' } : {};
    const signal = AbortSignal.timeout(timeoutMs);
    let res: Response;
    try {
      res = await safeFetch(this.url(target, target.baseUrl, '/models', query), {
        headers: this.headers(target, target.format),
        signal,
        allowPrivate: target.allowPrivate,
      });
    } catch (err) {
      if (signal.aborted) throw new AiEngineError(`${target.name} did not answer in time.`, 'timeout');
      throw err;
    }
    if (!res.ok) throw await failureFromResponse(target.name, res);
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AiEngineError('That address answered with a web page, not an AI API.', 'bad_request', res.status);
    }
    return this.readModelList(json, target.providerId, target);
  }

  /** The format and address a gateway publishes for one model, when it is one Flaptap speaks and on the link's own host. */
  private listedApi(raw: any, target?: ApiTarget): { usable: boolean; format?: AiWireFormat; baseUrl?: string } {
    if (!raw.api || typeof raw.api !== 'object') return { usable: true };
    const kinds = Object.keys(raw.api).filter((k) => LISTED_APIS[k]);
    if (kinds.length === 0) return { usable: false };
    const kind = kinds.includes(raw.recommended_api) ? raw.recommended_api : kinds[0];
    if (!target) return { usable: true, format: LISTED_APIS[kind] };
    try {
      const url = new URL(String(raw.api[kind]?.base_url || ''));
      // The key is only ever sent to the host the person linked.
      if (url.origin !== new URL(target.baseUrl).origin) return { usable: true };
      return { usable: true, format: LISTED_APIS[kind], baseUrl: url.toString().replace(/\/+$/, '') };
    } catch {
      return { usable: true };
    }
  }

  /** What the provider itself says about thinking. Undefined when it says nothing. */
  private liveReasoning(raw: any): Partial<AiModelInfo> | undefined {
    const caps = raw.capabilities || {};
    // Anthropic lists each effort level as its own flag.
    if (caps.effort && typeof caps.effort === 'object' && !Array.isArray(caps.effort)) {
      const efforts = sortEfforts(Object.keys(caps.effort).filter((k) => caps.effort[k]?.supported === true));
      return efforts.length ? { efforts, reasoning: true } : undefined;
    }
    if (caps.reasoning && typeof caps.reasoning === 'object') {
      const r = caps.reasoning;
      if (r.supported === false) return { efforts: [], reasoning: false };
      return {
        efforts: sortEfforts(r.effort),
        reasoning: true,
        reasoningToggle: r.toggle === true || undefined,
        reasoningBudget: Boolean(r.budget) || undefined,
        defaultEffort: r.default?.type === 'effort' ? String(r.default.value) : undefined,
      };
    }
    const listed: unknown = raw.supported_parameters;
    if (raw.reasoning === null && Array.isArray(listed) && !listed.includes('reasoning')) return { efforts: [], reasoning: false };
    if (raw.reasoning && typeof raw.reasoning === 'object') {
      const r = raw.reasoning;
      return {
        efforts: r.supported_efforts === null ? ALL_EFFORTS.filter((e) => e !== 'none' || !r.mandatory) : sortEfforts(r.supported_efforts),
        reasoning: true,
        reasoningRequired: r.mandatory === true || undefined,
        reasoningToggle: r.mandatory === false || undefined,
        reasoningBudget: r.supports_max_tokens === true || undefined,
        defaultEffort: r.default_effort ? String(r.default_effort) : undefined,
      };
    }
    return undefined;
  }

  readModelList(json: any, providerId: string, target?: ApiTarget): AiModelInfo[] {
    const rows: any[] = [json?.data, json?.models, json?.result, json].find((x) => Array.isArray(x)) || [];
    const out = new Map<string, AiModelInfo>();
    for (const row of rows) {
      const raw = typeof row === 'string' ? { id: row } : row;
      const id = String(raw?.id || raw?.name || raw?.model || '').replace(/^models\//, '').trim();
      if (!id || out.has(id) || !isChatModelId(id)) continue;
      // OpenRouter also lists models that only run as overnight batches.
      if (Array.isArray(raw.endpoints) && raw.endpoints.length && raw.endpoints.every((e: any) => /\/batches$/.test(String(e)))) continue;
      const methods = raw.supportedGenerationMethods;
      if (Array.isArray(methods) && !methods.includes('generateContent')) continue;
      if (raw.capabilities?.completion_chat === false) continue;
      if (raw.type && /embed|image|audio|video|moderation|rerank|tts|transcri/i.test(String(raw.type))) continue;
      const outputs = raw.architecture?.output_modalities || raw.modalities?.output;
      if (Array.isArray(outputs) && !outputs.includes('text')) continue;
      const api = this.listedApi(raw, target);
      if (!api.usable) continue;

      const known = this.catalog.model(providerId, id);
      const caps = raw.capabilities || {};
      const params: string[] = Array.isArray(raw.supported_parameters) ? raw.supported_parameters : [];
      const inputs: string[] | undefined =
        raw.architecture?.input_modalities || raw.modalities?.input || (Array.isArray(caps.input) ? caps.input : undefined);
      const live = this.liveReasoning(raw);
      const levels = live && (live.efforts!.length || live.reasoningToggle || live.reasoningBudget || live.reasoning === false || raw.reasoning)
        ? live
        : { ...known, ...(live?.reasoning ? { reasoning: true } : {}) };
      const num = (...v: any[]) => v.map(Number).find((n) => Number.isFinite(n) && n > 0);
      // Routers list -1, meaning "depends on the model it picks".
      const price = (v: any) => (v !== undefined && Number(v) >= 0 ? Number((Number(v) * 1_000_000).toFixed(6)) : undefined);
      const perMillion = (v: any) => (typeof v === 'number' && v >= 0 ? v : undefined);
      const day = (v: any) => (v && Number.isFinite(Date.parse(String(v))) ? new Date(String(v)).toISOString().slice(0, 10) : undefined);

      out.set(id, {
        id,
        name: String(raw.display_name || raw.displayName || (raw.id && raw.name) || known?.name || id),
        efforts: levels.efforts || [],
        defaultEffort: levels.defaultEffort,
        reasoningToggle: levels.reasoningToggle,
        reasoningRequired: levels.reasoningRequired,
        reasoningBudget: levels.reasoningBudget,
        reasoning: levels.reasoning || caps.thinking?.supported || Boolean(raw.thinking) || params.includes('reasoning') ||
          (live || known ? levels.reasoning : undefined),
        vision: caps.image_input?.supported ?? caps.vision ?? (inputs ? inputs.some((i) => /^image/.test(i)) : known?.vision),
        structuredOutput: (typeof caps.structured_output === 'boolean' ? caps.structured_output : caps.structured_outputs?.supported) ??
          (params.length ? params.includes('structured_outputs') : known?.structuredOutput),
        jsonMode: params.length ? params.includes('response_format') || params.includes('structured_outputs') : undefined,
        params: params.length ? params : undefined,
        temperature: params.length ? params.includes('temperature') : typeof caps.temperature === 'boolean' ? caps.temperature : known?.temperature,
        contextTokens: num(raw.context_length, raw.context_window, raw.max_context_length, raw.max_input_tokens,
          raw.inputTokenLimit, raw.limit?.context, known?.contextTokens),
        maxOutputTokens: num(raw.top_provider?.max_completion_tokens, raw.max_completion_tokens, raw.max_output_tokens,
          raw.display_name ? raw.max_tokens : 0, raw.outputTokenLimit, raw.limit?.output, known?.maxOutputTokens),
        costInput: price(raw.pricing?.prompt) ?? perMillion(raw.cost?.text?.input?.price) ?? known?.costInput,
        costOutput: price(raw.pricing?.completion) ?? perMillion(raw.cost?.text?.output?.price) ?? known?.costOutput,
        quality: num(raw.benchmarks?.artificial_analysis?.intelligence_index),
        releaseDate: day(raw.release_date) || known?.releaseDate ||
          (raw.created_at ? String(raw.created_at).slice(0, 10) : undefined) ||
          (Number(raw.created) > 1e9 ? new Date(Number(raw.created) * 1000).toISOString().slice(0, 10) : undefined),
        status: known?.status,
        expiresAt: day(raw.expiration_date),
        canonicalId: String(raw.canonical_slug || raw.canonical_id || '') || undefined,
        undocumented: (!known && !live && !params.length) || undefined,
        format: api.baseUrl ? (api.format !== target!.format ? api.format : undefined) : known?.format,
        baseUrl: api.baseUrl ? (api.baseUrl !== target!.baseUrl ? api.baseUrl : undefined) : known?.baseUrl,
      });
    }
    const models = [...out.values()];
    return target ? models.map((m) => fitToFormat(m, target.format, isOpenRouter(target.baseUrl))) : models;
  }

  /**
   * Asks an address whether it serves a format, without running a model:
   * an empty request is refused with 400/401/422 where the endpoint exists and 404/405 where it does not.
   * Some providers read the request before the key; `trial` gives them one that is complete except for its text.
   */
  async probeFormat(
    target: ApiTarget,
    format: AiWireFormat,
    trial?: { model: string; text: string },
  ): Promise<{ exists: boolean; status: number; authFailed: boolean }> {
    const path = {
      'openai-chat': '/chat/completions', 'openai-responses': '/responses', anthropic: '/messages',
      gemini: `/models/${trial?.model || 'none'}:generateContent`,
    }[format];
    const turn = trial?.text ? [{ role: 'user', content: trial.text }] : [];
    const body = !trial ? {}
      : format === 'gemini' ? { contents: trial.text ? [{ role: 'user', parts: [{ text: trial.text }] }] : [] }
      : format === 'openai-responses' ? { model: trial.model, input: turn, max_output_tokens: 16 }
      : { model: trial.model, messages: turn, max_tokens: 1 };
    const res = await safeFetch(this.url(target, target.baseUrl, path), {
      method: 'POST',
      headers: this.headers(target, format),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
      allowPrivate: target.allowPrivate,
    });
    const type = res.headers.get('content-type') || '';
    const answer = await res.text().catch(() => '');
    const looksLikeApi = /json/.test(type) || /^\s*[{[]/.test(answer);
    return {
      exists: looksLikeApi && ![404, 405, 501].includes(res.status),
      status: res.status,
      // With a named model, 403 can also mean "not on your plan", so only the wording counts there.
      authFailed: res.status === 401 || (res.status === 403 && !trial) || (res.status === 402 && !target.apiKey) ||
        (res.status >= 400 && KEY_TROUBLE.test(answer.slice(0, 2000))),
    };
  }

  /** OpenRouter says for free whether an account has ever added credits. Without them only free models answer. */
  async hasNoCredits(target: ApiTarget): Promise<boolean> {
    if (!isOpenRouter(target.baseUrl)) return false;
    const res = await safeFetch(this.url(target, target.baseUrl, '/key'), {
      headers: this.headers(target, target.format), signal: AbortSignal.timeout(6000), allowPrivate: target.allowPrivate,
    });
    const json: any = res.ok ? await res.json().catch(() => null) : null;
    return json?.data?.is_free_tier === true;
  }

  async run(target: ApiTarget, req: AiEngineRequest, opts: ApiCallOptions): Promise<AiEngineResult> {
    const startedAt = Date.now();
    const baseUrl = opts.model.baseUrl || target.baseUrl;
    const learnKey = `${baseUrl}|${opts.model.id}`;
    const learned: Learned = this.learned.get(learnKey) || { drop: new Set() };
    this.learned.set(learnKey, learned);

    let emitted = false;
    const emit = (chunk: string) => {
      if (!chunk || !req.onDelta) return;
      emitted = true;
      req.onDelta(chunk);
    };

    let retriesLeft = Math.max(0, opts.retries);
    let backoff = 700;
    let budgetBoost = 1;
    let adaptations = 0;
    let unstreamed = false;

    for (;;) {
      if (req.signal?.aborted) throw new AiEngineError('Request cancelled.', 'cancelled');
      const format = learned.format || opts.model.format || target.format;
      try {
        const reply = await this.attempt({ ...target, baseUrl }, format, req, opts, learned, budgetBoost, unstreamed, emit);
        const truncated = /^(length|max_tokens|max_output_tokens|MAX_TOKENS)$/.test(reply.finish);

        // Reasoning can use up the whole reply budget, and half a JSON document is useless.
        if (truncated && !emitted && budgetBoost < 4 && (!reply.text.trim() || req.json || req.jsonSchema)) {
          budgetBoost *= 2;
          continue;
        }
        if (!reply.text.trim() && reply.structured === undefined) {
          if (!unstreamed && !emitted) {
            unstreamed = true;
            continue;
          }
          throw new AiEngineError(`${target.name} returned an empty answer.`, 'empty');
        }
        return {
          content: reply.text.trim(),
          structuredOutput: reply.structured,
          modelUsed: reply.model || opts.model.id,
          modelRequested: reply.model && reply.model !== opts.model.id ? opts.model.id : undefined,
          upstream: reply.upstream,
          effortUsed: learned.drop.has('effort') ? '' : learned.effort || opts.effort,
          adjustments: this.adjustments(learned, req, opts),
          durationMs: Date.now() - startedAt,
          usage: reply.usage,
          costUsd: reply.costUsd ?? this.estimateCost(opts.model, reply.usage),
        };
      } catch (err: any) {
        if (!(err instanceof AiEngineError) || err.code === 'cancelled' || emitted) throw err;

        const raw = String((err as any).raw || err.message);
        if (err.status === 404 && /requested parameters|support.{0,40}parameters/i.test(raw) && !learned.drop.has('strict')) {
          learned.drop.add('strict');
          continue;
        }
        const routeMissing =
          [404, 405].includes(err.status) && !/model/i.test(raw) && adaptations < 10 && !learned.format;
        if (routeMissing) {
          const other = format === 'openai-responses' ? 'openai-chat' : format === 'openai-chat' ? 'openai-responses' : null;
          if (other) {
            learned.format = other;
            adaptations += 1;
            continue;
          }
        }
        if ([400, 422].includes(err.status) && err.code !== 'context' && adaptations < 10) {
          if (this.adapt(learned, raw, format, req, opts)) {
            adaptations += 1;
            continue;
          }
        }
        const waitMs = err.retryAfterMs || backoff;
        const passing = err.code === 'overloaded' || err.code === 'network' || err.code === 'rate_limit';
        if (passing && retriesLeft > 0 && waitMs <= 10_000) {
          retriesLeft -= 1;
          backoff *= 2;
          await sleep(waitMs + Math.random() * 200, req.signal);
          continue;
        }
        // A wrong guess about the format must not stick when neither format works.
        if (err.code === 'model' && learned.format) learned.format = undefined;
        throw err;
      }
    }
  }

  /** Everything the answer was made without, in plain words, so nothing changes unseen. */
  private adjustments(learned: Learned, req: AiEngineRequest, opts: ApiCallOptions): string[] | undefined {
    const { drop } = learned;
    const out: string[] = [];
    if (opts.effort && drop.has('effort')) out.push(`effort "${opts.effort}" was not accepted, so the provider's default was used`);
    else if (opts.effort && learned.effort && learned.effort !== opts.effort) out.push(`effort "${opts.effort}" was not accepted, so "${learned.effort}" was used`);
    if (drop.has('temperature') && (opts.temperature ?? req.temperature) !== undefined) out.push('creativity was left to the provider');
    if (drop.has('top_p') && opts.topP !== undefined) out.push('top-p was left to the provider');
    if (drop.has('strict') && opts.effort) out.push('the router could not guarantee every setting');
    if (drop.has('web') && opts.webSearch && !req.textOnly) out.push('web search was not available');
    return out.length ? out : undefined;
  }

  private estimateCost(model: AiModelInfo, usage: AiUsage): number | undefined {
    if (model.costInput === undefined || model.costOutput === undefined) return undefined;
    return (usage.inputTokens * model.costInput + usage.outputTokens * model.costOutput) / 1_000_000;
  }

  /** Reads a 400 answer and removes or fixes the one setting it complains about. */
  private adapt(learned: Learned, raw: string, format: AiWireFormat, req: AiEngineRequest, opts: ApiCallOptions): boolean {
    const text = raw.toLowerCase();
    const aboutEffort = /reasoning|effort|thinking/.test(text);
    // A level the person picked is never replaced behind their back.
    if (aboutEffort && opts.effortFixed && opts.effort && !/max_(completion_|output_)?tokens/.test(text)) return false;
    const drop = (name: string) => {
      if (learned.drop.has(name)) return false;
      learned.drop.add(name);
      return true;
    };

    if (/max_completion_tokens|max_tokens|max_output_tokens|maxoutputtokens/.test(text)) {
      const limit = text.match(/(?:<=|at most|less than or equal to|maximum(?: value| allowed)?(?: is| of)?|up to|exceeds?[^0-9]{0,40})\D{0,24}(\d{3,7})/);
      if (limit && Number(limit[1]) !== learned.maxTokens && Number(limit[1]) >= 256) {
        learned.maxTokens = Number(limit[1]);
        return true;
      }
      if (format === 'openai-chat' && !learned.tokenParam) {
        learned.tokenParam = this.defaultTokenParam(opts) === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens';
        return true;
      }
    }
    if (/top_?p/.test(text) && opts.topP !== undefined && drop('top_p')) return true;
    if (/temperature/.test(text) && drop('temperature')) return true;
    if (/cache_control/.test(text) && drop('cache')) return true;
    if (/fallbacks|server-side-fallback|anthropic-beta/.test(text) && drop('fallbacks')) return true;
    if (/stream_options/.test(text) && drop('stream_options')) return true;
    if (/web_search|google_search|plugins|tool/.test(text) && opts.webSearch && drop('web')) return true;
    if (/response_?format|json_schema|json_object|json mode|text\.format|output_config\.format|responsemimetype|responsejsonschema|schema/.test(text)) {
      if (learned.json !== 'prompt' && (req.json || req.jsonSchema)) {
        learned.json = learned.json === 'object' || !req.jsonSchema || format !== 'openai-chat' ? 'prompt' : 'object';
        return true;
      }
    }
    if (aboutEffort) {
      const offered = sortEfforts((text.match(/\b(none|minimal|low|medium|high|xhigh|max)\b/g) || []).filter((v) => v !== opts.effort));
      if (offered.length > 0 && !learned.effort && !learned.drop.has('effort') && opts.effort) {
        learned.effort = nearestEffort(opts.effort, offered);
        return true;
      }
      if (drop('effort')) return true;
      if (drop('thinking')) return true;
    }
    if (/(system|developer).{0,40}(role|message|instruction)|role.{0,40}(system|developer)/.test(text) && drop('system')) return true;
    if (/\bstore\b/.test(text) && drop('store')) return true;
    if (/\bstream/.test(text) && drop('stream')) return true;
    // No clue in the message: try once more with only the essentials.
    if (!learned.drop.has('bare')) {
      const keep = opts.effortFixed ? ['effort', 'thinking'] : [];
      for (const name of ['bare', 'temperature', 'top_p', 'effort', 'thinking', 'stream_options', 'cache', 'fallbacks', 'store']) {
        if (!keep.includes(name)) learned.drop.add(name);
      }
      if (req.json || req.jsonSchema) learned.json = 'prompt';
      return true;
    }
    return false;
  }

  private defaultTokenParam(opts: ApiCallOptions): 'max_tokens' | 'max_completion_tokens' {
    return /(^|\/)(gpt-[5-9]|o\d)/i.test(opts.model.id) ? 'max_completion_tokens' : 'max_tokens';
  }

  private outputBudget(req: AiEngineRequest, opts: ApiCallOptions, learned: Learned, boost: number): number {
    const model = opts.model;
    const room = model.reasoning === false ? 0 : thinkingRoom(opts.effort);
    const wanted = opts.maxOutputTokens > 0 ? opts.maxOutputTokens : (req.maxTokens ?? 8192) + room;
    const cap = Math.min(learned.maxTokens || Infinity, model.maxOutputTokens || 32_768);
    return Math.max(256, Math.min(Math.round(wanted * boost), cap));
  }

  private async attempt(
    target: ApiTarget,
    format: AiWireFormat,
    req: AiEngineRequest,
    opts: ApiCallOptions,
    learned: Learned,
    boost: number,
    unstreamed: boolean,
    emit: (chunk: string) => void,
  ): Promise<Reply> {
    const web = opts.webSearch && !req.textOnly && !learned.drop.has('web');
    // Claude's web search can pause mid-answer and must be resumed, which needs the whole message.
    const stream = opts.stream && !unstreamed && !learned.drop.has('stream') && !(web && format === 'anthropic');
    const budget = this.outputBudget(req, opts, learned, boost);
    const built = this.buildRequest(target, format, req, opts, learned, { web, stream, budget });

    const controller = new AbortController();
    let timedOut = false;
    const expire = () => {
      timedOut = true;
      controller.abort();
    };
    // The clock restarts whenever data arrives, so a long answer that is still coming is not cut off.
    let idle = setTimeout(expire, opts.timeoutMs);
    const hardStop = setTimeout(expire, Math.max(600_000, opts.timeoutMs * 3));
    const alive = () => {
      clearTimeout(idle);
      idle = setTimeout(expire, opts.timeoutMs);
    };
    const onAbort = () => controller.abort();
    req.signal?.addEventListener('abort', onAbort, { once: true });

    const send = async (body: Record<string, unknown>) => {
      const res = await safeFetch(built.url, {
        method: 'POST',
        headers: { ...this.headers(target, format), ...built.headers, ...(stream ? { Accept: 'text/event-stream, application/json' } : {}) },
        body: JSON.stringify(body),
        signal: controller.signal,
        allowPrivate: target.allowPrivate,
      });
      alive();
      if (!res.ok) throw await failureFromResponse(target.name, res);
      return res;
    };

    try {
      const res = await send(built.body);
      if (stream && /event-stream/i.test(res.headers.get('content-type') || '') && res.body) {
        return await this.readStream(target.name, format, res.body, alive, emit);
      }
      let json = await this.readJson(target.name, res);
      let reply = this.readWhole(target.name, format, json);
      for (let turn = 0; reply.finish === 'pause_turn' && turn < 4; turn += 1) {
        const messages = [...(built.body.messages as any[]), { role: 'assistant', content: json.content }];
        json = await this.readJson(target.name, await send({ ...built.body, messages }));
        const next = this.readWhole(target.name, format, json);
        reply = { ...next, text: `${reply.text}${next.text}`, usage: addUsage(reply.usage, next.usage) };
      }
      emit(reply.text);
      return reply;
    } catch (err: any) {
      if (err instanceof AiEngineError) throw err;
      if (req.signal?.aborted) throw new AiEngineError('Request cancelled.', 'cancelled');
      if (timedOut) {
        throw new AiEngineError(`${target.name} did not answer within ${Math.round(opts.timeoutMs / 1000)} seconds.`, 'timeout');
      }
      throw new AiEngineError(`The connection to ${target.name} was lost (${err?.cause?.code || err?.message || 'unknown'}).`, 'network');
    } finally {
      clearTimeout(idle);
      clearTimeout(hardStop);
      req.signal?.removeEventListener('abort', onAbort);
    }
  }

  private async readJson(name: string, res: Response): Promise<any> {
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new AiEngineError(`${name} answered with something that is not an AI reply.`, 'bad_request', res.status);
    }
  }

  buildRequest(
    target: ApiTarget,
    format: AiWireFormat,
    req: AiEngineRequest,
    opts: ApiCallOptions,
    learned: Learned,
    flags: { web: boolean; stream: boolean; budget: number },
  ): { url: string; body: Record<string, unknown>; headers: Record<string, string> } {
    const { drop } = learned;
    const model = opts.model;
    const turns = normalizeTurns(req);
    let system = composeSystem(req, opts.systemInstructions);
    const last = turns[turns.length - 1];
    if (req.youtubeUrl && format !== 'gemini') last.content = `SOURCE VIDEO URL:\n${req.youtubeUrl}\n\n${last.content}`;
    if (drop.has('system') && system) {
      turns[0].content = `${system}\n\n---\n\n${turns[0].content}`;
      system = '';
    }

    const effort = drop.has('effort') ? '' : learned.effort || opts.effort;
    const temperature = opts.temperature ?? req.temperature;
    const mayTune = model.temperature !== false && !drop.has('temperature') && temperature !== undefined;
    const wantsJson = Boolean(req.json || req.jsonSchema) && opts.jsonMode !== 'prompt' && learned.json !== 'prompt' && model.jsonMode !== false;
    // Asking for a mode the model does not list costs a refused request first.
    const strict = opts.jsonMode === 'auto' && learned.json !== 'object' && !(model.jsonMode && model.structuredOutput === false);
    const schema = wantsJson && strict ? req.jsonSchema : undefined;
    const off = effort === 'off' || effort === 'none';
    const headers: Record<string, string> = {};
    const extra = opts.extraBody || {};
    const host = new URL(target.baseUrl).host;

    if (format === 'anthropic') {
      const claude = /claude/i.test(model.id);
      const adaptive = claude && model.efforts.length > 0;
      const body: Record<string, any> = {
        model: model.id,
        max_tokens: flags.budget,
        messages: turns.map((t, i) => ({
          role: t.role,
          content: [
            ...(t.images || []).map((img) => ({
              type: 'image',
              source: { type: 'base64', media_type: img.mimeType, data: img.base64 },
            })),
            {
              type: 'text',
              text: t.content || ' ',
              // Long chats resend everything, so the shared part is cached.
              ...(turns.length > 2 && i === turns.length - 1 && !drop.has('cache')
                ? { cache_control: { type: 'ephemeral' } }
                : {}),
            },
          ],
        })),
        ...(system ? { system } : {}),
        ...(flags.stream ? { stream: true } : {}),
      };
      const outputConfig: Record<string, any> = {};
      const named = effort && !off && effort !== 'on' && !isBudget(effort);
      if (named) outputConfig.effort = effort;
      if (schema) outputConfig.format = { type: 'json_schema', schema: closeObjects(schema) };
      if (Object.keys(outputConfig).length > 0) body.output_config = outputConfig;
      if (!drop.has('thinking')) {
        if (off) body.thinking = { type: 'disabled' };
        else if (isBudget(effort) || effort === 'on') {
          const budgetTokens = Math.min(thinkingRoom(effort), flags.budget - 1024);
          if (budgetTokens >= 1024) body.thinking = { type: 'enabled', budget_tokens: budgetTokens };
        } else if (adaptive && effort) body.thinking = { type: 'adaptive' };
      }
      const thinks = body.thinking && body.thinking.type !== 'disabled';
      if (mayTune && !thinks) body.temperature = Math.min(1, temperature!);
      else if (opts.topP !== undefined && model.temperature !== false && !drop.has('top_p') && !thinks) body.top_p = opts.topP;
      if (flags.web) {
        body.tools = [{ type: adaptive ? 'web_search_20260318' : 'web_search_20250305', name: 'web_search', max_uses: 4 }];
      }
      if (opts.refusalFallback && host === 'api.anthropic.com' && /claude-(fable|opus|sonnet)-5/.test(model.id) && !drop.has('fallbacks')) {
        body.fallbacks = 'default';
        headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      }
      return { url: this.url(target, target.baseUrl, '/messages'), body: { ...body, ...extra }, headers };
    }

    if (format === 'gemini') {
      const generationConfig: Record<string, any> = { maxOutputTokens: flags.budget };
      if (mayTune) generationConfig.temperature = temperature;
      if (opts.topP !== undefined && !drop.has('top_p')) generationConfig.topP = opts.topP;
      if (wantsJson && !flags.web) {
        generationConfig.responseMimeType = 'application/json';
        if (schema) generationConfig.responseJsonSchema = schema;
      }
      if (effort && !drop.has('thinking') && model.reasoning !== false) {
        generationConfig.thinkingConfig = isBudget(effort)
          ? { thinkingBudget: Number(effort) }
          : off ? { thinkingBudget: 0 }
          : effort === 'on' ? { thinkingBudget: -1 }
          : { thinkingLevel: effort.toUpperCase() };
      }
      const body: Record<string, any> = {
        contents: turns.map((t, i) => ({
          role: t.role === 'assistant' ? 'model' : 'user',
          parts: [
            ...(req.youtubeUrl && i === turns.length - 1 ? [{ fileData: { fileUri: req.youtubeUrl } }] : []),
            ...(t.images || []).map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.base64 } })),
            { text: t.content || ' ' },
          ],
        })),
        generationConfig,
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        ...(flags.web ? { tools: [{ googleSearch: {} }] } : {}),
      };
      const action = flags.stream ? 'streamGenerateContent' : 'generateContent';
      const query: Record<string, string> = flags.stream ? { alt: 'sse' } : {};
      return {
        url: this.url(target, target.baseUrl, `/models/${encodeURIComponent(model.id)}:${action}`, query),
        body: { ...body, ...extra },
        headers,
      };
    }

    if (format === 'openai-responses') {
      const body: Record<string, any> = {
        model: model.id,
        input: turns.map((t) => ({
          role: t.role,
          content: [
            { type: t.role === 'assistant' ? 'output_text' : 'input_text', text: t.content || ' ' },
            ...(t.role === 'user' ? t.images || [] : []).map((img) => ({
              type: 'input_image',
              image_url: `data:${img.mimeType};base64,${img.base64}`,
            })),
          ],
        })),
        max_output_tokens: flags.budget,
        ...(system ? { instructions: system } : {}),
        ...(drop.has('store') ? {} : { store: false }),
        ...(flags.stream ? { stream: true } : {}),
      };
      if (effort) body.reasoning = { effort: off ? 'none' : effort };
      if (mayTune) body.temperature = temperature;
      if (opts.topP !== undefined && !drop.has('top_p')) body.top_p = opts.topP;
      if (schema) body.text = { format: { type: 'json_schema', name: 'reply', schema, strict: false } };
      else if (wantsJson && !flags.web) body.text = { format: { type: 'json_object' } };
      if (flags.web) body.tools = [{ type: 'web_search' }];
      return { url: this.url(target, target.baseUrl, '/responses'), body: { ...body, ...extra }, headers };
    }

    const router = isOpenRouter(target.baseUrl);
    const messages: any[] = turns.map((t) => ({
      role: t.role,
      content: t.images?.length
        ? [
            { type: 'text', text: t.content || ' ' },
            ...t.images.map((img) => ({
              type: 'image_url',
              image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
            })),
          ]
        : t.content || ' ',
    }));
    if (system) messages.unshift({ role: 'system', content: system });
    const body: Record<string, any> = { model: model.id, messages };
    body[learned.tokenParam || this.defaultTokenParam(opts)] = flags.budget;
    if (flags.stream) {
      body.stream = true;
      if (!drop.has('stream_options')) body.stream_options = { include_usage: true };
    }
    if (mayTune) body.temperature = temperature;
    if (opts.topP !== undefined && !drop.has('top_p')) body.top_p = opts.topP;
    if (schema) body.response_format = { type: 'json_schema', json_schema: { name: 'reply', schema, strict: false } };
    else if (wantsJson) body.response_format = { type: 'json_object' };
    if (effort) {
      if (router) {
        body.reasoning = isBudget(effort) ? { max_tokens: Number(effort) }
          : effort === 'on' || effort === 'off' ? { enabled: effort === 'on' }
          : { effort };
      } else if (effort === 'on' || effort === 'off') {
        if (!drop.has('thinking')) {
          if (/qwen/i.test(model.id)) body.enable_thinking = effort === 'on';
          else body.thinking = { type: effort === 'on' ? 'enabled' : 'disabled' };
        }
      } else body.reasoning_effort = effort;
    }
    // Without this a router quietly drops settings that the company it picks does not know.
    if (router && !drop.has('strict') && (body.reasoning || body.response_format)) body.provider = { require_parameters: true };
    if (flags.web && router) body.plugins = [{ id: 'web' }];
    return { url: this.url(target, target.baseUrl, '/chat/completions'), body: { ...body, ...extra }, headers };
  }

  private async readStream(
    name: string,
    format: AiWireFormat,
    stream: ReadableStream<Uint8Array>,
    alive: () => void,
    emit: (chunk: string) => void,
  ): Promise<Reply> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    const filter = new ThinkFilter();
    const reply: Reply = { text: '', usage: emptyUsage(), finish: '' };
    let buffer = '';

    const add = (chunk: string) => {
      if (!chunk) return;
      reply.text += chunk;
      emit(chunk);
    };
    const handle = (payload: string) => {
      if (!payload) return;
      if (payload === '[DONE]') {
        reply.finish = reply.finish || 'stop';
        return;
      }
      let ev: any;
      try {
        ev = JSON.parse(payload);
      } catch {
        return;
      }
      const failure = ev?.type === 'error' || ev?.error ? ev.error || ev : ev?.type === 'response.failed' ? ev.response?.error : null;
      if (failure) {
        const detail = readErrorText(JSON.stringify({ error: failure }));
        const code = classifyFailure(Number(failure.status || failure.code) || 0, `${detail} ${failure.type || ''} ${failure.code || ''}`);
        throw new AiEngineError(describeFailure(name, code, detail), code, Number(failure.status) || 0);
      }
      this.noteModel(ev, reply);
      if (format === 'openai-chat') add(filter.push(this.readChatEvent(ev, reply)));
      else if (format === 'anthropic') add(this.readAnthropicEvent(ev, reply));
      else if (format === 'gemini') add(this.readGeminiEvent(ev, reply));
      else add(this.readResponsesEvent(ev, reply));
    };

    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        alive();
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) if (line.startsWith('data:')) handle(line.slice(5).trim());
      }
      if (buffer.startsWith('data:')) handle(buffer.slice(5).trim());
    } finally {
      reader.cancel().catch(() => {});
    }
    if (format === 'openai-chat') add(filter.flush());
    if (!reply.finish && reply.text && format !== 'openai-chat') {
      // These formats always send a closing event, so without one the answer was cut off.
      throw new AiEngineError(`${name} stopped before finishing the answer.`, 'network');
    }
    this.rejectRefusal(name, reply.finish);
    return reply;
  }

  private readWhole(name: string, format: AiWireFormat, json: any): Reply {
    const reply: Reply = { text: '', usage: emptyUsage(), finish: '' };
    if (json?.error) {
      const detail = readErrorText(JSON.stringify(json));
      const code = classifyFailure(Number(json.error.code) || 0, detail);
      throw new AiEngineError(describeFailure(name, code, detail), code);
    }
    this.noteModel(json, reply);
    if (format === 'anthropic') {
      const blocks: any[] = Array.isArray(json?.content) ? json.content : [];
      reply.text = blocks.filter((b) => b?.type === 'text').map((b) => b.text || '').join('');
      reply.finish = String(json?.stop_reason || '');
      this.anthropicUsage(json?.usage, reply.usage);
    } else if (format === 'gemini') {
      reply.text = this.readGeminiEvent(json, reply);
    } else if (format === 'openai-responses') {
      const parts: any[] = (json?.output || []).flatMap((o: any) => (o?.type === 'message' ? o.content || [] : []));
      reply.text = parts.filter((c) => c?.type === 'output_text').map((c) => c.text || '').join('');
      if (!reply.text && parts.some((c) => c?.type === 'refusal')) reply.finish = 'refusal';
      else reply.finish = json?.status === 'incomplete' ? String(json.incomplete_details?.reason || 'length') : 'stop';
      this.responsesUsage(json?.usage, reply.usage);
    } else {
      const choice = json?.choices?.[0];
      const content = choice?.message?.content;
      const full = Array.isArray(content) ? content.map((c: any) => c?.text || '').join('') : String(content || '');
      reply.text = full.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '');
      reply.finish = String(choice?.finish_reason || 'stop');
      this.chatUsage(json?.usage, reply);
    }
    this.rejectRefusal(name, reply.finish);
    return reply;
  }

  private rejectRefusal(name: string, finish: string): void {
    if (/^(refusal|content_filter|SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII)$/.test(finish)) {
      throw new AiEngineError(`${name} declined to answer this request.`, 'refused');
    }
    if (finish === 'schema_enforcement_failed') {
      throw new AiEngineError(`${name} could not produce an answer in the needed format.`, 'overloaded');
    }
  }

  /** The model and company the provider names in its own answer. */
  private noteModel(json: any, reply: Reply): void {
    const model = json?.model || json?.message?.model || json?.response?.model || json?.modelVersion;
    if (typeof model === 'string' && model.trim()) reply.model = model.trim().replace(/^models\//, '').slice(0, 200);
    if (typeof json?.provider === 'string' && json.provider) reply.upstream = json.provider.slice(0, 80);
  }

  private readChatEvent(ev: any, reply: Reply): string {
    if (ev?.usage) this.chatUsage(ev.usage, reply);
    const choice = ev?.choices?.[0];
    if (choice?.finish_reason) reply.finish = String(choice.finish_reason);
    const content = choice?.delta?.content ?? choice?.message?.content;
    if (Array.isArray(content)) return content.map((c) => (typeof c?.text === 'string' ? c.text : '')).join('');
    return typeof content === 'string' ? content : '';
  }

  private readAnthropicEvent(ev: any, reply: Reply): string {
    if (ev?.type === 'message_start') this.anthropicUsage(ev.message?.usage, reply.usage);
    if (ev?.type === 'message_delta') {
      if (ev.delta?.stop_reason) reply.finish = String(ev.delta.stop_reason);
      this.anthropicUsage(ev.usage, reply.usage);
    }
    return ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta' ? String(ev.delta.text || '') : '';
  }

  private readGeminiEvent(ev: any, reply: Reply): string {
    const u = ev?.usageMetadata;
    if (u) {
      reply.usage.inputTokens = Number(u.promptTokenCount) || 0;
      reply.usage.thinkingTokens = Number(u.thoughtsTokenCount) || 0;
      reply.usage.outputTokens = (Number(u.candidatesTokenCount) || 0) + reply.usage.thinkingTokens;
      reply.usage.cacheReadTokens = Number(u.cachedContentTokenCount) || 0;
      reply.usage.totalTokens = Number(u.totalTokenCount) || reply.usage.inputTokens + reply.usage.outputTokens;
    }
    if (ev?.promptFeedback?.blockReason) reply.finish = 'SAFETY';
    const candidate = ev?.candidates?.[0];
    if (candidate?.finishReason) reply.finish = String(candidate.finishReason);
    return (candidate?.content?.parts || [])
      .filter((p: any) => !p?.thought && typeof p?.text === 'string')
      .map((p: any) => p.text)
      .join('');
  }

  private readResponsesEvent(ev: any, reply: Reply): string {
    if (ev?.type === 'response.completed' || ev?.type === 'response.incomplete') {
      if (reply.finish !== 'refusal') {
        reply.finish = ev.type === 'response.completed' ? 'stop' : String(ev.response?.incomplete_details?.reason || 'length');
      }
      this.responsesUsage(ev.response?.usage, reply.usage);
    }
    if (ev?.type === 'response.refusal.done' && !reply.text) reply.finish = 'refusal';
    return ev?.type === 'response.output_text.delta' ? String(ev.delta || '') : '';
  }

  private chatUsage(u: any, reply: Reply): void {
    if (!u) return;
    const out = reply.usage;
    out.inputTokens = Number(u.prompt_tokens) || out.inputTokens;
    out.outputTokens = Number(u.completion_tokens) || out.outputTokens;
    out.thinkingTokens = Number(u.completion_tokens_details?.reasoning_tokens) || out.thinkingTokens;
    out.cacheReadTokens = Number(u.prompt_tokens_details?.cached_tokens) || out.cacheReadTokens;
    out.totalTokens = Number(u.total_tokens) || out.inputTokens + out.outputTokens;
    if (typeof u.cost === 'number') reply.costUsd = u.cost;
  }

  private responsesUsage(u: any, out: AiUsage): void {
    if (!u) return;
    out.inputTokens = Number(u.input_tokens) || 0;
    out.outputTokens = Number(u.output_tokens) || 0;
    out.thinkingTokens = Number(u.output_tokens_details?.reasoning_tokens) || 0;
    out.cacheReadTokens = Number(u.input_tokens_details?.cached_tokens) || 0;
    out.totalTokens = Number(u.total_tokens) || out.inputTokens + out.outputTokens;
  }

  private anthropicUsage(u: any, out: AiUsage): void {
    if (!u) return;
    if (u.input_tokens !== undefined && u.input_tokens !== null) {
      out.cacheReadTokens = Number(u.cache_read_input_tokens) || out.cacheReadTokens;
      out.inputTokens = (Number(u.input_tokens) || 0) + out.cacheReadTokens + (Number(u.cache_creation_input_tokens) || 0);
    }
    out.outputTokens = Number(u.output_tokens) || out.outputTokens;
    out.thinkingTokens = Number(u.output_tokens_details?.thinking_tokens) || out.thinkingTokens;
    out.totalTokens = out.inputTokens + out.outputTokens;
  }
}

function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    thinkingTokens: a.thinkingTokens + b.thinkingTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}
