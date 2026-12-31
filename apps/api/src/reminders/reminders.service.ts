import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { PushSubscriptionDto, RegisterPushDeviceDto, UpdateReminderDto } from './dto/reminder.dto';
import { PushNotificationsService } from './push.service';

const DEFAULT_CHECK_INTERVAL_MS = 10 * 60 * 1000;
const SUBSCRIPTION_REMINDER_DAYS = 3;
const RENTAL_REMINDER_DAYS = 1;

type ReminderUser = {
  id: string;
  email: string;
  profile: { name: string | null } | null;
};

export type ReminderSettings = {
  enabled: boolean;
  hour: number;
  utcOffset: number;
  lastSentAt: Date | null;
  expiryReminders: boolean;
};

@Injectable()
export class RemindersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RemindersService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    @Optional() private readonly pushNotifications?: PushNotificationsService,
  ) {}

  private pushService() {
    return this.pushNotifications ?? new PushNotificationsService(this.prisma, this.config);
  }

  onModuleInit() {
    this.timer = setInterval(() => void this.runScheduled(), this.checkInterval());
    this.timer.unref?.();
  }

  async runScheduled(now = new Date()) {
    await this.runDueReminders(now);
    await this.runDueExpiryReminders(now);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private checkInterval() {
    const raw = Number(this.config.get<string>('REMINDER_CHECK_INTERVAL_MS') || '');
    return Number.isFinite(raw) && raw >= 1000 ? raw : DEFAULT_CHECK_INTERVAL_MS;
  }

  getPushConfig(): { publicKey: string | null } {
    return { publicKey: this.pushService().getPublicKey() };
  }

  async savePushSubscription(userId: string, dto: PushSubscriptionDto) {
    if (!this.pushService().getPublicKey()) throw new ServiceUnavailableException('Push reminders are not configured.');
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: { userId, endpoint: dto.endpoint, p256dh: dto.keys.p256dh, auth: dto.keys.auth },
      update: { userId, p256dh: dto.keys.p256dh, auth: dto.keys.auth },
    });
    return { subscribed: true };
  }

  async removePushSubscription(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
    return { subscribed: false };
  }

  async savePushDevice(userId: string, dto: RegisterPushDeviceDto) {
    await this.prisma.pushDevice.upsert({
      where: { token: dto.token },
      create: { userId, token: dto.token, platform: dto.platform },
      update: { userId, platform: dto.platform },
    });
    return { registered: true };
  }

  async removePushDevice(userId: string, token: string) {
    await this.prisma.pushDevice.deleteMany({ where: { userId, token } });
    return { registered: false };
  }

  async getSettings(userId: string): Promise<ReminderSettings> {
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: { reminderEnabled: true, reminderHour: true, reminderUtcOffset: true, lastReminderSentAt: true, expiryReminderEnabled: true },
    });
    return {
      enabled: profile?.reminderEnabled ?? false,
      hour: profile?.reminderHour ?? 8,
      utcOffset: profile?.reminderUtcOffset ?? 0,
      lastSentAt: profile?.lastReminderSentAt ?? null,
      expiryReminders: profile?.expiryReminderEnabled ?? true,
    };
  }

  async updateSettings(userId: string, dto: UpdateReminderDto): Promise<ReminderSettings> {
    const data = {
      reminderEnabled: dto.enabled,
      ...(dto.hour !== undefined ? { reminderHour: dto.hour } : {}),
      ...(dto.utcOffset !== undefined ? { reminderUtcOffset: dto.utcOffset } : {}),
      ...(dto.expiryReminders !== undefined ? { expiryReminderEnabled: dto.expiryReminders } : {}),
    };
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.getSettings(userId);
  }

  async sendTest(userId: string): Promise<{ sent: boolean; message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, isBlocked: true, profile: { select: { name: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.isBlocked) throw new ForbiddenException('This account is blocked');
    const delivered = await this.deliver(user, new Date(), false);
    const parts: string[] = [];
    if (delivered.email) parts.push(`email to ${user.email}`);
    if (delivered.push > 0) parts.push(`${delivered.push} browser push ${delivered.push === 1 ? 'notification' : 'notifications'}`);
    if (delivered.app > 0) parts.push(`${delivered.app} app ${delivered.app === 1 ? 'notification' : 'notifications'}`);
    if (!parts.length) {
      return {
        sent: true,
        message: 'SMTP is not configured, so the test reminder was written to the server log.',
      };
    }
    let message = `A test reminder was sent by ${parts.join(' and ')}.`;
    if (!delivered.email) message += ' SMTP is not configured, so the test email was written to the server log.';
    return { sent: true, message };
  }

  async runDueReminders(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let sent = 0;
    try {
      const profiles = await this.prisma.userProfile.findMany({
        where: {
          reminderEnabled: true,
          user: { isBlocked: false, emailVerifiedAt: { not: null } },
        },
        select: {
          userId: true,
          reminderHour: true,
          reminderUtcOffset: true,
          lastReminderSentAt: true,
          user: { select: { id: true, email: true, profile: { select: { name: true } } } },
        },
        take: 500,
      });
      for (const profile of profiles) {
        const offset = profile.reminderUtcOffset;
        const localNow = new Date(now.getTime() - offset * 60_000);
        if (localNow.getUTCHours() < profile.reminderHour) continue;
        if (profile.lastReminderSentAt) {
          const localLast = new Date(profile.lastReminderSentAt.getTime() - offset * 60_000);
          if (localLast.toISOString().slice(0, 10) === localNow.toISOString().slice(0, 10)) continue;
        }
        const localDayStartUtc = new Date(
          Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate()) + offset * 60_000,
        );
        const sessionToday = await this.prisma.readingSession.findFirst({
          where: { userId: profile.userId, createdAt: { gte: localDayStartUtc } },
          select: { id: true },
        });
        if (sessionToday) continue;
        await this.deliver(profile.user, now);
        sent += 1;
      }
    } catch (error) {
      this.logger.error('Reading reminder check failed', error instanceof Error ? error.stack : undefined);
    } finally {
      this.running = false;
    }
    return sent;
  }

  async runDueExpiryReminders(now = new Date()): Promise<number> {
    const webBase = (this.config.get<string>('WEB_BASE_URL') || 'http://localhost:5173').replace(/\/+$/, '');
    const dayMs = 24 * 60 * 60 * 1000;
    let sent = 0;
    try {
      const subscriptions = await this.prisma.subscription.findMany({
        where: {
          status: 'ACTIVE',
          expiryReminderSentAt: null,
          periodEnd: { gt: now, lte: new Date(now.getTime() + SUBSCRIPTION_REMINDER_DAYS * dayMs) },
          user: { isBlocked: false, emailVerifiedAt: { not: null } },
        },
        select: {
          id: true,
          plan: true,
          periodEnd: true,
          user: { select: { id: true, email: true, profile: { select: { name: true, expiryReminderEnabled: true } } } },
        },
        take: 500,
      });
      for (const subscription of subscriptions) {
        if (subscription.user.profile?.expiryReminderEnabled === false) continue;
        const name = subscription.user.profile?.name?.trim() || subscription.user.email.split('@')[0];
        const planLabel = subscription.plan === 'YEARLY' ? 'yearly' : subscription.plan === 'MONTHLY' ? 'monthly' : subscription.plan.toLowerCase();
        const ends = subscription.periodEnd.toISOString().slice(0, 10);
        const subject = 'Your ReadSphere membership ends soon';
        const text = [
          `Hi ${name},`,
          '',
          `Your ${planLabel} membership ends on ${ends}. Extend now to keep reading uploaded ebooks and audiobooks.`,
          '',
          `Extend membership: ${webBase}/membership`,
          '',
          '— ReadSphere',
        ].join('\n');
        try {
          await this.mail.send(subscription.user.email, subject, text);
          await this.prisma.subscription.updateMany({
            where: { id: subscription.id, expiryReminderSentAt: null },
            data: { expiryReminderSentAt: now },
          });
          sent += 1;
        } catch (error) {
          this.logger.warn(`Membership expiry reminder failed: ${error instanceof Error ? error.message : 'unknown'}`);
        }
      }
      const rentals = await this.prisma.rental.findMany({
        where: {
          expiryReminderSentAt: null,
          expiresAt: { gt: now, lte: new Date(now.getTime() + RENTAL_REMINDER_DAYS * dayMs) },
          user: { isBlocked: false, emailVerifiedAt: { not: null } },
        },
        select: {
          id: true,
          bookId: true,
          kind: true,
          expiresAt: true,
          book: { select: { title: true } },
          user: { select: { id: true, email: true, profile: { select: { name: true, expiryReminderEnabled: true } } } },
        },
        take: 500,
      });
      for (const rental of rentals) {
        if (rental.user.profile?.expiryReminderEnabled === false) continue;
        const name = rental.user.profile?.name?.trim() || rental.user.email.split('@')[0];
        const ends = rental.expiresAt.toISOString().slice(0, 10);
        const label = rental.kind === 'AUDIO' ? 'audiobook' : 'ebook';
        const subject = 'Your book rental ends soon';
        const text = [
          `Hi ${name},`,
          '',
          `Your ${label} rental of “${rental.book.title}” ends on ${ends}. Rent it again to keep reading.`,
          '',
          `Extend rental: ${webBase}/book/${rental.bookId}`,
          '',
          '— ReadSphere',
        ].join('\n');
        try {
          await this.mail.send(rental.user.email, subject, text);
          await this.prisma.rental.updateMany({
            where: { id: rental.id, expiryReminderSentAt: null },
            data: { expiryReminderSentAt: now },
          });
          sent += 1;
        } catch (error) {
          this.logger.warn(`Rental expiry reminder failed: ${error instanceof Error ? error.message : 'unknown'}`);
        }
      }
    } catch (error) {
      this.logger.error('Expiry reminder check failed', error instanceof Error ? error.stack : undefined);
    }
    return sent;
  }

  private async deliver(user: ReminderUser, now: Date, markSent = true) {
    const name = user.profile?.name?.trim() || user.email.split('@')[0];
    const webBase = (this.config.get<string>('WEB_BASE_URL') || 'http://localhost:5173').replace(/\/+$/, '');
    const goal = await this.prisma.readingGoal.findUnique({ where: { userId: user.id } });
    const goalLine = goal
      ? `Your goal: ${goal.target} ${goal.unit} this ${goal.period}.`
      : 'Set a small reading goal and log what you read.';
    const subject = 'A few pages today?';
    const text = [
      `Hi ${name},`,
      '',
      'A little reading goes a long way. You have not logged any reading today yet.',
      '',
      goalLine,
      '',
      `Log today's reading: ${webBase}/goals`,
      `Turn off reading reminders: ${webBase}/settings`,
      '',
      '— ReadSphere',
    ].join('\n');
    const email = await this.mail.send(user.email, subject, text);
    const deliveries = await this.pushService().deliver(user.id, { title: subject, body: goalLine, url: '/goals' });
    const push = deliveries.push;
    const app = deliveries.app;
    if (markSent) {
      await this.prisma.userProfile.updateMany({
        where: { userId: user.id },
        data: { lastReminderSentAt: now },
      });
    }
    return { email, push, app };
  }
}
