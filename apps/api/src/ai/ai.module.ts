import { Module } from '@nestjs/common';
import { BooksModule } from '../books/books.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { BookChatController } from './book-chat.controller';
import { BookChatService } from './book-chat.service';
import { BookTextService } from './book-text.service';

@Module({
  imports: [PrismaModule, BooksModule],
  controllers: [AiController, BookChatController],
  providers: [AiService, BookChatService, BookTextService],
  exports: [AiService, BookTextService],
})
export class AiModule {}
