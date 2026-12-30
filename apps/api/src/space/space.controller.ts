import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SpaceService } from './space.service';
import { CreateArticleCommentDto, CreateArticleDto, UpdateArticleDto } from './dto/space.dto';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('space')
@UseGuards(JwtAuthGuard)
export class SpaceController {
  constructor(private readonly space: SpaceService) {}

  @Get('articles')
  listArticles(@Req() req: AuthedRequest, @Query('scope') scope?: string) {
    return this.space.listArticles(req.user.id, scope);
  }

  @Get('articles/:id')
  getArticle(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.space.getArticle(req.user.id, id);
  }

  @Post('articles')
  createArticle(@Req() req: AuthedRequest, @Body() dto: CreateArticleDto) {
    return this.space.createArticle(req.user.id, dto);
  }

  @Patch('articles/:id')
  updateArticle(@Req() req: AuthedRequest, @Param('id') id: string, @Body() dto: UpdateArticleDto) {
    return this.space.updateArticle(req.user.id, id, dto);
  }

  @Delete('articles/:id')
  deleteArticle(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.space.deleteArticle(req.user.id, req.user.role, id);
  }

  @Post('media')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 25 * 1024 * 1024 },
    }),
  )
  uploadMedia(@Req() req: AuthedRequest, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    return this.space.uploadMedia(req.user.id, file);
  }

  @Post('articles/:id/like')
  toggleLike(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.space.toggleLike(req.user.id, id);
  }

  @Get('articles/:id/comments')
  listComments(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.space.listComments(req.user.id, id);
  }

  @Post('articles/:id/comments')
  createComment(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body() dto: CreateArticleCommentDto,
  ) {
    return this.space.createComment(req.user.id, id, dto);
  }

  @Delete('articles/:id/comments/:commentId')
  deleteComment(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
  ) {
    return this.space.deleteComment(req.user.id, req.user.role, id, commentId);
  }

  @Get('authors')
  listAuthors(@Req() req: AuthedRequest) {
    return this.space.listAuthors(req.user.id);
  }

  @Post('authors/:id/follow')
  toggleFollow(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.space.toggleFollow(req.user.id, id);
  }

  @Get('me/activity')
  getMyActivity(@Req() req: AuthedRequest) {
    return this.space.getMyActivity(req.user.id);
  }

  @Get('me/earnings')
  getMyEarnings(@Req() req: AuthedRequest) {
    return this.space.getMyEarnings(req.user.id);
  }
}
