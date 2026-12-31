import { Injectable } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { SqliteService } from '../../core/database/sqlite.service';
import {
  AntigravityConfig,
  AntigravityEffort,
  AntigravityExecutionMode,
  AntigravityRunLogItem,
  AntigravityToolPermission,
  AntigravityVerbosity,
} from './antigravity.types';

export const GLOBAL_ANTIGRAVITY_USER_ID = '__global__';

export function buildDefaultAntigravityConfig(userId = GLOBAL_ANTIGRAVITY_USER_ID): AntigravityConfig {
  return {
    userId,
    model: 'gemini-helium-high',
    effort: 'high',
    agent: '',
    mode: '',
    toolPermission: 'strict',
    sandbox: false,
    disableSlashCommands: true,
    useG1Credits: false,
    verbosity: 'low',
    printTimeoutSec: 120,
    systemInstructions: '',
    syncCliSettings: true,
    extraSettings: {},
    updatedAt: new Date().toISOString(),
  };
}

const VALID_MODES = new Set<AntigravityExecutionMode>(['', 'auto', 'accept-edits', 'plan']);
const VALID_PERMISSIONS = new Set<AntigravityToolPermission>([
  'strict',
  'request-review',
  'proceed-in-sandbox',
  'always-proceed',
]);
const VALID_VERBOSITIES = new Set<AntigravityVerbosity>(['low', 'medium', 'high']);
const VALID_EFFORTS = new Set<AntigravityEffort>(['', 'low', 'medium', 'high', 'xhigh', 'max']);

@Injectable()
export class AntigravityRepository {
  constructor(private readonly sqlite: SqliteService) {}

  getConfig(userId?: string | null): AntigravityConfig {
    const cleanId = String(userId || '').trim();
    if (cleanId) {
      const row = this.sqlite.db
        .prepare('SELECT * FROM antigravity_config WHERE user_id = ? LIMIT 1')
        .get(cleanId) as Record<string, any> | undefined;
      if (row) return this.mapConfigRow(row);
    }

    const globalRow = this.sqlite.db
      .prepare('SELECT * FROM antigravity_config WHERE user_id = ? LIMIT 1')
      .get(GLOBAL_ANTIGRAVITY_USER_ID) as Record<string, any> | undefined;
    if (globalRow) {
      return {
        ...this.mapConfigRow(globalRow),
        userId: cleanId || GLOBAL_ANTIGRAVITY_USER_ID,
      };
    }

    // Fallback to the most recently updated user config if no __global__ row exists yet
    const latestRow = this.sqlite.db
      .prepare('SELECT * FROM antigravity_config ORDER BY updated_at DESC LIMIT 1')
      .get() as Record<string, any> | undefined;
    if (latestRow) {
      return {
        ...this.mapConfigRow(latestRow),
        userId: cleanId || GLOBAL_ANTIGRAVITY_USER_ID,
      };
    }

    return buildDefaultAntigravityConfig(cleanId || GLOBAL_ANTIGRAVITY_USER_ID);
  }

  saveConfig(userId: string, patch: Partial<AntigravityConfig>): AntigravityConfig {
    const cleanId = String(userId || '').trim() || GLOBAL_ANTIGRAVITY_USER_ID;
    const current = this.getConfig(cleanId);
    const merged = this.sanitizeConfig(cleanId, { ...current, ...patch });

    this.upsertRow(cleanId, merged);
    // Keep __global__ in sync so unauthenticated background/public calls honor the operator's active config
    if (cleanId !== GLOBAL_ANTIGRAVITY_USER_ID) {
      this.upsertRow(GLOBAL_ANTIGRAVITY_USER_ID, { ...merged, userId: GLOBAL_ANTIGRAVITY_USER_ID });
    }

    return merged;
  }

  resetConfig(userId: string): AntigravityConfig {
    const cleanId = String(userId || '').trim() || GLOBAL_ANTIGRAVITY_USER_ID;
    const defaults = buildDefaultAntigravityConfig(cleanId);
    this.upsertRow(cleanId, defaults);
    if (cleanId !== GLOBAL_ANTIGRAVITY_USER_ID) {
      this.upsertRow(GLOBAL_ANTIGRAVITY_USER_ID, {
        ...defaults,
        userId: GLOBAL_ANTIGRAVITY_USER_ID,
      });
    }
    return defaults;
  }

