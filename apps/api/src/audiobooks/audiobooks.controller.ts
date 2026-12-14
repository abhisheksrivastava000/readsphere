import { Body, Controller, Post, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GenerateAudiobookDto } from './dto/generate-audiobook.dto';
import { AudiobooksService } from './audiobooks.service';

@Controller('audiobooks')
@UseGuards(JwtAuthGuard)
export class AudiobooksController {
  constructor(private readonly audiobooksService: AudiobooksService) {}

  @Post('generate')
  async generate(
    @Body() dto: GenerateAudiobookDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Buffer> {
    response.set({
      'Content-Type': 'audio/mpeg',
      'Content-Disposition': 'attachment; filename="audiobook.mp3"',
    });
    return this.audiobooksService.generate(dto);
  }
}
