import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { SqliteService } from '../../core/database/sqlite.service';
import { sortEfforts } from './ai-engines.effort';
import { AiModelInfo, AiWireFormat } from './ai-engines.types';

export { sortEfforts };

const CATALOG_URL = 'https://models.dev/api.json';
const REFRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;

/** Official links the public catalog leaves out because their own SDKs have them built in. */
const OFFICIAL_LINKS: Record<string, { baseUrl: string; format: AiWireFormat }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', format: 'openai-responses' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', format: 'anthropic' },
  google: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', format: 'gemini' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', format: 'openai-chat' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', format: 'openai-chat' },
  mistral: { baseUrl: 'https://api.mistral.ai/v1', format: 'openai-chat' },
  xai: { baseUrl: 'https://api.x.ai/v1', format: 'openai-chat' },
  cerebras: { baseUrl: 'https://api.cerebras.ai/v1', format: 'openai-chat' },
  togetherai: { baseUrl: 'https://api.together.xyz/v1', format: 'openai-chat' },
  deepinfra: { baseUrl: 'https://api.deepinfra.com/v1/openai', format: 'openai-chat' },
  perplexity: { baseUrl: 'https://api.perplexity.ai', format: 'openai-chat' },
  cohere: { baseUrl: 'https://api.cohere.ai/compatibility/v1', format: 'openai-chat' },
  venice: { baseUrl: 'https://api.venice.ai/api/v1', format: 'openai-chat' },
  vercel: { baseUrl: 'https://ai-gateway.vercel.sh/v1', format: 'openai-chat' },
  aihubmix: { baseUrl: 'https://aihubmix.com/v1', format: 'openai-chat' },
};

/** Hosts shared by many customers, so the domain alone says nothing about the provider. */
const SHARED_DOMAINS =
  /(amazonaws\.com|azure\.com|cloudflare\.com|googleapis\.com|google\.com|workers\.dev|vercel\.app|run\.app|hf\.space|github\.com|ngrok|trycloudflare\.com)$/;

/** Labs whose own listing is the best source for a model that a gateway resells. */
const FIRST_PARTY = [
  'openai', 'anthropic', 'google', 'xai', 'mistral', 'deepseek', 'moonshotai', 'zai', 'alibaba', 'minimax', 'cohere',
  'groq', 'openrouter',
];

const NOT_CHAT =
  /(^|[/\-_.])(embed(ding)?s?|tts|whisper|dall-e|image|images|imagen|sora|veo|lyria|moderation|rerank(er)?|realtime|transcri(be|ption)|audio|guard|safeguard|ocr|video|speech|voice|clip|computer-use)([/\-_.:]|\d|$)/i;

/** Built for one field or one job, so a poor default for everything else. */
const NARROW =
  /(^|[/\-_.])(health(care)?|medical|legal|finance|cyber|coder?|codex|math|research|search|robotics|translate|roleplay)([/\-_.:]|\d|$)/i;

export interface CatalogProvider {
  id: string;
  name: string;
  doc: string;
  env: string[];
  baseUrl: string;
  format: AiWireFormat;
  models: AiModelInfo[];
}

export function isChatModelId(id: string): boolean {
  return Boolean(id) && !NOT_CHAT.test(id);
}

function formatFromPackage(pkg: string, shape: string, fallback: AiWireFormat): AiWireFormat {
  if (shape === 'completions') return 'openai-chat';
  if (shape === 'responses') return 'openai-responses';
  if (/anthropic/.test(pkg)) return 'anthropic';
  if (pkg === '@ai-sdk/openai') return 'openai-responses';
  if (/^@ai-sdk\/google$/.test(pkg)) return 'gemini';
  return pkg ? 'openai-chat' : fallback;
}

export interface ProviderChange {
  id: string;
  name: string;
  kind: 'added' | 'removed';
  at: string;
}

