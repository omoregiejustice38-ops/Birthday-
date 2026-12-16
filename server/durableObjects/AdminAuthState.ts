import type { DurableObjectNamespaceBinding } from '../config/runtimeConfig.ts';

export interface SqlCursorLike {
  toArray(): Array<Record<string, unknown>>;
}

export interface SqlStorageLike {
  exec(query: string, ...bindings: unknown[]): SqlCursorLike;
}

export interface DurableObjectStorageLike {
  sql?: SqlStorageLike;
}

export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  waitUntil?(promise: Promise<unknown>): void;
}

interface RateLimitRow {
  ip_key: string;
  failed_attempts: number;
  window_start_ms: number;
  locked_until_ms: number | null;
}

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_LOCKOUT_MS = 15 * 60 * 1000;
const GLOBAL_ADMIN_AUTH_DO_NAME = 'forever-queen-admin-auth-v1';

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, '0');
  }
  return out;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizeRateLimitKey(raw: unknown): string {
  if (typeof raw !== 'string') return 'unknown';
  const trimmed = raw.trim().slice(0, 128);
  return trimmed || 'unknown';
}

/**
 * Strongly consistent Cloudflare Durable Object (SQLite-backed) for shared
 * administrator authentication state across all Worker isolates:
 *  - Login brute-force rate limiting
 *  - Logged-out session token revocation
 *  - Cluster-consistent fallback signing secret if ADMIN_SESSION_SECRET is unset
 */
export class AdminAuthState {
  private readonly sql: SqlStorageLike;
  private schemaInitialized = false;

  constructor(state: DurableObjectStateLike, _env?: unknown) {
    if (!state.storage.sql) {
      throw new Error('AdminAuthState requires Durable Object SQLite storage.');
    }
    this.sql = state.storage.sql;
  }

