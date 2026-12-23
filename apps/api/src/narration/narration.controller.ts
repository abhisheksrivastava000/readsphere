import { Controller, Get, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { NarrationService } from './narration.service';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('narration')
@UseGuards(JwtAuthGuard)
export class NarrationController {
  constructor(private readonly narration: NarrationService) {}

  @Get('articles/:id')
  getArticleNarration(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.narration.getArticleNarration(req.user.id, id);
  }

  @Post('articles/:id')
  requestArticleNarration(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.narration.requestArticleNarration(req.user.id, id);
  }

  @Get('articles/:id/audio')
  async getArticleAudio(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const audio = await this.narration.getArticleAudio(req.user.id, id);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(audio.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(audio);
  }
}
