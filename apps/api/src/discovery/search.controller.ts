import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsageService } from '../usage/usage.service';
import { DiscoveryService } from './discovery.service';
import { StorySearchDto } from './dto/story-search.dto';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('search')
@UseGuards(JwtAuthGuard)
export class SearchController {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly usage: UsageService,
  ) {}

  @Post('story')
  async storySearch(@Req() req: AuthedRequest, @Body() dto: StorySearchDto) {
    await this.usage.consumeAiTokens(req.user.id);
    this.usage.consume(req.user.id, 'ai');
    return this.discovery.storySearch(dto.query);
  }

  @Get('recommendations')
  recommendations(@Req() req: AuthedRequest) {
    return this.discovery.recommendations(req.user.id);
  }
}

@Controller('dictionary')
@UseGuards(JwtAuthGuard)
export class DictionaryController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Get(':word')
  lookup(@Param('word') word: string) {
    return this.discovery.lookupWord(word);
  }
}
