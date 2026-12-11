import crypto from 'crypto';

/**
 * Resolves the HMAC secret used for passcode hashing.
 * Fails closed if PASSCODE_HASH_SECRET is missing or too weak.
 */
function getPasscodeSecret(): string {
  const secret = (process.env.PASSCODE_HASH_SECRET || '').trim();
  if (!secret || secret.length < 16) {
    throw new Error('Server configuration error: PASSCODE_HASH_SECRET must be set (minimum 16 characters).');
  }
  return secret;
}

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
  const secret = getPasscodeSecret();
  return crypto
    .createHmac('sha256', secret)
    .update(normalizedPasscode)
    .digest('hex');
}

export function verifyPasscodeHash(normalizedPasscode: string, storedHash: string): boolean {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const candidate = hashPasscode(normalizedPasscode);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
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
