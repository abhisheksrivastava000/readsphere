import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AudiobooksController } from './audiobooks.controller';
import { AudiobooksService } from './audiobooks.service';

@Module({
  imports: [AuthModule],
  controllers: [AudiobooksController],
  providers: [AudiobooksService],
  exports: [AudiobooksService],
})
export class AudiobooksModule {}
