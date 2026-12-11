import crypto from 'crypto';

const PASSCODE_SECRET =
  process.env.PASSCODE_HASH_SECRET ||
  process.env.FIREBASE_ADMIN_PRIVATE_KEY ||
  'codekap-crm-passcode-hmac-secret-v1';

export function normalizePasscode(raw: string): string {
  const clean = (raw || '').toString().replace(/\s+/g, '').toUpperCase();
  if (clean.startsWith('AGENT') && !clean.includes('-')) {
    return clean.replace(/^AGENT/, 'AGENT-');
  }
  return clean;
}

export function generateCryptographicPasscode(): string {
  const num = crypto.randomInt(100000, 999999);
  return `AGENT-${num}`;
}

export function hashPasscode(normalizedPasscode: string): string {
  return crypto
    .createHmac('sha256', PASSCODE_SECRET)
    .update(normalizedPasscode)
    .digest('hex');
}

export function verifyPasscodeHash(normalizedPasscode: string, storedHash: string): boolean {
  const candidate = hashPasscode(normalizedPasscode);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Sliding-window in-memory rate limiter for passcode validation/acceptance
const attemptBuckets = new Map<string, number[]>();
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 8;

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip') || 'unknown-ip';
}

export function checkPasscodeRateLimit(key: string): { allowed: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const timestamps = (attemptBuckets.get(key) || []).filter((ts) => ts > cutoff);

  if (timestamps.length >= MAX_ATTEMPTS) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    attemptBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  attemptBuckets.set(key, timestamps);
  return { allowed: true };
}
