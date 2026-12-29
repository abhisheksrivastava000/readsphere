import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ChatService } from './chat.service';
import { CreateReportDto, SendMessageDto } from './dto/chat.dto';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('chat')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('conversations')
  listConversations(@Req() req: AuthedRequest) {
    return this.chat.listConversations(req.user.id);
  }

  @Get('messages/:userId')
  listMessages(@Req() req: AuthedRequest, @Param('userId') userId: string) {
    return this.chat.listMessages(req.user.id, userId);
  }

  @Post('messages')
  sendMessage(@Req() req: AuthedRequest, @Body() dto: SendMessageDto) {
    return this.chat.sendMessage(req.user.id, dto);
  }

  @Post('users/:userId/block')
  blockUser(@Req() req: AuthedRequest, @Param('userId') userId: string) {
    return this.chat.blockUser(req.user.id, userId);
  }

  @Delete('users/:userId/block')
  unblockUser(@Req() req: AuthedRequest, @Param('userId') userId: string) {
    return this.chat.unblockUser(req.user.id, userId);
  }

  @Post('reports')
  createReport(@Req() req: AuthedRequest, @Body() dto: CreateReportDto) {
    return this.chat.createReport(req.user.id, dto);
  }
}
