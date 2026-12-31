import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { LibraryController } from './library.controller';
import { BooksCommunityController } from './books-community.controller';
import { LibraryService } from './library.service';

@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [LibraryController, BooksCommunityController],
  providers: [LibraryService],
})
export class LibraryModule {}
