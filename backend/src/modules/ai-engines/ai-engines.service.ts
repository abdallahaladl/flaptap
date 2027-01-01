import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AGENT_NAMES, AiAgentsService, CliKind } from './ai-engines.agents.service';
import { AiCatalogService, pickDefaultModel, ProviderChange } from './ai-engines.catalog.service';
import { AiWorkLimits, DEFAULT_LIMITS } from '../../core/ai/request-planner';
import { compareModels, mergeChanges, whyGone } from './ai-engines.changes';
import { AiLinkDetectorService, DetectResult, FORMAT_NAMES } from './ai-engines.detector.service';
import { effortChoices, fitToFormat, resolveEffort } from './ai-engines.effort';
import { AiHttpService, ApiTarget } from './ai-engines.http.service';
import { normalizeBaseUrl, safeFetch } from './ai-engines.net';
import { AiEnginesRepository, DEFAULT_ENGINE_ID } from './ai-engines.repository';
import { cleanSettings, featureGroupFor, FEATURE_GROUPS, fieldsFor, parseJsonObject, SettingError, SPEEDS } from './ai-engines.settings';
import {
  AiAuthStyle,
  AiEngineCard,
  AiEngineError,
  AiEngineFacts,
  AiEngineProfile,
  AiEngineRequest,
  AiEngineResult,
  AiEngineUserState,
  AiModelChange,
  AiModelInfo,
  AiPlannedEngine,
  AiRoute,
  AiSettingField,
  AiSpeed,
  AiWireFormat,
} from './ai-engines.types';

export const CLI_KINDS: CliKind[] = ['claude-code', 'codex', 'opencode'];
const MAX_CONNECTIONS = 40;
const MODELS_TTL_MS = 10 * 60_000;
const MODELS_PATIENCE_MS = 3000;
const SYNC_EVERY_MS = 6 * 60 * 60_000;
const SYNC_CHECK_MS = 30 * 60_000;
/** Stands in when agents are off and no link is saved yet. */
export const NO_ENGINE_ID = 'none';
export const agentsAllowed = (): boolean => (process.env.FLAPTAP_AI_AGENTS || '').trim().toLowerCase() !== 'off';
const FORMATS: AiWireFormat[] = ['openai-chat', 'openai-responses', 'anthropic', 'gemini'];
const AUTH_STYLES: AiAuthStyle[] = ['bearer', 'x-api-key', 'x-goog-api-key', 'api-key', 'none'];
/** Which link formats each agent can run on. */
const AGENT_FORMATS: Record<CliKind, AiWireFormat[]> = {
  'claude-code': ['anthropic'],
  codex: ['openai-responses'],
  opencode: FORMATS,
};

export interface ConnectionInput {
  label?: string;
  providerId?: string;
  baseUrl?: string;
  format?: string;
  authStyle?: string;
  apiKey?: string;
  model?: string;
  settings?: Record<string, any>;
}

export interface EngineDetail {
  card: AiEngineCard;
  settings: Record<string, any>;
  fields: AiSettingField[];
  models: AiModelInfo[];
  modelsError: string;
  /** New, removed, renamed and changed models, newest first. */
  changes: AiModelChange[];
  connection?: Pick<AiEngineProfile, 'label' | 'providerId' | 'baseUrl' | 'format' | 'authStyle' | 'keyMask' | 'hasKey'>;
  /** Links this agent can run on. */
  usableConnections: Array<{ id: string; label: string }>;
}

function isCliKind(id: string): id is CliKind {
  return (CLI_KINDS as string[]).includes(id);
}

