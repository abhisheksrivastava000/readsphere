import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WhiteboardService } from './whiteboard.service';
import { AddCollaboratorDto, CreateWhiteboardDto, UpdateWhiteboardDto } from './dto/whiteboard.dto';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('me/whiteboards')
@UseGuards(JwtAuthGuard)
export class WhiteboardController {
  constructor(private readonly whiteboards: WhiteboardService) {}

  @Get()
  list(@Req() req: AuthedRequest) {
    return this.whiteboards.list(req.user.id);
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() dto: CreateWhiteboardDto) {
    return this.whiteboards.create(req.user.id, dto);
  }

  @Get(':id')
  get(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.whiteboards.get(req.user.id, id);
  }

  @Put(':id')
  update(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateWhiteboardDto) {
    return this.whiteboards.update(req.user.id, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.whiteboards.remove(req.user.id, id);
  }

  @Get(':id/collaborators')
  listCollaborators(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.whiteboards.listCollaborators(req.user.id, id);
  }

  @Post(':id/collaborators')
  addCollaborator(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddCollaboratorDto) {
    return this.whiteboards.addCollaborator(req.user.id, id, dto.email);
  }

  @Delete(':id/collaborators/:userId')
  removeCollaborator(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) collaboratorId: string) {
    return this.whiteboards.removeCollaborator(req.user.id, id, collaboratorId);
  }

  @Post(':id/share')
  share(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.whiteboards.share(req.user.id, id);
  }

  @Delete(':id/share')
  unshare(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.whiteboards.unshare(req.user.id, id);
  }
}