  private ensureSchema(): void {
    if (this.schemaInitialized) return;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS revoked_tokens (
        jti TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires_at
        ON revoked_tokens (expires_at);

      CREATE TABLE IF NOT EXISTS login_rate_limits (
        ip_key TEXT PRIMARY KEY,
        failed_attempts INTEGER NOT NULL,
        window_start_ms INTEGER NOT NULL,
        locked_until_ms INTEGER
      );

      CREATE TABLE IF NOT EXISTS cluster_secrets (
        secret_name TEXT PRIMARY KEY,
        secret_value TEXT NOT NULL
      );
    `);
    this.schemaInitialized = true;
  }

  private pruneRevokedTokens(nowSeconds: number): void {
    this.sql.exec('DELETE FROM revoked_tokens WHERE expires_at <= ?', nowSeconds);
  }

  private pruneRateLimits(nowMs: number): void {
    this.sql.exec(
      'DELETE FROM login_rate_limits WHERE (locked_until_ms IS NULL OR locked_until_ms <= ?) AND (? - window_start_ms) > ?',
      nowMs,
      nowMs,
      DEFAULT_WINDOW_MS * 4
    );
  }

  private getRateLimitRow(ipKey: string): RateLimitRow | null {
    const rows = this.sql
      .exec(
        'SELECT ip_key, failed_attempts, window_start_ms, locked_until_ms FROM login_rate_limits WHERE ip_key = ?',
        ipKey
      )
      .toArray();
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      ip_key: String(row.ip_key),
      failed_attempts: Number(row.failed_attempts),
      window_start_ms: Number(row.window_start_ms),
      locked_until_ms:
        row.locked_until_ms === null || row.locked_until_ms === undefined
          ? null
          : Number(row.locked_until_ms),
    };
  }

  async fetch(request: Request): Promise<Response> {
    this.ensureSchema();
    const url = new URL(request.url);
    if (request.method.toUpperCase() !== 'POST') {
      return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405);
    }

    let body: Record<string, unknown> = {};
    try {
      const raw = await request.text();
      if (raw) {
        body = JSON.parse(raw) as Record<string, unknown>;
      }
    } catch {
      return jsonResponse({ ok: false, error: 'Malformed JSON body.' }, 400);
    }

    const nowMs =
      typeof body.nowMs === 'number' && Number.isFinite(body.nowMs)
        ? body.nowMs
        : Date.now();
    const nowSeconds =
      typeof body.nowSeconds === 'number' && Number.isFinite(body.nowSeconds)
        ? body.nowSeconds
        : Math.floor(nowMs / 1000);

    if (url.pathname === '/rate-limit/check') {
      this.pruneRateLimits(nowMs);
      const key = normalizeRateLimitKey(body.key);
      const windowMs =
        typeof body.windowMs === 'number' && body.windowMs > 0
          ? body.windowMs
          : DEFAULT_WINDOW_MS;
      const bucket = this.getRateLimitRow(key);

      if (!bucket) {
        return jsonResponse({ allowed: true, retryAfterSeconds: 0 });
      }
      if (bucket.locked_until_ms !== null && bucket.locked_until_ms > nowMs) {
        return jsonResponse({
          allowed: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((bucket.locked_until_ms - nowMs) / 1000)
          ),
        });
      }
      if (nowMs - bucket.window_start_ms > windowMs) {
        this.sql.exec('DELETE FROM login_rate_limits WHERE ip_key = ?', key);
      }
      return jsonResponse({ allowed: true, retryAfterSeconds: 0 });
    }

    if (url.pathname === '/rate-limit/failure') {
      this.pruneRateLimits(nowMs);
      const key = normalizeRateLimitKey(body.key);
      const maxAttempts =
        typeof body.maxAttempts === 'number' && body.maxAttempts >= 1
          ? Math.floor(body.maxAttempts)
          : DEFAULT_MAX_ATTEMPTS;
      const windowMs =
        typeof body.windowMs === 'number' && body.windowMs > 0
          ? body.windowMs
          : DEFAULT_WINDOW_MS;
      const lockoutMs =
        typeof body.lockoutMs === 'number' && body.lockoutMs > 0
          ? body.lockoutMs
          : DEFAULT_LOCKOUT_MS;

      let bucket = this.getRateLimitRow(key);
      if (
        !bucket ||
        (bucket.locked_until_ms !== null && bucket.locked_until_ms <= nowMs) ||
        nowMs - bucket.window_start_ms > windowMs
      ) {
        bucket = {
          ip_key: key,
          failed_attempts: 0,
          window_start_ms: nowMs,
          locked_until_ms: null,
        };
      }

      bucket.failed_attempts += 1;
      let locked = false;
      let retryAfterSeconds = 0;

      if (bucket.failed_attempts >= maxAttempts) {
        bucket.locked_until_ms = nowMs + lockoutMs;
        locked = true;
        retryAfterSeconds = Math.max(1, Math.ceil(lockoutMs / 1000));
      }

      this.sql.exec(
        `INSERT INTO login_rate_limits (ip_key, failed_attempts, window_start_ms, locked_until_ms)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(ip_key) DO UPDATE SET
           failed_attempts = excluded.failed_attempts,
           window_start_ms = excluded.window_start_ms,
           locked_until_ms = excluded.locked_until_ms`,
        bucket.ip_key,
        bucket.failed_attempts,
        bucket.window_start_ms,
        bucket.locked_until_ms
      );

      return jsonResponse({ locked, retryAfterSeconds });
    }

    if (url.pathname === '/rate-limit/reset') {
      const key = normalizeRateLimitKey(body.key);
      this.sql.exec('DELETE FROM login_rate_limits WHERE ip_key = ?', key);
      return jsonResponse({ ok: true });
    }

    if (url.pathname === '/sessions/revoke') {
      this.pruneRevokedTokens(nowSeconds);
      const jti = typeof body.jti === 'string' ? body.jti.trim() : '';
      const expiresAt =
        typeof body.expiresAt === 'number' && Number.isFinite(body.expiresAt)
          ? Math.floor(body.expiresAt)
          : nowSeconds + 12 * 60 * 60;
      if (!jti) {
        return jsonResponse({ ok: false, error: 'jti is required.' }, 400);
      }
      this.sql.exec(
        `INSERT INTO revoked_tokens (jti, expires_at)
         VALUES (?, ?)
         ON CONFLICT(jti) DO UPDATE SET expires_at = excluded.expires_at`,
        jti,
        expiresAt
      );
      return jsonResponse({ ok: true });
    }

    if (url.pathname === '/sessions/check') {
      this.pruneRevokedTokens(nowSeconds);
      const jti = typeof body.jti === 'string' ? body.jti.trim() : '';
      if (!jti) {
        return jsonResponse({ revoked: true });
      }
      const rows = this.sql
        .exec(
          'SELECT jti FROM revoked_tokens WHERE jti = ? AND expires_at > ?',
          jti,
          nowSeconds
        )
        .toArray();
      return jsonResponse({ revoked: rows.length > 0 });
    }

    if (url.pathname === '/signing-secret') {
      const rows = this.sql
        .exec(
          'SELECT secret_value FROM cluster_secrets WHERE secret_name = ?',
          'admin_session_fallback'
        )
        .toArray();
      if (rows.length > 0 && typeof rows[0].secret_value === 'string') {
        return jsonResponse({ secretHex: rows[0].secret_value });
      }
      const generated = randomHex(32);
      this.sql.exec(
        `INSERT INTO cluster_secrets (secret_name, secret_value)
         VALUES (?, ?)
         ON CONFLICT(secret_name) DO NOTHING`,
        'admin_session_fallback',
        generated
      );
      const reread = this.sql
        .exec(
          'SELECT secret_value FROM cluster_secrets WHERE secret_name = ?',
          'admin_session_fallback'
        )
        .toArray();
      return jsonResponse({
        secretHex:
          typeof reread[0]?.secret_value === 'string'
            ? reread[0].secret_value
            : generated,
      });
    }

    return jsonResponse({ ok: false, error: 'Unknown AdminAuthState action.' }, 404);
  }
}

export interface SharedAdminAuthStore {
  checkLoginRateLimit(
    key: string,
    nowMs?: number
  ): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  recordLoginFailure(
    key: string,
    nowMs?: number
  ): Promise<{ locked: boolean; retryAfterSeconds: number }>;
  resetLoginRateLimit(key: string): Promise<void>;
  revokeSessionToken(
    jti: string,
    expiresAt: number,
    nowSeconds?: number
  ): Promise<void>;
  isSessionTokenRevoked(jti: string, nowSeconds?: number): Promise<boolean>;
  getFallbackSigningSecret(): Promise<string>;
}

export class DurableObjectSharedAdminAuthStore implements SharedAdminAuthStore {
  private readonly namespace: DurableObjectNamespaceBinding;

  constructor(namespace: DurableObjectNamespaceBinding) {
    this.namespace = namespace;
  }

  private async postJson<T>(pathname: string, body: unknown): Promise<T> {
    const id = this.namespace.idFromName(GLOBAL_ADMIN_AUTH_DO_NAME);
    const stub = this.namespace.get(id);
    const response = await stub.fetch(`https://admin-auth-do.internal${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`AdminAuthState Durable Object error (${response.status}).`);
    }
    return (await response.json()) as T;
  }

  checkLoginRateLimit(
    key: string,
    nowMs?: number
  ): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
    return this.postJson('/rate-limit/check', { key, nowMs });
  }

  recordLoginFailure(
    key: string,
    nowMs?: number
  ): Promise<{ locked: boolean; retryAfterSeconds: number }> {
    return this.postJson('/rate-limit/failure', { key, nowMs });
  }

  async resetLoginRateLimit(key: string): Promise<void> {
    await this.postJson('/rate-limit/reset', { key });
  }

  async revokeSessionToken(
    jti: string,
    expiresAt: number,
    nowSeconds?: number
  ): Promise<void> {
    await this.postJson('/sessions/revoke', { jti, expiresAt, nowSeconds });
  }

  async isSessionTokenRevoked(
    jti: string,
    nowSeconds?: number
  ): Promise<boolean> {
    const result = await this.postJson<{ revoked: boolean }>('/sessions/check', {
      jti,
      nowSeconds,
    });
    return Boolean(result.revoked);
  }

  async getFallbackSigningSecret(): Promise<string> {
    const result = await this.postJson<{ secretHex: string }>(
      '/signing-secret',
      {}
    );
    return result.secretHex;
  }
}
