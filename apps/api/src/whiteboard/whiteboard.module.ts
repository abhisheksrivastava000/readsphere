import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { WhiteboardController } from './whiteboard.controller';
import { WhiteboardGateway } from './whiteboard.gateway';
import { WhiteboardPublicController } from './whiteboard-public.controller';
import { WhiteboardService } from './whiteboard.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [WhiteboardController, WhiteboardPublicController],
  providers: [WhiteboardService, WhiteboardGateway],
})
export class WhiteboardModule {}
