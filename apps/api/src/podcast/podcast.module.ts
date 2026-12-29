import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { PodcastController } from './podcast.controller';
import { PodcastPublicController } from './podcast-public.controller';
import { PodcastService } from './podcast.service';

@Module({
  imports: [PrismaModule, StorageModule, AuthModule],
  controllers: [PodcastController, PodcastPublicController],
  providers: [PodcastService],
})
export class PodcastModule {}
