import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { WhiteboardController } from './whiteboard.controller';
import { WhiteboardPublicController } from './whiteboard-public.controller';
import { WhiteboardService } from './whiteboard.service';

@Module({
  imports: [PrismaModule],
  controllers: [WhiteboardController, WhiteboardPublicController],
  providers: [WhiteboardService],
})
export class WhiteboardModule {}
