import { Router, type NextFunction, type Response } from '../workerRouterCompat.ts';
import {
  assertEventAdminPermission,
  isValidUuid,
  requireAdminAuth,
  type AuthenticatedAdminRequest,
} from '../middleware/requireAdminAuth.ts';
import {
  AdminLoginRateLimiter,
  getSharedHostAdminPrincipal,
  issueAdminSessionToken,
  revokeAdminSessionToken,
} from '../services/adminAuth.ts';
import {
  DomainOperationError,
  ResourceNotFoundError,
  ServiceConfigurationError,
  SupabaseRsvpAndAdminStore,
  defaultRsvpAdminStore,
} from '../services/supabaseAdminStore.ts';
import { hasAdminPassword, verifyAdminPassword } from '../supabaseClient.ts';
import type { AdminEventRole, AdminPrincipal } from '../types/rsvp.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function handleAdminError(res: Response, err: unknown): void {
  if (err instanceof ServiceConfigurationError) {
    res.status(503).json({ ok: false, error: err.message });
    return;
  }
  if (err instanceof ResourceNotFoundError) {
    res.status(404).json({ ok: false, error: err.message });
    return;
  }
  if (err instanceof DomainOperationError) {
    res.status(err.statusCode).json({ ok: false, error: err.message });
    return;
  }
  const message =
    err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(500).json({ ok: false, error: message });
}

export interface AdminStoreContract {
  listAdminEvents: SupabaseRsvpAndAdminStore['listAdminEvents'];
  getEventAdminOverview: SupabaseRsvpAndAdminStore['getEventAdminOverview'];
  callAdminRpc: SupabaseRsvpAndAdminStore['callAdminRpc'];
  verifyVoucherByCodeOrToken: SupabaseRsvpAndAdminStore['verifyVoucherByCodeOrToken'];
}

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

export interface AdminLoginSuccess {
  ok: true;
  accessToken: string;
  expiresAt: number;
  expiresInSeconds: number;
  admin: AdminPrincipal;
}

export interface AdminLoginFailure {
  ok: false;
  statusCode: number;
  errorCode?: string;
  error: string;
}

export type AdminLoginHandler = (
  password: string
) => Promise<AdminLoginSuccess | AdminLoginFailure>;

