import { Controller, Get, Module, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { SqliteService } from '../../core/database/sqlite.service';
import { requireAuthenticatedUser } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { PhraseQuery, PhrasesService } from './phrases.service';

@Controller('api/phrases')
export class PhrasesController {
  constructor(
    private readonly phrases: PhrasesService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  list(@Req() req: Request, @Query() query: PhraseQuery) {
    return this.phrases.list(requireAuthenticatedUser(req, this.auth).userId, query);
  }
}

@Module({
  controllers: [PhrasesController],
  providers: [SqliteService, AuthService, PhrasesService],
})
export class PhrasesModule {}