/** Shrinks the 7 MB public catalog to the few fields Flaptap uses. */
export function compactCatalog(raw: Record<string, any>): CatalogProvider[] {
  const out: CatalogProvider[] = [];
  for (const p of Object.values(raw || {})) {
    if (!p?.id || !p?.models) continue;
    const official = OFFICIAL_LINKS[p.id];
    const baseUrl = String(p.api || official?.baseUrl || '').replace(/\/+$/, '');
    const format = official?.format || formatFromPackage(String(p.npm || ''), '', 'openai-chat');
    const models: AiModelInfo[] = [];
    for (const m of Object.values<any>(p.models)) {
      const outputs: string[] = m?.modalities?.output || ['text'];
      if (!m?.id || !outputs.includes('text') || !isChatModelId(m.id)) continue;
      const options: any[] = Array.isArray(m.reasoning_options) ? m.reasoning_options : [];
      const override = m.provider || {};
      const modelFormat = formatFromPackage(String(override.npm || ''), String(override.shape || ''), format);
      const modelBase = String(override.api || '').replace(/\/+$/, '');
      models.push({
        id: m.id,
        name: String(m.name || m.id),
        efforts: sortEfforts(options.find((o) => o?.type === 'effort')?.values),
        reasoningToggle: options.some((o) => o?.type === 'toggle') || undefined,
        reasoningBudget: options.some((o) => o?.type === 'budget_tokens') || undefined,
        reasoning: Boolean(m.reasoning),
        vision: (m.modalities?.input || []).includes('image'),
        structuredOutput: typeof m.structured_output === 'boolean' ? m.structured_output : undefined,
        temperature: typeof m.temperature === 'boolean' ? m.temperature : undefined,
        contextTokens: Number(m.limit?.context) || undefined,
        maxOutputTokens: Number(m.limit?.output) || undefined,
        costInput: typeof m.cost?.input === 'number' ? m.cost.input : undefined,
        costOutput: typeof m.cost?.output === 'number' ? m.cost.output : undefined,
        releaseDate: m.release_date || undefined,
        status: m.status || undefined,
        format: modelFormat !== format ? modelFormat : undefined,
        baseUrl: modelBase && modelBase !== baseUrl ? modelBase : undefined,
      });
    }
    out.push({
      id: p.id,
      name: String(p.name || p.id),
      doc: /^https:\/\//.test(String(p.doc || '')) ? String(p.doc) : '',
      env: Array.isArray(p.env) ? p.env : [],
      baseUrl,
      format,
      models,
    });
  }
  return out;
}

/** The best model to start with: recent, stable, able to return structured answers, sensibly priced. */
export function pickDefaultModel(models: AiModelInfo[], providerId = ''): AiModelInfo | undefined {
  const usable = models.filter((m) => !m.alias && isChatModelId(m.id));
  const stable = usable.filter((m) => !['deprecated', 'alpha'].includes(m.status || ''));
  const pool = stable.length ? stable : usable;
  if (pool.length === 0) return undefined;

  const claude = pool
    .filter((m) => /(^|\/)claude-opus/i.test(m.id))
    .sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || ''));
  if (claude.length > 0 && pool.every((m) => /claude/i.test(m.id))) return claude[0];

  const bestQuality = Math.max(...pool.map((m) => m.quality || 0));
  // A lab that also hosts other people's models is best known by its own.
  const maker = providerId.toLowerCase().match(/^[a-z]{4,}/)?.[0] || '';
  const newest = Math.max(...pool.map((m) => Date.parse(m.releaseDate || '') || 0));
  const score = (m: AiModelInfo) => {
    const released = Date.parse(m.releaseDate || '') || 0;
    const ageDays = released ? (newest - released) / 86_400_000 : 400;
    let s = Math.max(0, 3 - ageDays / 90);
    if (m.reasoning) s += 0.5;
    if (m.structuredOutput) s += 0.5;
    if (m.vision) s += 0.25;
    if ((m.contextTokens || 0) >= 100_000) s += 0.4;
    if (m.status === 'beta' || /preview|beta|alpha|exp(erimental)?|contributor/i.test(m.id)) s -= 0.8;
    if (/nano|tiny|lite|(^|[-/])\d{1,2}b\b/i.test(m.id)) s -= 0.6;
    if (NARROW.test(m.id)) s -= 2;
    if (maker && !m.id.includes('/') && m.id.toLowerCase().includes(maker)) s += 1;
    if (m.costOutput !== undefined && m.costOutput > 30) s -= 1;
    // With published scores, quality leads and price decides between close ones.
    if (bestQuality > 0) s += (4 * (m.quality || 0)) / bestQuality - (m.costOutput || 0) / 20 - (m.id.includes(':') ? 0.1 : 0);
    return s;
  };
  return [...pool].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id))[0];
}

