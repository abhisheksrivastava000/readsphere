import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateStoryDto } from './dto/story.dto';
import { MAX_STORY_BYTES, StoryService } from './story.service';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('stories')
@UseGuards(JwtAuthGuard)
export class StoryController {
  constructor(private readonly stories: StoryService) {}

  @Get()
  listStories(@Req() req: AuthedRequest) {
    return this.stories.listStories(req.user.id);
  }

  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_STORY_BYTES },
    }),
  )
  createStory(
    @Req() req: AuthedRequest,
    @Body() dto: CreateStoryDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.stories.createStory(req.user.id, dto, file);
  }

  @Delete(':id')
  deleteStory(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.deleteStory(req.user.id, req.user.role, id);
  }
}
