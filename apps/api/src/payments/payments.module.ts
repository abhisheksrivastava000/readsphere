import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { PaymentsController } from './payments.controller';
import { PayoutsController } from './payouts.controller';
import { PaymentsService } from './payments.service';
import { PayoutsService } from './payouts.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [PaymentsController, PayoutsController],
  providers: [PaymentsService, PayoutsService],
})
export class PaymentsModule {}
