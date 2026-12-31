import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const DEV_FALLBACK_SEAL_SECRET = 'ruoyi_fastify_access_secret_dev_change_me_2026';
const SEAL_PREFIX = 'v1:';
const DEFAULT_TOTP_PERIOD_SEC = 30;
const DEFAULT_TOTP_DIGITS = 6;

function resolveSecretSealKey(): Buffer {
  const baseSecret = process.env.FILE_SIGNING_SECRET || process.env.JWT_ACCESS_SECRET;
  if (!baseSecret && process.env.NODE_ENV === 'production') {
    throw new Error('Production requires FILE_SIGNING_SECRET or JWT_ACCESS_SECRET');
  }
  return createHmac('sha256', baseSecret || DEV_FALLBACK_SEAL_SECRET)
    .update('ruoyi-secret-seal-v1')
    .digest();
}

export function encodeBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (const char of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) {
      throw new Error('Invalid Base32 character');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(randomBytes(byteLength));
}

export function buildOtpAuthUri(params: {
  issuer: string;
  accountName: string;
  secret: string;
  periodSec?: number;
  digits?: number;
}): string {
  const periodSec = params.periodSec ?? DEFAULT_TOTP_PERIOD_SEC;
  const digits = params.digits ?? DEFAULT_TOTP_DIGITS;
  const label = `${encodeURIComponent(params.issuer)}:${encodeURIComponent(params.accountName)}`;
  const query = new URLSearchParams({
    secret: params.secret,
    issuer: params.issuer,
    algorithm: 'SHA1',
    digits: String(digits),
    period: String(periodSec),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

function generateHotpForStep(key: Buffer, step: number, digits: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));

  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, '0');
}

export function generateTotpCode(
  secret: string,
  timeMs = Date.now(),
  periodSec = DEFAULT_TOTP_PERIOD_SEC,
  digits = DEFAULT_TOTP_DIGITS
): string {
  const key = decodeBase32(secret);
  const step = Math.floor(timeMs / 1000 / periodSec);
  return generateHotpForStep(key, step, digits);
}

/**
 * Verifies an RFC 6238 6-digit TOTP code across `[step - window, step + window]`.
 * Returns the matched integer time-step counter so callers can atomically block replay,
 * or `null` when invalid.
 */
export function verifyTotpCode(
  secret: string,
  code: string,
  options?: { timeMs?: number; window?: number; periodSec?: number; digits?: number }
): number | null {
  const digits = options?.digits ?? DEFAULT_TOTP_DIGITS;
  const normalized = code.replace(/\s+/g, '');
  if (normalized.length !== digits || !/^\d+$/.test(normalized)) {
    return null;
  }

  let key: Buffer;
  try {
    key = decodeBase32(secret);
  } catch {
    return null;
  }
  if (key.length === 0) return null;

  const periodSec = options?.periodSec ?? DEFAULT_TOTP_PERIOD_SEC;
  const window = options?.window ?? 1;
  const currentStep = Math.floor((options?.timeMs ?? Date.now()) / 1000 / periodSec);
  const candidateBuf = Buffer.from(normalized, 'utf8');

  for (let delta = -window; delta <= window; delta += 1) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = generateHotpForStep(key, step, digits);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (candidateBuf.length === expectedBuf.length && timingSafeEqual(candidateBuf, expectedBuf)) {
      return step;
    }
  }
  return null;
}

export function sealSecret(plaintext: string): string {
  if (!plaintext) return '';
  const key = resolveSecretSealKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${SEAL_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function unsealSecret(sealed: string): string {
  if (!sealed) return '';
  if (!sealed.startsWith(SEAL_PREFIX)) {
    throw new Error('Malformed sealed secret');
  }
  const parts = sealed.slice(SEAL_PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed sealed secret payload');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = resolveSecretSealKey();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
