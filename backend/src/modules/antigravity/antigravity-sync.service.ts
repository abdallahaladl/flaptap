import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AntigravityCliRunner } from './antigravity-cli.runner';
import {
  AntigravityAgentInfo,
  AntigravityConfig,
  AntigravityDynamicSchemaField,
  AntigravityFlatModel,
  AntigravityMcpServer,
  AntigravityCatalogSnapshot,
  AntigravityModelFamily,
  AntigravityPluginInfo,
  AntigravityQuotaItem,
} from './antigravity.types';

const SCHEMA_URL = 'https://antigravity.google/schemas/v1/settings.json';
const CATALOG_TTL_MS = 10 * 60 * 1000;
const USAGE_TTL_MS = 2 * 60 * 1000;

/**
 * Keys managed directly by dedicated first-class Flaptap Control Center controls
 * or terminal-only TUI keys that have no effect in headless execution.
 */
const EXCLUDED_DYNAMIC_SCHEMA_KEYS = new Set([
  '$schema',
  'agentMode',
  'toolPermission',
  'enableTerminalSandbox',
  'disableSlashCommands',
  'useG1Credits',
  'verbosity',
  'model',
  'modelProvider',
  'customModelsConfig',
  'altScreenMode',
  'clearScrollbackOnResize',
  'colorScheme',
  'copyOnSelect',
  'editor',
  'editorMode',
  'hideActiveItems',
  'pickerGrouping',
  'runningLightSpeed',
  'showFeedbackSurvey',
  'showTips',
  'statusLine',
  'title',
  'trustedWorkspaces',
  'useTerminalCursor',
  'vimInsertFirst',
  'gcp',
  'hooks',
  'enableTelemetry',
  'permissions',
  'sandboxProxy',
]);

const FALLBACK_DYNAMIC_FIELDS: AntigravityDynamicSchemaField[] = [
  {
    key: 'allowNonWorkspaceAccess',
    type: 'boolean',
    title: 'Allow Non-Workspace Access',
    description: 'Allow reading files outside the isolated runtime directory when explicitly requested.',
    defaultValue: false,
  },
  {
    key: 'artifactReviewPolicy',
    type: 'string',
    title: 'Artifact Review Policy',
    description: 'Controls whether the agent waits for review on artifacts.',
    defaultValue: 'always-proceed',
    enumValues: ['asks-for-review', 'agent-decides', 'always-proceed'],
  },
  {
    key: 'queuedMessages',
    type: 'string',
    title: 'Queued Messages Behavior',
    description: 'Controls how concurrent messages are handled during active execution.',
    defaultValue: 'queue',
    enumValues: ['queue', 'send-immediately'],
  },
  {
    key: 'historySize',
    type: 'integer',
    title: 'CLI History Size',
    description: 'Number of prompt history entries retained on disk (-1 unlimited, 0 disabled).',
    defaultValue: 2000,
    minimum: -1,
  },
];

export function extractDynamicSchemaFields(schemaJson: any): AntigravityDynamicSchemaField[] {
  const props = schemaJson?.properties;
  if (!props || typeof props !== 'object') return FALLBACK_DYNAMIC_FIELDS;

  const fields: AntigravityDynamicSchemaField[] = [];
  for (const [key, rawDef] of Object.entries(props)) {
    if (EXCLUDED_DYNAMIC_SCHEMA_KEYS.has(key)) continue;
    const def = rawDef as Record<string, any>;
    if (!def || typeof def !== 'object' || def.deprecated) continue;
    if (def.$ref || def.anyOf) continue;
    const t = def.type;
    if (t !== 'boolean' && t !== 'string' && t !== 'integer') continue;

    fields.push({
      key,
      type: t,
      title: humanizeSchemaKey(key),
      description: String(def.description || '').replace(/\s+\/config:.*$/i, '').trim(),
      defaultValue: def.default !== undefined ? def.default : t === 'boolean' ? false : t === 'integer' ? 0 : '',
      enumValues: Array.isArray(def.enum) ? def.enum.map(String) : undefined,
      minimum: typeof def.minimum === 'number' ? def.minimum : undefined,
    });
  }

  return fields.length > 0 ? fields.sort((a, b) => a.title.localeCompare(b.title)) : FALLBACK_DYNAMIC_FIELDS;
}

function humanizeSchemaKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

@Injectable()
export class AntigravitySyncService {
  private readonly logger = new Logger(AntigravitySyncService.name);
  private catalogCache: {
    expiresAt: number;
    fetchedAt: string;
    cliAvailable: boolean;
    cliVersion: string;
    families: AntigravityModelFamily[];
    models: AntigravityFlatModel[];
    agents: AntigravityAgentInfo[];
    schemaFields: AntigravityDynamicSchemaField[];
    schemaSource: 'live' | 'fallback';
    warnings: string[];
  } | null = null;
  private usageCache: { expiresAt: number; quota: AntigravityQuotaItem[]; warning?: string } | null = null;
  private ecosystemCache: {
    expiresAt: number;
    fetchedAt: string;
    mcpServers: AntigravityMcpServer[];
    plugins: AntigravityPluginInfo[];
    changelog: string;
    warnings: string[];
  } | null = null;

  constructor(private readonly runner: AntigravityCliRunner) {}

  invalidateAll(): void {
    this.catalogCache = null;
    this.usageCache = null;
    this.ecosystemCache = null;
  }

  /** The model list if it is already loaded; never starts the program. */
  peekCatalog(): Pick<AntigravityCatalogSnapshot, 'families' | 'models' | 'cliVersion'> | null {
    return this.catalogCache;
  }

