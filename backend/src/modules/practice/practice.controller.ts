import { Body, Controller, Get, HttpCode, Post, Put, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { PracticeService } from './practice.service';

@Controller('api/practice')
export class PracticeController {
  constructor(
    private readonly practice: PracticeService,
    private readonly auth: AuthService,
  ) {}

  private uid(req: Request): string {
    return requireAuthenticatedUser(req, this.auth).userId;
  }

  @Get()
  overview(@Req() req: Request, @Query('days') days?: string) {
    const userId = this.uid(req);
    return {
      ...this.practice.summary(userId),
      days: this.practice.days(userId, days),
      recall: this.practice.recall(userId, 30),
    };
  }

  @Post('time')
  @HttpCode(200)
  addTime(@Req() req: Request, @Body() body: { listening?: number; speaking?: number; recall?: number }) {
    const userId = this.uid(req);
    const countedSeconds = this.practice.addTime(userId, body);
    return { countedSeconds, ...this.practice.summary(userId) };
  }

  @Put('time-zone')
  setTimeZone(@Req() req: Request, @Body() body: { timeZone?: string }) {
    const userId = this.uid(req);
    this.practice.setTimeZone(userId, body?.timeZone);
    return this.practice.summary(userId);
  }
}
