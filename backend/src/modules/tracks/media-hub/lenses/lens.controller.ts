import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, Res,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../../../auth/auth.request';
import { AuthService } from '../../../auth/auth.service';
import { LENS_COLORS } from './lens.catalog';
import { LensService, StartRunInput } from './lens.service';
import { LensDraft } from './lens.types';

const STREAM_HEARTBEAT_MS = 15_000;

@Controller('api/lenses')
export class LensController {
  constructor(
    private readonly lenses: LensService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  list(@Req() req: Request) {
    return {
      lenses: this.lenses.listLenses(this.userId(req)),
      colors: LENS_COLORS,
    };
  }

  @Post()
  create(@Req() req: Request, @Body() body: Partial<LensDraft>) {
    return { lens: this.lenses.createLens(this.userId(req), body || {}) };
  }

  @Post('compile')
  @HttpCode(200)
  async compile(@Req() req: Request, @Body('idea') idea: string) {
    return { draft: await this.lenses.compileIdea(this.userId(req), idea) };
  }

  @Post('known')
  @HttpCode(200)
  setKnown(@Req() req: Request, @Body() body: { termKey?: string; known?: boolean }) {
    this.lenses.setKnownTerm(this.userId(req), String(body?.termKey || ''), body?.known === true);
    return { success: true };
  }

  @Post('runs/:runId/cancel')
  @HttpCode(200)
  cancel(@Req() req: Request, @Param('runId') runId: string) {
    this.lenses.cancelRun(this.userId(req), runId);
    return { success: true };
  }

  @Get('runs/:runId/stream')
  stream(@Req() req: Request, @Res() res: Response, @Param('runId') runId: string) {
    const userId = this.userId(req);
    const send = (event: unknown) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    // Subscribe before the headers go out, so a finished run still answers with a plain 404.
    const queued: unknown[] = [];
    let open = false;
    const unsubscribe = this.lenses.subscribe(userId, runId, (event) => {
      if (!open) return void queued.push(event);
      send(event);
      if (event.type === 'done') res.end();
    });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    open = true;
    queued.forEach(send);
    const heartbeat = setInterval(() => !res.writableEnded && res.write(': keep-alive\n\n'), STREAM_HEARTBEAT_MS);
    res.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  }

  @Get('lessons/:lessonId')
  lessonState(@Req() req: Request, @Param('lessonId') lessonId: string, @Query('language') language?: string) {
    return this.lenses.getLessonState(this.userId(req), lessonId, language);
  }

  @Post('lessons/:lessonId/runs')
  startRun(@Req() req: Request, @Param('lessonId') lessonId: string, @Body() body: StartRunInput) {
    if (!Array.isArray(body?.lensIds)) throw new BadRequestException('Choose at least one lens.');
    return this.lenses.startRun(this.userId(req), lessonId, body);
  }

  @Post('lessons/:lessonId/estimate')
  @HttpCode(200)
  estimate(@Req() req: Request, @Param('lessonId') lessonId: string, @Body() body: StartRunInput) {
    if (!Array.isArray(body?.lensIds)) throw new BadRequestException('Choose at least one lens.');
    return this.lenses.estimateRun(this.userId(req), lessonId, body);
  }

  @Post('lessons/:lessonId/cards')
  @HttpCode(200)
  async cards(
    @Req() req: Request,
    @Param('lessonId') lessonId: string,
    @Body() body: { lensId?: string; termKeys?: string[]; language?: string },
  ) {
    const termKeys = Array.isArray(body?.termKeys) ? body.termKeys.map(String) : [];
    return {
      cards: await this.lenses.ensureCards(
        this.userId(req), lessonId, String(body?.lensId || ''), termKeys, body?.language,
      ),
    };
  }

  @Delete('lessons/:lessonId/findings/:findingId')
  deleteFinding(@Req() req: Request, @Param('lessonId') lessonId: string, @Param('findingId') findingId: string) {
    this.lenses.deleteFinding(this.userId(req), lessonId, findingId);
    return { success: true };
  }

  @Delete('lessons/:lessonId/lenses/:lensId')
  clearLens(@Req() req: Request, @Param('lessonId') lessonId: string, @Param('lensId') lensId: string) {
    this.lenses.clearLens(this.userId(req), lessonId, lensId);
    return { success: true };
  }

  @Patch(':lensId')
  update(@Req() req: Request, @Param('lensId') lensId: string, @Body() body: Partial<LensDraft>) {
    return { lens: this.lenses.updateLens(this.userId(req), lensId, body || {}) };
  }

  @Delete(':lensId')
  remove(@Req() req: Request, @Param('lensId') lensId: string) {
    return { lenses: this.lenses.removeLens(this.userId(req), lensId) };
  }

  private userId(req: Request): string {
    return requireAuthenticatedUser(req, this.auth).userId;
  }
}
