import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConnectionReport {
  configured: boolean;
  connected: boolean;
  secretConfigured: boolean;
  missingVariables: string[];
  clientLibrary: string;
  error: string | null;
}

function readTrimmedEnv(name: string): string {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

function isValidSupabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function hasServerSecretKey(): boolean {
  return Boolean(readTrimmedEnv('SUPABASE_SECRET_KEY'));
}

export function hasAdminPassword(): boolean {
  return Boolean(readTrimmedEnv('ADMIN_PASSWORD'));
}

export function verifyAdminPassword(providedPassword: string): boolean {
  const expected = process.env.ADMIN_PASSWORD ?? '';
  if (!expected.trim() || typeof providedPassword !== 'string' || !providedPassword) {
    return false;
  }
  const expectedDigest = crypto
    .createHash('sha256')
    .update(expected, 'utf8')
    .digest();
  const providedDigest = crypto
    .createHash('sha256')
    .update(providedPassword, 'utf8')
    .digest();
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

export function getMissingSupabaseVariables(): string[] {
  const missing: string[] = [];
  if (!readTrimmedEnv('SUPABASE_URL')) {
    missing.push('SUPABASE_URL');
  }
  if (!readTrimmedEnv('SUPABASE_PUBLISHABLE_KEY')) {
    missing.push('SUPABASE_PUBLISHABLE_KEY');
  }
  return missing;
}

let cachedClient: SupabaseClient | null = null;
let cachedConfigFingerprint = '';
let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminFingerprint = '';

/**
 * Returns a server-side Supabase client constructed from server environment
 * variables (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`), or null if unconfigured.
 * Never exposes or logs credentials.
 */
export function getServerSupabaseClient(): SupabaseClient | null {
  const url = readTrimmedEnv('SUPABASE_URL');
  const publishableKey = readTrimmedEnv('SUPABASE_PUBLISHABLE_KEY');

  if (!url || !publishableKey || !isValidSupabaseUrl(url)) {
    return null;
  }

  const fingerprint = `${url.length}:${publishableKey.length}`;
  if (cachedClient && cachedConfigFingerprint === fingerprint) {
    return cachedClient;
  }

  cachedClient = createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedConfigFingerprint = fingerprint;
  return cachedClient;
}

/**
 * Alias for verifying caller Supabase Auth JWTs on the Express server.
 */
export function getAuthSupabaseClient(): SupabaseClient | null {
  return getServerSupabaseClient();
}

/**
 * Creates a one-off stateless auth client for server-side sign-in requests
 * so session state is never shared across callers.
 */
export function createEphemeralAuthClient(): SupabaseClient | null {
  const url = readTrimmedEnv('SUPABASE_URL');
  const publishableKey = readTrimmedEnv('SUPABASE_PUBLISHABLE_KEY');

  if (!url || !publishableKey || !isValidSupabaseUrl(url)) {
    return null;
  }

  return createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Returns a privileged server-only Supabase client authenticated via `SUPABASE_SECRET_KEY`.
 * Returns null if `SUPABASE_SECRET_KEY` is missing; never falls back to publishable keys
 * and never invents credentials.
 */
export function getServiceRoleSupabaseClient(): SupabaseClient | null {
  const url = readTrimmedEnv('SUPABASE_URL');
  const secretKey = readTrimmedEnv('SUPABASE_SECRET_KEY');

  if (!url || !secretKey || !isValidSupabaseUrl(url)) {
    return null;
  }

  const fingerprint = `${url.length}:${secretKey.length}`;
  if (cachedAdminClient && cachedAdminFingerprint === fingerprint) {
    return cachedAdminClient;
  }

  cachedAdminClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedAdminFingerprint = fingerprint;
  return cachedAdminClient;
}

/**
 * Verifies server-side Supabase configuration and live HTTPS reachability
 * without modifying tables or returning sensitive credential values.
 */
export async function verifySupabaseConnection(): Promise<SupabaseConnectionReport> {
  const missingVariables = getMissingSupabaseVariables();
  const secretConfigured = hasServerSecretKey();

  if (missingVariables.length > 0) {
    return {
      configured: false,
      connected: false,
      secretConfigured,
      missingVariables,
      clientLibrary: '@supabase/supabase-js (server-side)',
      error: `Missing server environment variable(s): ${missingVariables.join(', ')}`,
    };
  }

  const url = readTrimmedEnv('SUPABASE_URL');
  const publishableKey = readTrimmedEnv('SUPABASE_PUBLISHABLE_KEY');

  if (!isValidSupabaseUrl(url)) {
    return {
      configured: false,
      connected: false,
      secretConfigured,
      missingVariables: [],
      clientLibrary: '@supabase/supabase-js (server-side)',
      error: 'SUPABASE_URL is not a valid HTTP/HTTPS URL.',
    };
  }

  const client = getServerSupabaseClient();
  if (!client) {
    return {
      configured: false,
      connected: false,
      secretConfigured,
      missingVariables: [],
      clientLibrary: '@supabase/supabase-js (server-side)',
      error: 'Unable to initialize server-side Supabase client.',
    };
  }

  try {
    const endpoint = new URL('/auth/v1/settings', url);
    const response = await fetch(endpoint.toString(), {
      method: 'GET',
      headers: {
        apikey: publishableKey,
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      return {
        configured: true,
        connected: false,
        secretConfigured,
        missingVariables: [],
        clientLibrary: '@supabase/supabase-js (server-side)',
        error: `Supabase project responded with HTTP ${response.status}.`,
      };
    }

    return {
      configured: true,
      connected: true,
      secretConfigured,
      missingVariables: [],
      clientLibrary: '@supabase/supabase-js (server-side)',
      error: null,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unknown network error';
    return {
      configured: true,
      connected: false,
      secretConfigured,
      missingVariables: [],
      clientLibrary: '@supabase/supabase-js (server-side)',
      error: `Failed to reach Supabase project: ${message}`,
    };
  }
}
