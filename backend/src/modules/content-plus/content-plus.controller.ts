import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { ContentPlusEvents } from './content-plus.events';
import { ContentPlusService } from './content-plus.service';
import { FollowItem, ImportListDto, ProgressReport, VideoQuery } from './content-plus.types';

const PING_MS = 25_000;
const MAX_BEACON_BYTES = 64 * 1024;

/** `navigator.sendBeacon` posts JSON as plain text, which the app's body parsers leave unread. */
async function readBeacon(req: Request): Promise<ProgressReport> {
  if (!req.is('text/plain')) return req.body;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BEACON_BYTES) throw new BadRequestException('This report is too large.');
    chunks.push(Buffer.from(chunk));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new BadRequestException('This report is not valid JSON.');
  }
}

@Controller('api/content-plus')
export class ContentPlusController {
  constructor(
    private readonly service: ContentPlusService,
    private readonly events: ContentPlusEvents,
    private readonly authService: AuthService,
  ) {}

  private uid(req: Request): string {
    return requireAuthenticatedUser(req, this.authService).userId;
  }

  @Get('overview')
  overview(@Req() req: Request) {
    return { success: true, overview: this.service.overview(this.uid(req)) };
  }

  @Post('inspect')
  @HttpCode(200)
  async inspect(@Req() req: Request, @Body() body: { url?: string }) {
    return { success: true, inspection: await this.service.inspect(this.uid(req), String(body?.url || '')) };
  }

  @Post('follow')
  @HttpCode(200)
  async follow(@Req() req: Request, @Body() body: { items?: FollowItem[] }) {
    return { success: true, ...(await this.service.follow(this.uid(req), body?.items || [])) };
  }

  @Post('import')
  @HttpCode(200)
  importList(@Req() req: Request, @Body() body: ImportListDto) {
    return { success: true, ...this.service.importList(this.uid(req), body) };
  }

  @Get('events')
  stream(@Req() req: Request, @Res() res: Response, @Query('source') sourceId?: string) {
    const userId = this.uid(req);
    if (sourceId) this.service.requireSource(userId, sourceId);
    const send = (type: string, data: unknown) => {
      if (!res.writableEnded) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    send('ping', {});
    const unsubscribe = this.events.subscribe(userId, sourceId || '', ({ type, ...data }) => send(type, data));
    const ping = setInterval(() => send('ping', {}), PING_MS);
    res.on('close', () => {
      clearInterval(ping);
      unsubscribe();
    });
  }

  @Get('progress')
  progress(@Req() req: Request, @Query('videoId') videoId?: string, @Query('url') url?: string) {
    return { success: true, progress: this.service.getProgress(this.uid(req), { videoId, url }) };
  }

  @Put('progress')
  saveProgress(@Req() req: Request, @Body() body: ProgressReport) {
    return { success: true, progress: this.service.saveProgress(this.uid(req), body) };
  }

  @Post('progress')
  @HttpCode(200)
  async saveProgressBeacon(@Req() req: Request) {
    const userId = this.uid(req);
    return { success: true, progress: this.service.saveProgress(userId, await readBeacon(req)) };
  }

  @Get('videos/:rowId/open')
  open(@Req() req: Request, @Param('rowId') rowId: string) {
    return { success: true, ...this.service.open(this.uid(req), rowId) };
  }

  @Put('videos/:rowId/done')
  setDone(@Req() req: Request, @Param('rowId') rowId: string, @Body() body: { done: boolean }) {
    return { success: true, ...this.service.setDone(this.uid(req), rowId, body?.done) };
  }

  @Patch('videos/:rowId')
  updateVideo(@Req() req: Request, @Param('rowId') rowId: string, @Body() body: { notes?: string; lessonId?: string }) {
    return { success: true, video: this.service.updateVideo(this.uid(req), rowId, body) };
  }

  @Get(':id')
  detail(@Req() req: Request, @Param('id') id: string, @Query() query: VideoQuery) {
    return { success: true, ...this.service.detail(this.uid(req), id, query) };
  }

  @Get(':id/collections')
  async collections(@Req() req: Request, @Param('id') id: string, @Query('more') more?: string) {
    return { success: true, ...(await this.service.collections(this.uid(req), id, more === '1')) };
  }

  @Patch(':id')
  update(@Req() req: Request, @Param('id') id: string, @Body() body: { title?: string; queueDirection?: string; isPinned?: boolean }) {
    return { success: true, source: this.service.updateSource(this.uid(req), id, body) };
  }

  @Delete(':id')
  remove(@Req() req: Request, @Param('id') id: string) {
    return { success: true, ...this.service.deleteSource(this.uid(req), id) };
  }

  @Post(':id/reset')
  @HttpCode(200)
  reset(@Req() req: Request, @Param('id') id: string) {
    return { success: true, ...this.service.resetSource(this.uid(req), id) };
  }

  @Post(':id/sync')
  @HttpCode(200)
  sync(@Req() req: Request, @Param('id') id: string) {
    return { success: true, source: this.service.syncSource(this.uid(req), id) };
  }

  @Post(':id/videos')
  @HttpCode(200)
  addVideos(@Req() req: Request, @Param('id') id: string, @Body() body: { batchUrlsText?: string }) {
    return { success: true, ...this.service.addVideos(this.uid(req), id, String(body?.batchUrlsText || '')) };
  }

  @Delete(':id/videos/:rowId')
  removeVideo(@Req() req: Request, @Param('id') id: string, @Param('rowId') rowId: string) {
    return { success: true, ...this.service.removeVideo(this.uid(req), id, rowId) };
  }
}
