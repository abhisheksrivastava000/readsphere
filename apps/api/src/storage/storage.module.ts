import { Module } from '@nestjs/common';
import { BookStorageService } from './book-storage.service';

@Module({
  providers: [BookStorageService],
  exports: [BookStorageService],
})
export class StorageModule {}
