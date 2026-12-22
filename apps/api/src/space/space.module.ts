import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SpaceController } from './space.controller';
import { SpacePublicController } from './space-public.controller';
import { SpaceService } from './space.service';

@Module({
  imports: [PrismaModule],
  controllers: [SpaceController, SpacePublicController],
  providers: [SpaceService],
})
export class SpaceModule {}
