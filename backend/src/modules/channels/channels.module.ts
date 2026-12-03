import { Module } from '@nestjs/common';
import { AiClient } from '../../core/ai/ai.client';
import { SqliteService } from '../../core/database/sqlite.service';
import { AiProvidersModule } from '../ai-providers/ai-providers.module';
import { AuthService } from '../auth/auth.service';
import { VocabularyService } from '../vocabulary/vocabulary.service';
import { ChannelsController } from './channels.controller';
import { ChannelsDiscoveryService } from './channels.discovery.service';
import { ChannelsRepository } from './channels.repository';
import { ChannelsService } from './channels.service';
import { ChannelsYoutubeService } from './channels.youtube.service';

@Module({
  imports: [AiProvidersModule],
  controllers: [ChannelsController],
  providers: [
    SqliteService,
    AuthService,
    AiClient,
    VocabularyService,
    ChannelsRepository,
    ChannelsDiscoveryService,
    ChannelsYoutubeService,
    ChannelsService,
  ],
  exports: [ChannelsService, ChannelsRepository],
})
export class ChannelsModule {}