/** Provider and model facts from the public models.dev catalog, kept on disk and refreshed daily. */
@Injectable()
export class AiCatalogService {
  private readonly logger = new Logger(AiCatalogService.name);
  private providers: CatalogProvider[] = [];
  private byId = new Map<string, CatalogProvider>();
  private loadedAt = 0;
  private lastAttempt = 0;
  private pending: Promise<void> | null = null;
  private changes: ProviderChange[] = [];

  constructor(private readonly sqlite: SqliteService) {}

  private get cacheFile(): string {
    return path.join(path.dirname(this.sqlite.dbPath), 'ai-catalog-cache.json');
  }

  /** Test seam, also used to prime the catalog without a network. */
  use(providers: CatalogProvider[], at = Date.now()): void {
    this.providers = providers;
    this.byId = new Map(providers.map((p) => [p.id, p]));
    this.loadedAt = at;
  }

  async ready(): Promise<void> {
    if (this.providers.length === 0) this.loadFromDisk();
    if (Date.now() - this.loadedAt < REFRESH_MS) return;
    const refresh = this.refresh();
    // A stale copy is good enough to answer with while the new one downloads.
    if (this.providers.length === 0) await refresh;
  }

  private loadFromDisk(): void {
    try {
      const saved = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      if (Array.isArray(saved?.providers) && saved.providers.length > 0) {
        this.use(saved.providers, Number(saved.at) || 0);
        this.changes = Array.isArray(saved.changes) ? saved.changes : [];
      }
    } catch {
      // First run
    }
  }

