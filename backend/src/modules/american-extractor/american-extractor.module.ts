import { Module } from '@nestjs/common';
import { WordLookupService } from '../../core/ai/word-lookup.service';
import { HistoryRepository } from '../../core/database/history.repository';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { SharedSourcesModule } from '../shared-sources/shared-sources.module';
import { AmericanExtractorController } from './american-extractor.controller';
import { AmericanExtractorRepository } from './american-extractor.repository';
import { AmericanExtractorService } from './american-extractor.service';
import { ArticleReaderService } from './sources/article-reader.service';
import { SourceResolverService } from './sources/source-resolver.service';
import { VisionOcrService } from './sources/vision-ocr.service';

@Module({
  imports: [SharedSourcesModule],
  controllers: [AmericanExtractorController],
  providers: [
    SqliteService,
    AuthService,
    WordLookupService,
    HistoryRepository,
    ArticleReaderService,
    VisionOcrService,
    SourceResolverService,
    AmericanExtractorRepository,
    AmericanExtractorService,
  ],
  exports: [AmericanExtractorService],
})
export class AmericanExtractorModule {}
