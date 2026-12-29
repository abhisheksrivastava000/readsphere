import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreatePodcastDto, UpdatePodcastDto, UploadEpisodeDto } from './dto/podcast.dto';
import { MAX_EPISODE_BYTES, PodcastService } from './podcast.service';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('podcasts')
@UseGuards(JwtAuthGuard)
export class PodcastController {
  constructor(private readonly podcasts: PodcastService) {}

  @Get()
  listPodcasts(@Req() req: AuthedRequest) {
    return this.podcasts.listPodcasts(req.user.id);
  }

  @Post()
  createPodcast(@Req() req: AuthedRequest, @Body() dto: CreatePodcastDto) {
    return this.podcasts.createPodcast(req.user.id, dto);
  }

  @Get(':id')
  getPodcast(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.podcasts.getPodcast(req.user.id, id);
  }

  @Patch(':id')
  updatePodcast(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePodcastDto,
  ) {
    return this.podcasts.updatePodcast(req.user.id, req.user.role, id, dto);
  }

  @Delete(':id')
  deletePodcast(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.podcasts.deletePodcast(req.user.id, req.user.role, id);
  }

  @Post(':id/episodes')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_EPISODE_BYTES },
    }),
  )
  addEpisode(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UploadEpisodeDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.podcasts.addEpisode(req.user.id, req.user.role, id, dto, file);
  }

  @Delete(':id/episodes/:episodeId')
  removeEpisode(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('episodeId', ParseUUIDPipe) episodeId: string,
  ) {
    return this.podcasts.removeEpisode(req.user.id, req.user.role, id, episodeId);
  }
}
