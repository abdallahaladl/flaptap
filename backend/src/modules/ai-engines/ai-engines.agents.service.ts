import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { stripAgentBriefFooter } from '../antigravity/antigravity-cli.runner';
import { AiCatalogService, isChatModelId, pickDefaultModel, sortEfforts } from './ai-engines.catalog.service';
import { cleanEnv, expandGlob, findOnPath, Gate, runQuick, runStreaming } from './ai-engines.cli';
import { ApiTarget, composeSystem, normalizeTurns } from './ai-engines.http.service';
import { classifyFailure, describeFailure } from './ai-engines.net';
import {
  AiAgentKind,
  AiEngineError,
  AiEngineRequest,
  AiEngineResult,
  AiEngineState,
  AiImage,
  AiModelInfo,
  AiUsage,
  emptyUsage,
} from './ai-engines.types';

export type CliKind = Exclude<AiAgentKind, 'antigravity'>;

export interface AgentProbe {
  state: AiEngineState;
  version: string;
  path: string;
  /** Where this copy comes from, in words. */
  source: string;
  account: string;
  stateText: string;
  fixText?: string;
  fixCommand?: string;
  checkedAt: number;
}

export interface AgentRunOptions {
  model: string;
  effort: string;
  settings: Record<string, any>;
  systemInstructions: string;
  timeoutMs: number;
  /** A saved link that pays for the run instead of the program's own sign-in. */
  connection?: ApiTarget;
  connectionModel?: AiModelInfo;
}

export const AGENT_NAMES: Record<AiAgentKind, string> = {
  antigravity: 'Antigravity',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
};

const PATH_VARIABLE: Record<CliKind, string> = {
  'claude-code': 'CLAUDE_CODE_CLI_PATH',
  codex: 'CODEX_CLI_PATH',
  opencode: 'OPENCODE_CLI_PATH',
};

const INSTALL_COMMAND: Record<CliKind, string> = {
  'claude-code': 'curl -fsSL https://claude.ai/install.sh | bash',
  codex: 'npm install -g @openai/codex',
  opencode: 'curl -fsSL https://opencode.ai/install | bash',
};

const PROBE_TTL_MS = 60_000;
const MODELS_TTL_MS = 10 * 60_000;

