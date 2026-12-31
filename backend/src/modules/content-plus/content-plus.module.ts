import { Module } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { VocabularyService } from '../vocabulary/vocabulary.service';
import { ContentPlusChannelService } from './content-plus.channel.service';
import { ContentPlusController } from './content-plus.controller';
import { ContentPlusEvents } from './content-plus.events';
import { ContentPlusFeedsService } from './content-plus.feeds.service';
import { ContentPlusFetchService } from './content-plus.fetch.service';
import { ContentPlusFreshnessService } from './content-plus.freshness.service';
import { ContentPlusInspectService } from './content-plus.inspect.service';
import { ContentPlusPlaylistService } from './content-plus.playlist.service';
import { ContentPlusProgressRepository } from './content-plus.progress.repository';
import { ContentPlusRepository } from './content-plus.repository';
import { ContentPlusService } from './content-plus.service';
import { ContentPlusSyncService } from './content-plus.sync.service';

@Module({
  controllers: [ContentPlusController],
  providers: [
    SqliteService,
    AuthService,
    VocabularyService,
    ContentPlusRepository,
    ContentPlusProgressRepository,
    ContentPlusEvents,
    ContentPlusFetchService,
    ContentPlusChannelService,
    ContentPlusPlaylistService,
    ContentPlusFeedsService,
    ContentPlusInspectService,
    ContentPlusSyncService,
    ContentPlusFreshnessService,
    ContentPlusService,
  ],
  exports: [ContentPlusRepository, ContentPlusFetchService],
})
export class ContentPlusModule {}
