import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const LOCAL_FALLBACK_SECRET = 'readsphere-local-payout-encryption-key';

export function payoutCryptoSecret(config: ConfigService) {
  return (
    config.get<string>('PAYOUT_ENCRYPTION_KEY') ||
    config.get<string>('JWT_REFRESH_SECRET') ||
    LOCAL_FALLBACK_SECRET
  );
}

function encryptionKey(config: ConfigService) {
  return createHash('sha256').update(payoutCryptoSecret(config)).digest();
}

export function encryptSecret(value: string, config: ConfigService) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(config), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(value: string | null | undefined, config: ConfigService) {
  if (!value) return null;
  const parts = value.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      encryptionKey(config),
      Buffer.from(parts[1], 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parts[3], 'base64url')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export type ConnectStatePayload = {
  purpose: 'payout_connect';
  provider: 'razorpay' | 'stripe';
  userId: string;
  accountId?: string;
  exp: number;
  nonce: string;
};

export function signConnectState(payload: ConnectStatePayload, config: ConfigService) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', payoutCryptoSecret(config))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyConnectState(state: string | undefined, config: ConfigService) {
  if (!state) return null;
  const [encoded, signature, extra] = state.split('.');
  if (!encoded || !signature || extra) return null;
  const expected = createHmac('sha256', payoutCryptoSecret(config))
    .update(encoded)
    .digest('base64url');
  const suppliedBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (
    suppliedBytes.length !== expectedBytes.length ||
    !timingSafeEqual(suppliedBytes, expectedBytes)
  ) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ConnectStatePayload;
    if (
      payload.purpose !== 'payout_connect' ||
      (payload.provider !== 'razorpay' && payload.provider !== 'stripe') ||
      !payload.userId ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now()
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
