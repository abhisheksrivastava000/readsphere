import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { BooksModule } from './books/books.module';
import { MeModule } from './me/me.module';
import { LibraryModule } from './library/library.module';
import { SpaceModule } from './space/space.module';
import { ChatModule } from './chat/chat.module';
import { StudioModule } from './studio/studio.module';
import { AudiobooksModule } from './audiobooks/audiobooks.module';
import { NarrationModule } from './narration/narration.module';
import { AdminModule } from './admin/admin.module';
import { PaymentsModule } from './payments/payments.module';
import { AiModule } from './ai/ai.module';
import { DiscoveryModule } from './discovery/discovery.module';
import { WhiteboardModule } from './whiteboard/whiteboard.module';
import { RemindersModule } from './reminders/reminders.module';
import { PodcastModule } from './podcast/podcast.module';
import { ReportsModule } from './reports/reports.module';
import { NotificationsModule } from './notifications/notifications.module';
import { StoryModule } from './stories/story.module';
import { UsageModule } from './usage/usage.module';
import { AuditModule } from './audit/audit.module';
import { HealthModule } from './health/health.module';
import { LoggingInterceptor } from './common/logging.interceptor';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    UsageModule,
    AuditModule,
    HealthModule,
    PrismaModule,
    AuthModule,
    MeModule,
    LibraryModule,
    SpaceModule,
    ChatModule,
    StudioModule,
    BooksModule,
    AudiobooksModule,
    NarrationModule,
    AdminModule,
    PaymentsModule,
    AiModule,
    DiscoveryModule,
    WhiteboardModule,
    RemindersModule,
    PodcastModule,
    StoryModule,
    ReportsModule,
    NotificationsModule,
  ],
  controllers: [],
  providers: [{ provide: APP_INTERCEPTOR, useClass: LoggingInterceptor }],
})
export class AppModule {}
