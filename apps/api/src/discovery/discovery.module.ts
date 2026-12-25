import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AiModule } from '../ai/ai.module';
import { DiscoveryService } from './discovery.service';
import { DictionaryController, SearchController } from './search.controller';

@Module({
  imports: [PrismaModule, AiModule],
  controllers: [SearchController, DictionaryController],
  providers: [DiscoveryService],
})
export class DiscoveryModule {}
