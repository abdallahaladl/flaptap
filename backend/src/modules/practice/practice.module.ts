import { Module } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { PracticeController } from './practice.controller';
import { PracticeService } from './practice.service';

@Module({
  controllers: [PracticeController],
  providers: [SqliteService, AuthService, PracticeService],
})
export class PracticeModule {}
