import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const prisma = {
    notification: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
  } as unknown as PrismaService;
  const service = new NotificationsService(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates a notification row and sends push when a push service is present', async () => {
    const createPrisma = {
      notification: { create: jest.fn().mockResolvedValue({ id: 'n-9' }) },
    } as unknown as PrismaService;
    const push = { deliver: jest.fn().mockResolvedValue({ push: 1, app: 0 }) };
    const withPush = new NotificationsService(createPrisma, push as never);

    const result = await withPush.create({
      userId: 'user-1',
      type: 'FOLLOW',
      title: 'New follower',
      body: 'Asha started following you',
      link: '/space',
    });

    expect(result).toEqual({ id: 'n-9' });
    expect(createPrisma.notification.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', type: 'FOLLOW', title: 'New follower', body: 'Asha started following you', link: '/space' },
    });
    expect(push.deliver).toHaveBeenCalledWith('user-1', {
      title: 'New follower',
      body: 'Asha started following you',
      url: '/space',
    });
  });

  it('still saves the notification when push delivery fails', async () => {
    const createPrisma = {
      notification: { create: jest.fn().mockResolvedValue({ id: 'n-10' }) },
    } as unknown as PrismaService;
    const push = { deliver: jest.fn().mockRejectedValue(new Error('push down')) };
    const withPush = new NotificationsService(createPrisma, push as never);

    await expect(withPush.create({ userId: 'user-1', type: 'REFUND', title: 'Refund recorded' })).resolves.toEqual({ id: 'n-10' });
  });

  it('lists notifications for one user with an unread count', async () => {
    (prisma.notification.findMany as jest.Mock).mockResolvedValue([
      { id: 'n-1', type: 'FOLLOW', title: 'New follower', body: 'Asha started following you', link: '/space', readAt: null, createdAt: new Date('2027-01-01T00:00:00Z') },
    ]);
    (prisma.notification.count as jest.Mock).mockResolvedValue(1);

    const result = await service.list('user-1');

    expect(prisma.notification.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'user-1' } }));
    expect(result.items).toHaveLength(1);
    expect(result.unreadCount).toBe(1);
  });

  it('marks one notification as read and returns the new unread count', async () => {
    (prisma.notification.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.notification.count as jest.Mock).mockResolvedValue(0);

    const result = await service.markRead('user-1', 'n-1');

    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'n-1', userId: 'user-1', readAt: null },
      data: { readAt: expect.any(Date) },
    });
    expect(result).toEqual({ success: true, unreadCount: 0 });
  });

  it('rejects a notification that belongs to another user', async () => {
    (prisma.notification.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    (prisma.notification.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(service.markRead('user-1', 'n-2')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('marks all notifications as read', async () => {
    (prisma.notification.updateMany as jest.Mock).mockResolvedValue({ count: 3 });

    const result = await service.markAllRead('user-1');

    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', readAt: null },
      data: { readAt: expect.any(Date) },
    });
    expect(result).toEqual({ success: true, updated: 3, unreadCount: 0 });
  });
});