  async getCatalog(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.catalogCache && this.catalogCache.expiresAt > now) {
      const quota = await this.getUsage(false);
      return { ...this.catalogCache, quota: quota.items };
    }

    const warnings: string[] = [];
    const ver = await this.runner.getVersion();
    let families: AntigravityModelFamily[] = [];
    let models: AntigravityFlatModel[] = [];
    let agents: AntigravityAgentInfo[] = [];

    if (ver.available) {
      const [modelsRes, agentsRes] = await Promise.allSettled([
        this.runner.listModels(),
        this.runner.listAgents(),
      ]);
      if (modelsRes.status === 'fulfilled') {
        families = modelsRes.value.families;
        models = modelsRes.value.models;
      } else {
        warnings.push(`Could not list Antigravity models: ${modelsRes.reason?.message || modelsRes.reason}`);
      }
      if (agentsRes.status === 'fulfilled') {
        agents = agentsRes.value;
      } else {
        warnings.push(`Could not list custom agents: ${agentsRes.reason?.message || agentsRes.reason}`);
      }
    } else if (ver.error) {
      warnings.push(ver.error);
    }

    const schemaRes = await this.fetchLiveSchema();
    const fetchedAt = new Date().toISOString();
    this.catalogCache = {
      expiresAt: now + CATALOG_TTL_MS,
      fetchedAt,
      cliAvailable: ver.available,
      cliVersion: ver.version,
      families,
      models,
      agents,
      schemaFields: schemaRes.fields,
      schemaSource: schemaRes.source,
      warnings,
    };

    const quota = await this.getUsage(forceRefresh);
    if (quota.warning) {
      warnings.push(quota.warning);
    }

    return {
      ...this.catalogCache,
      quota: quota.items,
    };
  }

  async getUsage(forceRefresh = false): Promise<{ items: AntigravityQuotaItem[]; warning?: string }> {
    const now = Date.now();
    if (!forceRefresh && this.usageCache && this.usageCache.expiresAt > now) {
      return { items: this.usageCache.quota, warning: this.usageCache.warning };
    }
    try {
      const items = await this.runner.getUsage();
      this.usageCache = { expiresAt: now + USAGE_TTL_MS, quota: items };
      return { items };
    } catch (err: any) {
      const warning = `Could not fetch Antigravity quota: ${err?.message || err}`;
      this.usageCache = { expiresAt: now + 30000, quota: [], warning };
      return { items: [], warning };
    }
  }

  async getEcosystem(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.ecosystemCache && this.ecosystemCache.expiresAt > now) {
      return this.ecosystemCache;
    }

    const warnings: string[] = [];
    const [mcpRes, pluginRes, changelogRes] = await Promise.allSettled([
      this.runner.listMcpServers(),
      this.runner.listPlugins(),
      this.runner.getChangelog(),
    ]);

    const mcpServers = mcpRes.status === 'fulfilled' ? mcpRes.value : [];
    if (mcpRes.status === 'rejected') warnings.push(`MCP check failed: ${mcpRes.reason?.message || mcpRes.reason}`);

    const plugins = pluginRes.status === 'fulfilled' ? pluginRes.value : [];
    if (pluginRes.status === 'rejected') warnings.push(`Plugins check failed: ${pluginRes.reason?.message || pluginRes.reason}`);

    const changelog = changelogRes.status === 'fulfilled' ? changelogRes.value : '';
    if (changelogRes.status === 'rejected') warnings.push(`Changelog unavailable: ${changelogRes.reason?.message || changelogRes.reason}`);

    this.ecosystemCache = {
      expiresAt: now + CATALOG_TTL_MS,
      fetchedAt: new Date().toISOString(),
      mcpServers,
      plugins,
      changelog,
      warnings,
    };
    return this.ecosystemCache;
  }

  private async fetchLiveSchema(): Promise<{
    fields: AntigravityDynamicSchemaField[];
    source: 'live' | 'fallback';
  }> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(SCHEMA_URL, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return {
        fields: extractDynamicSchemaFields(json),
        source: 'live',
      };
    } catch {
      return {
        fields: FALLBACK_DYNAMIC_FIELDS,
        source: 'fallback',
      };
    }
  }

  getCliSettingsPath(): string {
    return path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');
  }

  syncToCliSettingsFile(config: AntigravityConfig): void {
    if (!config.syncCliSettings) return;
    const filePath = this.getCliSettingsPath();
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      let current: Record<string, unknown> = {};
      if (fs.existsSync(filePath)) {
        try {
          current = JSON.parse(fs.readFileSync(filePath, 'utf-8')) || {};
        } catch {
          current = {};
        }
      }

      const next: Record<string, unknown> = {
        ...current,
        ...(config.extraSettings || {}),
        toolPermission: config.toolPermission,
        enableTerminalSandbox: Boolean(config.sandbox),
        disableSlashCommands: Boolean(config.disableSlashCommands),
        useG1Credits: Boolean(config.useG1Credits),
        verbosity: config.verbosity,
      };
      if (config.mode) next.agentMode = config.mode;
      else delete next.agentMode;

      const tmpPath = `${filePath}.tmp-${process.pid}`;
      fs.writeFileSync(tmpPath, `${JSON.stringify(next, null, 2)}\n`, 'utf-8');
      fs.renameSync(tmpPath, filePath);
    } catch (err: any) {
      this.logger.warn(`Failed to mirror settings to ${filePath}: ${err?.message || err}`);
    }
  }
}
