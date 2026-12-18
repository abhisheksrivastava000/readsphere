import { Body, Controller, Post } from '@nestjs/common';
import { AskBookCompanionDto } from './dto/ask-book-companion.dto';
import { AiService } from './ai.service';

@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('ask')
  ask(@Body() dto: AskBookCompanionDto): Promise<{ answer: string }> {
    return this.aiService.ask(dto);
  }
}
