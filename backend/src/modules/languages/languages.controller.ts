import { Controller, Get, Req } from '@nestjs/common';
import { Request } from 'express';
import { DEFAULT_LANGUAGE, DEFAULT_LANGUAGE_TAG, SUPPORTED_LANGUAGES } from '../../core/ai/languages';
import { HistoryRepository } from '../../core/database/history.repository';
import { AntigravityService } from '../antigravity/antigravity.service';
import { AuthService } from '../auth/auth.service';
import { requireAuthenticatedUser } from '../auth/auth.request';

@Controller('api')
export class LanguagesController {
  constructor(
    private readonly ai: AntigravityService,
    private readonly historyRepo: HistoryRepository,
    private readonly authService: AuthService,
  ) {}

  @Get('languages')
  listLanguages() {
    return {
      defaultLanguage: DEFAULT_LANGUAGE,
      defaultTag: DEFAULT_LANGUAGE_TAG,
      count: SUPPORTED_LANGUAGES.length,
      languages: SUPPORTED_LANGUAGES,
    };
  }

  @Get('ai-status')
  async aiStatus() {
    const engine = this.ai.activeEngine();
    const status = await this.ai.getStatus();
    return {
      configured: this.ai.isConfigured(),
      provider: engine.name,
      model: engine.model,
      effort: engine.effort,
      cliVersion: status.cliVersion,
    };
  }

  @Get('stats')
  stats(@Req() req: Request) {
    const identity = requireAuthenticatedUser(req, this.authService);
    return this.historyRepo.getStats(identity);
  }
}