const quoteForShell = (file: string) => (/^[\w@%+=:,./-]+$/.test(file) ? file : `'${file.replace(/'/g, `'\\''`)}'`);

/** Runs Claude Code, Codex and OpenCode as plain answer engines: no shell, no files, no project rules. */
@Injectable()
export class AiAgentsService {
  private readonly logger = new Logger(AiAgentsService.name);
  private readonly probes = new Map<CliKind, AgentProbe>();
  private readonly probing = new Map<CliKind, Promise<AgentProbe>>();
  private readonly models = new Map<CliKind, { at: number; list: AiModelInfo[] }>();
  private readonly gates = new Map<CliKind, Gate>();

  constructor(private readonly catalog: AiCatalogService) {}

  /** An empty folder of its own, so no project file or rule leaks into a prompt. */
  private workDir(kind: CliKind): string {
    const base = process.env.FLAPTAP_AI_RUNTIME_DIR || path.resolve(__dirname, '../../../../data/ai-runtime');
    const dir = path.join(base, kind);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  private candidates(kind: CliKind): Array<{ file: string; source: string }> {
    const fixed = (process.env[PATH_VARIABLE[kind]] || '').trim();
    if (fixed) return [{ file: fixed, source: `Set by ${PATH_VARIABLE[kind]}` }];
    const home = os.homedir();
    const out = findOnPath(kind === 'claude-code' ? 'claude' : kind).map((file) => ({ file, source: 'Installed on this computer' }));
    if (kind === 'claude-code') {
      out.push(...expandGlob(`${home}/.claude/local/claude`).map((file) => ({ file, source: 'Installed on this computer' })));
      out.push(
        ...expandGlob(`${home}/Library/Application Support/Claude/claude-code/*/*/claude.app/Contents/MacOS/claude`).map(
          (file) => ({ file, source: 'Comes with the Claude app' }),
        ),
      );
    }
    if (kind === 'codex') {
      for (const app of ['ChatGPT', 'Codex']) {
        out.push(
          ...expandGlob(`/Applications/${app}.app/Contents/Resources/codex-cli/bin/codex`).map((file) => ({
            file,
            source: `Comes with the ${app} app`,
          })),
        );
      }
    }
    return out;
  }

  /** Fast answer from memory or the disk; never starts a program. */
  isInstalled(kind: CliKind): boolean {
    const known = this.probes.get(kind);
    if (known) return !['missing', 'incompatible'].includes(known.state);
    return this.candidates(kind).some((c) => fs.existsSync(c.file));
  }

  cachedProbe(kind: CliKind): AgentProbe | undefined {
    return this.probes.get(kind);
  }

  async probe(kind: CliKind, force = false): Promise<AgentProbe> {
    const known = this.probes.get(kind);
    if (known && !force && Date.now() - known.checkedAt < PROBE_TTL_MS) return known;
    const running = this.probing.get(kind);
    if (running) return running;
    const task = this.inspect(kind)
      .then((probe) => {
        this.probes.set(kind, probe);
        return probe;
      })
      .finally(() => this.probing.delete(kind));
    this.probing.set(kind, task);
    return task;
  }

  private async inspect(kind: CliKind): Promise<AgentProbe> {
    const name = AGENT_NAMES[kind];
    const base = { version: '', path: '', source: '', account: '', checkedAt: Date.now() };
    let wrongChip = '';
    for (const { file, source } of this.candidates(kind)) {
      if (!fs.existsSync(file)) continue;
      const env = cleanEnv();
      const res = await runQuick(file, ['--version'], env, 15_000, this.workDir(kind));
      const version = `${res.stdout}\n${res.stderr}`.match(/\d+\.\d+\.\d+[\w.-]*/)?.[0] || '';
      if (res.code !== 0 || !version) {
        if (/bad cpu type|exec format|system error -86|ebadarch/i.test(res.stderr)) wrongChip = source;
        continue;
      }
      const found = { ...base, version, path: file, source };
      const signIn = await this.signIn(kind, file, env);
      if (signIn.ok) return { ...found, state: 'ready', account: signIn.account, stateText: 'Ready' };
      return {
        ...found,
        state: 'needs-login',
        stateText: kind === 'claude-code' ? 'Needs its own sign-in' : 'Signed out',
        // The Claude desktop app signs in only the sessions it opens, so people who use it look signed out here.
        fixText: kind === 'claude-code'
          ? 'Being signed in to the Claude app does not cover other programs like Flaptap. Run this once in a terminal and approve it in the browser. It uses your Claude plan. You can also run Claude Code on one of your API links instead.'
          : `Sign in once in a terminal on the computer that runs Flaptap, or run ${name} on one of your API links instead.`,
        fixCommand: `${quoteForShell(file)} ${kind === 'claude-code' ? 'auth login --claudeai' : kind === 'codex' ? 'login' : 'auth login'}`,
      };
    }
    if (wrongChip) {
      const chip = process.arch === 'x64' ? 'an Intel' : 'an Apple silicon';
      return {
        ...base,
        state: 'incompatible',
        source: wrongChip,
        stateText: 'Wrong version for this computer',
        fixText: `The copy found here (${wrongChip.charAt(0).toLowerCase()}${wrongChip.slice(1)}) is built for another processor and cannot run on ${chip} computer. Install the matching version.`,
        fixCommand: INSTALL_COMMAND[kind],
      };
    }
    return {
      ...base,
      state: 'missing',
      stateText: 'Not installed',
      fixText: `Install ${name} on the computer that runs Flaptap, then check again.`,
      fixCommand: INSTALL_COMMAND[kind],
    };
  }

  private async signIn(kind: CliKind, bin: string, env: NodeJS.ProcessEnv): Promise<{ ok: boolean; account: string }> {
    if (kind === 'claude-code') {
      if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return { ok: true, account: 'Server token' };
      const res = await runQuick(bin, ['auth', 'status'], env);
      try {
        const json = JSON.parse(res.stdout);
        const plan = String(json.subscriptionType || '');
        return { ok: json.loggedIn === true, account: plan ? `Claude ${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : '' };
      } catch {
        return { ok: res.code === 0, account: '' };
      }
    }
    if (kind === 'codex') {
      if (process.env.CODEX_API_KEY) return { ok: true, account: 'Server key' };
      const res = await runQuick(bin, ['login', 'status'], { ...env, ...this.codexEnv() });
      const using = `${res.stdout}\n${res.stderr}`.match(/logged in using ([^\n]+)/i)?.[1] || '';
      return { ok: res.code === 0, account: using.replace(/\s+-\s+.*$/, '').trim() };
    }
    const list = await this.listOpenCode(bin);
    if (list.length > 0) this.models.set('opencode', { at: Date.now(), list });
    const providers = new Set(list.map((m) => m.id.split('/')[0]));
    return { ok: list.length > 0, account: providers.size ? [...providers].slice(0, 3).join(', ') : '' };
  }

  // ---------------------------------------------------------------- models

  async listModels(kind: CliKind, force = false): Promise<AiModelInfo[]> {
    const known = this.models.get(kind);
    if (known && !force && Date.now() - known.at < MODELS_TTL_MS) return known.list;
    await this.catalog.ready();
    let list: AiModelInfo[] = [];
    if (kind === 'claude-code') {
      list = this.claudeModels();
    } else {
      const probe = await this.probe(kind);
      if (kind === 'codex') {
        if (probe.path) list = await this.listCodex(probe.path);
        if (list.length === 0) {
          list = (this.catalog.provider('openai')?.models || []).filter((m) => m.reasoning && m.status !== 'deprecated');
        }
      } else if (probe.path) {
        list = this.models.get('opencode')?.list || [];
        if (force || list.length === 0) list = await this.listOpenCode(probe.path);
      }
    }
    if (list.length > 0) this.models.set(kind, { at: Date.now(), list });
    return list;
  }

  /** Read from the catalog, so this never starts the program. */
  claudeModels(): AiModelInfo[] {
    const listed = (this.catalog.provider('anthropic')?.models || [])
      .filter((m) => m.status !== 'deprecated' && !/-\d{8}$/.test(m.id))
      .sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || ''));
    const about: Record<string, string> = {
      opus: 'Opus (newest)',
      sonnet: 'Sonnet (newest)',
      haiku: 'Haiku (newest)',
      fable: 'Fable (newest)',
    };
    const aliases = Object.entries(about).map(([id, name]) => {
      const newest = listed.find((m) => m.id.includes(`-${id}-`));
      return {
        ...(newest || { efforts: ['low', 'medium', 'high'], vision: true, reasoning: true }),
        id,
        name,
        alias: true,
        recommended: id === 'opus' || undefined,
      } as AiModelInfo;
    });
    return [...aliases, ...listed];
  }

  private async listCodex(bin: string): Promise<AiModelInfo[]> {
    const res = await runQuick(bin, ['debug', 'models'], cleanEnv(this.codexEnv()), 20_000, this.workDir('codex'));
    try {
      const json = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
      const rows: any[] = json.models || json.data || [];
      return rows
        .filter((m) => m?.visibility !== 'hide' && m?.visibility !== 'none')
        .map((m) => {
          const id = String(m.slug || m.id || m.model || '');
          const known = this.catalog.model('openai', id);
          const levels = (m.supported_reasoning_levels || m.supported_reasoning_efforts || []).map((l: any) => l?.effort || l);
          return {
            ...(known || {}),
            id,
            name: String(m.display_name || known?.name || id),
            efforts: sortEfforts(levels).length ? sortEfforts(levels) : known?.efforts || [],
            vision: Array.isArray(m.input_modalities) ? m.input_modalities.includes('image') : known?.vision ?? true,
            reasoning: true,
          } as AiModelInfo;
        })
        .filter((m) => m.id);
    } catch {
      return [];
    }
  }

  private async listOpenCode(bin: string): Promise<AiModelInfo[]> {
    const env = this.openCodeEnv(this.writeOpenCodeConfig('list', {}));
    const cwd = this.workDir('opencode');
    const full = await runQuick(bin, ['api', '--standalone', 'GET', '/api/model'], env, 30_000, cwd);
    try {
      const rows: any[] = JSON.parse(full.stdout.slice(full.stdout.indexOf('{'))).data || [];
      const list = rows
        .filter((m) => m?.enabled !== false && m?.providerID && m?.id && (m.capabilities?.output || ['text']).includes('text'))
        .map((m) => {
          const cost = Array.isArray(m.cost) ? m.cost[0] : m.cost;
          return {
            id: `${m.providerID}/${m.id}`,
            name: String(m.name || m.id),
            efforts: sortEfforts((m.variants || []).map((v: any) => v?.id)),
            reasoning: (m.variants || []).length > 0 || undefined,
            vision: (m.capabilities?.input || []).includes('image'),
            contextTokens: Number(m.limit?.context) || undefined,
            maxOutputTokens: Number(m.limit?.output) || undefined,
            costInput: typeof cost?.input === 'number' ? cost.input : undefined,
            costOutput: typeof cost?.output === 'number' ? cost.output : undefined,
            releaseDate: Number(m.time?.released) ? new Date(Number(m.time.released)).toISOString().slice(0, 10) : undefined,
            status: m.status && m.status !== 'active' ? String(m.status) : undefined,
          } as AiModelInfo;
        })
        .filter((m) => isChatModelId(m.id));
      if (list.length > 0) return list;
    } catch {
      // Older versions have no `api` command
    }
    const plain = await runQuick(bin, ['models'], env, 30_000, cwd);
    return plain.stdout
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^[\w.-]+\/\S+$/.test(l) && isChatModelId(l))
      .map((id) => {
        const [provider, ...rest] = id.split('/');
        const known = this.catalog.model(provider, rest.join('/'));
        return { ...(known || { efforts: [] }), id, name: known?.name || rest.join('/') } as AiModelInfo;
      });
  }

  /** The model to use when the person has not picked one. */
  defaultModel(kind: CliKind, list: AiModelInfo[]): string {
    if (kind === 'claude-code') return 'opus';
    if (kind === 'codex') return '';
    // A subscription the person already pays for comes before free or pay-as-you-go models.
    const go = list.filter((m) => m.id.startsWith('opencode-go/'));
    return pickDefaultModel(go.length ? go : list)?.id || '';
  }

  // ------------------------------------------------------------------ runs

  async run(kind: CliKind, req: AiEngineRequest, opts: AgentRunOptions): Promise<AiEngineResult> {
    const probe = await this.probe(kind);
    const name = AGENT_NAMES[kind];
    if (!probe.path) throw new AiEngineError(`${name} is not available: ${probe.stateText.toLowerCase()}.`, 'unavailable');
    if (probe.state === 'needs-login' && !opts.connection) {
      // The sign-in may have happened a moment ago in a terminal.
      const fresh = await this.probe(kind, true);
      if (fresh.state !== 'ready') {
        throw new AiEngineError(`${name} is signed out. Sign in on the computer that runs Flaptap, or give it an API link.`, 'auth');
      }
    }
    let gate = this.gates.get(kind);
    if (!gate) this.gates.set(kind, (gate = new Gate()));
    return gate.run(Number(opts.settings.maxParallel) || 6, req.signal, async () => {
      const startedAt = Date.now();
      const scratch = fs.mkdtempSync(path.join(this.workDir(kind), 'run-'));
      try {
        const run = kind === 'claude-code' ? this.runClaude : kind === 'codex' ? this.runCodex : this.runOpenCode;
        const out = await run.call(this, probe.path, scratch, req, opts);
        const content = stripAgentBriefFooter(out.content || '').trim();
        if (!content && out.structuredOutput === undefined) {
          throw new AiEngineError(`${name} returned an empty answer.`, 'empty');
        }
        // Claude Code prices every request, but on a Claude plan nobody is charged that amount.
        const onPlan = kind === 'claude-code' && !opts.connection && probe.account.startsWith('Claude ');
        return { ...out, content, costUsd: onPlan ? undefined : out.costUsd, durationMs: Date.now() - startedAt };
      } catch (err: any) {
        if (err instanceof AiEngineError && err.code === 'auth') this.probes.delete(kind);
        throw err;
      } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
      }
    });
  }

  private fail(name: string, detail: string, status = 0): AiEngineError {
    const clean = detail.replace(/^(API )?Error:\s*/i, '').trim();
    const code = classifyFailure(status, clean);
    return new AiEngineError(describeFailure(name, code, clean), code, status);
  }

  private transcript(req: AiEngineRequest): { text: string; images: AiImage[] } {
    const turns = normalizeTurns(req);
    const images = turns.flatMap((t) => t.images || []);
    const text =
      turns.length === 1
        ? turns[0].content
        : `Conversation so far, oldest first. Answer the last user message.\n\n${turns
            .map((t) => `${t.role === 'assistant' ? 'ASSISTANT' : 'USER'}:\n${t.content}`)
            .join('\n\n')}`;
    return { text: req.youtubeUrl ? `SOURCE VIDEO URL:\n${req.youtubeUrl}\n\n${text}` : text, images };
  }

  private saveImages(dir: string, images: AiImage[]): string[] {
    return images.map((img, i) => {
      const ext = /png/.test(img.mimeType) ? 'png' : /webp/.test(img.mimeType) ? 'webp' : /gif/.test(img.mimeType) ? 'gif' : 'jpg';
      const file = path.join(dir, `image-${i + 1}.${ext}`);
      fs.writeFileSync(file, Buffer.from(img.base64, 'base64'), { mode: 0o600 });
      return file;
    });
  }

  private webAllowed(req: AiEngineRequest, opts: AgentRunOptions): boolean {
    return opts.settings.webAccess === true && !req.textOnly;
  }

  private async runClaude(bin: string, scratch: string, req: AiEngineRequest, opts: AgentRunOptions): Promise<AiEngineResult> {
    const name = AGENT_NAMES['claude-code'];
    const { text, images } = this.transcript(req);
    const systemFile = path.join(scratch, 'system.txt');
    fs.writeFileSync(systemFile, composeSystem(req, opts.systemInstructions) || 'Answer the request.', { mode: 0o600 });
    const web = this.webAllowed(req, opts);
    const model = opts.connection ? opts.connectionModel?.id || opts.model : opts.model;
    const args = [
      '-p',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--tools', web ? 'WebSearch,WebFetch' : '',
      '--strict-mcp-config',
      '--setting-sources', '',
      '--no-session-persistence',
      '--system-prompt-file', systemFile,
      // Safe mode keeps the person's own rules, hooks and plugins out of the answer.
      '--safe-mode',
    ];
    if (web) args.push('--allowedTools', 'WebSearch,WebFetch');
    if (model) args.push('--model', model);
    if (opts.effort) args.push('--effort', opts.effort);
    if (opts.settings.fallbackModel && !opts.connection) args.push('--fallback-model', String(opts.settings.fallbackModel));
    if (Number(opts.settings.maxBudgetUsd) > 0) args.push('--max-budget-usd', String(Number(opts.settings.maxBudgetUsd)));
    if (req.jsonSchema) args.push('--json-schema', JSON.stringify(req.jsonSchema));

    const extra: Record<string, string> = {
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
      // Its own default keeps retrying a refused key for minutes.
      CLAUDE_CODE_MAX_RETRIES: '2',
    };
    if (Number(opts.settings.maxOutputTokens) > 0) {
      extra.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(Number(opts.settings.maxOutputTokens));
    }
    if (opts.connection) {
      // A separate settings folder, so a saved sign-in is never mixed with the link's key.
      extra.CLAUDE_CONFIG_DIR = path.join(scratch, 'claude');
      extra.ANTHROPIC_BASE_URL = opts.connection.baseUrl.replace(/\/v1$/, '');
      if (opts.connection.authStyle === 'x-api-key') extra.ANTHROPIC_API_KEY = opts.connection.apiKey;
      else extra.ANTHROPIC_AUTH_TOKEN = opts.connection.apiKey || 'none';
      const headers = Object.entries(opts.connection.extraHeaders || {});
      if (headers.length > 0) extra.ANTHROPIC_CUSTOM_HEADERS = headers.map(([k, v]) => `${k}: ${v}`).join('\n');
    } else if (process.env.CLAUDE_CODE_OAUTH_TOKEN) {
      extra.CLAUDE_CODE_OAUTH_TOKEN = process.env.CLAUDE_CODE_OAUTH_TOKEN;
    }

    let result: any = null;
    const input = {
      type: 'user',
      message: {
        role: 'user',
        content: [
          ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mimeType, data: img.base64 } })),
          { type: 'text', text },
        ],
      },
    };
    const done = await runStreaming(bin, args, {
      name,
      env: cleanEnv(extra),
      cwd: scratch,
      stdin: `${JSON.stringify(input)}\n`,
      timeoutMs: opts.timeoutMs,
      signal: req.signal,
      onLine: (line) => {
        const ev = safeJson(line);
        if (ev?.type === 'stream_event' && ev.event?.delta?.type === 'text_delta' && !req.jsonSchema) {
          req.onDelta?.(String(ev.event.delta.text || ''));
        } else if (ev?.type === 'result') {
          result = ev;
        }
      },
    });
    if (!result) throw this.fail(name, done.stderr.trim() || `stopped with code ${done.code}`);
    // A failed run can still say `subtype: "success"`, so the error flag decides.
    if (result.is_error) {
      throw this.fail(name, String(result.result || result.errors?.[0] || result.subtype || 'failed'), Number(result.api_error_status) || 0);
    }
    const u = result.usage || {};
    const cached = Number(u.cache_read_input_tokens) || 0;
    const usage: AiUsage = {
      inputTokens: (Number(u.input_tokens) || 0) + cached + (Number(u.cache_creation_input_tokens) || 0),
      outputTokens: Number(u.output_tokens) || 0,
      thinkingTokens: Number(u.output_tokens_details?.thinking_tokens) || 0,
      cacheReadTokens: cached,
      totalTokens: 0,
    };
    usage.totalTokens = usage.inputTokens + usage.outputTokens;
    const used = Object.entries<any>(result.modelUsage || {}).sort((a, b) => (b[1]?.outputTokens || 0) - (a[1]?.outputTokens || 0))[0]?.[0];
    return {
      content: String(result.result || (result.structured_output ? JSON.stringify(result.structured_output) : '')),
      structuredOutput: result.structured_output ?? undefined,
      modelUsed: String(used || model || 'default').replace(/\[\w+\]$/, ''),
      modelRequested: model && used && used.replace(/\[\w+\]$/, '') !== model ? model : undefined,
      effortUsed: opts.effort,
      durationMs: 0,
      usage,
      costUsd: Number(result.total_cost_usd) || undefined,
    };
  }

  /**
   * Codex always adds the personal AGENTS.md of its home folder to a request, and no option turns that off.
   * So it gets a home of its own that only points at the person's sign-in. Codex follows such a link when it
   * renews the sign-in, and the file is never read or copied here.
   */
  private codexEnv(): Record<string, string> {
    const env: Record<string, string> = process.env.CODEX_API_KEY ? { CODEX_API_KEY: process.env.CODEX_API_KEY } : {};
    const saved = path.join(os.homedir(), '.codex', 'auth.json');
    // Signed out, or the sign-in is in the system keychain, which is tied to the person's own home.
    if (!env.CODEX_API_KEY && !fs.existsSync(saved)) return env;
    const home = path.join(this.workDir('codex'), 'home');
    const link = path.join(home, 'auth.json');
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    const target = fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() ? fs.readlinkSync(link) : '';
    if (!env.CODEX_API_KEY && target !== saved) {
      try {
        fs.rmSync(link, { force: true });
        fs.symlinkSync(saved, link);
      } catch (err: any) {
        if (err?.code !== 'EEXIST') return env;
      }
    }
    return { ...env, CODEX_HOME: home };
  }

  private async runCodex(bin: string, scratch: string, req: AiEngineRequest, opts: AgentRunOptions): Promise<AiEngineResult> {
    const name = AGENT_NAMES.codex;
    const { text, images } = this.transcript(req);
    const systemFile = path.join(scratch, 'instructions.md');
    fs.writeFileSync(systemFile, composeSystem(req, opts.systemInstructions) || 'Answer the request.', { mode: 0o600 });
    const toml = (v: string) => JSON.stringify(v);
    const model = opts.connection ? opts.connectionModel?.id || opts.model : opts.model;
    const args = [
      'exec', '--json', '--ephemeral', '--skip-git-repo-check',
      '--sandbox', 'read-only',
      '--ignore-user-config', '--ignore-rules',
      '-c', `model_instructions_file=${toml(systemFile)}`,
      '-c', 'project_doc_max_bytes=0',
      '-c', 'features.shell_tool=false',
      '-c', 'features.apps=false',
      '-c', 'features.memories=false',
      '-c', 'history.persistence="none"',
      '-c', `web_search=${toml(this.webAllowed(req, opts) ? 'live' : 'disabled')}`,
    ];
    if (model) args.push('-m', model);
    if (opts.effort) args.push('-c', `model_reasoning_effort=${toml(opts.effort)}`);
    if (['low', 'medium', 'high'].includes(opts.settings.verbosity)) args.push('-c', `model_verbosity=${toml(opts.settings.verbosity)}`);
    if (['auto', 'concise', 'detailed', 'none'].includes(opts.settings.reasoningSummary)) {
      args.push('-c', `model_reasoning_summary=${toml(opts.settings.reasoningSummary)}`);
    }
    const extra: Record<string, string> = {};
    if (opts.connection) {
      const c = opts.connection;
      // An empty home, so neither a saved sign-in nor personal rules travel to the link.
      extra.CODEX_HOME = path.join(scratch, 'codex');
      fs.mkdirSync(extra.CODEX_HOME, { mode: 0o700 });
      args.push(
        '-c', 'model_provider="link"',
        '-c', 'model_providers.link.name="link"',
        '-c', `model_providers.link.base_url=${toml(c.baseUrl)}`,
        '-c', 'model_providers.link.wire_api="responses"',
      );
      // Header values travel by environment too, so nothing private shows in the process list.
      const headers = Object.entries(c.extraHeaders || {});
      if (c.apiKey && c.authStyle === 'bearer') args.push('-c', 'model_providers.link.env_key="AI_LINK_KEY"');
      else if (c.apiKey && c.authStyle !== 'none') headers.push([c.authStyle, c.apiKey]);
      if (c.apiKey) extra.AI_LINK_KEY = c.apiKey;
      headers.forEach(([key, value], i) => {
        extra[`AI_LINK_HEADER_${i}`] = value;
        args.push('-c', `model_providers.link.env_http_headers.${toml(key)}="AI_LINK_HEADER_${i}"`);
      });
    } else {
      Object.assign(extra, this.codexEnv());
    }
    if (req.jsonSchema) {
      const file = path.join(scratch, 'schema.json');
      fs.writeFileSync(file, JSON.stringify(req.jsonSchema));
      args.push('--output-schema', file);
    }
    for (const file of this.saveImages(scratch, images)) args.push('-i', file);
    args.push('-');

    const usage = emptyUsage();
    const messages: string[] = [];
    let failure = '';
    const done = await runStreaming(bin, args, {
      name,
      env: cleanEnv(extra),
      cwd: scratch,
      stdin: text,
      timeoutMs: opts.timeoutMs,
      signal: req.signal,
      onLine: (line) => {
        const ev = safeJson(line);
        if (!ev) return;
        if (ev.type === 'item.completed' && ev.item?.type === 'agent_message') {
          messages.push(String(ev.item.text || ''));
        } else if (ev.type === 'turn.completed') {
          usage.inputTokens = Number(ev.usage?.input_tokens) || 0;
          usage.cacheReadTokens = Number(ev.usage?.cached_input_tokens) || 0;
          usage.outputTokens = Number(ev.usage?.output_tokens) || 0;
          usage.thinkingTokens = Number(ev.usage?.reasoning_output_tokens) || 0;
          usage.totalTokens = usage.inputTokens + usage.outputTokens;
        } else if (ev.type === 'turn.failed') {
          failure = String(ev.error?.message || 'the turn failed');
        } else if (ev.type === 'error') {
          // Reconnect notices arrive as errors too; only the last one before a failure matters.
          failure = failure || String(ev.message || '');
        } else if (ev.type === 'turn.started') {
          failure = '';
        }
      },
    });
    // Codex may think aloud between steps; the last message is the answer.
    const content = messages[messages.length - 1] || '';
    if (done.code !== 0 || !content) {
      throw this.fail(name, readNested(failure) || done.stderr.trim().split('\n').pop() || `stopped with code ${done.code}`);
    }
    if (!req.jsonSchema) req.onDelta?.(content);
    return {
      content,
      structuredOutput: req.jsonSchema ? safeJson(content) ?? undefined : undefined,
      modelUsed: model || 'Codex default',
      effortUsed: opts.effort,
      durationMs: 0,
      usage,
    };
  }

  private openCodeEnv(configHome: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
    return cleanEnv({
      XDG_CONFIG_HOME: configHome,
      OPENCODE_DISABLE_CLAUDE_CODE: '1',
      OPENCODE_DISABLE_PROJECT_CONFIG: '1',
      OPENCODE_DISABLE_AUTOUPDATE: '1',
      ...extra,
    });
  }

  private writeOpenCodeConfig(slot: string, config: Record<string, unknown>): string {
    const home = path.isAbsolute(slot) ? slot : path.join(this.workDir('opencode'), `config-${slot}`);
    fs.mkdirSync(path.join(home, 'opencode'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(home, 'opencode', 'opencode.json'), JSON.stringify(config), { mode: 0o600 });
    return home;
  }

  private async runOpenCode(bin: string, scratch: string, req: AiEngineRequest, opts: AgentRunOptions): Promise<AiEngineResult> {
    const name = AGENT_NAMES.opencode;
    const { text, images } = this.transcript(req);
    const deny = { action: '*', resource: '*', effect: 'deny' };
    const permissions = this.webAllowed(req, opts)
      ? [deny, { action: 'webfetch', resource: '*', effect: 'allow' }, { action: 'websearch', resource: '*', effect: 'allow' }]
      : [deny];
    const config: Record<string, any> = {
      agents: {
        answer: {
          description: 'Answers one request without touching files.',
          mode: 'primary',
          system: composeSystem(req, opts.systemInstructions) || 'Answer the request.',
          permissions,
        },
      },
      default_agent: 'answer',
    };
    let model = opts.model;
    const extra: Record<string, string> = {};
    if (opts.connection && opts.connectionModel) {
      const c = opts.connection;
      const format = opts.connectionModel.format || c.format;
      model = `link/${opts.connectionModel.id}`;
      config.providers = {
        link: {
          name: 'Link',
          package: {
            'openai-chat': '@opencode/ai/providers/openai-compatible',
            'openai-responses': '@opencode/ai/providers/openai-compatible/responses',
            anthropic: '@opencode/ai/providers/anthropic',
            gemini: '@opencode/ai/providers/google',
          }[format],
          settings: { baseURL: opts.connectionModel.baseUrl || c.baseUrl, apiKey: c.apiKey },
          headers: c.extraHeaders || {},
          models: {
            [opts.connectionModel.id]: {
              name: opts.connectionModel.name,
              ...(opts.connectionModel.efforts.length > 0
                ? { capabilities: { reasoning: { supported: true, effort: opts.connectionModel.efforts } } }
                : {}),
            },
          },
        },
      };
    }
    const configHome = this.writeOpenCodeConfig(path.join(scratch, 'config'), config);
    const withEffort = Boolean(opts.effort) && (!opts.connection || opts.connectionModel!.efforts.includes(opts.effort));
    const args = ['run', '--standalone', '--format', 'json', '--agent', 'answer', '--title', 'Study request', '--archived'];
    if (model) args.push('--model', withEffort ? `${model}#${opts.effort}` : model);
    for (const file of this.saveImages(scratch, images)) args.push('--file', file);

    const usage = emptyUsage();
    let content = '';
    let failure = '';
    let sessionId = '';
    let cost = 0;
    const env = this.openCodeEnv(configHome, extra);
    try {
      const done = await runStreaming(bin, args, {
        name,
        env,
        cwd: scratch,
        stdin: text,
        timeoutMs: opts.timeoutMs,
        signal: req.signal,
        onLine: (line) => {
          const ev = safeJson(line);
          if (!ev) return;
          sessionId = sessionId || String(ev.sessionID || ev.part?.sessionID || '');
          if (ev.type === 'text') {
            const piece = String(ev.part?.text || '');
            content += piece;
            if (piece) req.onDelta?.(piece);
          } else if (ev.type === 'step_finish') {
            const t = ev.part?.tokens || {};
            usage.inputTokens += (Number(t.input) || 0) + (Number(t.cache?.read) || 0) + (Number(t.cache?.write) || 0);
            usage.outputTokens += (Number(t.output) || 0) + (Number(t.reasoning) || 0);
            usage.thinkingTokens += Number(t.reasoning) || 0;
            usage.cacheReadTokens += Number(t.cache?.read) || 0;
            cost += Number(ev.part?.cost) || 0;
          } else if (ev.type === 'error') {
            failure = String(ev.error?.data?.message || ev.error?.message || ev.error?.type || 'failed');
          }
        },
      });
      if (failure || (done.code !== 0 && !content)) {
        throw this.fail(name, readNested(failure) || done.stderr.trim().split('\n').pop() || `stopped with code ${done.code}`);
      }
    } finally {
      // OpenCode has no throwaway mode, so the copy it saved is removed afterwards.
      if (/^ses_\w+$/.test(sessionId) && opts.settings.keepSessions !== true) {
        const gone = await runQuick(bin, ['session', 'delete', sessionId, '--standalone'], this.openCodeEnv(configHome), 15_000);
        if (gone.code !== 0) this.logger.debug(`OpenCode session cleanup skipped: ${gone.stderr.trim().slice(0, 160)}`);
      }
    }
    usage.totalTokens = usage.inputTokens + usage.outputTokens;
    return {
      content,
      modelUsed: model.replace(/^link\//, '') || 'OpenCode default',
      effortUsed: withEffort ? opts.effort : '',
      durationMs: 0,
      usage,
      costUsd: cost || undefined,
    };
  }
}

function safeJson(line: string): any {
  try {
    const value = JSON.parse(line);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/** Some errors arrive as a JSON document inside a string. */
function readNested(text: string): string {
  const inner = safeJson(text);
  return String(inner?.error?.message || inner?.message || text || '');
}
