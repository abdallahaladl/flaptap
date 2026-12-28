import { Module } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { SharedSourcesModule } from '../shared-sources/shared-sources.module';
import { VocabularyService } from '../vocabulary/vocabulary.service';
import { ChannelsController } from './channels.controller';
import { ChannelsDiscoveryService } from './channels.discovery.service';
import { ChannelsPlatformService } from './channels.platform.service';
import { ChannelsPlaylistService } from './channels.playlist.service';
import { ChannelsRepository } from './channels.repository';
import { ChannelsReviewService } from './channels.review.service';
import { ChannelsService } from './channels.service';
import { ChannelsYoutubeService } from './channels.youtube.service';

@Module({
  imports: [SharedSourcesModule],
  controllers: [ChannelsController],
  providers: [
    SqliteService,
    AuthService,
    VocabularyService,
    ChannelsRepository,
    ChannelsDiscoveryService,
    ChannelsPlatformService,
    ChannelsYoutubeService,
    ChannelsPlaylistService,
    ChannelsReviewService,
    ChannelsService,
  ],
  exports: [ChannelsService, ChannelsRepository],
})
export class ChannelsModule {}
