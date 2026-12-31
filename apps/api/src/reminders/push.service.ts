import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleAuth } from 'google-auth-library';
import webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

@Injectable()
export class PushNotificationsService {
  private readonly logger = new Logger(PushNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private vapid() {
    const publicKey = this.config.get<string>('WEB_PUSH_PUBLIC_KEY')?.trim();
    const privateKey = this.config.get<string>('WEB_PUSH_PRIVATE_KEY')?.trim();
    if (!publicKey || !privateKey) return null;
    const subject = this.config.get<string>('WEB_PUSH_SUBJECT')?.trim() || 'mailto:support@readsphere.app';
    return { publicKey, privateKey, subject };
  }

  getPublicKey(): string | null {
    return this.vapid()?.publicKey ?? null;
  }

  private fcm() {
    const raw = this.config.get<string>('FCM_SERVICE_ACCOUNT_JSON')?.trim();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { project_id?: string; client_email?: string; private_key?: string };
      if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
        this.logger.warn('FCM_SERVICE_ACCOUNT_JSON is missing project_id, client_email or private_key.');
        return null;
      }
      return {
        projectId: parsed.project_id,
        auth: new GoogleAuth({ credentials: parsed, scopes: [FCM_SCOPE] }),
      };
    } catch {
      this.logger.warn('FCM_SERVICE_ACCOUNT_JSON is not valid JSON.');
      return null;
    }
  }

  private async fcmAccessToken(auth: GoogleAuth) {
    const client = await auth.getClient();
    const result = await client.getAccessToken();
    if (!result.token) throw new Error('FCM access token was not returned.');
    return result.token;
  }

  async sendNativePush(userId: string, payload: { title: string; body: string }) {
    const devices = await this.prisma.pushDevice.findMany({ where: { userId } });
    if (!devices.length) return 0;
    const fcm = this.fcm();
    if (!fcm) return 0;
    let accessToken: string;
    try {
      accessToken = await this.fcmAccessToken(fcm.auth);
    } catch (error) {
      this.logger.warn(`App notification sign-in failed: ${error instanceof Error ? error.message : 'unknown'}`);
      return 0;
    }
    let delivered = 0;
    for (const device of devices) {
      const outcome = await this.sendFcmMessage(fcm.projectId, accessToken, device.token, payload);
      if (outcome === 'sent') delivered += 1;
      if (outcome === 'stale') await this.prisma.pushDevice.deleteMany({ where: { id: device.id } });
    }
    return delivered;
  }

  private async sendFcmMessage(
    projectId: string,
    accessToken: string,
    token: string,
    notification: { title: string; body: string },
  ): Promise<'sent' | 'stale' | 'failed'> {
    try {
      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { token, notification } }),
        },
      );
      if (response.ok) return 'sent';
      const text = await response.text().catch(() => '');
      if (response.status === 404 || text.includes('UNREGISTERED') || text.includes('INVALID_ARGUMENT')) return 'stale';
      this.logger.warn(`App notification failed: status ${response.status}`);
      return 'failed';
    } catch (error) {
      this.logger.warn(`App notification failed: ${error instanceof Error ? error.message : 'unknown'}`);
      return 'failed';
    }
  }

  async sendPush(userId: string, payload: { title: string; body: string; url: string }) {
    const vapid = this.vapid();
    if (!vapid) return 0;
    const subscriptions = await this.prisma.pushSubscription.findMany({ where: { userId } });
    if (!subscriptions.length) return 0;
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    let delivered = 0;
    for (const subscription of subscriptions) {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
        );
        delivered += 1;
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await this.prisma.pushSubscription.deleteMany({ where: { id: subscription.id } });
        } else {
          this.logger.warn(`Push reminder failed for subscription ${subscription.id}: ${error instanceof Error ? error.message : 'unknown'}`);
        }
      }
    }
    return delivered;
  }

  async deliver(userId: string, payload: { title: string; body: string; url: string }) {
    const push = await this.sendPush(userId, payload);
    const app = await this.sendNativePush(userId, { title: payload.title, body: payload.body });
    return { push, app };
  }
}
