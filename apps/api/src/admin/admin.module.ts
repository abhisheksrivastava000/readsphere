import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { StorageModule } from '../storage/storage.module';
import { StudioModule } from '../studio/studio.module';

@Module({
  imports: [AuthModule, PrismaModule, StorageModule, StudioModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
