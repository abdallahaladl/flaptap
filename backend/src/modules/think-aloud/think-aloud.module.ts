import { Module } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { SharedSourcesModule } from '../shared-sources/shared-sources.module';
import { ThinkAloudController } from './think-aloud.controller';
import { ThinkAloudRepository } from './think-aloud.repository';
import { ThinkAloudService } from './think-aloud.service';

@Module({
  imports: [SharedSourcesModule],
  controllers: [ThinkAloudController],
  providers: [
    SqliteService,
    AuthService,
    ThinkAloudRepository,
    ThinkAloudService,
  ],
  exports: [ThinkAloudService, ThinkAloudRepository],
})
export class ThinkAloudModule {}
