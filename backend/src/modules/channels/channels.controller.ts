import { Body, Controller, Delete, Get, HttpException, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { ChannelsService } from './channels.service';
import {
  AddChannelVideosDto,
  AddVideoWordDto,
  AiExtractVideoWordsDto,
  BulkReviewActionDto,
  ChannelReviewItemKind,
  ChannelReviewMasteryRating,
  CreateChannelDto,
  ImportListDto,
  LogReviewDto,
  QuickAddReviewItemDto,
  ToggleVideoItemDto,
  UpdateChannelDto,
  UpdateReviewItemDto,
} from './channels.types';

@Controller('api/channels')
export class ChannelsController {
  constructor(
    private readonly channels: ChannelsService,
    private readonly authService: AuthService,
  ) {}

  private uid(req: Request): string {
    return requireAuthenticatedUser(req, this.authService).userId;
  }

  @Get('config')
  getConfig() {
    return { success: true, ...this.channels.getConfig() };
  }

  @Get('overview')
  getOverview(@Req() req: Request) {
    return { success: true, overview: this.channels.getOverview(this.uid(req)) };
  }

  @Get()
  list(@Req() req: Request) {
    return { success: true, channels: this.channels.listChannels(this.uid(req)) };
  }

  @Post()
  async create(@Body() body: CreateChannelDto, @Req() req: Request) {
    const channel = await this.channels.createChannel(this.uid(req), body || {});
    return { success: true, channel };
  }

  @Post('import')
  importList(@Body() body: ImportListDto, @Req() req: Request) {
    return { success: true, ...this.channels.importList(this.uid(req), body) };
  }

  @Post('presets/:presetId')
  addPreset(@Param('presetId') presetId: string, @Req() req: Request) {
    return { success: true, channel: this.channels.addPreset(this.uid(req), presetId) };
  }

  @Get('review')
  review(
    @Query('channelId') channelId: string,
    @Query('platform') platform: string,
    @Query('kind') kind: string,
    @Query('mastery') mastery: string,
    @Query('tier') tier: string,
    @Query('favorite') favorite: string,
    @Query('due') due: string,
    @Query('sort') sort: string,
    @Query('q') q: string,
    @Query('page') page: string,
    @Query('limit') limit: string,
    @Req() req: Request,
  ) {
    return {
      success: true,
      ...this.channels.listReview(this.uid(req), {
        channelId,
        platform,
        kind,
        mastery,
        tier,
        favorite,
        due,
        sort: sort || 'least_reviewed',
        q,
        page: page ? Number(page) : undefined,
        limit: limit ? Number(limit) : undefined,
      }),
    };
  }

  @Get('review/summary')
  reviewSummary(@Req() req: Request) {
    return { success: true, summary: this.channels.getReviewSummary(this.uid(req)) };
  }

  @Post('review/extract-pending')
  extractPending(
    @Body()
    body: {
      channelId?: string;
      keyId?: string;
      model?: string;
      variant?: string;
      targetLanguage?: string;
    },
    @Req() req: Request,
  ) {
    return {
      success: true,
      ...this.channels.queuePendingReviews(this.uid(req), String(body?.channelId || ''), {
        keyId: body?.keyId,
        model: body?.model,
        variant: body?.variant,
        targetLanguage: body?.targetLanguage,
      }),
    };
  }

  @Post('review/bulk')
  bulkReviewAction(@Body() body: BulkReviewActionDto, @Req() req: Request) {
    return {
      success: true,
      ...this.channels.bulkReviewAction(this.uid(req), body),
    };
  }

  @Post('review/quick-add')
  quickAddReviewItem(@Body() body: QuickAddReviewItemDto, @Req() req: Request) {
    return {
      success: true,
      ...this.channels.quickAddReviewItem(this.uid(req), body),
    };
  }

  @Post('review/:itemId/log-review')
  logReviewItem(
    @Param('itemId') itemId: string,
    @Body() body: LogReviewDto,
    @Req() req: Request,
  ) {
    return {
      success: true,
      ...this.channels.logReviewItem(this.uid(req), itemId, body || {}),
    };
  }

  @Post('review/:itemId/undo-review')
  undoReviewItem(@Param('itemId') itemId: string, @Req() req: Request) {
    return {
      success: true,
      ...this.channels.undoReviewItem(this.uid(req), itemId),
    };
  }

  @Patch('review/:itemId')
  updateReviewItem(
    @Param('itemId') itemId: string,
    @Body() body: UpdateReviewItemDto,
    @Req() req: Request,
  ) {
    return {
      success: true,
      ...this.channels.updateReviewItem(this.uid(req), itemId, body || {}),
    };
  }

  @Patch('review/:itemId/mastery')
  rateReviewItem(
    @Param('itemId') itemId: string,
    @Body() body: { rating: ChannelReviewMasteryRating },
    @Req() req: Request,
  ) {
    return {
      success: true,
      ...this.channels.rateReviewItem(this.uid(req), itemId, body?.rating),
    };
  }

  @Post('review/:itemId/save-vocab')
  saveReviewItemToVault(@Param('itemId') itemId: string, @Req() req: Request) {
    return {
      success: true,
      ...this.channels.saveReviewItemToVault(this.uid(req), itemId),
    };
  }

  @Delete('review/:itemId')
  deleteReviewItem(@Param('itemId') itemId: string, @Req() req: Request) {
    return {
      success: true,
      ...this.channels.deleteReviewItem(this.uid(req), itemId),
    };
  }

  @Post('sync-all')
  syncAll(@Req() req: Request) {
    const userId = this.uid(req);
    const channels = this.channels.listChannels(userId);
    const queued = channels
      .filter((c) => c.hasMoreShorts || c.sourceKind === 'playlist')
      .map((c) => c.id);
    for (const id of queued) this.channels.startFullSync(userId, id, { auto: true });
    return { success: true, queued: queued.length };
  }

  @Get(':id')
  detail(
    @Param('id') id: string,
    @Query('status') status: string,
    @Query('q') q: string,
    @Query('page') page: string,
    @Query('limit') limit: string,
    @Req() req: Request,
  ) {
    const channel = this.channels.getChannel(this.uid(req), id, {
      status,
      q,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return { success: true, channel };
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateChannelDto, @Req() req: Request) {
    return { success: true, channel: this.channels.updateChannel(this.uid(req), id, body) };
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: Request) {
    return { success: true, ...this.channels.deleteChannel(this.uid(req), id) };
  }

  @Post(':id/reset')
  reset(@Param('id') id: string, @Req() req: Request) {
    return { success: true, ...this.channels.resetChannel(this.uid(req), id) };
  }

  @Post(':id/sync')
  async sync(@Param('id') id: string, @Req() req: Request) {
    return { success: true, ...(await this.channels.syncChannel(this.uid(req), id)) };
  }

  @Get(':id/sync-status')
  syncStatus(@Param('id') id: string, @Req() req: Request) {
    return { success: true, sync: this.channels.getSyncStatus(this.uid(req), id) };
  }

  @Get(':id/videos/:videoId/review')
  videoReview(
    @Param('id') id: string,
    @Param('videoId') videoId: string,
    @Req() req: Request,
  ) {
    return { success: true, ...this.channels.getVideoReview(this.uid(req), id, videoId) };
  }

  @Post(':id/videos/:videoId/review')
  extractVideoReview(
    @Param('id') id: string,
    @Param('videoId') videoId: string,
    @Body()
    body: {
      force?: boolean;
      keyId?: string;
      model?: string;
      variant?: string;
      targetLanguage?: string;
      manualTranscript?: string;
    },
    @Req() req: Request,
  ) {
    return {
      success: true,
      ...this.channels.queueVideoReview(this.uid(req), id, videoId, Boolean(body?.force), {
        keyId: body?.keyId,
        model: body?.model,
        variant: body?.variant,
        targetLanguage: body?.targetLanguage,
        manualTranscript: body?.manualTranscript,
      }),
    };
  }

  @Patch(':id/videos/:videoId/notes')
  updateVideoNotes(
    @Param('id') id: string,
    @Param('videoId') videoId: string,
    @Body() body: { notes?: string },
    @Req() req: Request,
  ) {
    return {
      success: true,
      ...this.channels.updateVideoNotes(this.uid(req), id, videoId, String(body?.notes ?? '')),
    };
  }

  @Post(':id/videos/:videoId/review/manual')
  addManualVideoReview(
    @Param('id') id: string,
    @Param('videoId') videoId: string,
    @Body()
    body: {
      text: string;
      kind?: ChannelReviewItemKind;
      translation?: string;
      meaning?: string;
      ipa?: string;
      exampleEn?: string;
      exampleTr?: string;
      startSec?: number;
    },
    @Req() req: Request,
  ) {
    return {
      success: true,
      ...this.channels.addManualReviewItem(this.uid(req), id, videoId, body),
    };
  }

  @Post(':id/load-more')
  async loadMore(@Param('id') id: string, @Req() req: Request) {
    return { success: true, ...(await this.channels.loadMoreShorts(this.uid(req), id)) };
  }

  @Post(':id/videos')
  addVideos(@Param('id') id: string, @Body() body: AddChannelVideosDto, @Req() req: Request) {
    return { success: true, ...this.channels.addVideos(this.uid(req), id, body || {}) };
  }

  @Delete(':id/videos/:videoId')
  removeVideo(@Param('id') id: string, @Param('videoId') videoId: string, @Req() req: Request) {
    return { success: true, ...this.channels.deleteVideo(this.uid(req), id, videoId) };
  }

  @Post(':id/videos/:videoId/toggle')
  toggle(
    @Param('id') id: string,
    @Param('videoId') videoId: string,
    @Body() body: ToggleVideoItemDto,
    @Req() req: Request,
  ) {
    return { success: true, ...this.channels.toggleItem(this.uid(req), id, videoId, body || {}) };
  }

  @Post(':id/videos/:videoId/words')
  addWord(
    @Param('id') id: string,
    @Param('videoId') videoId: string,
    @Body() body: AddVideoWordDto,
    @Req() req: Request,
  ) {
    return { success: true, ...this.channels.addVideoWord(this.uid(req), id, videoId, body) };
  }

  @Post(':id/videos/:videoId/extract')
  async extract(
    @Param('id') id: string,
    @Param('videoId') videoId: string,
    @Body() body: AiExtractVideoWordsDto,
    @Req() req: Request,
  ) {
    const userId = this.uid(req);
    try {
      return { success: true, ...(await this.channels.extractWords(userId, id, videoId, body || {})) };
    } catch (err: any) {
      if (err instanceof HttpException) throw err;
      throw new HttpException(err?.message || 'AI word extraction failed.', HttpStatus.BAD_GATEWAY);
    }
  }
}
