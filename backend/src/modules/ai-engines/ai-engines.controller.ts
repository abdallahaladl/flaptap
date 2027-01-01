import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import * as os from 'os';
import { AntigravityService } from '../antigravity/antigravity.service';
import { requireAuthenticatedUser, resolveRequestIdentity } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { agentsAllowed, AiEnginesService, ConnectionInput } from './ai-engines.service';
import { featureGroupFor, FEATURE_GROUPS } from './ai-engines.settings';
import { AiEngineCard, AiEngineFacts, AiSpeed } from './ai-engines.types';

/** True only for a browser on the machine that runs Flaptap, never through a tunnel or proxy. */
function isThisComputer(req: Request): boolean {
  if (req.headers['x-forwarded-for'] || req.headers.forwarded || req.headers['cf-connecting-ip']) return false;
  const from = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  if (from === '127.0.0.1' || from === '::1') return true;
  return Object.values(os.networkInterfaces()).some((list) => list?.some((a) => a.address === from));
}

function antigravityFacts(own: { model: string; modelLabel: string; effort: string }): AiEngineFacts {
  return {
    provider: 'Google Antigravity', model: own.model, modelLabel: own.modelLabel, effort: own.effort,
    effortSource: own.effort ? 'own' : 'default', config: [],
  };
}

@Controller('api/ai-engines')
export class AiEnginesController {
  constructor(
    private readonly engines: AiEnginesService,
    private readonly antigravity: AntigravityService,
    private readonly auth: AuthService,
  ) {}

  private user(req: Request): string {
    return requireAuthenticatedUser(req, this.auth).userId;
  }

  private async antigravityCard(userId: string | null, wait: boolean): Promise<AiEngineCard> {
    if (wait) await this.antigravity.getCatalog().catch(() => undefined);
    const status = this.antigravity.quickStatus(userId);
    return {
      id: 'antigravity', kind: 'antigravity', name: 'Antigravity',
      detail: status.version ? `Version ${status.version}` : '',
      state: status.installed ? 'ready' : 'missing',
      stateText: status.installed ? 'Ready' : 'Not installed',
      fixText: status.installed ? undefined : 'Install the Antigravity command line tool on the computer that runs Flaptap, then check again.',
      ...antigravityFacts(status),
      active: false, usedBy: [],
    };
  }

  private async overview(userId: string | null, wait: boolean) {
    const state = this.engines.getState(userId);
    const cards = await this.engines.listCards(userId, this.antigravityCard(userId, wait), wait);
    // Visitors may look around, but where programs live and whose sign-in they use is not theirs to see.
    const engines = userId ? cards : cards.map(({ fixText, fixCommand, ...card }) => ({ ...card, detail: '' }));
    return { state, engines, agentsAllowed: agentsAllowed(), features: FEATURE_GROUPS.map(({ id, label, help }) => ({ id, label, help })) };
  }

  /** Everything the AI Engines page needs. Signed-out visitors see the built-in engines only. */
  @Get()
  async list(@Req() req: Request, @Query('wait') wait?: string) {
    return this.overview(resolveRequestIdentity(req, this.auth).userId, wait === '1');
  }

  /**
   * What answers right now, and what answers where a feature has its own engine. Shown beside every AI action
   * and called on every page, so it starts no programs and contacts nobody.
   */
  @Get('status')
  async status(@Req() req: Request) {
    const { userId } = resolveRequestIdentity(req, this.auth);
    const { activeEngineId, speed, routes } = this.engines.getState(userId);
    const facts = (engineId: string, atSpeed: string) => this.engineFacts(userId, engineId, atSpeed);
    return {
      ...facts(activeEngineId, speed),
      routes: Object.fromEntries(
        Object.entries(routes).map(([group, route]) => [group, facts(route.engineId || activeEngineId, route.speed || speed)]),
      ),
    };
  }

  private engineFacts(userId: string | null, engineId: string, speed: string) {
    const [planned] = this.engines.plan(userId, '', engineId);
    const engine = { ...planned, speed: speed as AiSpeed };
    const shared = { engineId: engine.id, kind: engine.kind, name: engine.name, speed };
    if (engine.kind === 'antigravity') {
      const own = this.antigravity.quickStatus(userId);
      return { ...shared, ready: own.installed && !this.engines.lastError(userId, engine.id), ...antigravityFacts(own) };
    }
    return {
      ...shared,
      ready: this.engines.looksReady(engine) && !this.engines.lastError(userId, engine.id, engine.profile?.updatedAt),
      ...this.engines.describe(engine),
    };
  }

