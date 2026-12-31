import { Module } from '@nestjs/common';
import { SqliteService } from './core/database/sqlite.service';
import { HistoryRepository } from './core/database/history.repository';
import { WordLookupService } from './core/ai/word-lookup.service';

import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { VocabularyController, VocabularyService } from './modules/vocabulary/vocabulary.service';

import { MediaHubController } from './modules/tracks/media-hub/media-hub.controller';
import { MediaHubService } from './modules/tracks/media-hub/media-hub.service';
import { MediaHubTranslationService } from './modules/tracks/media-hub/media-hub.translation.service';
import { MediaHubAnalysisService } from './modules/tracks/media-hub/media-hub.analysis.service';
import { MediaHubCoachGlossService } from './modules/tracks/media-hub/media-hub.coach-gloss.service';
import { MediaHubReviewService } from './modules/tracks/media-hub/media-hub.review.service';
import { MediaHubAskService } from './modules/tracks/media-hub/media-hub.ask.service';
import { MediaHubTestService } from './modules/tracks/media-hub/media-hub.test.service';
import { LensModule } from './modules/tracks/media-hub/lenses/lens.module';
import { StreetTalkController, StreetTalkService } from './modules/tracks/street-talk/street-talk.service';
import { PhoneticsController, PhoneticsService } from './modules/tracks/phonetics/phonetics.service';
import { HistoryController } from './modules/history/history.controller';
import { LanguagesController } from './modules/languages/languages.controller';
import { HealthController } from './modules/health/health.controller';
import { AiEnginesModule } from './modules/ai-engines/ai-engines.module';
import { AntigravityModule } from './modules/antigravity/antigravity.module';
import { LearningLibraryModule } from './modules/learning-library/learning-library.module';
import { AmericanExtractorModule } from './modules/american-extractor/american-extractor.module';
import { SharedSourcesModule } from './modules/shared-sources/shared-sources.module';
import { ThinkAloudModule } from './modules/think-aloud/think-aloud.module';
import { DataLifecycleModule } from './modules/data-lifecycle/data-lifecycle.module';
import { AiChatModule } from './modules/ai-chat/ai-chat.module';
import { HomeModule } from './modules/home/home.module';
import { PhrasesModule } from './modules/phrases/phrases.module';
import { PracticeModule } from './modules/practice/practice.module';
import { ContentPlusModule } from './modules/content-plus/content-plus.module';

@Module({
  imports: [
    SharedSourcesModule,
    AiEnginesModule,
    AntigravityModule,
    AiChatModule,
    DataLifecycleModule,
    LearningLibraryModule,
    AmericanExtractorModule,
    ThinkAloudModule,
    ContentPlusModule,
    LensModule,
    PracticeModule,
    HomeModule,
    PhrasesModule,
  ],
  controllers: [
    HealthController,
    AuthController,
    VocabularyController,
    MediaHubController,
    StreetTalkController,
    PhoneticsController,
    HistoryController,
    LanguagesController,
  ],
  providers: [
    SqliteService,
    HistoryRepository,
    WordLookupService,
    AuthService,
    VocabularyService,
    MediaHubTranslationService,
    MediaHubAnalysisService,
    MediaHubCoachGlossService,
    MediaHubReviewService,
    MediaHubAskService,
    MediaHubTestService,
    MediaHubService,
    StreetTalkService,
    PhoneticsService,
  ],
})
export class AppModule {}
