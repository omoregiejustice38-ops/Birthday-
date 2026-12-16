import type { SharedAdminAuthStore } from '../durableObjects/AdminAuthState.ts';
import type { ServerRuntimeConfig } from '../config/runtimeConfig.ts';
import { resolveRuntimeConfig } from '../config/runtimeConfig.ts';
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

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// --- Compact pure-TS Web-standard SHA-256 & base64url utilities (zero node:* or Buffer deps) ---

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

export function sha256BytesSync(input: Uint8Array | string): Uint8Array {
  const bytes = typeof input === 'string' ? textEncoder.encode(input) : input;
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes, 0);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, h[i], false);
  }
  return out;
}

function hmacSha256Sync(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const normalizedKey = key.length > blockSize ? sha256BytesSync(key) : key;
  const oKeyPad = new Uint8Array(blockSize);
  const iKeyPad = new Uint8Array(blockSize);
  oKeyPad.fill(0x5c);
  iKeyPad.fill(0x36);

  for (let i = 0; i < normalizedKey.length; i += 1) {
    oKeyPad[i] ^= normalizedKey[i];
    iKeyPad[i] ^= normalizedKey[i];
  }

  const innerInput = new Uint8Array(blockSize + message.length);
  innerInput.set(iKeyPad, 0);
  innerInput.set(message, blockSize);
  const innerHash = sha256BytesSync(innerInput);

  const outerInput = new Uint8Array(blockSize + innerHash.length);
  outerInput.set(oKeyPad, 0);
  outerInput.set(innerHash, blockSize);
  return sha256BytesSync(outerInput);
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9\-_]+$/.test(value)) {
    return null;
  }
  const padded =
    value.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((value.length + 3) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function randomHexBytes(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

let fallbackSessionSecretHex: string | null = null;

function getFallbackSessionSecretHex(): string {
  if (!fallbackSessionSecretHex) {
    fallbackSessionSecretHex = randomHexBytes(32);
  }
  return fallbackSessionSecretHex;
}

function getSyncSessionSigningKey(config?: ServerRuntimeConfig): Uint8Array {
  const configured =
    config?.adminSessionSecret ?? resolveRuntimeConfig().adminSessionSecret;
  if (configured) {
    return sha256BytesSync(configured);
  }
  return sha256BytesSync(getFallbackSessionSecretHex());
}

async function resolveSigningKeyBytesAsync(
  config: ServerRuntimeConfig,
  sharedStore?: SharedAdminAuthStore
): Promise<Uint8Array> {
  if (config.adminSessionSecret) {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      textEncoder.encode(config.adminSessionSecret)
    );
    return new Uint8Array(digest);
  }

  if (sharedStore) {
    const clusterSecret = await sharedStore.getFallbackSigningSecret();
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      textEncoder.encode(clusterSecret)
    );
    return new Uint8Array(digest);
  }

  return getSyncSessionSigningKey(config);
}

// Tracks logged-out token IDs (jti -> exp unix seconds) until natural expiry for local Node/Express mode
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

function parseSessionPayload(encodedPayload: string): AdminSessionPayload | null {
  const payloadBytes = decodeBase64Url(encodedPayload);
  if (!payloadBytes) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(textDecoder.decode(payloadBytes));
  } catch {
    return null;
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
    return null;
  }

  return parsed as AdminSessionPayload;
}

export function issueAdminSessionToken(options?: {
  ttlSeconds?: number;
  nowMs?: number;
  config?: ServerRuntimeConfig;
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
    jti: randomHexBytes(16),
    iat: nowSeconds,
    exp,
  };

  const encodedPayload = encodeBase64Url(
    textEncoder.encode(JSON.stringify(payload))
  );
  const signature = encodeBase64Url(
    hmacSha256Sync(
      getSyncSessionSigningKey(options?.config),
      textEncoder.encode(encodedPayload)
    )
  );

  return {
    accessToken: `${encodedPayload}.${signature}`,
    expiresAt: exp,
    expiresInSeconds: ttlSeconds,
  };
}

export async function issueAdminSessionTokenAsync(options: {
  config: ServerRuntimeConfig;
  sharedStore?: SharedAdminAuthStore;
  ttlSeconds?: number;
  nowMs?: number;
}): Promise<{
  accessToken: string;
  expiresAt: number;
  expiresInSeconds: number;
}> {
  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);
  const ttlSeconds = Math.max(
    1,
    Math.floor(options.ttlSeconds ?? DEFAULT_ADMIN_SESSION_TTL_SECONDS)
  );
  const exp = nowSeconds + ttlSeconds;

  const payload: AdminSessionPayload = {
    sub: 'forever-queen-host-admin',
    role: 'host_admin',
    jti: randomHexBytes(16),
    iat: nowSeconds,
    exp,
  };

  const encodedPayload = encodeBase64Url(
    textEncoder.encode(JSON.stringify(payload))
  );
  const keyBytes = await resolveSigningKeyBytesAsync(
    options.config,
    options.sharedStore
  );
  const keyCopy = new Uint8Array(keyBytes);
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyCopy,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await globalThis.crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    textEncoder.encode(encodedPayload)
  );
  const signature = encodeBase64Url(new Uint8Array(sigBuffer));

  return {
    accessToken: `${encodedPayload}.${signature}`,
    expiresAt: exp,
    expiresInSeconds: ttlSeconds,
  };
}

