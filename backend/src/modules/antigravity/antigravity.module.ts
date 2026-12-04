import { Global, Module } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { AntigravityCliRunner } from './antigravity-cli.runner';
import { AntigravityController } from './antigravity.controller';
import { AntigravityRepository } from './antigravity.repository';
import { AntigravityService } from './antigravity.service';
import { AntigravitySyncService } from './antigravity-sync.service';

@Global()
@Module({
  controllers: [AntigravityController],
  providers: [
    SqliteService,
    AuthService,
    AntigravityCliRunner,
    AntigravitySyncService,
    AntigravityRepository,
    AntigravityService,
  ],
  exports: [
    AntigravityCliRunner,
    AntigravitySyncService,
    AntigravityRepository,
    AntigravityService,
  ],
})
export class AntigravityModule {}