export async function defaultAdminLoginHandler(
  password: string
): Promise<AdminLoginSuccess | AdminLoginFailure> {
  if (!hasAdminPassword()) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'ADMIN_PASSWORD_NOT_CONFIGURED',
      error:
        'Administrator password is not configured on the server. Set ADMIN_PASSWORD in your environment variables.',
    };
  }

  if (!verifyAdminPassword(password)) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'INVALID_PASSWORD',
      error: 'Incorrect administrator password.',
    };
  }

  const session = issueAdminSessionToken();
  return {
    ok: true,
    accessToken: session.accessToken,
    expiresAt: session.expiresAt,
    expiresInSeconds: session.expiresInSeconds,
    admin: getSharedHostAdminPrincipal(),
  };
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
    options?.passwordConfiguredFn ?? hasAdminPassword;
  const revokeSession = options?.revokeSessionFn ?? revokeAdminSessionToken;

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
      handleAdminError(res, err);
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

  async function ensureEventAccess(
    req: AuthenticatedAdminRequest,
    res: Response,
    allowedRoles: AdminEventRole[] = ['owner', 'manager', 'checkin_staff']
  ): Promise<{ principal: AdminPrincipal; eventId: string } | null> {
    const principal = req.adminPrincipal;
    if (!principal) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return null;
    }

    const eventId =
      typeof req.params.eventId === 'string' ? req.params.eventId.trim() : '';
    const perm = await checkEventPermission(principal, eventId, allowedRoles);
    if (!perm.authorized) {
      res
        .status(perm.statusCode)
        .json({ ok: false, error: perm.error ?? 'Forbidden.' });
      return null;
    }

    return { principal, eventId };
  }

  router.get('/me', (req: AuthenticatedAdminRequest, res) => {
    res.status(200).json({
      ok: true,
      admin: req.adminPrincipal,
      expiresAt: req.adminSessionExpiresAt ?? null,
    });
  });

  router.get('/events', async (req: AuthenticatedAdminRequest, res) => {
    const principal = req.adminPrincipal;
    if (!principal) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }

    try {
      const events = await store.listAdminEvents(
        principal.id,
        principal.isSuperAdmin
      );
      res.status(200).json({ ok: true, events });
    } catch (err) {
      handleAdminError(res, err);
    }
  });

  router.post('/events', async (req: AuthenticatedAdminRequest, res) => {
    const principal = req.adminPrincipal;
    if (!principal?.isSuperAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Only super-administrators may create new events.',
      });
      return;
    }

    const {
      slug,
      name,
      totalCapacity,
      maxPartySize = 2,
      eventType = 'celebration',
      description = '',
      status = 'draft',
    } = req.body ?? {};

    if (
      typeof slug !== 'string' ||
      !slug.trim() ||
      typeof name !== 'string' ||
      !name.trim() ||
      !Number.isInteger(Number(totalCapacity)) ||
      Number(totalCapacity) <= 0
    ) {
      res.status(400).json({
        ok: false,
        error: 'Valid slug, name, and positive integer totalCapacity are required.',
      });
      return;
    }

    try {
      const created = await store.callAdminRpc('create_event', {
        p_admin_user_id: principal.id,
        p_slug: slug.trim(),
        p_name: name.trim(),
        p_total_capacity: Number(totalCapacity),
        p_max_party_size: Number(maxPartySize),
        p_event_type: String(eventType),
        p_description: String(description),
        p_status: String(status),
      });
      res.status(201).json({ ok: true, event: created });
    } catch (err) {
      handleAdminError(res, err);
    }
  });

  router.patch(
    '/events/:eventId',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const {
        name = null,
        status = null,
        totalCapacity = null,
        maxPartySize = null,
        rsvpOpen = null,
        requireInvitationEligibility = null,
      } = req.body ?? {};

      try {
        const updated = await store.callAdminRpc('update_event_configuration', {
          p_event_id: access.eventId,
          p_admin_user_id: access.principal.id,
          p_name: name,
          p_status: status,
          p_total_capacity:
            totalCapacity === null ? null : Number(totalCapacity),
          p_max_party_size: maxPartySize === null ? null : Number(maxPartySize),
          p_rsvp_open: rsvpOpen,
          p_require_invitation_eligibility: requireInvitationEligibility,
        });
        res.status(200).json({ ok: true, event: updated });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.delete(
    '/events/:eventId',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner']);
      if (!access) return;

      try {
        const result = await store.callAdminRpc('delete_unused_draft_event', {
          p_event_id: access.eventId,
          p_admin_user_id: access.principal.id,
        });
        res.status(200).json(result);
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.get(
    '/events/:eventId/overview',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res);
      if (!access) return;

      try {
        const overview = await store.getEventAdminOverview(access.eventId);
        res.status(200).json({ ok: true, ...overview });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/zones',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const {
        zoneId = null,
        name,
        slug,
        description = '',
        sortOrder = 0,
        isActive = true,
      } = req.body ?? {};

      if (zoneId !== null && !isValidUuid(zoneId)) {
        res.status(400).json({ ok: false, error: 'Invalid zoneId format.' });
        return;
      }

      if (!zoneId && (typeof name !== 'string' || typeof slug !== 'string')) {
        res.status(400).json({
          ok: false,
          error: 'name and slug are required when creating a seating zone.',
        });
        return;
      }

      try {
        const zone = await store.callAdminRpc('upsert_seating_zone', {
          p_event_id: access.eventId,
          p_admin_user_id: access.principal.id,
          p_zone_id: zoneId,
          p_name: name ?? null,
          p_slug: slug ?? null,
          p_description: description,
          p_sort_order: Number(sortOrder),
          p_is_active: Boolean(isActive),
        });
        res.status(200).json({ ok: true, zone });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/tables',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const {
        tableId = null,
        zoneId = null,
        tableCode = null,
        label = null,
        capacity = null,
        sortOrder = 0,
        isActive = true,
      } = req.body ?? {};

      if (tableId !== null && !isValidUuid(tableId)) {
        res.status(400).json({ ok: false, error: 'Invalid tableId format.' });
        return;
      }
      if (zoneId !== null && !isValidUuid(zoneId)) {
        res.status(400).json({ ok: false, error: 'Invalid zoneId format.' });
        return;
      }
      if (
        !tableId &&
        (!zoneId ||
          typeof tableCode !== 'string' ||
          typeof label !== 'string' ||
          !Number.isInteger(Number(capacity)) ||
          Number(capacity) <= 0)
      ) {
        res.status(400).json({
          ok: false,
          error:
            'zoneId, tableCode, label, and positive integer capacity are required when creating a table.',
        });
        return;
      }

      try {
        const table = await store.callAdminRpc(
          'upsert_seating_table_and_sync_seats',
          {
            p_event_id: access.eventId,
            p_admin_user_id: access.principal.id,
            p_table_id: tableId,
            p_zone_id: zoneId,
            p_table_code: tableCode,
            p_label: label,
            p_capacity: capacity === null ? null : Number(capacity),
            p_sort_order: Number(sortOrder),
            p_is_active: Boolean(isActive),
          }
        );
        res.status(200).json({ ok: true, table });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/categories',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const { code, label, sortOrder = 0, isActive = true } = req.body ?? {};
      if (typeof code !== 'string' || typeof label !== 'string') {
        res.status(400).json({ ok: false, error: 'code and label are required.' });
        return;
      }

      try {
        const category = await store.callAdminRpc(
          'upsert_relationship_category',
          {
            p_event_id: access.eventId,
            p_admin_user_id: access.principal.id,
            p_code: code.trim(),
            p_label: label.trim(),
            p_sort_order: Number(sortOrder),
            p_is_active: Boolean(isActive),
          }
        );
        res.status(200).json({ ok: true, category });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/category-rules',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const {
        ruleType,
        categoryId,
        zoneId,
        tableId,
        priority = 1,
        enabled = true,
      } = req.body ?? {};

      if (!isValidUuid(categoryId)) {
        res.status(400).json({ ok: false, error: 'Valid categoryId required.' });
        return;
      }

      try {
        if (ruleType === 'zone') {
          if (!isValidUuid(zoneId)) {
            res.status(400).json({ ok: false, error: 'Valid zoneId required.' });
            return;
          }
          const result = await store.callAdminRpc('set_category_zone_rule', {
            p_event_id: access.eventId,
            p_admin_user_id: access.principal.id,
            p_category_id: categoryId,
            p_zone_id: zoneId,
            p_priority: Number(priority),
            p_enabled: Boolean(enabled),
          });
          res.status(200).json(result);
          return;
        }

        if (ruleType === 'table') {
          if (!isValidUuid(tableId)) {
            res.status(400).json({ ok: false, error: 'Valid tableId required.' });
            return;
          }
          const result = await store.callAdminRpc('set_category_table_rule', {
            p_event_id: access.eventId,
            p_admin_user_id: access.principal.id,
            p_category_id: categoryId,
            p_table_id: tableId,
            p_priority: Number(priority),
            p_enabled: Boolean(enabled),
          });
          res.status(200).json(result);
          return;
        }

        res
          .status(400)
          .json({ ok: false, error: 'ruleType must be "zone" or "table".' });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/eligibility',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const {
        eligibilityId = null,
        invitationCode = null,
        guestName = null,
        email = null,
        phone = null,
        categoryId = null,
        maxAllowedGuests = 2,
        isEligible = true,
        notes = '',
      } = req.body ?? {};

      if (eligibilityId !== null && !isValidUuid(eligibilityId)) {
        res
          .status(400)
          .json({ ok: false, error: 'Invalid eligibilityId format.' });
        return;
      }
      if (categoryId !== null && !isValidUuid(categoryId)) {
        res.status(400).json({ ok: false, error: 'Invalid categoryId format.' });
        return;
      }
      if (!eligibilityId && (typeof guestName !== 'string' || !guestName.trim())) {
        res.status(400).json({
          ok: false,
          error: 'guestName is required when creating an eligibility record.',
        });
        return;
      }

      try {
        const record = await store.callAdminRpc(
          'upsert_invitation_eligibility',
          {
            p_event_id: access.eventId,
            p_admin_user_id: access.principal.id,
            p_eligibility_id: eligibilityId,
            p_invitation_code: invitationCode,
            p_guest_name: guestName,
            p_email: email,
            p_phone: phone,
            p_category_id: categoryId,
            p_max_allowed_guests: Number(maxAllowedGuests),
            p_is_eligible: Boolean(isEligible),
            p_notes: String(notes ?? ''),
          }
        );
        res.status(200).json({ ok: true, record });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/seats/:seatId/block',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const seatId =
        typeof req.params.seatId === 'string' ? req.params.seatId.trim() : '';
      if (!isValidUuid(seatId)) {
        res.status(400).json({ ok: false, error: 'Invalid seatId format.' });
        return;
      }

      const block = Boolean(req.body?.block);
      try {
        const seat = await store.callAdminRpc('toggle_seat_block', {
          p_seat_id: seatId,
          p_admin_user_id: access.principal.id,
          p_block: block,
        });
        res.status(200).json({ ok: true, seat });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/rsvps/:rsvpId/reassign',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const rsvpId =
        typeof req.params.rsvpId === 'string' ? req.params.rsvpId.trim() : '';
      if (!isValidUuid(rsvpId)) {
        res.status(400).json({ ok: false, error: 'Invalid rsvpId format.' });
        return;
      }

      const targetSeatIds = req.body?.targetSeatIds;
      if (
        !Array.isArray(targetSeatIds) ||
        targetSeatIds.length === 0 ||
        !targetSeatIds.every((id) => isValidUuid(id))
      ) {
        res.status(400).json({
          ok: false,
          error: 'targetSeatIds must be a non-empty array of valid seat UUIDs.',
        });
        return;
      }

      try {
        const registration = await store.callAdminRpc('reassign_rsvp_seats', {
          p_rsvp_id: rsvpId,
          p_target_seat_ids: targetSeatIds,
          p_admin_user_id: access.principal.id,
        });
        res.status(200).json({ ok: true, registration });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/rsvps/:rsvpId/cancel',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const rsvpId =
        typeof req.params.rsvpId === 'string' ? req.params.rsvpId.trim() : '';
      if (!isValidUuid(rsvpId)) {
        res.status(400).json({ ok: false, error: 'Invalid rsvpId format.' });
        return;
      }

      try {
        const result = await store.callAdminRpc('cancel_rsvp', {
          p_rsvp_id: rsvpId,
          p_admin_user_id: access.principal.id,
        });
        res.status(200).json(result);
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.patch(
    '/events/:eventId/rsvps/:rsvpId',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const rsvpId =
        typeof req.params.rsvpId === 'string' ? req.params.rsvpId.trim() : '';
      if (!isValidUuid(rsvpId)) {
        res.status(400).json({ ok: false, error: 'Invalid rsvpId format.' });
        return;
      }

      const {
        primaryName,
        email,
        phone = null,
        categoryCode = null,
        partySize,
        companionName = null,
      } = req.body ?? {};

      if (typeof primaryName !== 'string' || !primaryName.trim()) {
        res.status(400).json({
          ok: false,
          error: 'Primary guest full name is required.',
        });
        return;
      }

      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
        res.status(400).json({
          ok: false,
          error: 'A valid email address is required.',
        });
        return;
      }

      const parsedPartySize = Number(partySize);
      if (
        !Number.isInteger(parsedPartySize) ||
        parsedPartySize < 1 ||
        parsedPartySize > 2
      ) {
        res.status(400).json({
          ok: false,
          error: 'Attendance count must be 1 or 2 guests.',
        });
        return;
      }

      try {
        const result = (await store.callAdminRpc('admin_update_rsvp_details', {
          p_event_id: access.eventId,
          p_admin_user_id: access.principal.id,
          p_rsvp_id: rsvpId,
          p_primary_name: primaryName.trim(),
          p_email: cleanEmail,
          p_phone: typeof phone === 'string' && phone.trim() ? phone.trim() : null,
          p_category_code:
            typeof categoryCode === 'string' && categoryCode.trim()
              ? categoryCode.trim().toLowerCase()
              : null,
          p_party_size: parsedPartySize,
          p_companion_name:
            typeof companionName === 'string' && companionName.trim()
              ? companionName.trim()
              : null,
        })) as Record<string, unknown> | null;

        if (result && result.ok === false) {
          const code = String(result.errorCode ?? '');
          const status =
            code === 'DUPLICATE_EMAIL' ||
            code === 'EVENT_AT_CAPACITY' ||
            code === 'COMPANION_CHECKED_IN'
              ? 409
              : code === 'RSVP_NOT_FOUND' || code === 'EVENT_NOT_FOUND'
                ? 404
                : 400;
          res.status(status).json(result);
          return;
        }

        res.status(200).json(result ?? { ok: true });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.delete(
    '/events/:eventId/rsvps/:rsvpId',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, ['owner', 'manager']);
      if (!access) return;

      const rsvpId =
        typeof req.params.rsvpId === 'string' ? req.params.rsvpId.trim() : '';
      if (!isValidUuid(rsvpId)) {
        res.status(400).json({ ok: false, error: 'Invalid rsvpId format.' });
        return;
      }

      try {
        const result = (await store.callAdminRpc('admin_delete_rsvp', {
          p_event_id: access.eventId,
          p_admin_user_id: access.principal.id,
          p_rsvp_id: rsvpId,
        })) as Record<string, unknown> | null;

        if (result && result.ok === false) {
          const code = String(result.errorCode ?? '');
          const status =
            code === 'ATTENDEE_CHECKED_IN'
              ? 409
              : code === 'RSVP_NOT_FOUND'
                ? 404
                : 400;
          res.status(status).json(result);
          return;
        }

        res.status(200).json(result ?? { ok: true });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/attendees/:attendeeId/checkin',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, [
        'owner',
        'manager',
        'checkin_staff',
      ]);
      if (!access) return;

      const attendeeId =
        typeof req.params.attendeeId === 'string'
          ? req.params.attendeeId.trim()
          : '';
      if (!isValidUuid(attendeeId)) {
        res.status(400).json({ ok: false, error: 'Invalid attendeeId format.' });
        return;
      }

      try {
        const result = await store.callAdminRpc('checkin_attendee', {
          p_attendee_id: attendeeId,
          p_admin_user_id: access.principal.id,
        });
        res.status(200).json(result);
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.post(
    '/events/:eventId/attendees/:attendeeId/undo-checkin',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, [
        'owner',
        'manager',
        'checkin_staff',
      ]);
      if (!access) return;

      const attendeeId =
        typeof req.params.attendeeId === 'string'
          ? req.params.attendeeId.trim()
          : '';
      if (!isValidUuid(attendeeId)) {
        res.status(400).json({ ok: false, error: 'Invalid attendeeId format.' });
        return;
      }

      try {
        const result = await store.callAdminRpc('undo_attendee_checkin', {
          p_attendee_id: attendeeId,
          p_admin_user_id: access.principal.id,
        });
        res.status(200).json(result);
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  router.get(
    '/events/:eventId/vouchers/verify',
    async (req: AuthenticatedAdminRequest, res) => {
      const access = await ensureEventAccess(req, res, [
        'owner',
        'manager',
        'checkin_staff',
      ]);
      if (!access) return;

      const voucherCode =
        typeof req.query.voucherCode === 'string'
          ? req.query.voucherCode.trim()
          : '';
      const verificationToken =
        typeof req.query.verificationToken === 'string'
          ? req.query.verificationToken.trim()
          : '';

      if (!voucherCode && !verificationToken) {
        res.status(400).json({
          ok: false,
          error: 'voucherCode or verificationToken query parameter is required.',
        });
        return;
      }

      try {
        const voucher = await store.verifyVoucherByCodeOrToken(
          access.eventId,
          voucherCode || undefined,
          verificationToken || undefined
        );
        if (!voucher) {
          res.status(404).json({ ok: false, error: 'Voucher not found.' });
          return;
        }
        res.status(200).json({ ok: true, voucher });
      } catch (err) {
        handleAdminError(res, err);
      }
    }
  );

  return router;
}
