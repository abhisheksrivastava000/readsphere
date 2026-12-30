import { Controller, Get, Headers, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import { Response } from 'express';
import { sendMediaWithRange } from '../storage/byte-range';
import { PodcastService } from './podcast.service';

@Controller('podcasts')
export class PodcastPublicController {
  constructor(private readonly podcasts: PodcastService) {}

  @Get('episodes/:episodeId/media')
  async streamEpisode(
    @Param('episodeId', ParseUUIDPipe) episodeId: string,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ) {
    const media = await this.podcasts.getEpisodeMedia(episodeId);
    sendMediaWithRange(res, media.buffer, {
      mimeType: media.mimeType,
      cacheControl: 'public, max-age=3600',
      range,
    });
  }
}
