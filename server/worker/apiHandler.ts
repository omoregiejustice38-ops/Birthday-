import {
  resolveRuntimeConfig,
  type ServerRuntimeConfig,
  type WorkerEnvBindings,
} from '../config/runtimeConfig.ts';
import {
  DurableObjectSharedAdminAuthStore,
  type SharedAdminAuthStore,
} from '../durableObjects/AdminAuthState.ts';
import {
  dispatchAdminFetchRequest,
  type AdminEventPermissionChecker,
  type AdminStoreContract,
} from '../handlers/adminHandlers.ts';
import {
  dispatchRsvpFetchRequest,
  type RsvpStoreContract,
} from '../handlers/rsvpHandlers.ts';
import {
  handleCorsPreflight,
  jsonApiResponse,
  parseJsonBodyWithLimit,
  withApiSecurityHeaders,
} from '../http/responseUtils.ts';
import { InMemorySharedAdminAuthStore } from '../services/adminAuth.ts';
import { SupabaseRsvpAndAdminStore } from '../services/supabaseAdminStore.ts';
import { verifySupabaseConnection } from '../supabaseClient.ts';

export interface WorkerApiOverrides {
  rsvpStore?: RsvpStoreContract;
  adminStore?: AdminStoreContract;
  sharedAuthStore?: SharedAdminAuthStore;
  config?: ServerRuntimeConfig;
  nowMs?: number;
  checkEventPermission?: AdminEventPermissionChecker;
}

const defaultFallbackAuthStore = new InMemorySharedAdminAuthStore();

export function resolveSharedAuthStore(
  env: WorkerEnvBindings,
  overrides?: WorkerApiOverrides
): SharedAdminAuthStore {
  if (overrides?.sharedAuthStore) {
    return overrides.sharedAuthStore;
  }
  if (env.ADMIN_AUTH_DO) {
    return new DurableObjectSharedAdminAuthStore(env.ADMIN_AUTH_DO);
  }
  return defaultFallbackAuthStore;
}

export async function handleWorkerApiRequest(
  request: Request,
  env: WorkerEnvBindings,
  overrides?: WorkerApiOverrides
): Promise<Response> {
  const config = overrides?.config ?? resolveRuntimeConfig(env);
  const url = new URL(request.url);
  const pathname = url.pathname;

  if (request.method.toUpperCase() === 'OPTIONS') {
    return handleCorsPreflight(request, config);
  }

  let response: Response;

  if (pathname === '/api/health/supabase') {
    if (request.method.toUpperCase() !== 'GET') {
      response = jsonApiResponse({ ok: false, error: 'Method not allowed.' }, 405);
    } else {
      try {
        const report = await verifySupabaseConnection(config);
        response = jsonApiResponse(report, report.connected ? 200 : 503);
      } catch {
        response = jsonApiResponse(
          {
            configured: false,
            connected: false,
            error: 'Supabase health check failed.',
          },
          503
        );
      }
    }
    return withApiSecurityHeaders(request, response, config);
  }

  if (pathname === '/api/rsvp' || pathname.startsWith('/api/rsvp/')) {
    const parsed = await parseJsonBodyWithLimit(request);
    if (!parsed.ok) {
      response = jsonApiResponse({ ok: false, error: parsed.error }, parsed.status);
      return withApiSecurityHeaders(request, response, config);
    }

    const rsvpStore =
      overrides?.rsvpStore ?? new SupabaseRsvpAndAdminStore(config);
    const subPath = pathname.slice('/api/rsvp'.length) || '/';
    response = await dispatchRsvpFetchRequest(
      request,
      subPath,
      parsed.body,
      rsvpStore
    );
    return withApiSecurityHeaders(request, response, config);
  }

  if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
    const parsed = await parseJsonBodyWithLimit(request);
    if (!parsed.ok) {
      response = jsonApiResponse({ ok: false, error: parsed.error }, parsed.status);
      return withApiSecurityHeaders(request, response, config);
    }

    const adminStore =
      overrides?.adminStore ?? new SupabaseRsvpAndAdminStore(config);
    const sharedAuthStore = resolveSharedAuthStore(env, overrides);
    const subPath = pathname.slice('/api/admin'.length) || '/';
    response = await dispatchAdminFetchRequest(request, subPath, parsed.body, {
      config,
      store: adminStore,
      sharedAuthStore,
      nowMs: overrides?.nowMs,
      checkEventPermission: overrides?.checkEventPermission,
    });
    return withApiSecurityHeaders(request, response, config);
  }

  response = jsonApiResponse(
    { ok: false, error: 'API endpoint not found.' },
    404
  );
  return withApiSecurityHeaders(request, response, config);
}
