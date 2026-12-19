import { Body, Controller, Delete, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LibraryService } from './library.service';
import { CreateBookCommentDto, UpsertRatingDto } from './dto/library.dto';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('books')
@UseGuards(JwtAuthGuard)
export class BooksCommunityController {
  constructor(private readonly library: LibraryService) {}

  @Get(':id/ratings')
  getRatings(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.library.getRatings(req.user.id, id);
  }

  @Put(':id/ratings')
  upsertRating(@Req() req: AuthedRequest, @Param('id') id: string, @Body() dto: UpsertRatingDto) {
    return this.library.upsertRating(req.user.id, id, dto);
  }

  @Get(':id/comments')
  listComments(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.library.listBookComments(req.user.id, id);
  }

  @Post(':id/comments')
  createComment(@Req() req: AuthedRequest, @Param('id') id: string, @Body() dto: CreateBookCommentDto) {
    return this.library.createBookComment(req.user.id, id, dto);
  }

  @Delete(':id/comments/:commentId')
  deleteComment(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
  ) {
    return this.library.deleteBookComment(req.user.id, req.user.role, id, commentId);
  }
}