  recordRun(entry: Omit<AntigravityRunLogItem, 'id' | 'createdAt'>): AntigravityRunLogItem {
    const item: AntigravityRunLogItem = {
      ...entry,
      id: uuidv4(),
      createdAt: new Date().toISOString(),
    };
    this.sqlite.db
      .prepare(
        `INSERT INTO antigravity_run_logs (
          id, user_id, feature, model, effort, status, duration_ms,
          input_tokens, output_tokens, thinking_tokens, cache_read_tokens,
          error_message, created_at, engine_id, engine_name, cost_usd,
          requested_model, upstream, adjustments, fallback_from
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        item.id,
        item.userId || GLOBAL_ANTIGRAVITY_USER_ID,
        item.feature || 'general',
        item.model || '',
        item.effort || '',
        item.status,
        Math.max(0, Math.round(item.durationMs || 0)),
        Math.max(0, Math.round(item.inputTokens || 0)),
        Math.max(0, Math.round(item.outputTokens || 0)),
        Math.max(0, Math.round(item.thinkingTokens || 0)),
        Math.max(0, Math.round(item.cacheReadTokens || 0)),
        item.errorMessage ? String(item.errorMessage).slice(0, 500) : null,
        item.createdAt,
        item.engineId || 'antigravity',
        item.engineName || 'Antigravity',
        item.costUsd ?? null,
        item.requestedModel || '',
        item.upstream || '',
        String(item.adjustments || '').slice(0, 500),
        item.fallbackFrom || '',
      );
    return item;
  }

  listRecentRuns(userId?: string | null, limit = 25, engineId = ''): AntigravityRunLogItem[] {
    const cleanId = String(userId || '').trim();
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 25));
    const rows = cleanId
      ? (this.sqlite.db
          .prepare(
            `SELECT * FROM antigravity_run_logs WHERE user_id = ? AND (? = '' OR engine_id = ?)
             ORDER BY created_at DESC LIMIT ?`,
          )
          .all(cleanId, engineId, engineId, safeLimit) as Array<Record<string, any>>)
      : (this.sqlite.db
          .prepare('SELECT * FROM antigravity_run_logs ORDER BY created_at DESC LIMIT ?')
          .all(safeLimit) as Array<Record<string, any>>);

    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      feature: String(r.feature || 'general'),
      engineId: String(r.engine_id || 'antigravity'),
      engineName: String(r.engine_name || 'Antigravity'),
      costUsd: r.cost_usd === null || r.cost_usd === undefined ? undefined : Number(r.cost_usd),
      requestedModel: String(r.requested_model || '') || undefined,
      upstream: String(r.upstream || '') || undefined,
      adjustments: String(r.adjustments || '') || undefined,
      fallbackFrom: String(r.fallback_from || '') || undefined,
      model: String(r.model || ''),
      effort: String(r.effort || ''),
      status: (r.status as AntigravityRunLogItem['status']) || 'success',
      durationMs: Number(r.duration_ms || 0),
      inputTokens: Number(r.input_tokens || 0),
      outputTokens: Number(r.output_tokens || 0),
      thinkingTokens: Number(r.thinking_tokens || 0),
      cacheReadTokens: Number(r.cache_read_tokens || 0),
      errorMessage: r.error_message ? String(r.error_message) : undefined,
      createdAt: String(r.created_at),
    }));
  }

  deleteUserData(userId: string): { configsRemoved: number; logsRemoved: number } {
    const cleanId = String(userId || '').trim();
    if (!cleanId) return { configsRemoved: 0, logsRemoved: 0 };
    const cfg = this.sqlite.db
      .prepare('DELETE FROM antigravity_config WHERE user_id = ?')
      .run(cleanId);
    const logs = this.sqlite.db
      .prepare('DELETE FROM antigravity_run_logs WHERE user_id = ?')
      .run(cleanId);
    return {
      configsRemoved: Number(cfg.changes || 0),
      logsRemoved: Number(logs.changes || 0),
    };
  }

  private upsertRow(userId: string, config: AntigravityConfig): void {
    this.sqlite.db
      .prepare(
        `INSERT INTO antigravity_config (
          user_id, model, effort, agent, mode, tool_permission,
          sandbox, disable_slash_commands, use_g1_credits, verbosity,
          print_timeout_sec, system_instructions, sync_cli_settings,
          extra_settings_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          model = excluded.model,
          effort = excluded.effort,
          agent = excluded.agent,
          mode = excluded.mode,
          tool_permission = excluded.tool_permission,
          sandbox = excluded.sandbox,
          disable_slash_commands = excluded.disable_slash_commands,
          use_g1_credits = excluded.use_g1_credits,
          verbosity = excluded.verbosity,
          print_timeout_sec = excluded.print_timeout_sec,
          system_instructions = excluded.system_instructions,
          sync_cli_settings = excluded.sync_cli_settings,
          extra_settings_json = excluded.extra_settings_json,
          updated_at = excluded.updated_at`,
      )
      .run(
        userId,
        config.model,
        config.effort,
        config.agent,
        config.mode,
        config.toolPermission,
        config.sandbox ? 1 : 0,
        config.disableSlashCommands ? 1 : 0,
        config.useG1Credits ? 1 : 0,
        config.verbosity,
        config.printTimeoutSec,
        config.systemInstructions,
        config.syncCliSettings ? 1 : 0,
        JSON.stringify(config.extraSettings || {}),
        config.updatedAt,
      );
  }

  private sanitizeConfig(userId: string, input: Partial<AntigravityConfig>): AntigravityConfig {
    const mode = VALID_MODES.has(input.mode as AntigravityExecutionMode)
      ? (input.mode as AntigravityExecutionMode)
      : '';
    const toolPermission = VALID_PERMISSIONS.has(input.toolPermission as AntigravityToolPermission)
      ? (input.toolPermission as AntigravityToolPermission)
      : 'strict';
    const verbosity = VALID_VERBOSITIES.has(input.verbosity as AntigravityVerbosity)
      ? (input.verbosity as AntigravityVerbosity)
      : 'low';
    const effort = VALID_EFFORTS.has(String(input.effort || '').toLowerCase() as AntigravityEffort)
      ? (String(input.effort || '').toLowerCase() as AntigravityEffort)
      : '';
    const printTimeoutSec = Math.max(15, Math.min(600, Number(input.printTimeoutSec) || 120));

    return {
      userId,
      model: String(input.model || '').trim().slice(0, 120),
      effort,
      agent: String(input.agent || '').trim().slice(0, 120),
      mode,
      toolPermission,
      sandbox: Boolean(input.sandbox),
      disableSlashCommands: input.disableSlashCommands !== undefined ? Boolean(input.disableSlashCommands) : true,
      useG1Credits: Boolean(input.useG1Credits),
      verbosity,
      printTimeoutSec,
      systemInstructions: String(input.systemInstructions || '').trim().slice(0, 4000),
      syncCliSettings: input.syncCliSettings !== undefined ? Boolean(input.syncCliSettings) : true,
      extraSettings:
        input.extraSettings && typeof input.extraSettings === 'object' && !Array.isArray(input.extraSettings)
          ? input.extraSettings
          : {},
      updatedAt: new Date().toISOString(),
    };
  }

  private mapConfigRow(row: Record<string, any>): AntigravityConfig {
    let extraSettings: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(String(row.extra_settings_json || '{}'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        extraSettings = parsed;
      }
    } catch {
      extraSettings = {};
    }

    return {
      userId: String(row.user_id),
      model: String(row.model || ''),
      effort: (String(row.effort || '') as AntigravityEffort) || '',
      agent: String(row.agent || ''),
      mode: (String(row.mode || '') as AntigravityExecutionMode) || '',
      toolPermission: (String(row.tool_permission || 'strict') as AntigravityToolPermission) || 'strict',
      sandbox: Boolean(row.sandbox),
      disableSlashCommands: row.disable_slash_commands !== undefined ? Boolean(row.disable_slash_commands) : true,
      useG1Credits: Boolean(row.use_g1_credits),
      verbosity: (String(row.verbosity || 'low') as AntigravityVerbosity) || 'low',
      printTimeoutSec: Number(row.print_timeout_sec || 120),
      systemInstructions: String(row.system_instructions || ''),
      syncCliSettings: row.sync_cli_settings !== undefined ? Boolean(row.sync_cli_settings) : true,
      extraSettings,
      updatedAt: String(row.updated_at || new Date().toISOString()),
    };
  }
}
