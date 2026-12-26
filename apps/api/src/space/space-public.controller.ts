import { Controller, Get, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import { Response } from 'express';
import { SpaceService } from './space.service';

@Controller('space')
export class SpacePublicController {
  constructor(private readonly space: SpaceService) {}

  @Get('drafts/:token')
  getDraft(@Param('token') token: string) {
    return this.space.getPublicDraft(token);
  }

  @Get('media/:id')
  async getMedia(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const media = await this.space.getMedia(id);
    res.set({
      'Content-Type': media.mimeType,
      'Content-Length': String(media.buffer.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(media.buffer);
  }
}
