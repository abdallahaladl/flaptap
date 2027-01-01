import { Module } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { ContentMaxModule } from '../content-max/content-max.module';
import { HomeController } from './home.controller';
import { HomeDiscoveriesService } from './home.discoveries.service';
import { HomeService } from './home.service';

@Module({
  imports: [ContentMaxModule],
  controllers: [HomeController],
  providers: [SqliteService, AuthService, HomeService, HomeDiscoveriesService],
})
export class HomeModule {}
