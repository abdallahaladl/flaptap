import { Module } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { VocabularyService } from '../vocabulary/vocabulary.service';
import { ContentMaxChannelService } from './content-max.channel.service';
import { ContentMaxController } from './content-max.controller';
import { ContentMaxEvents } from './content-max.events';
import { ContentMaxFeedsService } from './content-max.feeds.service';
import { ContentMaxFetchService } from './content-max.fetch.service';
import { ContentMaxFreshnessService } from './content-max.freshness.service';
import { ContentMaxInspectService } from './content-max.inspect.service';
import { ContentMaxPlaylistService } from './content-max.playlist.service';
import { ContentMaxProgressRepository } from './content-max.progress.repository';
import { ContentMaxRepository } from './content-max.repository';
import { ContentMaxService } from './content-max.service';
import { ContentMaxSyncService } from './content-max.sync.service';

@Module({
  controllers: [ContentMaxController],
  providers: [
    SqliteService,
    AuthService,
    VocabularyService,
    ContentMaxRepository,
    ContentMaxProgressRepository,
    ContentMaxEvents,
    ContentMaxFetchService,
    ContentMaxChannelService,
    ContentMaxPlaylistService,
    ContentMaxFeedsService,
    ContentMaxInspectService,
    ContentMaxSyncService,
    ContentMaxFreshnessService,
    ContentMaxService,
  ],
  exports: [ContentMaxRepository, ContentMaxFetchService],
})
export class ContentMaxModule {}
