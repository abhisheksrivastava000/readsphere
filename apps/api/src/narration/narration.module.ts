import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AudiobooksModule } from '../audiobooks/audiobooks.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { NarrationController } from './narration.controller';
import { NarrationService } from './narration.service';

@Module({
  imports: [AuthModule, PrismaModule, StorageModule, AudiobooksModule],
  controllers: [NarrationController],
  providers: [NarrationService],
})
export class NarrationModule {}
