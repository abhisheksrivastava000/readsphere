import { Controller, Get, Headers, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import { Response } from 'express';
import { sendMediaWithRange } from '../storage/byte-range';
import { StoryService } from './story.service';

@Controller('stories')
export class StoryPublicController {
  constructor(private readonly stories: StoryService) {}

  @Get(':id/media')
  async streamStory(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ) {
    const media = await this.stories.getStoryMedia(id);
    sendMediaWithRange(res, media.buffer, {
      mimeType: media.mimeType,
      cacheControl: 'public, max-age=3600',
      range,
    });
  }
}
