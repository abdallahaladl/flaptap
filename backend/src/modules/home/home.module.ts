import { Module } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';
import { AuthService } from '../auth/auth.service';
import { ContentPlusModule } from '../content-plus/content-plus.module';
import { HomeController } from './home.controller';
import { HomeDiscoveriesService } from './home.discoveries.service';
import { HomeService } from './home.service';

@Module({
  imports: [ContentPlusModule],
  controllers: [HomeController],
  providers: [SqliteService, AuthService, HomeService, HomeDiscoveriesService],
})
export class HomeModule {}