/** Chooses, configures and runs every engine other than Antigravity itself. */
@Injectable()
export class AiEnginesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiEnginesService.name);
  private readonly modelCache = new Map<string, { at: number; stamp: string; list: AiModelInfo[]; changes: AiModelChange[] }>();
  private readonly syncErrors = new Map<string, string>();
  private syncTimer?: NodeJS.Timeout;
  /** Set by Antigravity's own service, which owns that program. */
  antigravityInstalled: () => boolean = () => true;
  private readonly modelLoads = new Map<string, Promise<AiModelInfo[]>>();

  constructor(
    private readonly repo: AiEnginesRepository,
    private readonly catalog: AiCatalogService,
    private readonly http: AiHttpService,
    private readonly agents: AiAgentsService,
    private readonly detector: AiLinkDetectorService,
  ) {}

  // ----------------------------------------------------------- choosing

  getState(userId: string | null | undefined): AiEngineUserState {
    const state = this.repo.getState(userId);
    const exists = (id: string) => this.exists(userId, id);
    const chosen = this.repo.hasChosen(userId) && exists(state.activeEngineId);
    return {
      ...state,
      activeEngineId: chosen ? state.activeEngineId : this.startingEngine(userId),
      fallback: state.fallback.filter(exists),
      routes: Object.fromEntries(Object.entries(state.routes).filter(([, r]) => !r.engineId || exists(r.engineId))),
    };
  }

  /** Before anyone chooses: Antigravity where it is installed, otherwise the first link that is ready. */
  private startingEngine(userId: string | null | undefined): string {
    if (agentsAllowed() && this.antigravityInstalled()) return DEFAULT_ENGINE_ID;
    const link = this.repo.listProfiles(userId).find((p) => p.kind === 'api' && p.settings.model);
    return link?.engineId || (agentsAllowed() ? DEFAULT_ENGINE_ID : NO_ENGINE_ID);
  }

  private exists(userId: string | null | undefined, id: string): boolean {
    if (id === DEFAULT_ENGINE_ID || isCliKind(id)) return agentsAllowed();
    return Boolean(this.repo.getProfile(userId, id));
  }

  private planned(userId: string | null | undefined, id: string, speed: AiSpeed): AiPlannedEngine {
    if (id === DEFAULT_ENGINE_ID) return { id, kind: 'antigravity', name: AGENT_NAMES.antigravity, speed };
    if (id === NO_ENGINE_ID) return { id, kind: 'api', name: 'No AI engine', speed };
    const profile = this.profile(userId, id);
    return { id, kind: profile.kind, name: profile.label, speed, profile };
  }

  /** The saved profile, or the defaults for an agent that was never opened. */
  private profile(userId: string | null | undefined, id: string): AiEngineProfile {
    const saved = this.repo.getProfile(userId, id);
    if (saved) return isCliKind(id) ? { ...saved, label: AGENT_NAMES[id] } : saved;
    if (!isCliKind(id)) throw new NotFoundException('That engine is no longer saved.');
    return {
      userId: userId || '', engineId: id, kind: id, label: AGENT_NAMES[id], providerId: '', baseUrl: '',
      format: 'openai-chat', authStyle: 'bearer', keyMask: '', hasKey: false, allowPrivate: false,
      settings: cleanSettings(id, {}), createdAt: '', updatedAt: '',
    };
  }

  /** The engines to try for one request, in order. */
  plan(userId: string | null | undefined, feature: string, onlyEngineId?: string): AiPlannedEngine[] {
    const state = this.getState(userId);
    if (onlyEngineId) return [this.planned(userId, onlyEngineId, state.speed)];
    const route: AiRoute | undefined = state.routes[featureGroupFor(feature)];
    const first = route?.engineId || state.activeEngineId;
    const speed = (route?.speed || state.speed) as AiSpeed;
    return [...new Set([first, ...state.fallback])].map((id) => this.planned(userId, id, speed));
  }

  /** Quick answer for screens that only need to know whether AI is available. */
  looksReady(engine: AiPlannedEngine): boolean {
    if (engine.kind === 'api') return Boolean(engine.profile?.baseUrl && engine.profile.settings.model);
    return engine.kind === 'antigravity' ? true : this.agents.isInstalled(engine.kind);
  }

  /** What an engine is set to send, in the provider's own words, without asking anyone. */
  describe(engine: AiPlannedEngine): AiEngineFacts {
    const { kind, profile } = engine;
    const none: AiEngineFacts = { provider: engine.name, model: '', modelLabel: '', effort: '', effortSource: 'unknown', config: [] };
    if (kind === 'antigravity') return none;
    if (!profile) return { ...none, modelLabel: 'Add an API link' };
    const settings = profile.settings;
    const linkId = kind === 'api' ? '' : String(settings.connectionId || '');
    const link = linkId ? this.repo.getProfile(profile.userId, linkId) : null;
    const source = link || profile;
    const known = this.known(source);
    const list = source.kind === 'claude-code' ? this.agents.claudeModels() : known?.list || [];
    let model = String(source.settings.model || '');
    if (!model && kind !== 'api' && !link) model = this.agents.defaultModel(kind, list);
    const info = list.find((m) => m.id === model) || this.published(source, model);

    const own = String(settings.effort || '');
    let effort = '';
    let issue = known && model ? this.goneText(source, model, known) : undefined;
    try {
      effort = this.effort(engine, info, list);
    } catch (err: any) {
      issue = issue || err.message;
    }
    const adjustable = effortChoices(info).length > 0;
    const last = !model || info?.alias ? this.repo.lastAnswer(profile.userId, profile.engineId) : undefined;
    const provider = source.kind === 'api' ? this.catalog.provider(source.providerId)?.name || new URL(source.baseUrl).host : engine.name;
    return {
      provider: link ? `${engine.name} on ${provider}` : provider,
      model,
      modelLabel: info?.name || model || (kind === 'api' ? 'Choose a model' : `Chosen by ${engine.name}`),
      answersAs: last && (last.requested || '') === model ? last.model : undefined,
      effort,
      effortSource: effort ? (engine.speed === 'custom' ? 'own' : 'preset') : !info ? 'unknown' : adjustable ? 'default' : 'fixed',
      defaultEffort: info?.defaultEffort,
      config: this.configFacts(kind, settings),
      issue,
      expiresAt: info?.expiresAt,
    };
  }

  /** How much one request can carry on this engine, and how many may run at once. */
  workLimits(engine: AiPlannedEngine): AiWorkLimits {
    const profile = engine.profile;
    if (!profile) return DEFAULT_LIMITS;
    const { model } = this.describe(engine);
    const info = this.known(profile)?.list.find((m) => m.id === model) || this.published(profile, model);
    const scarce = profile.kind === 'api' && info?.costInput === 0 && info.costOutput === 0 && !profile.baseUrl.startsWith('http:');
    return {
      contextTokens: info?.contextTokens,
      maxOutputTokens: Number(profile.settings.maxOutputTokens) || info?.maxOutputTokens,
      // One place stays free, so a word someone clicks never waits behind a long extraction.
      parallel: scarce ? 2 : profile.kind === 'api' ? 4 : Math.max(1, (Number(profile.settings.maxParallel) || 6) - 1),
      scarce,
    };
  }

  /** Settings beside model and effort that change what is sent. */
  private configFacts(kind: AiPlannedEngine['kind'], settings: Record<string, any>): string[] {
    const set = (v: unknown) => v !== '' && v !== undefined && v !== null;
    const out: string[] = [];
    if (settings.webAccess === true) out.push('web search on');
    if (kind === 'api') {
      if (set(settings.temperature)) out.push(`temperature ${settings.temperature}`);
      if (set(settings.topP)) out.push(`top-p ${settings.topP}`);
      if (settings.jsonMode && settings.jsonMode !== 'auto') out.push(`structured answers: ${settings.jsonMode}`);
      if (settings.stream === false) out.push('streaming off');
      if (settings.refusalFallback === true) out.push('Anthropic may switch model on refusal');
      const extra = Object.keys(parseJsonObject(settings.extraBody) || {});
      if (extra.length) out.push(`extra fields: ${extra.join(', ')}`);
    }
    if (settings.fallbackModel) out.push(`backup model ${settings.fallbackModel}`);
    if (settings.verbosity) out.push(`answer length ${settings.verbosity}`);
    if (Number(settings.maxOutputTokens) > 0) out.push(`max ${settings.maxOutputTokens} output tokens`);
    return out;
  }

  /** The exact effort for a request. Throws when the person picked one the model does not have. */
  private effort(engine: AiPlannedEngine, info: AiModelInfo | undefined, list: AiModelInfo[] = []): string {
    const own = String(engine.profile?.settings.effort || '');
    if (!info && engine.kind !== 'api' && list.length > 0 && engine.speed !== 'custom') {
      // The program picks its own model, so only levels that every one of its models has are safe.
      const shared = list[0].efforts.filter((e) => list.every((m) => m.efforts.includes(e)));
      return resolveEffort(engine.speed, own, { id: '', name: '', efforts: shared });
    }
    return resolveEffort(engine.speed, own, info);
  }

  // ------------------------------------------------------------ running

  async run(engine: AiPlannedEngine, req: AiEngineRequest): Promise<AiEngineResult> {
    if (!engine.profile) throw new AiEngineError('No AI engine is set up yet. Add an API link on the AI Engines page.', 'unavailable');
    const profile = engine.profile;
    const settings = profile.settings;
    const timeoutMs = Math.max(Number(req.timeoutMs) || 0, (Number(settings.timeoutSec) || 90) * 1000);
    const hasImages = Boolean(req.images?.length || req.messages?.some((m) => m.images?.length));

    if (engine.kind !== 'api') {
      const kind = engine.kind as CliKind;
      // OpenCode has no default of its own that is worth waiting for, so its list is needed to pick one.
      const list = await this.modelsSoon(profile, !settings.model && kind === 'opencode');
      const model = String(settings.model || '') || this.agents.defaultModel(kind, list);
      const info = list.find((m) => m.id === model);
      if (hasImages && info?.vision === false) throw this.blind(engine.name, info.name);
      if (!settings.connectionId) this.assertOffered(profile, model);

      const linkId = String(settings.connectionId || '');
      if (linkId) {
        const link = this.repo.getProfile(profile.userId, linkId);
        if (!link) throw new AiEngineError(`${engine.name} is set to run on a link that was deleted. Choose another one.`, 'unavailable');
        const linkModel = await this.modelInfo(link, String(link.settings.model || ''));
        this.assertOffered(link, linkModel.id);
        const format = linkModel.format || link.format;
        if (!AGENT_FORMATS[kind].includes(format)) {
          throw new AiEngineError(`${engine.name} cannot run on ${link.label}, which uses the ${FORMAT_NAMES[format]} format.`, 'unsupported');
        }
        const target = this.target(link);
        return this.agents.run(kind, req, {
          model: linkModel.id,
          effort: this.effort(engine, linkModel),
          settings, timeoutMs,
          systemInstructions: String(settings.systemInstructions || ''),
          connection: { ...target, baseUrl: linkModel.baseUrl || target.baseUrl, format },
          connectionModel: linkModel,
        });
      }
      return this.agents.run(kind, req, {
        model,
        effort: this.effort(engine, info, list),
        settings, timeoutMs,
        systemInstructions: String(settings.systemInstructions || ''),
      });
    }

    const model = await this.modelInfo(profile, String(settings.model || ''));
    this.assertOffered(profile, model.id);
    const sees = settings.vision === 'on' || (settings.vision !== 'off' && model.vision !== false);
    if (hasImages && !sees) throw this.blind(engine.name, model.name);
    const optional = (v: unknown) => (v === '' || v === undefined || v === null ? undefined : Number(v));
    return this.http.run(this.target(profile), req, {
      model,
      effort: this.effort(engine, model),
      effortFixed: engine.speed === 'custom',
      temperature: optional(settings.temperature),
      topP: optional(settings.topP),
      maxOutputTokens: Number(settings.maxOutputTokens) || 0,
      jsonMode: settings.jsonMode || 'auto',
      stream: settings.stream !== false,
      webSearch: settings.webAccess === true,
      refusalFallback: settings.refusalFallback === true,
      extraBody: parseJsonObject(settings.extraBody) || undefined,
      timeoutMs,
      retries: Number(settings.retries ?? 2),
      systemInstructions: String(settings.systemInstructions || ''),
    });
  }

  /** Says why a model that used to be listed is missing now, and what it is called today. */
  private goneText(profile: AiEngineProfile, model: string, known: { list: AiModelInfo[]; changes: AiModelChange[] }): string | undefined {
    // Claude Code and Codex answer to more names than they list.
    if (!['api', 'opencode'].includes(profile.kind) || known.list.some((m) => m.id === model)) return undefined;
    const why = whyGone(known.changes, model);
    if (!why) return undefined;
    return why.renamedTo
      ? `${profile.label} renamed ${model} to ${why.renamedTo}. Choose the new name on the AI Engines page.`
      : `${profile.label} no longer offers ${model}. Choose another model on the AI Engines page.`;
  }

  /** Stops a request for a model that was withdrawn, instead of paying for a refusal or using another model. */
  private assertOffered(profile: AiEngineProfile, model: string): void {
    const known = this.known(profile);
    const gone = known && model ? this.goneText(profile, model, known) : undefined;
    if (gone) throw new AiEngineError(gone, 'model');
  }

  private blind(engine: string, model: string): AiEngineError {
    return new AiEngineError(`${model} on ${engine} cannot read images. Choose another engine for Reading images.`, 'unsupported');
  }

  private target(profile: AiEngineProfile): ApiTarget {
    const strings = (v: unknown) =>
      Object.fromEntries(Object.entries(parseJsonObject(v) || {}).map(([k, value]) => [k, String(value)]));
    return {
      name: profile.label,
      providerId: profile.providerId,
      baseUrl: profile.baseUrl,
      format: profile.format,
      authStyle: profile.authStyle,
      apiKey: profile.hasKey ? this.repo.readKey(profile.userId, profile.engineId) : '',
      allowPrivate: profile.allowPrivate,
      extraHeaders: strings(profile.settings.extraHeaders),
      extraQuery: strings(profile.settings.extraQuery),
    };
  }

  // ------------------------------------------------------------- models

  private cacheId(profile: AiEngineProfile): string {
    // Agents run on the computer's own sign-in, so everyone shares one list.
    return profile.kind === 'api' ? `${profile.userId}|${profile.engineId}` : profile.kind;
  }

  private stamp(profile: AiEngineProfile): string {
    if (profile.kind !== 'api') return '';
    const { extraHeaders, extraQuery } = profile.settings;
    return JSON.stringify([profile.baseUrl, profile.format, profile.authStyle, profile.keyMask, extraHeaders, extraQuery]);
  }

  /** The newest list, from memory or from the last run of the server. */
  private known(profile: AiEngineProfile): { at: number; stamp: string; list: AiModelInfo[]; changes: AiModelChange[] } | undefined {
    const id = this.cacheId(profile);
    const stamp = this.stamp(profile);
    let entry = this.modelCache.get(id);
    if (!entry) {
      const saved = this.repo.readSnapshot(...this.snapshotId(profile));
      if (saved?.models.length) {
        entry = { at: Date.parse(saved.syncedAt) || 0, stamp: saved.stamp, list: saved.models, changes: saved.changes };
        this.modelCache.set(id, entry);
      }
    }
    return entry?.stamp === stamp ? entry : undefined;
  }

  private snapshotId(profile: AiEngineProfile): [string, string] {
    return [profile.kind === 'api' ? profile.userId : '', profile.engineId];
  }

  private async models(profile: AiEngineProfile, force = false): Promise<AiModelInfo[]> {
    const id = this.cacheId(profile);
    const stamp = this.stamp(profile);
    const known = this.known(profile);
    if (known && !force && Date.now() - known.at < MODELS_TTL_MS) return known.list;
    const loadKey = `${id}|${stamp}`;
    const running = this.modelLoads.get(loadKey);
    if (running) return running;
    const load = (async () => {
      await this.catalog.ready();
      const list =
        profile.kind === 'api' ? await this.http.listModels(this.target(profile)) : await this.agents.listModels(profile.kind, force);
      if (list.length > 0) this.remember(profile, stamp, list, known);
      this.syncErrors.delete(id);
      return list;
    })()
      .catch((err: any) => {
        this.syncErrors.set(id, String(err?.message || 'The model list could not be loaded.'));
        throw err;
      })
      .finally(() => this.modelLoads.delete(loadKey));
    this.modelLoads.set(loadKey, load);
    return load;
  }

  private remember(profile: AiEngineProfile, stamp: string, list: AiModelInfo[], before?: { list: AiModelInfo[]; changes: AiModelChange[] }): void {
    const best = profile.kind === 'api' ? pickDefaultModel(list, profile.providerId)?.id : this.agents.defaultModel(profile.kind, list);
    for (const m of list) {
      m.recommended = m.id === best || undefined;
      m.choices = effortChoices(m);
    }
    const at = new Date();
    const fresh = compareModels(before?.list || [], list, at.toISOString());
    const changes = mergeChanges(fresh, before?.changes || []);
    this.modelCache.set(this.cacheId(profile), { at: at.getTime(), stamp, list, changes });
    // The link may have been deleted while its list was loading.
    if (profile.kind === 'api' && !this.repo.getProfile(profile.userId, profile.engineId)) return;
    this.repo.saveSnapshot(...this.snapshotId(profile), { stamp, models: list, changes, syncedAt: at.toISOString() });
    if (fresh.length) this.logger.log(`${profile.label}: ${fresh.length} model changes since the last check.`);
  }

  // -------------------------------------------------------- background sync

  onModuleInit(): void {
    if ((process.env.FLAPTAP_AI_CATALOG_URL || '').trim() === 'off' || process.env.FLAPTAP_AI_SYNC === 'off') return;
    this.syncTimer = setInterval(() => void this.syncAll(), SYNC_CHECK_MS);
    this.syncTimer.unref();
    setTimeout(() => void this.syncAll(), 60_000).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.syncTimer);
  }

  /** Reads every list that is due. Only free list requests, one provider at a time, and no program is started. */
  async syncAll(maxAgeMs = SYNC_EVERY_MS): Promise<void> {
    await this.catalog.ready().catch(() => undefined);
    for (const profile of this.repo.listAllConnections()) {
      const known = this.known(profile);
      if (known && Date.now() - known.at < maxAgeMs) continue;
      await this.models(profile, true).catch((err: any) => this.logger.debug(`${profile.label}: ${err?.message || err}`));
    }
  }

  catalogStatus(): { providers: number; syncedAt: string; changes: ProviderChange[] } {
    return this.catalog.status();
  }

  /** What is known about the models right now, so an AI request never queues behind a slow model list. */
  private async modelsSoon(profile: AiEngineProfile, needed: boolean): Promise<AiModelInfo[]> {
    const known = this.known(profile);
    if (known && Date.now() - known.at < MODELS_TTL_MS) return known.list;
    const load = this.models(profile).catch(() => known?.list || []);
    if (known || !needed) return known?.list || [];
    return Promise.race([load, new Promise<AiModelInfo[]>((done) => setTimeout(() => done([]), MODELS_PATIENCE_MS).unref())]);
  }

  /** Catalog facts for a model its own provider has not listed yet. */
  private published(profile: AiEngineProfile, modelId: string): AiModelInfo | undefined {
    const info = modelId ? this.catalog.model(profile.providerId, modelId) : undefined;
    return info && profile.kind === 'api' ? fitToFormat(info, profile.format, /(^|\.)openrouter\.ai$/.test(new URL(profile.baseUrl).hostname)) : info;
  }

  /** Facts for one model. A provider that hides its list still works. */
  private async modelInfo(profile: AiEngineProfile, modelId: string): Promise<AiModelInfo> {
    if (!modelId) throw new AiEngineError(`Choose a model for ${profile.label} first.`, 'model');
    await this.catalog.ready();
    const published = this.published(profile, modelId);
    // The provider's own list decides which effort levels exist, so the first request waits for it briefly.
    const list = await this.modelsSoon(profile, true);
    return list.find((m) => m.id === modelId) || { ...(published || { name: modelId, efforts: [], undocumented: true }), id: modelId };
  }

  // -------------------------------------------------------------- cards

  /** `antigravity` is supplied by its own service, which owns that program's status. */
  async listCards(userId: string | null, antigravity: AiEngineCard | Promise<AiEngineCard>, wait: boolean): Promise<AiEngineCard[]> {
    const state = this.getState(userId);
    if (wait && !agentsAllowed()) await this.catalog.ready();
    else if (wait) {
      await Promise.all([this.catalog.ready(), ...CLI_KINDS.map((k) => this.agents.probe(k))]);
      // OpenCode's own choice is only known once its models are listed. The other names come from the catalog.
      const opencode = this.planned(userId, 'opencode', state.speed).profile!;
      const ready = this.agents.cachedProbe('opencode')?.state === 'ready';
      if (ready && !opencode.settings.model) await this.modelsSoon(opencode, true);
    }
    if (!wait && agentsAllowed()) for (const kind of CLI_KINDS) void this.agents.probe(kind).catch(() => undefined);
    const usedBy = (id: string) =>
      FEATURE_GROUPS.filter((g) => state.routes[g.id]?.engineId === id).map((g) => g.label);
    const cards: AiEngineCard[] = !agentsAllowed() ? [] : [
      { ...(await antigravity), lastError: this.lastError(userId, DEFAULT_ENGINE_ID), active: state.activeEngineId === DEFAULT_ENGINE_ID, usedBy: usedBy(DEFAULT_ENGINE_ID), lastAnswer: this.lastAnswer(userId, DEFAULT_ENGINE_ID) },
    ];
    if (agentsAllowed()) for (const kind of CLI_KINDS) cards.push(this.card(userId, kind, state, usedBy(kind)));
    for (const profile of this.repo.listProfiles(userId)) {
      if (profile.kind === 'api') cards.push(this.card(userId, profile.engineId, state, usedBy(profile.engineId)));
    }
    return cards;
  }

  lastError(userId: string | null, engineId: string, since = ''): string | undefined {
    return userId ? this.repo.lastError(userId, engineId, since) : undefined;
  }

  private lastAnswer(userId: string | null, engineId: string) {
    return userId ? this.repo.lastAnswer(userId, engineId) : undefined;
  }

  private card(userId: string | null, id: string, state: AiEngineUserState, usedBy: string[]): AiEngineCard {
    const engine = this.planned(userId, id, state.speed);
    const profile = engine.profile!;
    const about = this.describe(engine);
    const known = this.known(profile);
    const base = {
      ...about,
      id, kind: engine.kind, name: engine.name, active: state.activeEngineId === id, usedBy,
      lastAnswer: this.lastAnswer(userId, id),
      syncedAt: known ? new Date(known.at).toISOString() : undefined,
      syncError: this.syncErrors.get(this.cacheId(profile)),
      lastError: this.lastError(userId, id, profile.updatedAt),
    };
    if (engine.kind === 'api') {
      const host = new URL(profile.baseUrl).host;
      const ready = Boolean(profile.settings.model);
      return {
        ...base,
        detail: host,
        state: ready && !about.issue ? 'ready' : 'needs-setup',
        stateText: !ready ? 'Choose a model' : about.issue ? 'Needs attention' : 'Ready',
        fixText: about.issue,
        providerId: profile.providerId, baseUrl: profile.baseUrl, format: profile.format, keyMask: profile.keyMask,
      };
    }
    const probe = this.agents.cachedProbe(engine.kind as CliKind);
    if (!probe) return { ...base, detail: '', state: 'checking', stateText: 'Checking' };
    const linkId = String(profile.settings.connectionId || '');
    const link = linkId ? this.repo.getProfile(userId, linkId) : null;
    const runsOnLink = Boolean(link && probe.path);
    return {
      ...base,
      detail: [probe.version && `Version ${probe.version}`, runsOnLink ? `on ${link!.label}` : probe.account].filter(Boolean).join(' · '),
      state: runsOnLink ? 'ready' : probe.state,
      stateText: runsOnLink ? 'Ready' : probe.stateText,
      fixText: runsOnLink ? undefined : probe.fixText,
      fixCommand: runsOnLink ? undefined : probe.fixCommand,
    };
  }

  async detail(userId: string, id: string, refresh = false): Promise<EngineDetail> {
    if (id === DEFAULT_ENGINE_ID) throw new BadRequestException('Antigravity has its own settings.');
    const profile = this.profile(userId, id);
    let modelsError = '';
    if (profile.kind !== 'api') await this.agents.probe(profile.kind, refresh);
    const models = await this.models(profile, refresh).catch((err: any) => {
      modelsError = err?.message || 'The model list could not be loaded.';
      const fallback = this.known(profile)?.list || this.catalog.provider(profile.providerId)?.models || [];
      return fallback.map((m) => ({ ...m, choices: m.choices || effortChoices(this.published(profile, m.id) || m) }));
    });
    const state = this.getState(userId);
    const links = profile.kind === 'api' ? [] : this.repo.listProfiles(userId).filter((p) => p.kind === 'api');
    return {
      card: this.card(userId, id, state, FEATURE_GROUPS.filter((g) => state.routes[g.id]?.engineId === id).map((g) => g.label)),
      settings: cleanSettings(profile.kind, profile.settings),
      fields: fieldsFor(profile.kind),
      models,
      modelsError,
      changes: this.known(profile)?.changes || [],
      connection:
        profile.kind === 'api'
          ? {
              label: profile.label, providerId: profile.providerId, baseUrl: profile.baseUrl, format: profile.format,
              authStyle: profile.authStyle, keyMask: profile.keyMask, hasKey: profile.hasKey,
            }
          : undefined,
      usableConnections: links
        .filter((l) => {
          const model = this.known(l)?.list.find((m) => m.id === l.settings.model) ||
            this.catalog.model(l.providerId, String(l.settings.model || ''));
          return AGENT_FORMATS[profile.kind as CliKind].includes(model?.format || l.format);
        })
        .map((l) => ({ id: l.engineId, label: l.label })),
    };
  }

  // ------------------------------------------------------------ changes

  activate(userId: string, engineId: string, speed?: string): AiEngineUserState {
    if (!this.exists(userId, engineId)) throw new NotFoundException('That engine is no longer saved.');
    return this.repo.saveState(userId, {
      activeEngineId: engineId,
      ...(speed && SPEEDS.includes(speed as AiSpeed) ? { speed: speed as AiSpeed } : {}),
    });
  }

  updateState(userId: string, patch: { speed?: unknown; fallback?: unknown; routes?: unknown }): AiEngineUserState {
    const next: Partial<AiEngineUserState> = {};
    if (patch.speed !== undefined) {
      if (!SPEEDS.includes(patch.speed as AiSpeed)) throw new BadRequestException('Unknown speed.');
      next.speed = patch.speed as AiSpeed;
    }
    if (patch.fallback !== undefined) {
      if (!Array.isArray(patch.fallback)) throw new BadRequestException('Backups must be a list of engines.');
      next.fallback = [...new Set(patch.fallback.map(String))].filter((id) => this.exists(userId, id)).slice(0, 8);
    }
    if (patch.routes !== undefined) {
      if (!patch.routes || typeof patch.routes !== 'object') throw new BadRequestException('Unknown feature settings.');
      const routes: Record<string, AiRoute> = {};
      for (const group of FEATURE_GROUPS) {
        const raw = (patch.routes as any)[group.id];
        if (!raw) continue;
        const engineId = raw.engineId && this.exists(userId, String(raw.engineId)) ? String(raw.engineId) : '';
        const speed = SPEEDS.includes(raw.speed) ? (raw.speed as AiSpeed) : '';
        if (engineId || speed) routes[group.id] = { engineId, speed };
      }
      next.routes = routes;
    }
    return this.repo.saveState(userId, next);
  }

  private clean(kind: CliKind | 'api', input: Record<string, any>, base: Record<string, any>): Record<string, any> {
    try {
      return cleanSettings(kind, input, base);
    } catch (err) {
      if (err instanceof SettingError) throw new BadRequestException(err.message);
      throw err;
    }
  }

  detect(text: string, apiKey: string, allowPrivate: boolean): Promise<DetectResult> {
    return this.detector.detect({ text: text.slice(0, 20_000), apiKey: apiKey.slice(0, 4000), allowPrivate }).catch((err) => {
      if (err instanceof AiEngineError) throw new BadRequestException(err.message);
      throw err;
    });
  }

  createConnection(userId: string, input: ConnectionInput, allowPrivate: boolean): AiEngineProfile {
    const count = this.repo.listProfiles(userId).filter((p) => p.kind === 'api').length;
    if (count >= MAX_CONNECTIONS) throw new BadRequestException(`You can keep up to ${MAX_CONNECTIONS} links. Delete one first.`);
    return this.saveConnection(userId, `api_${randomUUID().replace(/-/g, '').slice(0, 16)}`, input, allowPrivate, null);
  }

  private saveConnection(
    userId: string,
    engineId: string,
    input: ConnectionInput,
    allowPrivate: boolean,
    old: AiEngineProfile | null,
  ): AiEngineProfile {
    let baseUrl = old?.baseUrl || '';
    // A link saved from this computer stays usable when it is edited from a phone, unless its address changes.
    let privateOk = old?.allowPrivate || false;
    if (input.baseUrl !== undefined && input.baseUrl.trim().replace(/\/+$/, '') !== baseUrl) {
      try {
        baseUrl = normalizeBaseUrl(input.baseUrl, allowPrivate);
      } catch (err: any) {
        throw new BadRequestException(err.message);
      }
      privateOk = allowPrivate;
      // A saved key must never be sent to a new address the person did not type it for.
      if (old?.hasKey && input.apiKey === undefined && new URL(baseUrl).host !== new URL(old.baseUrl).host) {
        throw new BadRequestException('The address now points to another server. Enter the key for it again.');
      }
    }
    if (!baseUrl) throw new BadRequestException('Paste the API link first.');
    const pick = <T extends string>(value: string | undefined, allowed: T[], current: T): T =>
      allowed.includes(value as T) ? (value as T) : current;
    const apiKey = input.apiKey === undefined ? undefined : input.apiKey.trim();
    if (apiKey && (/[\s\u0000-\u001f\u007f-\uffff]/.test(apiKey) || apiKey.length > 4000)) {
      throw new BadRequestException('That key contains characters a key cannot have. Copy it again.');
    }
    const known = this.catalog.provider(input.providerId ?? old?.providerId ?? '');
    let label = (input.label ?? old?.label ?? '').trim().slice(0, 60) || known?.name || new URL(baseUrl).hostname;
    if (!old) {
      // Several keys of one provider stay easy to tell apart: OpenRouter, OpenRouter 2, …
      const taken = new Set(this.repo.listProfiles(userId).map((p) => p.label));
      const first = label.slice(0, 56);
      for (let n = 2; taken.has(label); n += 1) label = `${first} ${n}`;
    }
    return this.repo.saveProfile(
      {
        userId, engineId, kind: 'api', label,
        providerId: known?.id || '',
        baseUrl,
        format: pick(input.format, FORMATS, old?.format || 'openai-chat'),
        authStyle: pick(input.authStyle, AUTH_STYLES, old?.authStyle || 'bearer'),
        allowPrivate: privateOk,
        settings: this.clean('api', { ...(input.settings || {}), ...(input.model !== undefined ? { model: input.model } : {}) }, old?.settings || {}),
      },
      apiKey,
    );
  }

  updateEngine(userId: string, id: string, patch: ConnectionInput, allowPrivate: boolean): void {
    if (id === DEFAULT_ENGINE_ID) throw new BadRequestException('Antigravity has its own settings.');
    const old = this.profile(userId, id);
    if (old.kind === 'api') {
      this.saveConnection(userId, id, patch, allowPrivate, old);
      return;
    }
    const settings = this.clean(old.kind, patch.settings || {}, old.settings);
    if (settings.connectionId && !this.repo.getProfile(userId, settings.connectionId)) settings.connectionId = '';
    this.repo.saveProfile({ ...old, userId, settings });
  }

  resetEngine(userId: string, id: string): void {
    const old = this.profile(userId, id);
    const settings = cleanSettings(old.kind, old.kind === 'api' ? { model: old.settings.model } : {});
    this.repo.saveProfile({ ...old, userId, settings });
  }

  deleteConnection(userId: string, id: string): void {
    const profile = this.repo.getProfile(userId, id);
    if (!profile || profile.kind !== 'api') throw new NotFoundException('That link is no longer saved.');
    this.repo.deleteProfile(userId, id);
    this.modelCache.delete(this.cacheId(profile));
    for (const other of this.repo.listProfiles(userId)) {
      if (other.settings.connectionId === id) {
        this.repo.saveProfile({ ...other, settings: { ...other.settings, connectionId: '' } });
      }
    }
    // Reading the state drops references to missing engines; saving makes that permanent.
    this.repo.saveState(userId, this.getState(userId));
  }

  searchProviders(query: string): Promise<Array<{ id: string; name: string; baseUrl: string; keyUrl: string }>> {
    return this.catalog.ready().then(() =>
      this.catalog.search(query).map((p) => ({ id: p.id, name: p.name, baseUrl: p.baseUrl, keyUrl: p.doc })),
    );
  }

  /** Remaining plan allowance, for the providers that publish it. */
  async usage(userId: string, id: string): Promise<Array<{ label: string; usedPercent: number; resetsAt: string }>> {
    const profile = this.repo.getProfile(userId, id);
    if (!profile || profile.providerId !== 'opencode-go' || !profile.hasKey) return [];
    const target = this.target(profile);
    const url = new URL('/inference/go/v1/usage', target.baseUrl).toString();
    try {
      const res = await safeFetch(url, {
        headers: this.http.headers(target, 'openai-chat'),
        signal: AbortSignal.timeout(8000),
        allowPrivate: target.allowPrivate,
      });
      if (!res.ok) return [];
      const usage: any = ((await res.json()) as any)?.usage || {};
      const names: Record<string, string> = { rolling: '5 hours', weekly: 'This week', monthly: 'This month' };
      return Object.entries(names)
        .filter(([key]) => Number.isFinite(Number(usage[key]?.percent)))
        .map(([key, label]) => ({ label, usedPercent: Number(usage[key].percent), resetsAt: String(usage[key].resetsAt || '') }));
    } catch {
      return [];
    }
  }

  async recheck(): Promise<void> {
    if (agentsAllowed()) await Promise.all(CLI_KINDS.map((k) => this.agents.probe(k, true)));
    await this.syncAll(60_000);
  }

  deleteUserData(userId: string): number {
    for (const key of [...this.modelCache.keys()]) if (key.startsWith(`${userId}|`)) this.modelCache.delete(key);
    return this.repo.deleteUserData(userId);
  }
}
