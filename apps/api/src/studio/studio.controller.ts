import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { StudioService } from './studio.service';
import { SaveStudioProjectDto } from './dto/studio.dto';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('me/studio')
@UseGuards(JwtAuthGuard)
export class StudioController {
  constructor(private readonly studio: StudioService) {}

  @Get('projects')
  listProjects(@Req() req: AuthedRequest) {
    return this.studio.listProjects(req.user.id);
  }

  @Post('projects')
  saveProject(@Req() req: AuthedRequest, @Body() dto: SaveStudioProjectDto) {
    return this.studio.saveProject(req.user.id, dto);
  }

  @Delete('projects/:id')
  deleteProject(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.studio.deleteProject(req.user.id, id);
  }

  @Post('projects/:id/publish')
  publishProject(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.studio.publishProject(req.user.id, id);
  }
}
