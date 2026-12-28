import { Controller, Get, Param } from '@nestjs/common';
import { WhiteboardService } from './whiteboard.service';

@Controller('whiteboards')
export class WhiteboardPublicController {
  constructor(private readonly whiteboards: WhiteboardService) {}

  @Get('shared/:token')
  getShared(@Param('token') token: string) {
    return this.whiteboards.getShared(token);
  }
}
