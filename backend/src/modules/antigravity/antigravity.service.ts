import { HttpException, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { aiRequestContext } from '../../core/ai/ai-request-context';
import { parseModelJsonObject } from '../../core/ai/parse-json.util';
import {
  AntigravityCliRunner,
  resolveEffectiveModelAndEffort,
} from './antigravity-cli.runner';
import { effortForSpeed } from '../ai-engines/ai-engines.http.service';
import { classifyFailure } from '../ai-engines/ai-engines.net';
import { AiEnginesService } from '../ai-engines/ai-engines.service';
import { AiEngineError, AiPlannedEngine } from '../ai-engines/ai-engines.types';
import { AntigravityRepository, GLOBAL_ANTIGRAVITY_USER_ID } from './antigravity.repository';
import { AntigravitySyncService } from './antigravity-sync.service';
import {
  AntigravityCatalogSnapshot,
  AntigravityChatRequest,
  AntigravityChatResponse,
  AntigravityConfig,
  AntigravityEffort,
  AntigravityEcosystemSnapshot,
  AntigravityRunLogItem,
  AntigravityStatusSnapshot,
} from './antigravity.types';

export interface AntigravitySimpleChatOptions {
  userId?: string | null;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  json?: boolean;
  jsonSchema?: Record<string, unknown>;
  signal?: AbortSignal;
  feature?: string;
}

@Injectable()
export class AntigravityService {
  private readonly logger = new Logger(AntigravityService.name);

  constructor(
    private readonly runner: AntigravityCliRunner,
    private readonly repo: AntigravityRepository,
    private readonly sync: AntigravitySyncService,
    @Optional() private readonly engines?: AiEnginesService,
  ) {}

  /** The engines to try for a request, starting with the person's choice. */
  private plan(userId: string | null, feature: string, engineId?: string): AiPlannedEngine[] {
    return this.engines
      ? this.engines.plan(userId, feature, engineId)
      : [{ id: 'antigravity', kind: 'antigravity', name: 'Antigravity', speed: 'custom' }];
  }

  isInstalled(): boolean {
    try {
      this.runner.resolveBinaryPath();
      return true;
    } catch {
      return false;
    }
  }

  /** True when the chosen engine, or one of its backups, can take a request. */
  isConfigured(userId?: string | null): boolean {
    return this.plan(aiRequestContext.userId(userId), '').some((engine) =>
      engine.kind === 'antigravity' ? this.isInstalled() : Boolean(this.engines?.looksReady(engine)),
    );
  }

  unavailableMessage(userId?: string | null): string {
    return `${this.activeEngine(userId).name} is not ready. Open AI Engines to fix it or choose another engine.`;
  }

  /** What will answer this person's next request. */
  activeEngine(userId?: string | null, feature = ''): { id: string; name: string; model: string; effort: string } {
    const who = aiRequestContext.userId(userId);
    const [engine] = this.plan(who, feature);
    if (engine.kind !== 'antigravity' && this.engines) {
      const about = this.engines.describe(engine);
      return { id: engine.id, name: engine.name, model: about.model, effort: about.effort };
    }
    const cfg = this.currentConfig(who);
    const eff = resolveEffectiveModelAndEffort(cfg.model, this.speedEffort(cfg, engine));
    return {
      id: engine.id,
      name: 'Google Antigravity',
      model: eff.model || cfg.model || 'antigravity-default',
      effort: eff.effort || cfg.effort || '',
    };
  }

  /** Google renames models between versions: old name to the one that answers in its place. */
  private readonly renamedModels = new Map<string, string>();

  private currentConfig(userId?: string | null): AntigravityConfig {
    const cfg = this.repo.getConfig(userId);
    return { ...cfg, model: this.renamedModels.get(cfg.model) || cfg.model };
  }

  /** The first model Antigravity lists today, at the thinking level the old one had. */
  private async replaceModel(gone: string): Promise<string> {
    const { families } = await this.sync.getCatalog(true);
    const family = families.find((f) => f.category === 'reasoning') || families[0];
    const level = /-(low|medium|high|xhigh|max)$/.exec(gone)?.[1];
    const next = family?.variants.find((v) => v.effort === level)?.slug || family?.defaultSlug || '';
    if (next && next !== gone) {
      this.renamedModels.set(gone, next);
      this.logger.warn(`Antigravity no longer has ${gone}; using ${next}.`);
      return next;
    }
    return '';
  }

  private async runNative(config: AntigravityConfig, req: AntigravityChatRequest) {
    try {
      return await this.runner.executePrompt(config, req);
    } catch (err: any) {
      if (!/invalid model selection|not recognized as a known model/i.test(String(err?.message))) throw err;
      const next = await this.replaceModel(config.model);
      if (!next) throw err;
      return this.runner.executePrompt({ ...config, model: next }, req);
    }
  }

  private speedEffort(cfg: AntigravityConfig, engine: AiPlannedEngine): AntigravityEffort {
    if (engine.speed === 'custom') return cfg.effort;
    const base = cfg.model.replace(/-(low|medium|high|xhigh|max)$/, '');
    const family = this.sync.peekCatalog()?.families.find((f) => f.id === base || f.variants.some((v) => v.slug === cfg.model));
    if (family && !family.supportsEffort) return cfg.effort;
    return effortForSpeed(engine.speed, family?.efforts || []) as AntigravityEffort;
  }

  /** The model that answered last in this request, or the one that will answer next. */
  get modelName(): string {
    return aiRequestContext.lastModel || this.activeEngine().model;
  }

  getConfig(userId?: string | null): AntigravityConfig {
    return this.repo.getConfig(userId);
  }

  updateConfig(userId: string, patch: Partial<AntigravityConfig>): AntigravityConfig {
    const saved = this.repo.saveConfig(userId, patch);
    this.sync.syncToCliSettingsFile(saved);
    return saved;
  }

  resetConfig(userId: string): AntigravityConfig {
    const reset = this.repo.resetConfig(userId);
    this.sync.syncToCliSettingsFile(reset);
    return reset;
  }

  /** What is already known, at once. The version and model names fill in behind it. */
  quickStatus(userId?: string | null): { installed: boolean; version: string; model: string; modelLabel: string; effort: string } {
    const cfg = this.currentConfig(userId);
    const eff = resolveEffectiveModelAndEffort(cfg.model, cfg.effort);
    const model = eff.model || cfg.model;
    const known = this.sync.peekCatalog();
    const installed = this.isInstalled();
    if (installed && !known) void this.sync.getCatalog(false).catch(() => undefined);
    return {
      installed,
      version: known?.cliVersion || '',
      model,
      modelLabel: known?.models.find((m) => m.slug === model)?.label || model || 'Its own default',
      effort: eff.effort || cfg.effort || '',
    };
  }

  async getStatus(userId?: string | null): Promise<AntigravityStatusSnapshot> {
    const ver = await this.runner.getVersion();
    const cfg = this.currentConfig(userId);
    const eff = resolveEffectiveModelAndEffort(cfg.model, cfg.effort);
    const activeModel = eff.model || cfg.model || 'default';
    let activeModelLabel = activeModel;

    if (ver.available) {
      try {
        const cat = await this.sync.getCatalog(false);
        const found = cat.models.find((m) => m.slug === activeModel);
        if (found) activeModelLabel = found.label;
      } catch {
        // Non-blocking label lookup
      }
    }

    return {
      configured: ver.available,
      cliAvailable: ver.available,
      cliPath: ver.path,
      cliVersion: ver.version,
      engine: 'Google Antigravity',
      activeModel,
      activeModelLabel,
      activeEffort: eff.effort || cfg.effort || '',
      activeMode: cfg.mode || '',
      activeAgent: cfg.agent || '',
      toolPermission: cfg.toolPermission,
      sandbox: cfg.sandbox,
      useG1Credits: cfg.useG1Credits,
      lastSyncedAt: cfg.updatedAt,
      error: ver.error,
    };
  }

  async getCatalog(forceRefresh = false): Promise<AntigravityCatalogSnapshot> {
    return this.sync.getCatalog(forceRefresh);
  }

  async getEcosystem(forceRefresh = false): Promise<AntigravityEcosystemSnapshot> {
    return this.sync.getEcosystem(forceRefresh);
  }

  async toggleMcpServer(name: string, enabled: boolean): Promise<{ output: string; ecosystem: AntigravityEcosystemSnapshot }> {
    const output = await this.runner.toggleMcpServer(name, enabled);
    this.sync.invalidateAll();
    const ecosystem = await this.sync.getEcosystem(true);
    return { output, ecosystem };
  }

  async togglePlugin(name: string, enabled: boolean): Promise<{ output: string; ecosystem: AntigravityEcosystemSnapshot }> {
    const output = await this.runner.togglePlugin(name, enabled);
    this.sync.invalidateAll();
    const ecosystem = await this.sync.getEcosystem(true);
    return { output, ecosystem };
  }

  async triggerCliUpdate(): Promise<{ output: string; catalog: AntigravityCatalogSnapshot }> {
    const output = await this.runner.runUpdate();
    this.sync.invalidateAll();
    const catalog = await this.sync.getCatalog(true);
    return { output, catalog };
  }

  clearCaches(): void {
    this.sync.invalidateAll();
  }

  deleteUserData(userId: string): { configsRemoved: number; logsRemoved: number } {
    const removed = this.repo.deleteUserData(userId);
    return { ...removed, configsRemoved: removed.configsRemoved + (this.engines?.deleteUserData(userId) || 0) };
  }

  listRecentRuns(userId?: string | null, limit = 25, engineId = ''): AntigravityRunLogItem[] {
    return this.repo.listRecentRuns(userId, limit, engineId);
  }

  /**
   * Single AI execution path for every Flaptap feature. Runs on the engine the person chose
   * and moves on to their backups when it fails before answering.
   */
  async executeChat(
    userId: string | null | undefined,
    req: AntigravityChatRequest,
  ): Promise<AntigravityChatResponse & { variantUsed: string; executionTimeMs: number }> {
    const who = aiRequestContext.userId(userId);
    const feature = String(req.feature || 'general').trim() || 'general';
    const plan = this.plan(who, feature, req.engineId);

    for (let i = 0; ; i += 1) {
      let answered = false;
      try {
        const response = await this.executeOn(plan[i], who, feature, {
          ...req,
          onDelta: req.onDelta
            ? (chunk) => {
                answered = true;
                req.onDelta?.(chunk);
              }
            : undefined,
        });
        aiRequestContext.noteModel(response.modelUsed);
        return { ...response, variantUsed: response.effortUsed || '', executionTimeMs: response.durationMs };
      } catch (err: any) {
        // Text already on screen cannot be taken back, so a half-sent answer never restarts elsewhere.
        const canContinue = err?.name !== 'AbortError' && !req.signal?.aborted && !answered && i < plan.length - 1;
        if (!canContinue) throw this.publicError(err);
        this.logger.warn(`${plan[i].name} failed, trying ${plan[i + 1].name}: ${err?.message || err}`);
      }
    }
  }

  private publicError(err: any): Error {
    if (err?.name === 'AbortError') return err;
    if (err instanceof AiEngineError) return new ServiceUnavailableException(err.message);
    const message = String(err?.message || err);
    if (/not found|authentication required|sign in/i.test(message) || ['auth', 'quota', 'rate_limit'].includes(classifyFailure(0, message))) {
      return new ServiceUnavailableException(message);
    }
    return err;
  }

  private async executeOn(
    engine: AiPlannedEngine,
    userId: string | null,
    feature: string,
    req: AntigravityChatRequest,
  ): Promise<AntigravityChatResponse> {
    const native = engine.kind === 'antigravity';
    const saved = this.currentConfig(userId);
    if (native && engine.speed !== 'custom' && !this.sync.peekCatalog()) await this.sync.getCatalog(false).catch(() => undefined);
    const config = native ? { ...saved, effort: this.speedEffort(saved, engine) } : saved;
    const about = native
      ? resolveEffectiveModelAndEffort(config.model, config.effort)
      : this.engines!.describe(engine);
    const startedAt = Date.now();
    const log = {
      userId: String(userId || GLOBAL_ANTIGRAVITY_USER_ID),
      feature,
      engineId: engine.id,
      engineName: engine.name,
    };

    try {
      const response: AntigravityChatResponse = native
        ? { ...(await this.runNative(config, req)), engineId: engine.id }
        : { ...(await this.engines!.run(engine, req)), providerName: engine.name, engineId: engine.id };
      this.safeRecordRun({
        ...log,
        model: response.modelUsed || about.model || 'default',
        effort: response.effortUsed || (native ? about.effort : '') || '',
        status: 'success',
        durationMs: response.durationMs || Date.now() - startedAt,
        inputTokens: response.usage?.inputTokens || 0,
        outputTokens: response.usage?.outputTokens || 0,
        thinkingTokens: response.usage?.thinkingTokens || 0,
        cacheReadTokens: response.usage?.cacheReadTokens || 0,
        costUsd: response.costUsd,
      });
      return response;
    } catch (err: any) {
      this.safeRecordRun({
        ...log,
        model: about.model || (native ? config.model : '') || 'default',
        effort: about.effort || '',
        status: err?.name === 'AbortError' ? 'cancelled' : 'error',
        durationMs: Date.now() - startedAt,
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        cacheReadTokens: 0,
        errorMessage: err?.message || String(err),
      });
      throw err;
    }
  }

  async chat(
    systemPrompt: string,
    userPrompt: string,
    options: AntigravitySimpleChatOptions = {},
  ): Promise<string> {
    const res = await this.executeChat(options.userId, {
      systemPrompt,
      userPrompt,
      temperature: options.temperature,
      maxTokens: options.maxTokens,
      timeoutMs: options.timeoutMs,
      json: options.json,
      jsonSchema: options.jsonSchema,
      signal: options.signal,
      feature: options.feature || 'core',
    });
    return res.content;
  }

  async chatJson<T = any>(
    systemPrompt: string,
    userPrompt: string,
    options: AntigravitySimpleChatOptions = {},
  ): Promise<T> {
    const res = await this.executeChat(options.userId, {
      systemPrompt,
      userPrompt,
      temperature: options.temperature,
      maxTokens: options.maxTokens,
      timeoutMs: options.timeoutMs,
      json: true,
      jsonSchema: options.jsonSchema,
      signal: options.signal,
      feature: options.feature || 'core-json',
    });
    if (res.structuredOutput && typeof res.structuredOutput === 'object') {
      return res.structuredOutput as T;
    }
    return this.parseJson<T>(res.content);
  }

  async chatJsonWithMeta<T = any>(
    systemPrompt: string,
    userPrompt: string,
    options: AntigravitySimpleChatOptions = {},
  ): Promise<{ data: T; modelUsed: string; executionTimeMs: number }> {
    const res = await this.executeChat(options.userId, {
      systemPrompt,
      userPrompt,
      temperature: options.temperature,
      maxTokens: options.maxTokens,
      timeoutMs: options.timeoutMs,
      json: true,
      jsonSchema: options.jsonSchema,
      signal: options.signal,
      feature: options.feature || 'core-json',
    });
    const data =
      res.structuredOutput && typeof res.structuredOutput === 'object'
        ? (res.structuredOutput as T)
        : this.parseJson<T>(res.content);
    return {
      data,
      modelUsed: res.modelUsed,
      executionTimeMs: res.durationMs,
    };
  }

  parseJson<T = any>(raw: string): T {
    return parseModelJsonObject(raw) as T;
  }

  async runSmokeTest(userId: string, customPrompt?: string, engineId = 'antigravity'): Promise<{
    ok: boolean;
    response: string;
    modelUsed: string;
    effortUsed: string;
    durationMs: number;
    usage?: AntigravityChatResponse['usage'];
    costUsd?: number;
  }> {
    const trimmedPrompt = String(customPrompt || '').trim();
    const res = await this.executeChat(userId, {
      systemPrompt:
        trimmedPrompt
          ? 'Follow the user instruction accurately and concisely.'
          : 'You are running a live health check inside Flaptap. Reply with a brief one-sentence confirmation including your active role.',
      userPrompt:
        trimmedPrompt ||
        'Confirm you are connected and ready for spoken English coaching.',
      timeoutMs: 45000,
      feature: 'control-center:smoke-test',
      textOnly: engineId !== 'antigravity',
      engineId,
    }).catch((err: any) => {
      throw err instanceof HttpException ? err : new ServiceUnavailableException(err?.message || 'The engine did not answer.');
    });
    return {
      ok: true,
      response: res.content,
      modelUsed: res.modelUsed,
      effortUsed: res.effortUsed,
      durationMs: res.durationMs,
      usage: res.usage,
      costUsd: res.costUsd,
    };
  }

  private safeRecordRun(entry: Omit<AntigravityRunLogItem, 'id' | 'createdAt'>): void {
    try {
      this.repo.recordRun(entry);
    } catch (err: any) {
      this.logger.debug(`Run log insert skipped: ${err?.message || err}`);
    }
  }
}
