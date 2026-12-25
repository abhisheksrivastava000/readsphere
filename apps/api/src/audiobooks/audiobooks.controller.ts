import { Body, Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsageService } from '../usage/usage.service';
import { GenerateAudiobookDto } from './dto/generate-audiobook.dto';
import { AudiobooksService } from './audiobooks.service';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('audiobooks')
@UseGuards(JwtAuthGuard)
export class AudiobooksController {
  constructor(
    private readonly audiobooksService: AudiobooksService,
    private readonly usage: UsageService,
  ) {}

  @Post('generate')
  async generate(
    @Req() req: AuthedRequest,
    @Body() dto: GenerateAudiobookDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Buffer> {
    this.usage.consume(req.user.id, 'audio');
    response.set({
      'Content-Type': 'audio/mpeg',
      'Content-Disposition': 'attachment; filename="audiobook.mp3"',
    });
    return this.audiobooksService.generate(dto);
  }
}
