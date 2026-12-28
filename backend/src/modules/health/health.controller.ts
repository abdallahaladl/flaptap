import { Controller, Get, Res, HttpStatus, Optional } from '@nestjs/common';
import { Response } from 'express';
import { execFileSync } from 'child_process';
import { SqliteService } from '../../core/database/sqlite.service';
import { getPythonBinaryPath } from '../../core/config/paths';
import { TranscriptProviderGuard } from '../../core/media/transcript-provider-guard.service';
import { AntigravityService } from '../antigravity/antigravity.service';

@Controller()
export class HealthController {
  private pythonVersionCache: string | null = null;

  constructor(
    private readonly sqlite: SqliteService,
    @Optional() private readonly transcriptGuard?: TranscriptProviderGuard,
    @Optional() private readonly antigravity?: AntigravityService,
  ) {}

  private checkPython(): { available: boolean; version: string } {
    if (this.pythonVersionCache) {
      return { available: true, version: this.pythonVersionCache };
    }
    try {
      const out = execFileSync(getPythonBinaryPath(), ['--version'], {
        encoding: 'utf-8',
        timeout: 2000,
      }).trim();
      this.pythonVersionCache = out;
      return { available: true, version: out };
    } catch {
      return { available: false, version: 'unavailable' };
    }
  }

  private performHealthCheck() {
    let sqliteHealthy = false;
    let sqliteError: string | null = null;

    try {
      const row = this.sqlite.db.prepare('SELECT 1 as alive').get() as { alive?: number };
      sqliteHealthy = row?.alive === 1;
    } catch (err: any) {
      sqliteError = err?.message || String(err);
    }

    const python = this.checkPython();
    const isAiConfigured = this.antigravity ? this.antigravity.isConfigured() : false;
    const engine = this.antigravity?.activeEngine();
    const isHealthy = sqliteHealthy;

    const memory = process.memoryUsage();

    return {
      healthy: isHealthy,
      payload: {
        status: isHealthy ? 'ok' : 'degraded',
        timestamp: new Date().toISOString(),
        uptime_seconds: Math.floor(process.uptime()),
        environment: process.env.NODE_ENV || 'development',
        checks: {
          database: {
            status: sqliteHealthy ? 'healthy' : 'unhealthy',
            engine: 'node:sqlite (WAL)',
            path: this.sqlite.dbPath,
            error: sqliteError,
          },
          python: {
            status: python.available ? 'available' : 'missing',
            version: python.version,
          },
          ai: {
            status: isAiConfigured ? 'configured' : 'cli_missing',
            engine: engine?.name || 'Google Antigravity',
            model: engine?.model || 'default',
            effort: engine?.effort || '',
          },
          transcript_guard: this.transcriptGuard?.getStatusSnapshot() || null,
        },
        memory: {
          rss_mb: Math.round((memory.rss / (1024 * 1024)) * 10) / 10,
          heap_used_mb: Math.round((memory.heapUsed / (1024 * 1024)) * 10) / 10,
        },
      },
    };
  }

  @Get('health')
  getHealth(@Res() res: Response) {
    const { healthy, payload } = this.performHealthCheck();
    return res.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json(payload);
  }

  @Get('api/health')
  getApiHealth(@Res() res: Response) {
    const { healthy, payload } = this.performHealthCheck();
    return res.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json(payload);
  }
}
