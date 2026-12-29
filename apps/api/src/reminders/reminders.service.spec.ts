import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { RemindersService } from './reminders.service';

jest.mock('web-push', () => ({
  __esModule: true,
  default: {
    setVapidDetails: jest.fn(),
    sendNotification: jest.fn(),
  },
}));

import webpush from 'web-push';

function profile(overrides: Record<string, unknown> = {}) {
  return {
    userId: 'user-1',
    reminderHour: 8,
    reminderUtcOffset: 0,
    lastReminderSentAt: null,
    user: { id: 'user-1', email: 'alice@example.com', profile: { name: 'Alice' } },
    ...overrides,
  };
}

describe('RemindersService', () => {
  const prisma = {
    userProfile: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
    },
    readingSession: { findFirst: jest.fn() },
    readingGoal: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    pushSubscription: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
  } as unknown as PrismaService;
  const env: Record<string, string | undefined> = {
    WEB_BASE_URL: 'https://readsphere.test',
  };
  const config = {
    get: jest.fn((key: string) => env[key]),
  } as unknown as ConfigService;
  const mail = { send: jest.fn().mockResolvedValue(true) } as unknown as MailService;
  const service = new RemindersService(prisma, config, mail);

  beforeEach(() => {
    jest.clearAllMocks();
    env.WEB_PUSH_PUBLIC_KEY = undefined;
    env.WEB_PUSH_PRIVATE_KEY = undefined;
    (prisma.userProfile.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.readingGoal.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.pushSubscription.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.pushSubscription.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });
    (webpush.sendNotification as jest.Mock).mockResolvedValue({ statusCode: 201 });
  });

  it('sends one reminder when the local hour is due and nothing was read today', async () => {
    (prisma.userProfile.findMany as jest.Mock).mockResolvedValue([profile()]);
    (prisma.readingSession.findFirst as jest.Mock).mockResolvedValue(null);

    const sent = await service.runDueReminders(new Date('2026-12-29T09:00:00Z'));

    expect(sent).toBe(1);
    expect(mail.send).toHaveBeenCalledWith(
      'alice@example.com',
      'A few pages today?',
      expect.stringContaining('https://readsphere.test/goals'),
    );
    expect(prisma.userProfile.updateMany).toHaveBeenCalled();
  });

  it('waits until the chosen local hour', async () => {
    (prisma.userProfile.findMany as jest.Mock).mockResolvedValue([profile({ reminderHour: 19 })]);

    const sent = await service.runDueReminders(new Date('2026-12-29T09:00:00Z'));

    expect(sent).toBe(0);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('respects the timezone offset when checking the hour and day', async () => {
    // 02:00 UTC is 07:00 in UTC+5 (offset -300), which is before hour 8.
    (prisma.userProfile.findMany as jest.Mock).mockResolvedValue([
      profile({ reminderUtcOffset: -300, reminderHour: 8 }),
    ]);
    await expect(service.runDueReminders(new Date('2026-12-29T02:00:00Z'))).resolves.toBe(0);

    // 03:30 UTC is 08:30 in UTC+5.
    await expect(service.runDueReminders(new Date('2026-12-29T03:30:00Z'))).resolves.toBe(1);
  });

  it('skips a reader who already logged a session today', async () => {
    (prisma.userProfile.findMany as jest.Mock).mockResolvedValue([profile()]);
    (prisma.readingSession.findFirst as jest.Mock).mockResolvedValue({ id: 'session-1' });

    await expect(service.runDueReminders(new Date('2026-12-29T09:00:00Z'))).resolves.toBe(0);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('does not send twice on the same local day', async () => {
    (prisma.userProfile.findMany as jest.Mock).mockResolvedValue([
      profile({ lastReminderSentAt: new Date('2026-12-29T08:05:00Z') }),
    ]);

    await expect(service.runDueReminders(new Date('2026-12-29T18:00:00Z'))).resolves.toBe(0);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('sends a test reminder without marking the daily reminder as sent', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      isBlocked: false,
      profile: { name: 'Alice' },
    });

    const result = await service.sendTest('user-1');

    expect(result.sent).toBe(true);
    expect(result.message).toContain('alice@example.com');
    expect(mail.send).toHaveBeenCalledWith('alice@example.com', 'A few pages today?', expect.stringContaining('https://readsphere.test/goals'));
    expect(prisma.userProfile.updateMany).not.toHaveBeenCalled();
  });

  it('sends again the next local day', async () => {
    (prisma.userProfile.findMany as jest.Mock).mockResolvedValue([
      profile({ lastReminderSentAt: new Date('2026-12-28T08:05:00Z') }),
    ]);
    (prisma.readingSession.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(service.runDueReminders(new Date('2026-12-29T08:10:00Z'))).resolves.toBe(1);
  });

  it('saves and removes a browser push subscription', async () => {
    env.WEB_PUSH_PUBLIC_KEY = 'public-key';
    env.WEB_PUSH_PRIVATE_KEY = 'private-key';
    (prisma.pushSubscription.upsert as jest.Mock).mockResolvedValue({ id: 'sub-1' });

    await expect(service.savePushSubscription('user-1', {
      endpoint: 'https://push.example.test/abc',
      keys: { p256dh: 'key', auth: 'secret' },
    })).resolves.toEqual({ subscribed: true });
    expect(prisma.pushSubscription.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { endpoint: 'https://push.example.test/abc' },
      create: expect.objectContaining({ userId: 'user-1' }),
    }));

    await expect(service.removePushSubscription('user-1', 'https://push.example.test/abc')).resolves.toEqual({ subscribed: false });
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', endpoint: 'https://push.example.test/abc' },
    });
  });

  it('rejects a push subscription when VAPID keys are not set', async () => {
    await expect(service.savePushSubscription('user-1', {
      endpoint: 'https://push.example.test/abc',
      keys: { p256dh: 'key', auth: 'secret' },
    })).rejects.toThrow('Push reminders are not configured.');
  });

  it('sends a daily reminder to browser push subscriptions and removes expired ones', async () => {
    env.WEB_PUSH_PUBLIC_KEY = 'public-key';
    env.WEB_PUSH_PRIVATE_KEY = 'private-key';
    (prisma.userProfile.findMany as jest.Mock).mockResolvedValue([profile()]);
    (prisma.readingSession.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.pushSubscription.findMany as jest.Mock).mockResolvedValue([
      { id: 'sub-1', endpoint: 'https://push.example.test/ok', p256dh: 'key', auth: 'secret' },
      { id: 'sub-2', endpoint: 'https://push.example.test/gone', p256dh: 'key', auth: 'secret' },
    ]);
    (webpush.sendNotification as jest.Mock)
      .mockResolvedValueOnce({ statusCode: 201 })
      .mockRejectedValueOnce({ statusCode: 410 });

    const sent = await service.runDueReminders(new Date('2026-12-29T09:00:00Z'));

    expect(sent).toBe(1);
    expect(webpush.setVapidDetails).toHaveBeenCalledWith('mailto:support@readsphere.app', 'public-key', 'private-key');
    expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: 'sub-2' } });
  });

  it('reports push delivery in the test reminder message', async () => {
    env.WEB_PUSH_PUBLIC_KEY = 'public-key';
    env.WEB_PUSH_PRIVATE_KEY = 'private-key';
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      isBlocked: false,
      profile: { name: 'Alice' },
    });
    (prisma.pushSubscription.findMany as jest.Mock).mockResolvedValue([
      { id: 'sub-1', endpoint: 'https://push.example.test/ok', p256dh: 'key', auth: 'secret' },
    ]);

    const result = await service.sendTest('user-1');

    expect(result.message).toContain('email to alice@example.com');
    expect(result.message).toContain('1 browser push notification');
  });
});
