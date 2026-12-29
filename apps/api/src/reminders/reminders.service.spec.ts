import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { RemindersService } from './reminders.service';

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
  } as unknown as PrismaService;
  const config = {
    get: jest.fn((key: string) =>
      key === 'WEB_BASE_URL' ? 'https://readsphere.test' : undefined,
    ),
  } as unknown as ConfigService;
  const mail = { send: jest.fn().mockResolvedValue(true) } as unknown as MailService;
  const service = new RemindersService(prisma, config, mail);

  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.userProfile.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.readingGoal.findUnique as jest.Mock).mockResolvedValue(null);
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
});
