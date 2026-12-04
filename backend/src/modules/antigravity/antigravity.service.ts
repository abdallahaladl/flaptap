import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { parseModelJsonObject } from '../../core/ai/parse-json.util';
import {
  AntigravityCliRunner,
  resolveEffectiveModelAndEffort,
} from './antigravity-cli.runner';
import { AntigravityRepository, GLOBAL_ANTIGRAVITY_USER_ID } from './antigravity.repository';
import { AntigravitySyncService } from './antigravity-sync.service';
import {
  AntigravityCatalogSnapshot,
  AntigravityChatRequest,
  AntigravityChatResponse,
  AntigravityConfig,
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
  ) {}

  isConfigured(): boolean {
    try {
      this.runner.resolveBinaryPath();
      return true;
    } catch {
      return false;
    }
  }

  get modelName(): string {
    const cfg = this.repo.getConfig(GLOBAL_ANTIGRAVITY_USER_ID);
    const eff = resolveEffectiveModelAndEffort(cfg.model, cfg.effort);
    return eff.model || cfg.model || 'antigravity-default';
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

  async getStatus(userId?: string | null): Promise<AntigravityStatusSnapshot> {
    const ver = await this.runner.getVersion();
    const cfg = this.repo.getConfig(userId);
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
    return this.repo.deleteUserData(userId);
  }

  listRecentRuns(userId?: string | null, limit = 25): AntigravityRunLogItem[] {
    return this.repo.listRecentRuns(userId, limit);
  }

  /**
   * Single unified AI execution path for every Flaptap feature.
   * Always resolves model, reasoning effort, agent, execution mode, permissions,
   * and system instructions strictly from the centralized Antigravity config.
   */
  async executeChat(
    userId: string | null | undefined,
    req: AntigravityChatRequest,
  ): Promise<AntigravityChatResponse & { variantUsed: string; executionTimeMs: number }> {
    const config = this.repo.getConfig(userId);
    const feature = String(req.feature || 'general').trim() || 'general';
    const effective = resolveEffectiveModelAndEffort(config.model, config.effort);
    const startedAt = Date.now();

    try {
      const response = await this.runner.executePrompt(config, req);
      this.safeRecordRun({
        userId: String(userId || GLOBAL_ANTIGRAVITY_USER_ID),
        feature,
        model: response.modelUsed || effective.model || 'default',
        effort: response.effortUsed || effective.effort || '',
        status: 'success',
        durationMs: response.durationMs || Date.now() - startedAt,
        inputTokens: response.usage?.inputTokens || 0,
        outputTokens: response.usage?.outputTokens || 0,
        thinkingTokens: response.usage?.thinkingTokens || 0,
        cacheReadTokens: response.usage?.cacheReadTokens || 0,
      });
      return {
        ...response,
        variantUsed: response.effortUsed || '',
        executionTimeMs: response.durationMs,
      };
    } catch (err: any) {
      const isCancelled = err?.name === 'AbortError';
      this.safeRecordRun({
        userId: String(userId || GLOBAL_ANTIGRAVITY_USER_ID),
        feature,
        model: effective.model || config.model || 'default',
        effort: effective.effort || config.effort || '',
        status: isCancelled ? 'cancelled' : 'error',
        durationMs: Date.now() - startedAt,
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        cacheReadTokens: 0,
        errorMessage: err?.message || String(err),
      });

      if (isCancelled) throw err;
      if (/not found|authentication required|sign in/i.test(err?.message || '')) {
        throw new ServiceUnavailableException(err.message);
      }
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

  async runSmokeTest(userId: string, customPrompt?: string): Promise<{
    ok: boolean;
    response: string;
    modelUsed: string;
    effortUsed: string;
    durationMs: number;
    usage?: AntigravityChatResponse['usage'];
  }> {
    const trimmedPrompt = String(customPrompt || '').trim();
    const res = await this.executeChat(userId, {
      systemPrompt:
        trimmedPrompt
          ? 'Follow the user instruction accurately and concisely.'
          : 'You are running a live health check inside Flaptap. Reply with a brief one-sentence confirmation including your active role.',
      userPrompt:
        trimmedPrompt ||
        'Confirm Google Antigravity is connected and ready for spoken English coaching.',
      timeoutMs: 45000,
      feature: 'control-center:smoke-test',
    });
    return {
      ok: true,
      response: res.content,
      modelUsed: res.modelUsed,
      effortUsed: res.effortUsed,
      durationMs: res.durationMs,
      usage: res.usage,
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
