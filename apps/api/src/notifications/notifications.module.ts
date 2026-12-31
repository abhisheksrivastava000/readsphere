import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { RemindersModule } from '../reminders/reminders.module';
import { PushNotificationsService } from '../reminders/push.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService, PUSH_NOTIFICATIONS } from './notifications.service';

@Module({
  imports: [PrismaModule, RemindersModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    { provide: PUSH_NOTIFICATIONS, useExisting: PushNotificationsService },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
