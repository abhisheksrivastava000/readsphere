import { Controller, Get, Param } from '@nestjs/common';
import { SpaceService } from './space.service';

@Controller('space')
export class SpacePublicController {
  constructor(private readonly space: SpaceService) {}

  @Get('drafts/:token')
  getDraft(@Param('token') token: string) {
    return this.space.getPublicDraft(token);
  }
}
