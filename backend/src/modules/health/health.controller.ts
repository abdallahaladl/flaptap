import { Controller, Get, HttpStatus, Optional, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { execFileSync } from 'child_process';
import { SqliteService } from '../../core/database/sqlite.service';
import { getPythonBinaryPath } from '../../core/config/paths';
import { TranscriptProviderGuard } from '../../core/media/transcript-provider-guard.service';
import { AntigravityService } from '../antigravity/antigravity.service';
import { resolveRequestIdentity } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';

@Controller()
export class HealthController {
  private pythonVersion = '';

  constructor(
    private readonly sqlite: SqliteService,
    private readonly auth: AuthService,
    @Optional() private readonly transcriptGuard?: TranscriptProviderGuard,
    @Optional() private readonly antigravity?: AntigravityService,
  ) {}

  /** Anyone may ask whether the service is up. How it is built is shown only after signing in. */
  @Get(['health', 'api/health'])
  getHealth(@Req() req: Request, @Res() res: Response) {
    const isUp = this.databaseAnswers();
    return res.status(isUp ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json({
      status: isUp ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptime_seconds: Math.floor(process.uptime()),
      ...(isUp && resolveRequestIdentity(req, this.auth).user ? { checks: this.checks() } : {}),
    });
  }

  private databaseAnswers(): boolean {
    try {
      return this.sqlite.db.prepare('SELECT 1 AS alive').get()?.alive === 1;
    } catch {
      return false;
    }
  }

  private checks() {
    const python = this.checkPython();
    const engine = this.antigravity?.activeEngine();
    return {
      database: { status: 'healthy' },
      python: { status: python ? 'available' : 'missing', version: python },
      ai: {
        status: this.antigravity?.isConfigured() ? 'configured' : 'not_configured',
        engine: engine?.name || '',
        model: engine?.model || '',
      },
      transcript_guard: this.transcriptGuard?.getStatusSnapshot() || null,
    };
  }

  private checkPython(): string {
    if (!this.pythonVersion) {
      try {
        this.pythonVersion = execFileSync(getPythonBinaryPath(), ['--version'], { encoding: 'utf-8', timeout: 2000 }).trim();
      } catch {}
    }
    return this.pythonVersion;
  }
}
