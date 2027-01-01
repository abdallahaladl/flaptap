import { Module } from '@nestjs/common';
import { SqliteService } from './core/database/sqlite.service';
import { HistoryRepository } from './core/database/history.repository';
import { WordLookupService } from './core/ai/word-lookup.service';

import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { VocabularyController, VocabularyService } from './modules/vocabulary/vocabulary.service';

import { PlayroomController } from './modules/playroom/playroom.controller';
import { PlayroomService } from './modules/playroom/playroom.service';
import { PlayroomTranslationService } from './modules/playroom/playroom.translation.service';
import { PlayroomAnalysisService } from './modules/playroom/playroom.analysis.service';
import { PlayroomCoachGlossService } from './modules/playroom/playroom.coach-gloss.service';
import { PlayroomReviewService } from './modules/playroom/playroom.review.service';
import { PlayroomAskService } from './modules/playroom/playroom.ask.service';
import { PlayroomTestService } from './modules/playroom/playroom.test.service';
import { LensModule } from './modules/playroom/lenses/lens.module';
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
import { ContentMaxModule } from './modules/content-max/content-max.module';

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
    ContentMaxModule,
    LensModule,
    PracticeModule,
    HomeModule,
    PhrasesModule,
  ],
  controllers: [
    HealthController,
    AuthController,
    VocabularyController,
    PlayroomController,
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
    PlayroomTranslationService,
    PlayroomAnalysisService,
    PlayroomCoachGlossService,
    PlayroomReviewService,
    PlayroomAskService,
    PlayroomTestService,
    PlayroomService,
    StreetTalkService,
    PhoneticsService,
  ],
})
export class AppModule {}
