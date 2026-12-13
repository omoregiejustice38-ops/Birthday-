import crypto from 'node:crypto';
import type { AdminPrincipal } from '../types/rsvp.ts';

export const DEFAULT_ADMIN_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

export interface AdminSessionPayload {
  sub: 'forever-queen-host-admin';
  role: 'host_admin';
  jti: string;
  iat: number;
  exp: number;
}

export type VerifySessionResult =
  | { valid: true; payload: AdminSessionPayload }
  | { valid: false; reason: 'invalid' | 'expired' | 'revoked' };

let fallbackSessionSigningKey: Buffer | null = null;

function getSessionSigningKey(): Buffer {
  const configured = process.env.ADMIN_SESSION_SECRET?.trim();
  if (configured) {
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }
  if (!fallbackSessionSigningKey) {
    fallbackSessionSigningKey = crypto.randomBytes(32);
  }
  return fallbackSessionSigningKey;
}

// Tracks logged-out token IDs (jti -> exp unix seconds) until natural expiry
const revokedSessionTokens = new Map<string, number>();

function pruneRevokedTokens(nowSeconds: number): void {
  for (const [jti, exp] of revokedSessionTokens.entries()) {
    if (exp <= nowSeconds) {
      revokedSessionTokens.delete(jti);
    }
  }
}

export function clearRevokedAdminTokensForTesting(): void {
  revokedSessionTokens.clear();
}

export function getSharedHostAdminPrincipal(): AdminPrincipal {
  return {
    id: null,
    role: 'host_admin',
    fullName: 'Celebration Host',
    isSuperAdmin: true,
  };
}

function signPayloadEncoded(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(encodedPayload, 'utf8')
    .digest('base64url');
}

export function issueAdminSessionToken(options?: {
  ttlSeconds?: number;
  nowMs?: number;
}): {
  accessToken: string;
  expiresAt: number;
  expiresInSeconds: number;
} {
  const nowSeconds = Math.floor((options?.nowMs ?? Date.now()) / 1000);
  const ttlSeconds = Math.max(
    1,
    Math.floor(options?.ttlSeconds ?? DEFAULT_ADMIN_SESSION_TTL_SECONDS)
  );
  const exp = nowSeconds + ttlSeconds;

  const payload: AdminSessionPayload = {
    sub: 'forever-queen-host-admin',
    role: 'host_admin',
    jti: crypto.randomBytes(16).toString('hex'),
    iat: nowSeconds,
    exp,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const signature = signPayloadEncoded(encodedPayload);

  return {
    accessToken: `${encodedPayload}.${signature}`,
    expiresAt: exp,
    expiresInSeconds: ttlSeconds,
  };
}

export function verifyAdminSessionToken(
  token: string,
  options?: { nowMs?: number }
): VerifySessionResult {
  if (typeof token !== 'string') {
    return { valid: false, reason: 'invalid' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'invalid' };
  }

  const [encodedPayload, providedSignature] = parts;
  const expectedSignature = signPayloadEncoded(encodedPayload);

  const providedBuf = Buffer.from(providedSignature, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: 'invalid' };
  }

  let parsed: unknown;
  try {
    const rawJson = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    parsed = JSON.parse(rawJson);
  } catch {
    return { valid: false, reason: 'invalid' };
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as AdminSessionPayload).sub !== 'forever-queen-host-admin' ||
    (parsed as AdminSessionPayload).role !== 'host_admin' ||
    typeof (parsed as AdminSessionPayload).jti !== 'string' ||
    !(parsed as AdminSessionPayload).jti ||
    typeof (parsed as AdminSessionPayload).iat !== 'number' ||
    typeof (parsed as AdminSessionPayload).exp !== 'number'
  ) {
    return { valid: false, reason: 'invalid' };
  }

  const payload = parsed as AdminSessionPayload;
  const nowSeconds = Math.floor((options?.nowMs ?? Date.now()) / 1000);
  pruneRevokedTokens(nowSeconds);

  if (nowSeconds >= payload.exp) {
    return { valid: false, reason: 'expired' };
  }

  if (revokedSessionTokens.has(payload.jti)) {
    return { valid: false, reason: 'revoked' };
  }

  return { valid: true, payload };
}

export function revokeAdminSessionToken(
  token: string,
  options?: { nowMs?: number }
): boolean {
  const result = verifyAdminSessionToken(token, options);
  if (!result.valid) {
    return false;
  }
  revokedSessionTokens.set(result.payload.jti, result.payload.exp);
  return true;
}

interface LoginAttemptBucket {
  failedAttempts: number;
  windowStartMs: number;
  lockedUntilMs: number | null;
}

export class AdminLoginRateLimiter {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly lockoutMs: number;
  private readonly nowFn: () => number;
  private readonly buckets = new Map<string, LoginAttemptBucket>();

  constructor(options?: {
    maxAttempts?: number;
    windowMs?: number;
    lockoutMs?: number;
    nowFn?: () => number;
  }) {
    this.maxAttempts = options?.maxAttempts ?? 5;
    this.windowMs = options?.windowMs ?? 15 * 60 * 1000;
    this.lockoutMs = options?.lockoutMs ?? 15 * 60 * 1000;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  private normalizeKey(key: string): string {
    return key.trim() || 'unknown';
  }

  private prune(nowMs: number): void {
    for (const [k, bucket] of this.buckets.entries()) {
      const lockExpired =
        bucket.lockedUntilMs === null || bucket.lockedUntilMs <= nowMs;
      const windowExpired = nowMs - bucket.windowStartMs > this.windowMs;
      if (lockExpired && windowExpired) {
        this.buckets.delete(k);
      }
    }
  }

  check(key: string): { allowed: boolean; retryAfterSeconds: number } {
    const nowMs = this.nowFn();
    this.prune(nowMs);
    const norm = this.normalizeKey(key);
    const bucket = this.buckets.get(norm);

    if (!bucket) {
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (bucket.lockedUntilMs !== null && bucket.lockedUntilMs > nowMs) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((bucket.lockedUntilMs - nowMs) / 1000)
        ),
      };
    }

    if (nowMs - bucket.windowStartMs > this.windowMs) {
      this.buckets.delete(norm);
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  recordFailure(key: string): { locked: boolean; retryAfterSeconds: number } {
    const nowMs = this.nowFn();
    this.prune(nowMs);
    const norm = this.normalizeKey(key);
    let bucket = this.buckets.get(norm);

    if (!bucket || nowMs - bucket.windowStartMs > this.windowMs) {
      bucket = {
        failedAttempts: 0,
        windowStartMs: nowMs,
        lockedUntilMs: null,
      };
    }

    bucket.failedAttempts += 1;
    if (bucket.failedAttempts >= this.maxAttempts) {
      bucket.lockedUntilMs = nowMs + this.lockoutMs;
      this.buckets.set(norm, bucket);
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil(this.lockoutMs / 1000)),
      };
    }

    this.buckets.set(norm, bucket);
    return { locked: false, retryAfterSeconds: 0 };
  }

  reset(key: string): void {
    this.buckets.delete(this.normalizeKey(key));
  }
}
