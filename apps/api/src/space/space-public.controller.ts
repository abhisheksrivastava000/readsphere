import { Controller, Get, Headers, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import { Response } from 'express';
import { sendMediaWithRange } from '../storage/byte-range';
import { SpaceService } from './space.service';

@Controller('space')
export class SpacePublicController {
  constructor(private readonly space: SpaceService) {}

  @Get('drafts/:token')
  getDraft(@Param('token') token: string) {
    return this.space.getPublicDraft(token);
  }

  @Get('media/:id')
  async getMedia(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ) {
    const media = await this.space.getMedia(id);
    sendMediaWithRange(res, media.buffer, {
      mimeType: media.mimeType,
      cacheControl: 'public, max-age=31536000, immutable',
      range,
    });
  }
}
