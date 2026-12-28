/** Agents run a program installed on this machine; `api` engines call a link directly. */
export type AiAgentKind = 'antigravity' | 'claude-code' | 'codex' | 'opencode';
export type AiEngineKind = AiAgentKind | 'api';

/** The four request shapes that nearly every AI provider speaks. */
export type AiWireFormat = 'openai-chat' | 'openai-responses' | 'anthropic' | 'gemini';

export type AiAuthStyle = 'bearer' | 'x-api-key' | 'x-goog-api-key' | 'api-key' | 'none';

/** `custom` keeps each engine's own effort; the others pick the closest level a model offers. */
export type AiSpeed = 'fast' | 'balanced' | 'deep' | 'custom';

export type AiEngineState = 'ready' | 'needs-login' | 'needs-setup' | 'missing' | 'incompatible' | 'checking';

export type AiErrorCode =
  | 'auth'
  | 'quota'
  | 'rate_limit'
  | 'overloaded'
  | 'model'
  | 'bad_request'
  | 'context'
  | 'timeout'
  | 'network'
  | 'refused'
  | 'empty'
  | 'unavailable'
  | 'unsupported'
  | 'cancelled'
  | 'unknown';

export interface AiImage {
  mimeType: string;
  /** Base64 payload without data URI prefix. */
  base64: string;
}

export interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: AiImage[];
}

/** Engine-neutral request. Structurally identical to the request every feature already sends. */
export interface AiEngineRequest {
  systemPrompt: string;
  userPrompt?: string;
  messages?: AiMessage[];
  images?: AiImage[];
  youtubeUrl?: string;
  json?: boolean;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  feature?: string;
  /** Denies every tool for this call. Use whenever the prompt carries user-written text. */
  textOnly?: boolean;
  onDelta?: (chunk: string) => void;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
}

export interface AiEngineResult {
  content: string;
  structuredOutput?: unknown;
  modelUsed: string;
  effortUsed: string;
  durationMs: number;
  usage: AiUsage;
  costUsd?: number;
}

export interface AiModelInfo {
  id: string;
  name: string;
  /** Effort levels in ascending order. Empty when the model has no adjustable effort. */
  efforts: string[];
  /** The model can switch reasoning off entirely. */
  reasoningToggle?: boolean;
  /** Older reasoning models that take a token budget instead of an effort level. */
  reasoningBudget?: boolean;
  reasoning?: boolean;
  vision?: boolean;
  structuredOutput?: boolean;
  temperature?: boolean;
  contextTokens?: number;
  maxOutputTokens?: number;
  costInput?: number;
  costOutput?: number;
  /** Independent quality score, where the provider publishes one. Only used to pick a good default. */
  quality?: number;
  releaseDate?: string;
  status?: string;
  /** Set when this model must be reached through another format or link than its connection. */
  format?: AiWireFormat;
  baseUrl?: string;
  /** Always points at the newest model of its family. */
  alias?: boolean;
  recommended?: boolean;
}

export interface AiEngineProfile {
  userId: string;
  /** `claude-code`, `codex`, `opencode`, or `api_…` for a connection. */
  engineId: string;
  kind: Exclude<AiEngineKind, 'antigravity'>;
  label: string;
  providerId: string;
  baseUrl: string;
  format: AiWireFormat;
  authStyle: AiAuthStyle;
  keyMask: string;
  hasKey: boolean;
  /** Saved from this computer for a private or loopback address. */
  allowPrivate: boolean;
  settings: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface AiRoute {
  engineId: string;
  /** Overrides the global speed for this feature only. */
  speed?: AiSpeed | '';
}

export interface AiEngineUserState {
  activeEngineId: string;
  speed: AiSpeed;
  fallback: string[];
  routes: Record<string, AiRoute>;
  updatedAt: string;
}

export interface AiSettingField {
  key: string;
  label: string;
  help?: string;
  group: 'model' | 'answers' | 'tools' | 'limits' | 'connection' | 'advanced';
  type: 'model' | 'effort' | 'select' | 'toggle' | 'number' | 'text' | 'textarea' | 'json' | 'connection';
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  default: string | number | boolean;
}

export interface AiEngineCard {
  id: string;
  kind: AiEngineKind;
  name: string;
  /** Second line on the card: provider host for links, version for agents. */
  detail: string;
  state: AiEngineState;
  stateText: string;
  /** What the person can do when the engine is not ready. */
  fixText?: string;
  fixCommand?: string;
  /** Why the newest request failed, until one succeeds or the settings change. */
  lastError?: string;
  model: string;
  modelLabel: string;
  effort: string;
  active: boolean;
  usedBy: string[];
  providerId?: string;
  baseUrl?: string;
  format?: AiWireFormat;
  keyMask?: string;
}

/** An engine chosen for one call, with everything needed to run it. */
export interface AiPlannedEngine {
  id: string;
  kind: AiEngineKind;
  name: string;
  speed: AiSpeed;
  profile?: AiEngineProfile;
}

export class AiEngineError extends Error {
  constructor(
    message: string,
    readonly code: AiErrorCode,
    readonly status = 0,
    readonly retryAfterMs = 0,
  ) {
    super(message);
    this.name = code === 'cancelled' ? 'AbortError' : 'AiEngineError';
  }
}

export function emptyUsage(): AiUsage {
  return { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cacheReadTokens: 0, totalTokens: 0 };
}
