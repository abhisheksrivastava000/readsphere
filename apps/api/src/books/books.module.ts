import { Module } from '@nestjs/common';
import { BooksController } from './books.controller';
import { BooksService } from './books.service';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { BookTextService } from '../ai/book-text.service';

@Module({
  imports: [PrismaModule, StorageModule],
  controllers: [BooksController],
  providers: [BooksService, BookTextService],
  exports: [BooksService],
})
export class BooksModule {}
