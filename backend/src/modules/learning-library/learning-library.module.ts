import { Module } from '@nestjs/common';
import { WordLookupService } from '../../core/ai/word-lookup.service';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { LearningDomainRegistry } from './domains/learning-domain.registry';
import { NaturalAmericanEnglishDomainStrategy } from './domains/natural-american-english.strategy';
import { ProgrammingTerminologyDomainStrategy } from './domains/programming-terminology.strategy';
import { TechnicalVocabularyDomainStrategy } from './domains/technical-vocabulary.strategy';
import { LearningLibraryController } from './learning-library.controller';
import { LearningLibraryRepository } from './learning-library.repository';
import { LearningLibraryTranslationService } from './learning-library-translation.service';
import { LearningLibraryService } from './learning-library.service';

@Module({
  imports: [],
  controllers: [LearningLibraryController],
  providers: [
    SqliteService,
    AuthService,
    WordLookupService,
    NaturalAmericanEnglishDomainStrategy,
    TechnicalVocabularyDomainStrategy,
    ProgrammingTerminologyDomainStrategy,
    LearningDomainRegistry,
    LearningLibraryRepository,
    LearningLibraryTranslationService,
    LearningLibraryService,
  ],
  exports: [LearningLibraryService, LearningLibraryTranslationService, LearningDomainRegistry],
})
export class LearningLibraryModule {}
