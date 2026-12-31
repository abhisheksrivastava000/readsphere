import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { PushNotificationsService } from '../reminders/push.service';

export const PUSH_NOTIFICATIONS = 'PUSH_NOTIFICATIONS';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(PUSH_NOTIFICATIONS) private readonly push?: PushNotificationsService,
  ) {}

  async create(input: { userId: string; type: NotificationType; title: string; body?: string; link?: string }) {
    const notification = await this.prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body ?? '',
        link: input.link ?? '',
      },
    });
    if (this.push) {
      try {
        await this.push.deliver(input.userId, {
          title: input.title,
          body: input.body || input.title,
          url: input.link || '/notifications',
        });
      } catch {
        // Push delivery must not fail the notification row.
      }
    }
    return notification;
  }

  async list(userId: string) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          type: true,
          title: true,
          body: true,
          link: true,
          readAt: true,
          createdAt: true,
        },
      }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unreadCount };
  }

  async markRead(userId: string, id: string) {
    const updated = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (updated.count === 0) {
      const existing = await this.prisma.notification.findFirst({
        where: { id, userId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException('Notification not found');
    }
    const unreadCount = await this.prisma.notification.count({ where: { userId, readAt: null } });
    return { success: true, unreadCount };
  }

  async markAllRead(userId: string) {
    const updated = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { success: true, updated: updated.count, unreadCount: 0 };
  }
}
