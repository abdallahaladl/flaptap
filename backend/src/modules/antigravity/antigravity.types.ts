export type AntigravityExecutionMode = '' | 'auto' | 'accept-edits' | 'plan';

export type AntigravityToolPermission =
  | 'strict'
  | 'request-review'
  | 'proceed-in-sandbox'
  | 'always-proceed';

export type AntigravityVerbosity = 'low' | 'medium' | 'high';

export type AntigravityEffort = '' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AntigravityConfig {
  userId: string;
  model: string;
  effort: AntigravityEffort;
  agent: string;
  mode: AntigravityExecutionMode;
  toolPermission: AntigravityToolPermission;
  sandbox: boolean;
  disableSlashCommands: boolean;
  useG1Credits: boolean;
  verbosity: AntigravityVerbosity;
  printTimeoutSec: number;
  systemInstructions: string;
  syncCliSettings: boolean;
  extraSettings: Record<string, unknown>;
  updatedAt: string;
}

export interface AntigravityModelVariant {
  slug: string;
  label: string;
  effort: string;
  tierLabel: string;
}

export interface AntigravityModelFamily {
  id: string;
  name: string;
  category: 'reasoning' | 'orchestrator';
  supportsEffort: boolean;
  efforts: string[];
  defaultSlug: string;
  variants: AntigravityModelVariant[];
}

export interface AntigravityFlatModel {
  slug: string;
  label: string;
  familyId: string;
  familyName: string;
  category: 'reasoning' | 'orchestrator';
  effort: string;
}

export interface AntigravityQuotaItem {
  category: string;
  bucket: string;
  remainingPercent: number | null;
  statusText: string;
  resetAt: string;
  disabled: boolean;
}

export interface AntigravityAgentInfo {
  name: string;
  description: string;
  scope: string;
}

export interface AntigravityMcpServer {
  name: string;
  type: string;
  status: string;
  enabled: boolean;
  target: string;
}

export interface AntigravityPluginInfo {
  name: string;
  version: string;
  status: string;
  enabled: boolean;
  description: string;
}

export interface AntigravityDynamicSchemaField {
  key: string;
  type: 'boolean' | 'string' | 'integer';
  title: string;
  description: string;
  defaultValue: unknown;
  enumValues?: string[];
  minimum?: number;
}

export interface AntigravityImageAttachment {
  mimeType: string;
  /** Base64 payload without data URI prefix. */
  base64: string;
}

export interface AntigravityChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: AntigravityImageAttachment[];
}

export interface AntigravityChatRequest {
  systemPrompt: string;
  userPrompt?: string;
  messages?: AntigravityChatMessage[];
  images?: AntigravityImageAttachment[];
  youtubeUrl?: string;
  json?: boolean;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  feature?: string;
  /** Denies every agent tool for this call. Use whenever the prompt carries user-written text. */
  textOnly?: boolean;
  onDelta?: (chunk: string) => void;
  /** Runs on this engine only, ignoring the person's choice and backups. Used by engine tests. */
  engineId?: string;
}

export interface AntigravityTokenUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
}

export interface AntigravityChatResponse {
  content: string;
  structuredOutput?: unknown;
  modelUsed: string;
  /** Set when the provider named another model than the one that was asked for. */
  modelRequested?: string;
  /** The company that ran the model, when a router says so. */
  upstream?: string;
  /** Settings the provider refused, in words. */
  adjustments?: string[];
  /** The engine that failed before this backup answered. */
  fallbackFrom?: string;
  providerName: string;
  engineId?: string;
  effortUsed: string;
  conversationId?: string;
  durationMs: number;
  usage?: AntigravityTokenUsage;
  costUsd?: number;
}

export interface AntigravityRunLogItem {
  id: string;
  userId: string;
  feature: string;
  engineId?: string;
  engineName?: string;
  model: string;
  effort: string;
  status: 'success' | 'error' | 'cancelled';
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  costUsd?: number;
  requestedModel?: string;
  upstream?: string;
  adjustments?: string;
  fallbackFrom?: string;
  errorMessage?: string;
  createdAt: string;
}

export interface AntigravityStatusSnapshot {
  configured: boolean;
  cliAvailable: boolean;
  cliPath: string;
  cliVersion: string;
  engine: 'Google Antigravity';
  activeModel: string;
  activeModelLabel: string;
  activeEffort: string;
  activeMode: string;
  activeAgent: string;
  toolPermission: AntigravityToolPermission;
  sandbox: boolean;
  useG1Credits: boolean;
  lastSyncedAt: string;
  error?: string;
}

export interface AntigravityCatalogSnapshot {
  fetchedAt: string;
  cliAvailable: boolean;
  cliVersion: string;
  families: AntigravityModelFamily[];
  models: AntigravityFlatModel[];
  quota: AntigravityQuotaItem[];
  agents: AntigravityAgentInfo[];
  schemaFields: AntigravityDynamicSchemaField[];
  schemaSource: 'live' | 'fallback';
  warnings: string[];
}

export interface AntigravityEcosystemSnapshot {
  fetchedAt: string;
  mcpServers: AntigravityMcpServer[];
  plugins: AntigravityPluginInfo[];
  changelog: string;
  warnings: string[];
}