  private refresh(): Promise<void> {
    if (this.pending) return this.pending;
    const url = (process.env.FLAPTAP_AI_CATALOG_URL || CATALOG_URL).trim();
    if (url === 'off' || Date.now() - this.lastAttempt < RETRY_MS) return Promise.resolve();
    this.lastAttempt = Date.now();
    this.pending = (async () => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const providers = compactCatalog((await res.json()) as Record<string, any>);
        if (providers.length === 0) throw new Error('empty catalog');
        this.noteProviders(providers);
        this.use(providers);
        const tmp = `${this.cacheFile}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify({ at: this.loadedAt, providers, changes: this.changes }));
        fs.renameSync(tmp, this.cacheFile);
      } catch (err: any) {
        this.logger.warn(`Model catalog refresh skipped: ${err?.message || err}`);
      } finally {
        this.pending = null;
      }
    })();
    return this.pending;
  }

  /** Remembers which providers appeared or left since the last download. */
  private noteProviders(next: CatalogProvider[]): void {
    if (this.providers.length === 0) return;
    const at = new Date().toISOString();
    const now = new Set(next.map((p) => p.id));
    const added = next.filter((p) => !this.byId.has(p.id)).map((p) => ({ id: p.id, name: p.name, kind: 'added' as const, at }));
    const removed = this.providers.filter((p) => !now.has(p.id)).map((p) => ({ id: p.id, name: p.name, kind: 'removed' as const, at }));
    this.changes = [...added, ...removed, ...this.changes].slice(0, 100);
  }

  status(): { providers: number; syncedAt: string; changes: ProviderChange[] } {
    return { providers: this.providers.length, syncedAt: this.loadedAt ? new Date(this.loadedAt).toISOString() : '', changes: this.changes };
  }

  list(): CatalogProvider[] {
    return this.providers;
  }

  provider(id: string): CatalogProvider | undefined {
    const known = this.byId.get(id);
    if (known) return known;
    const official = OFFICIAL_LINKS[id];
    return official
      ? { id, name: id.charAt(0).toUpperCase() + id.slice(1), doc: '', env: [], models: [], ...official }
      : undefined;
  }

  /** Name search used by the "add a link" box. */
  search(query: string, limit = 8): CatalogProvider[] {
    const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!q) return [];
    const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const rank = (p: CatalogProvider) => {
      const name = p.name.toLowerCase();
      if (p.id === q || name === q || [name, p.id].some((x) => squash(x) === squash(q))) return 0;
      if (name.startsWith(q) || p.id.startsWith(q)) return 1;
      if (name.includes(q) || p.id.includes(q)) return 2;
      // Google calls its key GEMINI_API_KEY, so "Gemini" finds it.
      if (q.length >= 3 && p.env.some((e) => e.startsWith(`${squash(q).toUpperCase()}_`))) return 3;
      return 9;
    };
    return this.providers
      .filter((p) => p.baseUrl && !p.baseUrl.includes('${') && rank(p) < 9)
      .sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length)
      .slice(0, limit);
  }

  /** The provider a name clearly means. Stricter than search, because a key is about to be sent there. */
  named(name: string): CatalogProvider | undefined {
    const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const q = squash(name);
    const hit = q.length >= 3 ? this.search(name, 1)[0] : undefined;
    return hit && ([hit.id, hit.name].some((x) => squash(x).startsWith(q)) || hit.env.some((e) => e.startsWith(`${q.toUpperCase()}_`)))
      ? hit
      : undefined;
  }

  /** The provider that documents this variable for its key. Regional copies and plans come after the main one. */
  byEnv(variable: string): CatalogProvider | undefined {
    const rank = (p: CatalogProvider) => (OFFICIAL_LINKS[p.id] ? 0 : 100) + (/-cn$/.test(p.id) ? 50 : 0) + p.id.length;
    return this.providers
      .filter((p) => p.env.includes(variable) && p.baseUrl && !p.baseUrl.includes('${'))
      .sort((a, b) => rank(a) - rank(b))[0];
  }

  /** Matches a link to a provider by host, then by the longest shared path. */
  matchUrl(rawUrl: string): { provider: CatalogProvider; exact: boolean } | null {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return null;
    }
    const wanted = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
    let best: { provider: CatalogProvider; exact: boolean; score: number } | null = null;
    const pool = this.providers.length
      ? this.providers
      : Object.keys(OFFICIAL_LINKS).map((id) => this.provider(id)!);

    for (const provider of pool) {
      for (const link of new Set([provider.baseUrl, ...provider.models.map((m) => m.baseUrl || '')])) {
        if (!link || link.includes('${')) continue;
        let api: URL;
        try {
          api = new URL(link);
        } catch {
          continue;
        }
        if (api.host !== url.host) continue;
        const path_ = api.pathname.split('/').filter(Boolean);
        let shared = 0;
        while (shared < path_.length && shared < wanted.length && path_[shared] === wanted[shared]) shared += 1;
        const exact = shared === path_.length;
        // Prefer full matches, then deeper ones, then the provider with the shortest own path.
        const score = (exact ? 1000 : 0) + shared * 10 - path_.length + (OFFICIAL_LINKS[provider.id] ? 0.5 : 0);
        if (!best || score > best.score) best = { provider, exact, score };
      }
    }
    if (best) return { provider: best.provider, exact: best.exact };

    // Two programs on one computer share an address but not a port, so an IP or "localhost" says nothing more.
    if (/^[\d.]+$|^\[|^localhost$|\.localhost$/.test(url.hostname)) return null;
    const domain = (host: string) => host.split('.').slice(-2).join('.');
    if (SHARED_DOMAINS.test(url.hostname) && url.hostname !== 'aistudio.google.com') return null;
    if (url.hostname === 'aistudio.google.com') {
      const google = this.provider('google');
      return google ? { provider: google, exact: false } : null;
    }
    if (/(^|\.)claude\.com$/.test(url.hostname)) {
      const anthropic = this.provider('anthropic');
      return anthropic ? { provider: anthropic, exact: false } : null;
    }
    const sibling = pool.find((p) => {
      try {
        const host = new URL(p.baseUrl).hostname;
        return !SHARED_DOMAINS.test(host) && domain(host) === domain(url.hostname);
      } catch {
        return false;
      }
    });
    return sibling ? { provider: sibling, exact: false } : null;
  }

  /** Facts about a model: from its own provider when listed there, otherwise from the lab that made it. */
  model(providerId: string, modelId: string): AiModelInfo | undefined {
    const own = this.byId.get(providerId)?.models.find((m) => m.id === modelId);
    if (own) return own;
    const bare = modelId
      .toLowerCase()
      .replace(/^models\//, '')
      .replace(/:.*$/, '');
    const short = bare.split('/').pop() || bare;
    const names = new Set([bare, short, short.replace(/-\d{8}$/, ''), short.replace(/-latest$/, '')]);
    for (const id of FIRST_PARTY) {
      const hit = this.byId.get(id)?.models.find((m) => names.has(m.id.toLowerCase()));
      // Limits and abilities carry over between hosts; links, formats and prices do not.
      if (hit) return { ...hit, format: undefined, baseUrl: undefined, costInput: undefined, costOutput: undefined };
    }
    return undefined;
  }
}
