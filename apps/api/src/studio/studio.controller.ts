import { Body, Controller, Delete, Get, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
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

  @Get('projects/:id/export')
  async exportProject(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const file = await this.studio.exportProject(req.user.id, id);
    res.setHeader('Content-Type', 'application/epub+zip');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  }

  @Delete('projects/:id')
  deleteProject(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.studio.deleteProject(req.user.id, id);
  }

  @Get('projects/:id/versions')
  listVersions(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.studio.listVersions(req.user.id, id);
  }

  @Post('projects/:id/versions')
  createVersion(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.studio.createVersion(req.user.id, id);
  }

  @Post('projects/:id/versions/:versionId/restore')
  restoreVersion(@Req() req: AuthedRequest, @Param('id') id: string, @Param('versionId') versionId: string) {
    return this.studio.restoreVersion(req.user.id, id, versionId);
  }

  @Post('projects/:id/submit')
  submitProject(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.studio.submitProject(req.user.id, id);
  }

  @Post('projects/:id/unpublish')
  unpublishProject(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.studio.unpublishProject(req.user.id, id);
  }
}