export function verifyAdminSessionToken(
  token: string,
  options?: { nowMs?: number; config?: ServerRuntimeConfig }
): VerifySessionResult {
  if (typeof token !== 'string') {
    return { valid: false, reason: 'invalid' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'invalid' };
  }

  const [encodedPayload, providedSignature] = parts;
  const expectedSignature = encodeBase64Url(
    hmacSha256Sync(
      getSyncSessionSigningKey(options?.config),
      textEncoder.encode(encodedPayload)
    )
  );

  if (
    !constantTimeEqualBytes(
      textEncoder.encode(providedSignature),
      textEncoder.encode(expectedSignature)
    )
  ) {
    return { valid: false, reason: 'invalid' };
  }

  const payload = parseSessionPayload(encodedPayload);
  if (!payload) {
    return { valid: false, reason: 'invalid' };
  }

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

export async function verifyAdminSessionTokenWithState(
  token: string,
  options: {
    config: ServerRuntimeConfig;
    sharedStore?: SharedAdminAuthStore;
    nowMs?: number;
  }
): Promise<VerifySessionResult> {
  if (typeof token !== 'string') {
    return { valid: false, reason: 'invalid' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'invalid' };
  }

  const [encodedPayload, providedSignature] = parts;
  const providedSigBytes = decodeBase64Url(providedSignature);
  if (!providedSigBytes) {
    return { valid: false, reason: 'invalid' };
  }

  const keyBytes = await resolveSigningKeyBytesAsync(
    options.config,
    options.sharedStore
  );
  const keyCopy = new Uint8Array(keyBytes);
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyCopy,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signatureValid = await globalThis.crypto.subtle.verify(
    'HMAC',
    cryptoKey,
    new Uint8Array(providedSigBytes),
    textEncoder.encode(encodedPayload)
  );

  if (!signatureValid) {
    return { valid: false, reason: 'invalid' };
  }

  const payload = parseSessionPayload(encodedPayload);
  if (!payload) {
    return { valid: false, reason: 'invalid' };
  }

  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (nowSeconds >= payload.exp) {
    return { valid: false, reason: 'expired' };
  }

  if (options.sharedStore) {
    const revoked = await options.sharedStore.isSessionTokenRevoked(
      payload.jti,
      nowSeconds
    );
    if (revoked) {
      return { valid: false, reason: 'revoked' };
    }
  } else {
    pruneRevokedTokens(nowSeconds);
    if (revokedSessionTokens.has(payload.jti)) {
      return { valid: false, reason: 'revoked' };
    }
  }

  return { valid: true, payload };
}

export function revokeAdminSessionToken(
  token: string,
  options?: { nowMs?: number; config?: ServerRuntimeConfig }
): boolean {
  const result = verifyAdminSessionToken(token, options);
  if (!result.valid) {
    return false;
  }
  revokedSessionTokens.set(result.payload.jti, result.payload.exp);
  return true;
}

export async function revokeAdminSessionTokenWithState(
  token: string,
  options: {
    config: ServerRuntimeConfig;
    sharedStore?: SharedAdminAuthStore;
    nowMs?: number;
  }
): Promise<boolean> {
  const result = await verifyAdminSessionTokenWithState(token, options);
  if (!result.valid) {
    return false;
  }
  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (options.sharedStore) {
    await options.sharedStore.revokeSessionToken(
      result.payload.jti,
      result.payload.exp,
      nowSeconds
    );
  } else {
    revokedSessionTokens.set(result.payload.jti, result.payload.exp);
  }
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

export class InMemorySharedAdminAuthStore implements SharedAdminAuthStore {
  private readonly rateLimiter: AdminLoginRateLimiter;

  constructor(rateLimiter: AdminLoginRateLimiter = new AdminLoginRateLimiter()) {
    this.rateLimiter = rateLimiter;
  }

  async checkLoginRateLimit(
    key: string
  ): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
    return this.rateLimiter.check(key);
  }

  async recordLoginFailure(
    key: string
  ): Promise<{ locked: boolean; retryAfterSeconds: number }> {
    return this.rateLimiter.recordFailure(key);
  }

  async resetLoginRateLimit(key: string): Promise<void> {
    this.rateLimiter.reset(key);
  }

  async revokeSessionToken(
    jti: string,
    expiresAt: number,
    nowSeconds = Math.floor(Date.now() / 1000)
  ): Promise<void> {
    pruneRevokedTokens(nowSeconds);
    revokedSessionTokens.set(jti, expiresAt);
  }

  async isSessionTokenRevoked(
    jti: string,
    nowSeconds = Math.floor(Date.now() / 1000)
  ): Promise<boolean> {
    pruneRevokedTokens(nowSeconds);
    return revokedSessionTokens.has(jti);
  }

  async getFallbackSigningSecret(): Promise<string> {
    return getFallbackSessionSecretHex();
  }
}
