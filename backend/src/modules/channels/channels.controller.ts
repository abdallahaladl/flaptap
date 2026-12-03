import { Body, Controller, Delete, Get, HttpException, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { ChannelsService } from './channels.service';
import {
  AddChannelVideosDto,
  AddVideoWordDto,
  AiExtractVideoWordsDto,
  CreateChannelDto,
  ToggleVideoItemDto,
  UpdateChannelDto,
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

  @Post('presets/:presetId')
  addPreset(@Param('presetId') presetId: string, @Req() req: Request) {
    return { success: true, channel: this.channels.addPreset(this.uid(req), presetId) };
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
