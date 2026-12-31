import { Injectable } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AiEngineProfile, AiEngineUserState, AiLastAnswer, AiModelChange, AiModelInfo, AiSpeed } from './ai-engines.types';
import { decryptSecret, encryptSecret, maskSecret } from './ai-engines.vault';

export const DEFAULT_ENGINE_ID = 'antigravity';

export interface ModelSnapshot {
  /** The settings the list was read with. Another address or key means another list. */
  stamp: string;
  models: AiModelInfo[];
  changes: AiModelChange[];
  syncedAt: string;
}

function parse<T>(raw: unknown, fallback: T): T {
  try {
    const value = JSON.parse(String(raw || ''));
    return value && typeof value === 'object' ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

@Injectable()
export class AiEnginesRepository {
  constructor(private readonly sqlite: SqliteService) {}

  /** Whether this person ever picked an engine themselves. */
  hasChosen(userId: string | null | undefined): boolean {
    return Boolean(userId && this.sqlite.db.prepare('SELECT 1 FROM ai_engine_state WHERE user_id = ?').get(userId));
  }

  getState(userId: string | null | undefined): AiEngineUserState {
    const row = userId
      ? (this.sqlite.db.prepare('SELECT * FROM ai_engine_state WHERE user_id = ?').get(userId) as any)
      : undefined;
    return {
      activeEngineId: String(row?.active_engine_id || DEFAULT_ENGINE_ID),
      speed: (row?.speed || 'custom') as AiSpeed,
      fallback: parse<string[]>(row?.fallback_json, []),
      routes: parse<AiEngineUserState['routes']>(row?.routes_json, {}),
      updatedAt: String(row?.updated_at || ''),
    };
  }

  saveState(userId: string, patch: Partial<AiEngineUserState>): AiEngineUserState {
    const next = { ...this.getState(userId), ...patch, updatedAt: new Date().toISOString() };
    this.sqlite.db
      .prepare(
        `INSERT INTO ai_engine_state (user_id, active_engine_id, speed, fallback_json, routes_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           active_engine_id = excluded.active_engine_id, speed = excluded.speed,
           fallback_json = excluded.fallback_json, routes_json = excluded.routes_json, updated_at = excluded.updated_at`,
      )
      .run(userId, next.activeEngineId, next.speed, JSON.stringify(next.fallback), JSON.stringify(next.routes), next.updatedAt);
    return next;
  }

  listProfiles(userId: string | null | undefined): AiEngineProfile[] {
    if (!userId) return [];
    const rows = this.sqlite.db
      .prepare('SELECT * FROM ai_engine_profiles WHERE user_id = ? ORDER BY created_at ASC')
      .all(userId) as any[];
    return rows.map((r) => this.map(r));
  }

  getProfile(userId: string | null | undefined, engineId: string): AiEngineProfile | null {
    if (!userId) return null;
    const row = this.sqlite.db
      .prepare('SELECT * FROM ai_engine_profiles WHERE user_id = ? AND engine_id = ?')
      .get(userId, engineId) as any;
    return row ? this.map(row) : null;
  }

  /** `apiKey` undefined keeps the saved key; an empty string removes it. */
  saveProfile(profile: Omit<AiEngineProfile, 'keyMask' | 'hasKey' | 'createdAt' | 'updatedAt'>, apiKey?: string): AiEngineProfile {
    const now = new Date().toISOString();
    const old = this.sqlite.db
      .prepare('SELECT secret_enc, secret_mask, created_at FROM ai_engine_profiles WHERE user_id = ? AND engine_id = ?')
      .get(profile.userId, profile.engineId) as any;
    const secret = apiKey === undefined ? old?.secret_enc || '' : apiKey ? encryptSecret(apiKey, this.sqlite.dbPath) : '';
    const mask = apiKey === undefined ? old?.secret_mask || '' : maskSecret(apiKey);
    this.sqlite.db
      .prepare(
        `INSERT INTO ai_engine_profiles (
           user_id, engine_id, kind, label, provider_id, base_url, format, auth_style,
           secret_enc, secret_mask, allow_private, settings_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, engine_id) DO UPDATE SET
           label = excluded.label, provider_id = excluded.provider_id, base_url = excluded.base_url,
           format = excluded.format, auth_style = excluded.auth_style, secret_enc = excluded.secret_enc,
           secret_mask = excluded.secret_mask, allow_private = excluded.allow_private,
           settings_json = excluded.settings_json, updated_at = excluded.updated_at`,
      )
      .run(
        profile.userId, profile.engineId, profile.kind, profile.label, profile.providerId, profile.baseUrl,
        profile.format, profile.authStyle, secret, mask, profile.allowPrivate ? 1 : 0,
        JSON.stringify(profile.settings || {}), old?.created_at || now, now,
      );
    return this.getProfile(profile.userId, profile.engineId)!;
  }

  readKey(userId: string, engineId: string): string {
    const row = this.sqlite.db
      .prepare('SELECT secret_enc FROM ai_engine_profiles WHERE user_id = ? AND engine_id = ?')
      .get(userId, engineId) as any;
    return row?.secret_enc ? decryptSecret(row.secret_enc, this.sqlite.dbPath) : '';
  }

  /** The newest request's error, unless it succeeded, is a day old, or came before `since`. */
  lastError(userId: string, engineId: string, since = ''): string | undefined {
    const row = this.sqlite.db
      .prepare(
        `SELECT status, error_message, created_at FROM antigravity_run_logs
         WHERE user_id = ? AND engine_id = ? AND status IN ('success', 'error') ORDER BY created_at DESC LIMIT 1`,
      )
      .get(userId, engineId) as any;
    const recent = row && Date.now() - Date.parse(row.created_at) < 86_400_000 && row.created_at > since;
    return recent && row.status === 'error' ? String(row.error_message || 'It did not answer.') : undefined;
  }

  /** What the newest successful request of an engine reported about itself. */
  lastAnswer(userId: string, engineId: string): AiLastAnswer | undefined {
    const row = this.sqlite.db
      .prepare(
        `SELECT model, requested_model, upstream, effort, created_at FROM antigravity_run_logs
         WHERE user_id = ? AND engine_id = ? AND status = 'success' ORDER BY created_at DESC LIMIT 1`,
      )
      .get(userId, engineId) as any;
    return row
      ? {
          model: String(row.model), requested: String(row.requested_model || '') || undefined,
          upstream: String(row.upstream || '') || undefined, effort: String(row.effort || ''), at: String(row.created_at),
        }
      : undefined;
  }

  /** Agents share one list, saved under an empty user. */
  readSnapshot(userId: string, engineId: string): ModelSnapshot | null {
    const row = this.sqlite.db
      .prepare('SELECT * FROM ai_model_snapshots WHERE user_id = ? AND engine_id = ?')
      .get(userId, engineId) as any;
    return row
      ? { stamp: String(row.stamp), models: parse(row.models_json, []), changes: parse(row.changes_json, []), syncedAt: String(row.synced_at) }
      : null;
  }

  saveSnapshot(userId: string, engineId: string, snap: ModelSnapshot): void {
    this.sqlite.db
      .prepare(
        `INSERT INTO ai_model_snapshots (user_id, engine_id, stamp, models_json, changes_json, synced_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, engine_id) DO UPDATE SET stamp = excluded.stamp, models_json = excluded.models_json,
           changes_json = excluded.changes_json, synced_at = excluded.synced_at`,
      )
      .run(userId, engineId, snap.stamp, JSON.stringify(snap.models), JSON.stringify(snap.changes), snap.syncedAt);
  }

  /** Every saved link of everyone, for the background refresh. */
  listAllConnections(): AiEngineProfile[] {
    return (this.sqlite.db.prepare("SELECT * FROM ai_engine_profiles WHERE kind = 'api' ORDER BY updated_at DESC").all() as any[]).map((r) => this.map(r));
  }

  deleteProfile(userId: string, engineId: string): boolean {
    const res = this.sqlite.db
      .prepare('DELETE FROM ai_engine_profiles WHERE user_id = ? AND engine_id = ?')
      .run(userId, engineId);
    this.sqlite.db.prepare('DELETE FROM ai_model_snapshots WHERE user_id = ? AND engine_id = ?').run(userId, engineId);
    return Number(res.changes) > 0;
  }

  deleteUserData(userId: string): number {
    const profiles = this.sqlite.db.prepare('DELETE FROM ai_engine_profiles WHERE user_id = ?').run(userId);
    this.sqlite.db.prepare('DELETE FROM ai_model_snapshots WHERE user_id = ?').run(userId);
    const state = this.sqlite.db.prepare('DELETE FROM ai_engine_state WHERE user_id = ?').run(userId);
    return Number(profiles.changes) + Number(state.changes);
  }

  private map(row: any): AiEngineProfile {
    return {
      userId: String(row.user_id),
      engineId: String(row.engine_id),
      kind: row.kind,
      label: String(row.label || ''),
      providerId: String(row.provider_id || ''),
      baseUrl: String(row.base_url || ''),
      format: row.format || 'openai-chat',
      authStyle: row.auth_style || 'bearer',
      keyMask: String(row.secret_mask || ''),
      hasKey: Boolean(row.secret_enc),
      allowPrivate: Boolean(row.allow_private),
      settings: parse<Record<string, any>>(row.settings_json, {}),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }
}
