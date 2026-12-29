import { Controller, Get, Headers, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import { Response } from 'express';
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
    const total = media.buffer.length;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
    if (match && (match[1] || match[2])) {
      const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
      let end = match[1] && match[2] ? Number(match[2]) : total - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${total}`);
        res.send();
        return;
      }
      end = Math.min(end, total - 1);
      const chunk = media.buffer.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(chunk.length));
      res.send(chunk);
      return;
    }

    res.setHeader('Content-Length', String(total));
    res.send(media.buffer);
  }
}
