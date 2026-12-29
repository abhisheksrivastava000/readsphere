import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { StoryController } from './story.controller';
import { StoryPublicController } from './story-public.controller';
import { StoryService } from './story.service';

@Module({
  imports: [PrismaModule, StorageModule, AuthModule],
  controllers: [StoryController, StoryPublicController],
  providers: [StoryService],
})
export class StoryModule {}
