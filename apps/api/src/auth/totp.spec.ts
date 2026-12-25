import {
  generateBackupCode,
  generateTotpCode,
  generateTotpSecret,
  totpAuthUrl,
  verifyTotpCode,
} from './totp';

describe('TOTP helpers', () => {
  it('generates a valid code for the current time and accepts one step of drift', () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    expect(verifyTotpCode(secret, generateTotpCode(secret, now), now)).toBe(true);
    expect(verifyTotpCode(secret, generateTotpCode(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotpCode(secret, generateTotpCode(secret, now - 120_000), now)).toBe(false);
  });

  it('rejects wrong and malformed codes', () => {
    const secret = generateTotpSecret();
    const code = generateTotpCode(secret);
    const wrong = code === '000000' ? '111111' : '000000';
    expect(verifyTotpCode(secret, wrong)).toBe(false);
    expect(verifyTotpCode(secret, 'abc123')).toBe(false);
  });

  it('builds an otpauth URL and backup codes in a fixed format', () => {
    const url = totpAuthUrl('reader@example.com', 'ABCDEF');
    expect(url).toContain('otpauth://totp/ReadSphere%3Areader%40example.com?');
    expect(url).toContain('secret=ABCDEF');
    expect(generateBackupCode()).toMatch(/^[A-F0-9]{5}-[A-F0-9]{5}$/);
  });
});
