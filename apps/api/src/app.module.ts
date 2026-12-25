import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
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
import { UsageModule } from './usage/usage.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    UsageModule,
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
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
