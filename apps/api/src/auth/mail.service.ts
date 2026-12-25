import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  async send(to: string, subject: string, text: string) {
    const host = this.config.get<string>('SMTP_HOST')?.trim();
    const port = Number(this.config.get<string>('SMTP_PORT') || 1025);
    const user = this.config.get<string>('SMTP_USER')?.trim();
    const password = this.config.get<string>('SMTP_PASSWORD');
    const from = this.config.get<string>('MAIL_FROM')?.trim() || 'ReadSphere <no-reply@readsphere.local>';

    if (!host) {
      this.logLocalPreview(to, subject, text);
      return false;
    }

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 8000,
        auth: user ? { user, pass: password ?? '' } : undefined,
      });
      await transporter.sendMail({ from, to, subject, text });
      return true;
    } catch (error) {
      this.logger.warn(
        JSON.stringify({
          event: 'mail.send_failed',
          host,
          port,
          reason: error instanceof Error ? error.message : 'unknown',
        }),
      );
      this.logLocalPreview(to, subject, text);
      return false;
    }
  }

  private logLocalPreview(to: string, subject: string, text: string) {
    if (this.config.get<string>('NODE_ENV') === 'production') return;
    this.logger.log(JSON.stringify({ event: 'mail.dev_preview', to, subject, text }));
  }
}
