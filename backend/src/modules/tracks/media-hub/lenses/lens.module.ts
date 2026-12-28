import { Module } from '@nestjs/common';
import { HistoryRepository } from '../../../../core/database/history.repository';
import { SqliteService } from '../../../../core/database/sqlite.service';
import { AuthService } from '../../../auth/auth.service';
import { LensController } from './lens.controller';
import { LensRepository } from './lens.repository';
import { LensService } from './lens.service';

@Module({
  controllers: [LensController],
  providers: [SqliteService, AuthService, HistoryRepository, LensRepository, LensService],
})
export class LensModule {}
