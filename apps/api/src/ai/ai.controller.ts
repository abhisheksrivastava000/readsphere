import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsageService } from '../usage/usage.service';
import { AskBookCompanionDto } from './dto/ask-book-companion.dto';
import { AiService } from './ai.service';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(
    private readonly aiService: AiService,
    private readonly usage: UsageService,
  ) {}

  @Get('usage')
  usageInfo(@Req() req: AuthedRequest) {
    return this.usage.aiQuota(req.user.id);
  }

  @Post('ask')
  async ask(@Req() req: AuthedRequest, @Body() dto: AskBookCompanionDto): Promise<{ answer: string }> {
    await this.usage.consumeAiTokens(req.user.id);
    this.usage.consume(req.user.id, 'ai');
    return this.aiService.ask(dto);
  }
}
