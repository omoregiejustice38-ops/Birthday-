import { Router, type NextFunction, type Response } from 'express';
import { resolveRuntimeConfig } from '../config/runtimeConfig.ts';
import {
  defaultCheckEventPermission,
  dispatchAuthenticatedAdminRequest,
  performSharedAdminLogin,
  type AdminEventPermissionChecker,
  type AdminLoginFailure,
  type AdminLoginSuccess,
  type AdminStoreContract,
} from '../handlers/adminHandlers.ts';
import {
  assertEventAdminPermission,
  requireAdminAuth,
  type AuthenticatedAdminRequest,
} from '../middleware/requireAdminAuth.ts';
import {
  AdminLoginRateLimiter,
  InMemorySharedAdminAuthStore,
  getSharedHostAdminPrincipal,
  revokeAdminSessionToken,
} from '../services/adminAuth.ts';
import { defaultRsvpAdminStore } from '../services/supabaseAdminStore.ts';
import { hasAdminPassword } from '../supabaseClient.ts';
import type { AdminEventRole, AdminPrincipal } from '../types/rsvp.ts';
import {
  buildWebRequestFromExpress,
  sendWebResponseToExpress,
} from './expressBridge.ts';

export type { AdminLoginFailure, AdminLoginSuccess, AdminStoreContract };

export type AdminAuthMiddleware = (
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction
) => Promise<void> | void;

export type EventPermissionChecker = (
  principal: AdminPrincipal,
  eventId: string,
  allowedRoles?: AdminEventRole[]
) => Promise<{ authorized: boolean; statusCode: number; error?: string }>;

export type AdminLoginHandler = (
  password: string
) => Promise<AdminLoginSuccess | AdminLoginFailure>;

export async function defaultAdminLoginHandler(
  password: string
): Promise<AdminLoginSuccess | AdminLoginFailure> {
  return performSharedAdminLogin(
    password,
    resolveRuntimeConfig(),
    new InMemorySharedAdminAuthStore()
  );
}

export function createAdminRouter(
  store: AdminStoreContract = defaultRsvpAdminStore,
  authMiddleware: AdminAuthMiddleware = requireAdminAuth,
  checkEventPermission: EventPermissionChecker = assertEventAdminPermission,
  loginHandler: AdminLoginHandler = defaultAdminLoginHandler,
  options?: {
    rateLimiter?: AdminLoginRateLimiter;
    passwordConfiguredFn?: () => boolean;
    revokeSessionFn?: (token: string) => boolean;
  }
): Router {
  const router = Router();
  const rateLimiter = options?.rateLimiter ?? new AdminLoginRateLimiter();
  const isPasswordConfigured =
    options?.passwordConfiguredFn ?? (() => hasAdminPassword());
  const revokeSession = options?.revokeSessionFn ?? revokeAdminSessionToken;

  const sharedAuthStore = new InMemorySharedAdminAuthStore(rateLimiter);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Public non-sensitive check indicating only whether ADMIN_PASSWORD is configured
  router.get('/auth-status', (_req, res) => {
    res.status(200).json({
      ok: true,
      passwordConfigured: isPasswordConfigured(),
    });
  });

  router.post('/login', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const limitStatus = rateLimiter.check(clientIp);
    if (!limitStatus.allowed) {
      res.setHeader('Retry-After', String(limitStatus.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        errorCode: 'RATE_LIMITED',
        retryAfterSeconds: limitStatus.retryAfterSeconds,
        error: `Too many incorrect password attempts. Try again in ${Math.ceil(limitStatus.retryAfterSeconds / 60)} minute(s).`,
      });
      return;
    }

    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({
        ok: false,
        error: 'Administrator password is required.',
      });
      return;
    }

    try {
      const result = await loginHandler(password);
      if (!result.ok) {
        const failure = result as AdminLoginFailure;
        if (failure.statusCode === 401) {
          const failureLimit = rateLimiter.recordFailure(clientIp);
          if (failureLimit.locked) {
            res.setHeader(
              'Retry-After',
              String(failureLimit.retryAfterSeconds)
            );
            res.status(429).json({
              ok: false,
              errorCode: 'RATE_LIMITED',
              retryAfterSeconds: failureLimit.retryAfterSeconds,
              error: `Too many incorrect password attempts. Try again in ${Math.ceil(failureLimit.retryAfterSeconds / 60)} minute(s).`,
            });
            return;
          }
        }
        res.status(failure.statusCode).json({
          ok: false,
          errorCode: failure.errorCode,
          error: failure.error,
        });
        return;
      }

      rateLimiter.reset(clientIp);
      res.status(200).json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unexpected server error.';
      res.status(500).json({ ok: false, error: message });
    }
  });

  // Protect every remaining /api/admin/* endpoint
  router.use(authMiddleware);

  router.post('/logout', (req: AuthenticatedAdminRequest, res) => {
    const token =
      req.adminSessionToken ??
      (req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '');
    if (token) {
      revokeSession(token);
    }
    res.status(200).json({ ok: true });
  });

  router.use(async (req: AuthenticatedAdminRequest, res) => {
    const principal = req.adminPrincipal ?? getSharedHostAdminPrincipal();
    if (!req.adminPrincipal) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }

    const { request, subPath } = buildWebRequestFromExpress(req, '/api/admin');
    const normalizedPath = subPath.replace(/\/+$/, '') || '/';
    const permChecker: AdminEventPermissionChecker =
      checkEventPermission ?? defaultCheckEventPermission;

    const webResponse = await dispatchAuthenticatedAdminRequest(
      request,
      normalizedPath,
      req.body,
      {
        config: resolveRuntimeConfig(),
        store,
        sharedAuthStore,
        principal,
        expiresAt: req.adminSessionExpiresAt ?? null,
        token: req.adminSessionToken,
        checkEventPermission: permChecker,
      }
    );

    await sendWebResponseToExpress(res, webResponse);
  });

  return router;
}
