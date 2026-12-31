import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsageService } from '../usage/usage.service';
import { BookChatService } from './book-chat.service';
import { SendBookChatDto } from './dto/book-chat.dto';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('ai/books')
@UseGuards(JwtAuthGuard)
export class BookChatController {
  constructor(
    private readonly chat: BookChatService,
    private readonly usage: UsageService,
  ) {}

  @Get(':bookId/chat')
  getHistory(@Req() req: AuthedRequest, @Param('bookId') bookId: string) {
    return this.chat.getHistory(req.user.id, bookId);
  }

  @Post(':bookId/chat')
  async send(@Req() req: AuthedRequest, @Param('bookId') bookId: string, @Body() dto: SendBookChatDto) {
    await this.usage.consumeAiTokens(req.user.id);
    this.usage.consume(req.user.id, 'ai');
    return this.chat.send(req.user.id, bookId, dto);
  }

  @Delete(':bookId/chat')
  clear(@Req() req: AuthedRequest, @Param('bookId') bookId: string) {
    return this.chat.clear(req.user.id, bookId);
  }
}
