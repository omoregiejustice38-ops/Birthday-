import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  resolveRuntimeConfig,
  type ServerRuntimeConfig,
} from './config/runtimeConfig.ts';
import {
  constantTimeEqualBytes,
  sha256BytesSync,
} from './services/adminAuth.ts';

export interface SupabaseConnectionReport {
  configured: boolean;
  connected: boolean;
  secretConfigured: boolean;
  missingVariables: string[];
  clientLibrary: string;
  error: string | null;
}

function getConfig(config?: ServerRuntimeConfig): ServerRuntimeConfig {
  return config ?? resolveRuntimeConfig();
}

function isValidSupabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function hasServerSecretKey(config?: ServerRuntimeConfig): boolean {
  return Boolean(getConfig(config).supabaseSecretKey);
}

export function hasAdminPassword(config?: ServerRuntimeConfig): boolean {
  return Boolean(getConfig(config).adminPassword.trim());
}

export function verifyAdminPassword(
  providedPassword: string,
  config?: ServerRuntimeConfig
): boolean {
  const expected = getConfig(config).adminPassword;
  if (
    !expected.trim() ||
    typeof providedPassword !== 'string' ||
    !providedPassword
  ) {
    return false;
  }
  const expectedDigest = sha256BytesSync(expected);
  const providedDigest = sha256BytesSync(providedPassword);
  return constantTimeEqualBytes(expectedDigest, providedDigest);
}

export async function verifyAdminPasswordAsync(
  providedPassword: string,
  config?: ServerRuntimeConfig
): Promise<boolean> {
  const expected = getConfig(config).adminPassword;
  if (
    !expected.trim() ||
    typeof providedPassword !== 'string' ||
    !providedPassword
  ) {
    return false;
  }
  const encoder = new TextEncoder();
  const [expectedBuf, providedBuf] = await Promise.all([
    globalThis.crypto.subtle.digest('SHA-256', encoder.encode(expected)),
    globalThis.crypto.subtle.digest('SHA-256', encoder.encode(providedPassword)),
  ]);
  return constantTimeEqualBytes(
    new Uint8Array(expectedBuf),
    new Uint8Array(providedBuf)
  );
}

export function getMissingSupabaseVariables(
  config?: ServerRuntimeConfig
): string[] {
  const resolved = getConfig(config);
  const missing: string[] = [];
  if (!resolved.supabaseUrl) {
    missing.push('SUPABASE_URL');
  }
  if (!resolved.supabasePublishableKey) {
    missing.push('SUPABASE_PUBLISHABLE_KEY');
  }
  return missing;
}

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';
let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminKey = '';

/**
 * Returns a server-side Supabase client constructed from server configuration
 * (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`), or null if unconfigured.
 * Never exposes or logs credentials.
 */
export function getServerSupabaseClient(
  config?: ServerRuntimeConfig
): SupabaseClient | null {
  const resolved = getConfig(config);
  const url = resolved.supabaseUrl;
  const publishableKey = resolved.supabasePublishableKey;

  if (!url || !publishableKey || !isValidSupabaseUrl(url)) {
    return null;
  }

  const fingerprint = `${url}\n${publishableKey}`;
  if (cachedClient && cachedConfigKey === fingerprint) {
    return cachedClient;
  }

  cachedClient = createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedConfigKey = fingerprint;
  return cachedClient;
}

/**
 * Alias for verifying caller Supabase Auth JWTs on the server.
 */
export function getAuthSupabaseClient(
  config?: ServerRuntimeConfig
): SupabaseClient | null {
  return getServerSupabaseClient(config);
}

/**
 * Creates a one-off stateless auth client for server-side sign-in requests
 * so session state is never shared across callers.
 */
export function createEphemeralAuthClient(
  config?: ServerRuntimeConfig
): SupabaseClient | null {
  const resolved = getConfig(config);
  const url = resolved.supabaseUrl;
  const publishableKey = resolved.supabasePublishableKey;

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
export function getServiceRoleSupabaseClient(
  config?: ServerRuntimeConfig
): SupabaseClient | null {
  const resolved = getConfig(config);
  const url = resolved.supabaseUrl;
  const secretKey = resolved.supabaseSecretKey;

  if (!url || !secretKey || !isValidSupabaseUrl(url)) {
    return null;
  }

  const fingerprint = `${url}\n${secretKey}`;
  if (cachedAdminClient && cachedAdminKey === fingerprint) {
    return cachedAdminClient;
  }

  cachedAdminClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedAdminKey = fingerprint;
  return cachedAdminClient;
}

/**
 * Verifies server-side Supabase configuration and live HTTPS reachability
 * without modifying tables or returning sensitive credential values.
 */
export async function verifySupabaseConnection(
  config?: ServerRuntimeConfig
): Promise<SupabaseConnectionReport> {
  const resolved = getConfig(config);
  const missingVariables = getMissingSupabaseVariables(resolved);
  const secretConfigured = hasServerSecretKey(resolved);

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

  const url = resolved.supabaseUrl;
  const publishableKey = resolved.supabasePublishableKey;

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

  const client = getServerSupabaseClient(resolved);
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