  @Post('activate')
  async activate(@Req() req: Request, @Body() body: { engineId?: string; speed?: string }) {
    const userId = this.user(req);
    this.engines.activate(userId, String(body?.engineId || ''), body?.speed);
    return this.overview(userId, false);
  }

  @Put('state')
  async updateState(@Req() req: Request, @Body() body: Record<string, unknown>) {
    const userId = this.user(req);
    this.engines.updateState(userId, body || {});
    return this.overview(userId, false);
  }

  @Post('recheck')
  async recheck(@Req() req: Request) {
    const userId = this.user(req);
    await this.engines.recheck();
    return this.overview(userId, true);
  }

  @Get('providers')
  async providers(@Req() req: Request, @Query('q') q?: string) {
    this.user(req);
    return { providers: await this.engines.searchProviders(String(q || '').slice(0, 80)) };
  }

  /** When the public catalog was last read, and which providers appeared or left. */
  @Get('sync')
  sync(@Req() req: Request) {
    this.user(req);
    return this.engines.catalogStatus();
  }

  @Get('runs')
  runs(@Req() req: Request, @Query('limit') limit?: string) {
    const label = (feature: string) =>
      feature === 'control-center:smoke-test' ? 'Test' : FEATURE_GROUPS.find((g) => g.id === featureGroupFor(feature))?.label || 'Other';
    const runs = this.antigravity.listRecentRuns(this.user(req), Number(limit) || 25);
    return { runs: runs.map((run) => ({ ...run, featureLabel: label(run.feature) })) };
  }

  @Post('connections/detect')
  async detect(@Req() req: Request, @Body() body: { text?: string; apiKey?: string }) {
    this.user(req);
    const text = String(body?.text || '').trim();
    if (!text) throw new BadRequestException('Paste an API link, a key, or a provider name.');
    return this.engines.detect(text, String(body?.apiKey || ''), isThisComputer(req));
  }

  @Post('connections')
  async create(@Req() req: Request, @Body() body: ConnectionInput & { activate?: boolean }) {
    const userId = this.user(req);
    const profile = this.engines.createConnection(userId, connectionFrom(body), isThisComputer(req));
    if (body?.activate) this.engines.activate(userId, profile.engineId);
    return { engineId: profile.engineId, ...(await this.overview(userId, false)) };
  }

  @Get(':id')
  detail(@Req() req: Request, @Param('id') id: string, @Query('refresh') refresh?: string) {
    return this.engines.detail(this.user(req), id, refresh === '1');
  }

  @Get(':id/usage')
  async usage(@Req() req: Request, @Param('id') id: string) {
    return { usage: await this.engines.usage(this.user(req), id) };
  }

  @Patch(':id')
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: ConnectionInput) {
    const userId = this.user(req);
    this.engines.updateEngine(userId, id, connectionFrom(body), isThisComputer(req));
    return this.engines.detail(userId, id);
  }

  @Post(':id/reset')
  async reset(@Req() req: Request, @Param('id') id: string) {
    const userId = this.user(req);
    this.engines.resetEngine(userId, id);
    return this.engines.detail(userId, id);
  }

  @Post(':id/test')
  async test(@Req() req: Request, @Param('id') id: string, @Body() body?: { prompt?: string }) {
    return this.antigravity.runSmokeTest(this.user(req), String(body?.prompt || '').slice(0, 2000), id);
  }

  @Delete(':id')
  async remove(@Req() req: Request, @Param('id') id: string) {
    const userId = this.user(req);
    this.engines.deleteConnection(userId, id);
    return this.overview(userId, false);
  }
}

/** Takes only the expected fields, each as the expected type. */
function connectionFrom(body: any): ConnectionInput {
  if (!body || typeof body !== 'object') throw new BadRequestException('Nothing to save.');
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : undefined);
  return {
    label: text('label'), providerId: text('providerId'), baseUrl: text('baseUrl'), format: text('format'),
    authStyle: text('authStyle'), apiKey: text('apiKey'), model: text('model'),
    settings: body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings) ? body.settings : undefined,
  };
}
