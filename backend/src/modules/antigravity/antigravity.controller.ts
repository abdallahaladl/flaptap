import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { requireAuthenticatedUser, resolveRequestIdentity } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { AntigravityService } from './antigravity.service';
import { AntigravityConfig } from './antigravity.types';

@Controller('api/antigravity')
export class AntigravityController {
  constructor(
    private readonly antigravity: AntigravityService,
    private readonly authService: AuthService,
  ) {}

  @Get('status')
  async getStatus(@Req() req: Request) {
    const identity = resolveRequestIdentity(req, this.authService);
    return this.antigravity.getStatus(identity.userId);
  }

  @Get('config')
  getConfig(@Req() req: Request) {
    const { userId } = requireAuthenticatedUser(req, this.authService);
    return {
      config: this.antigravity.getConfig(userId),
    };
  }

  @Put('config')
  updateConfig(@Req() req: Request, @Body() body: Partial<AntigravityConfig>) {
    const { userId } = requireAuthenticatedUser(req, this.authService);
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('Invalid Antigravity configuration payload.');
    }
    const config = this.antigravity.updateConfig(userId, body);
    return { success: true, config };
  }

  @Post('config/reset')
  resetConfig(@Req() req: Request) {
    const { userId } = requireAuthenticatedUser(req, this.authService);
    const config = this.antigravity.resetConfig(userId);
    return { success: true, config };
  }

  @Get('catalog')
  async getCatalog(@Query('refresh') refresh?: string) {
    const force = refresh === '1' || refresh === 'true';
    return this.antigravity.getCatalog(force);
  }

  @Get('ecosystem')
  async getEcosystem(@Req() req: Request, @Query('refresh') refresh?: string) {
    requireAuthenticatedUser(req, this.authService);
    const force = refresh === '1' || refresh === 'true';
    return this.antigravity.getEcosystem(force);
  }

  @Post('mcp/toggle')
  async toggleMcp(
    @Req() req: Request,
    @Body() body: { name?: string; enabled?: boolean },
  ) {
    requireAuthenticatedUser(req, this.authService);
    const name = String(body?.name || '').trim();
    if (!name) throw new BadRequestException('MCP server name is required.');
    return this.antigravity.toggleMcpServer(name, Boolean(body?.enabled));
  }

  @Post('plugins/toggle')
  async togglePlugin(
    @Req() req: Request,
    @Body() body: { name?: string; enabled?: boolean },
  ) {
    requireAuthenticatedUser(req, this.authService);
    const name = String(body?.name || '').trim();
    if (!name) throw new BadRequestException('Plugin name is required.');
    return this.antigravity.togglePlugin(name, Boolean(body?.enabled));
  }

  @Post('update')
  async updateCli(@Req() req: Request) {
    requireAuthenticatedUser(req, this.authService);
    return this.antigravity.triggerCliUpdate();
  }

  @Post('test')
  async testAgent(@Req() req: Request, @Body() body?: { prompt?: string }) {
    const { userId } = requireAuthenticatedUser(req, this.authService);
    return this.antigravity.runSmokeTest(userId, body?.prompt);
  }

  @Get('runs')
  listRuns(@Req() req: Request, @Query('limit') limit?: string) {
    const { userId } = requireAuthenticatedUser(req, this.authService);
    const parsedLimit = Number(limit) || 25;
    return {
      runs: this.antigravity.listRecentRuns(userId, parsedLimit, 'antigravity'),
    };
  }
}
