import { Global, Module } from '@nestjs/common';
import { HistoryRepository } from '../../core/database/history.repository';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { SharedSourcesModule } from '../shared-sources/shared-sources.module';
import { LensRepository } from '../tracks/media-hub/lenses/lens.repository';
import { AuditLogRepository } from './audit-log.repository';
import { DataLifecycleController } from './data-lifecycle.controller';
import { DataLifecycleService } from './data-lifecycle.service';

@Global()
@Module({
  imports: [SharedSourcesModule],
  controllers: [DataLifecycleController],
  providers: [
    SqliteService,
    AuthService,
    HistoryRepository,
    AuditLogRepository,
    LensRepository,
    DataLifecycleService,
  ],
  exports: [AuditLogRepository, DataLifecycleService],
})
export class DataLifecycleModule {}
