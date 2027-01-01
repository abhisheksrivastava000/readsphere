import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LibraryService } from './library.service';
import {
  CreateBookRequestDto,
  CreatePassageDto,
  LogSessionDto,
  SaveBookListDto,
  SaveNoteDto,
  SaveProgressDto,
  UpdateGoalDto,
  UpdateProfileDto,
} from './dto/library.dto';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('me')
@UseGuards(JwtAuthGuard)
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get('profile')
  getProfile(@Req() req: AuthedRequest) {
    return this.library.getProfile(req.user.id);
  }

  @Patch('profile')
  updateProfile(@Req() req: AuthedRequest, @Body() dto: UpdateProfileDto) {
    return this.library.updateProfile(req.user.id, dto);
  }

  @Get('export')
  exportAccount(@Req() req: AuthedRequest) {
    return this.library.exportAccount(req.user.id);
  }

  @Get('book-lists')
  getBookLists(@Req() req: AuthedRequest) {
    return this.library.getBookLists(req.user.id);
  }

  @Post('book-lists')
  saveBookList(@Req() req: AuthedRequest, @Body() dto: SaveBookListDto) {
    return this.library.addBookListEntry(req.user.id, dto.kind, dto.bookId);
  }

  @Delete('book-lists/:kind/:bookId')
  removeBookList(@Req() req: AuthedRequest, @Param('kind') kind: string, @Param('bookId') bookId: string) {
    return this.library.removeBookListEntry(req.user.id, kind, bookId);
  }

  @Get('search')
  searchAccount(@Req() req: AuthedRequest, @Query('q') q?: string) {
    return this.library.searchAccount(req.user.id, q ?? '');
  }

  @Get('passages')
  listPassages(@Req() req: AuthedRequest, @Query('kind') kind?: string) {
    return this.library.listPassages(req.user.id, kind);
  }

  @Post('passages')
  createPassage(@Req() req: AuthedRequest, @Body() dto: CreatePassageDto) {
    return this.library.createPassage(req.user.id, dto);
  }

  @Delete('passages/:id')
  deletePassage(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.library.deletePassage(req.user.id, id);
  }

  @Get('notes')
  listNotes(@Req() req: AuthedRequest) {
    return this.library.listNotes(req.user.id);
  }

  @Post('notes')
  saveNote(@Req() req: AuthedRequest, @Body() dto: SaveNoteDto) {
    return this.library.saveNote(req.user.id, dto);
  }

  @Delete('notes/:id')
  deleteNote(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.library.deleteNote(req.user.id, id);
  }

  @Get('stats')
  getStats(@Req() req: AuthedRequest) {
    return this.library.getStats(req.user.id);
  }

  @Get('goals')
  getGoal(@Req() req: AuthedRequest) {
    return this.library.getGoal(req.user.id);
  }

  @Put('goals')
  setGoal(@Req() req: AuthedRequest, @Body() dto: UpdateGoalDto) {
    return this.library.setGoal(req.user.id, dto);
  }

  @Post('goals/sessions')
  logSession(@Req() req: AuthedRequest, @Body() dto: LogSessionDto) {
    return this.library.logSession(req.user.id, dto);
  }

  @Get('requests')
  listRequests(@Req() req: AuthedRequest) {
    return this.library.listRequests(req.user.id);
  }

  @Post('requests')
  createRequest(@Req() req: AuthedRequest, @Body() dto: CreateBookRequestDto) {
    return this.library.createRequest(req.user.id, dto);
  }

  @Get('rentals')
  listRentals(@Req() req: AuthedRequest) {
    return this.library.listRentals(req.user.id);
  }

  @Get('subscription')
  getSubscription(@Req() req: AuthedRequest) {
    return this.library.getSubscription(req.user.id);
  }

  @Get('progress')
  listProgress(@Req() req: AuthedRequest) {
    return this.library.listProgress(req.user.id);
  }

  @Get('progress/:bookId')
  getProgress(@Req() req: AuthedRequest, @Param('bookId') bookId: string) {
    return this.library.getProgress(req.user.id, bookId);
  }

  @Put('progress/:bookId')
  saveProgress(
    @Req() req: AuthedRequest,
    @Param('bookId') bookId: string,
    @Body() dto: SaveProgressDto,
  ) {
    return this.library.saveProgress(req.user.id, bookId, dto);
  }
}
