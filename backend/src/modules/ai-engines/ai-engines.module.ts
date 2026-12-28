import { Global, MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { aiRequestContext } from '../../core/ai/ai-request-context';
import { SqliteService } from '../../core/database/sqlite.service';
import { resolveRequestIdentity } from '../auth/auth.request';
import { AuthService } from '../auth/auth.service';
import { AiAgentsService } from './ai-engines.agents.service';
import { AiCatalogService } from './ai-engines.catalog.service';
import { AiEnginesController } from './ai-engines.controller';
import { AiLinkDetectorService } from './ai-engines.detector.service';
import { AiHttpService } from './ai-engines.http.service';
import { AiEnginesRepository } from './ai-engines.repository';
import { AiEnginesService } from './ai-engines.service';

@Global()
@Module({
  controllers: [AiEnginesController],
  providers: [
    SqliteService,
    AuthService,
    AiCatalogService,
    AiHttpService,
    AiAgentsService,
    AiLinkDetectorService,
    AiEnginesRepository,
    AiEnginesService,
  ],
  exports: [AiEnginesService],
})
export class AiEnginesModule implements NestModule {
  constructor(private readonly auth: AuthService) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply((req: Request, _res: Response, next: NextFunction) =>
        aiRequestContext.run(() => resolveRequestIdentity(req, this.auth).userId, next),
      )
      .forRoutes({ path: 'api/*', method: RequestMethod.ALL });
  }
}
