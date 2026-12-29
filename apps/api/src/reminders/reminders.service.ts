import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../auth/mail.service';
import { UpdateReminderDto } from './dto/reminder.dto';

const DEFAULT_CHECK_INTERVAL_MS = 10 * 60 * 1000;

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
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.runDueReminders(), this.checkInterval());
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private checkInterval() {
    const raw = Number(this.config.get<string>('REMINDER_CHECK_INTERVAL_MS') || '');
    return Number.isFinite(raw) && raw >= 1000 ? raw : DEFAULT_CHECK_INTERVAL_MS;
  }

  async getSettings(userId: string): Promise<ReminderSettings> {
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: { reminderEnabled: true, reminderHour: true, reminderUtcOffset: true, lastReminderSentAt: true },
    });
    return {
      enabled: profile?.reminderEnabled ?? false,
      hour: profile?.reminderHour ?? 8,
      utcOffset: profile?.reminderUtcOffset ?? 0,
      lastSentAt: profile?.lastReminderSentAt ?? null,
    };
  }

  async updateSettings(userId: string, dto: UpdateReminderDto): Promise<ReminderSettings> {
    const data = {
      reminderEnabled: dto.enabled,
      ...(dto.hour !== undefined ? { reminderHour: dto.hour } : {}),
      ...(dto.utcOffset !== undefined ? { reminderUtcOffset: dto.utcOffset } : {}),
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
    return {
      sent: true,
      message: delivered
        ? `A test reminder was sent to ${user.email}.`
        : 'SMTP is not configured, so the test reminder was written to the server log.',
    };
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
    const delivered = await this.mail.send(user.email, subject, text);
    if (markSent) {
      await this.prisma.userProfile.updateMany({
        where: { userId: user.id },
        data: { lastReminderSentAt: now },
      });
    }
    return delivered;
  }
}
