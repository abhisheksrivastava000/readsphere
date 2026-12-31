import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { RemindersService } from './reminders.service';

const getAccessToken = jest.fn().mockResolvedValue({ token: 'fcm-token' });
jest.mock('google-auth-library', () => ({
  GoogleAuth: jest.fn().mockImplementation(() => ({
    getClient: jest.fn().mockResolvedValue({ getAccessToken }),
  })),
}));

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
    pushDevice: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    subscription: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    rental: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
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
  const fetchMock = jest.fn();
  const originalFetch = global.fetch;

  afterAll(() => {
    global.fetch = originalFetch;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    env.WEB_PUSH_PUBLIC_KEY = undefined;
    env.WEB_PUSH_PRIVATE_KEY = undefined;
    env.FCM_SERVICE_ACCOUNT_JSON = undefined;
    getAccessToken.mockResolvedValue({ token: 'fcm-token' });
    global.fetch = fetchMock as unknown as typeof fetch;
    (prisma.pushDevice.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.pushDevice.upsert as jest.Mock).mockResolvedValue({ id: 'dev-1' });
    (prisma.pushDevice.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });
    (prisma.userProfile.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.readingGoal.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.pushSubscription.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.pushSubscription.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });
    (webpush.sendNotification as jest.Mock).mockResolvedValue({ statusCode: 201 });
    (prisma.subscription.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.subscription.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.rental.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.rental.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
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

  it('saves and removes a native app device token', async () => {
    await expect(service.savePushDevice('user-1', { token: 'device-token', platform: 'ios' })).resolves.toEqual({ registered: true });
    expect(prisma.pushDevice.upsert).toHaveBeenCalledWith({
      where: { token: 'device-token' },
      create: { userId: 'user-1', token: 'device-token', platform: 'ios' },
      update: { userId: 'user-1', platform: 'ios' },
    });

    await expect(service.removePushDevice('user-1', 'device-token')).resolves.toEqual({ registered: false });
    expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', token: 'device-token' },
    });
  });

  it('skips app push when FCM is not configured', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      isBlocked: false,
      profile: { name: 'Alice' },
    });
    (prisma.pushDevice.findMany as jest.Mock).mockResolvedValue([{ id: 'dev-1', token: 'device-token' }]);

    const result = await service.sendTest('user-1');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.message).not.toContain('app notification');
  });

  it('sends a reminder to native devices and removes dead tokens', async () => {
    env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'proj-1', client_email: 'svc@example.test', private_key: 'key' });
    (prisma.userProfile.findMany as jest.Mock).mockResolvedValue([profile()]);
    (prisma.readingSession.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.pushDevice.findMany as jest.Mock).mockResolvedValue([
      { id: 'dev-1', token: 'ok-token' },
      { id: 'dev-2', token: 'dead-token' },
    ]);
    fetchMock
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => '' })
      .mockResolvedValueOnce({ ok: false, status: 404, text: async () => 'UNREGISTERED' });

    const sent = await service.runDueReminders(new Date('2026-12-29T09:00:00Z'));

    expect(sent).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://fcm.googleapis.com/v1/projects/proj-1/messages:send',
      expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer fcm-token' }) }),
    );
    expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({ where: { id: 'dev-2' } });
  });

  it('emails a membership expiry reminder with an extend link and marks it sent', async () => {
    (prisma.subscription.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'sub-1',
        plan: 'MONTHLY',
        periodEnd: new Date('2026-12-31T09:00:00Z'),
        user: { id: 'user-1', email: 'alice@example.com', profile: { name: 'Alice' } },
      },
    ]);

    const sent = await service.runDueExpiryReminders(new Date('2026-12-29T09:00:00Z'));

    expect(sent).toBe(1);
    expect(mail.send).toHaveBeenCalledWith(
      'alice@example.com',
      'Your ReadSphere membership ends soon',
      expect.stringContaining('https://readsphere.test/membership'),
    );
    expect(prisma.subscription.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'ACTIVE', expiryReminderSentAt: null }),
    }));
    expect(prisma.subscription.updateMany).toHaveBeenCalledWith({
      where: { id: 'sub-1', expiryReminderSentAt: null },
      data: { expiryReminderSentAt: new Date('2026-12-29T09:00:00Z') },
    });
  });

  it('emails a rental expiry reminder with a book link', async () => {
    (prisma.rental.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'rental-1',
        bookId: 'book-1',
        kind: 'EBOOK',
        expiresAt: new Date('2026-12-30T09:00:00Z'),
        book: { title: 'Small Hours' },
        user: { id: 'user-1', email: 'alice@example.com', profile: { name: 'Alice' } },
      },
    ]);

    const sent = await service.runDueExpiryReminders(new Date('2026-12-29T09:00:00Z'));

    expect(sent).toBe(1);
    expect(mail.send).toHaveBeenCalledWith(
      'alice@example.com',
      'Your book rental ends soon',
      expect.stringContaining('https://readsphere.test/book/book-1'),
    );
    expect(prisma.rental.updateMany).toHaveBeenCalledWith({
      where: { id: 'rental-1', expiryReminderSentAt: null },
      data: { expiryReminderSentAt: new Date('2026-12-29T09:00:00Z') },
    });
  });

  it('skips expiry reminders when a reader turned them off', async () => {
    (prisma.subscription.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'sub-1',
        plan: 'MONTHLY',
        periodEnd: new Date('2026-12-31T09:00:00Z'),
        user: { id: 'user-1', email: 'alice@example.com', profile: { name: 'Alice', expiryReminderEnabled: false } },
      },
    ]);
    (prisma.rental.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'rental-1',
        bookId: 'book-1',
        kind: 'EBOOK',
        expiresAt: new Date('2026-12-30T09:00:00Z'),
        book: { title: 'Small Hours' },
        user: { id: 'user-1', email: 'alice@example.com', profile: { name: 'Alice', expiryReminderEnabled: false } },
      },
    ]);

    const sent = await service.runDueExpiryReminders(new Date('2026-12-29T09:00:00Z'));

    expect(sent).toBe(0);
    expect(mail.send).not.toHaveBeenCalled();
    expect(prisma.subscription.updateMany).not.toHaveBeenCalled();
    expect(prisma.rental.updateMany).not.toHaveBeenCalled();
  });

  it('reads and saves the expiry reminder switch', async () => {
    (prisma.userProfile.findUnique as jest.Mock).mockResolvedValue({
      reminderEnabled: false,
      reminderHour: 8,
      reminderUtcOffset: 0,
      lastReminderSentAt: null,
      expiryReminderEnabled: false,
    });
    (prisma.userProfile.upsert as jest.Mock).mockResolvedValue({});

    const current = await service.getSettings('user-1');
    expect(current.expiryReminders).toBe(false);

    await service.updateSettings('user-1', { enabled: false, expiryReminders: true });
    expect(prisma.userProfile.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1' },
      update: expect.objectContaining({ expiryReminderEnabled: true }),
    }));
  });

  it('asks the database only for subscriptions and rentals that end soon and were not reminded', async () => {
    await service.runDueExpiryReminders(new Date('2026-12-29T09:00:00Z'));

    expect(prisma.subscription.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        periodEnd: { gt: new Date('2026-12-29T09:00:00Z'), lte: new Date('2027-01-01T09:00:00Z') },
      }),
    }));
    expect(prisma.rental.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        expiresAt: { gt: new Date('2026-12-29T09:00:00Z'), lte: new Date('2026-12-30T09:00:00Z') },
      }),
    }));
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('reports app notification delivery in the test reminder message', async () => {
    env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'proj-1', client_email: 'svc@example.test', private_key: 'key' });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      isBlocked: false,
      profile: { name: 'Alice' },
    });
    (prisma.pushDevice.findMany as jest.Mock).mockResolvedValue([{ id: 'dev-1', token: 'ok-token' }]);
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, text: async () => '' });

    const result = await service.sendTest('user-1');

    expect(result.message).toContain('email to alice@example.com');
    expect(result.message).toContain('1 app notification');
  });
});
