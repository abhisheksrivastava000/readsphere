import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SpaceController } from './space.controller';
import { SpacePublicController } from './space-public.controller';
import { SpaceService } from './space.service';

@Module({
  imports: [PrismaModule, StorageModule, NotificationsModule],
  controllers: [SpaceController, SpacePublicController],
  providers: [SpaceService],
})
export class SpaceModule {}
