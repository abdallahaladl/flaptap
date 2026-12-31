import { Controller, Get, Req } from '@nestjs/common';
import { Request } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { HomeDiscoveriesService } from './home.discoveries.service';
import { HomeService } from './home.service';

@Controller('api/home')
export class HomeController {
  constructor(
    private readonly home: HomeService,
    private readonly discoveries: HomeDiscoveriesService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  overview(@Req() req: Request) {
    return this.home.overview(requireAuthenticatedUser(req, this.auth).userId);
  }

  @Get('discoveries')
  async english(@Req() req: Request) {
    requireAuthenticatedUser(req, this.auth);
    return { items: await this.discoveries.list() };
  }
}
