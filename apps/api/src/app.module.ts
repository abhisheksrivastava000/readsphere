import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { BooksModule } from './books/books.module';
import { MeModule } from './me/me.module';
import { AudiobooksModule } from './audiobooks/audiobooks.module';
import { AdminModule } from './admin/admin.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    MeModule,
    BooksModule,
    AudiobooksModule,
    AdminModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
