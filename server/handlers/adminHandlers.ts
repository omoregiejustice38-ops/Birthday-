import type { ServerRuntimeConfig } from '../config/runtimeConfig.ts';
import type { SharedAdminAuthStore } from '../durableObjects/AdminAuthState.ts';
import {
  getTrustedClientIp,
  jsonApiResponse,
  mapDomainErrorToResponse,
} from '../http/responseUtils.ts';
import {
  getSharedHostAdminPrincipal,
  issueAdminSessionTokenAsync,
  revokeAdminSessionTokenWithState,
  verifyAdminSessionTokenWithState,
} from '../services/adminAuth.ts';
import type { SupabaseRsvpAndAdminStore } from '../services/supabaseAdminStore.ts';
import {
  hasAdminPassword,
  verifyAdminPasswordAsync,
} from '../supabaseClient.ts';
import type { AdminEventRole, AdminPrincipal } from '../types/rsvp.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export interface AdminStoreContract {
  listAdminEvents: SupabaseRsvpAndAdminStore['listAdminEvents'];
  getEventAdminOverview: SupabaseRsvpAndAdminStore['getEventAdminOverview'];
  callAdminRpc: SupabaseRsvpAndAdminStore['callAdminRpc'];
  verifyVoucherByCodeOrToken: SupabaseRsvpAndAdminStore['verifyVoucherByCodeOrToken'];
}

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

export type AdminEventPermissionChecker = (
  principal: AdminPrincipal,
  eventId: string,
  allowedRoles?: AdminEventRole[]
) => Promise<{ authorized: boolean; statusCode: number; error?: string }>;

export async function defaultCheckEventPermission(
  principal: AdminPrincipal,
  eventId: string,
  _allowedRoles: AdminEventRole[] = ['owner', 'manager', 'checkin_staff']
): Promise<{ authorized: boolean; statusCode: number; error?: string }> {
  if (!isValidUuid(eventId)) {
    return {
      authorized: false,
      statusCode: 400,
      error: 'Invalid eventId format.',
    };
  }
  if (principal.isSuperAdmin) {
    return { authorized: true, statusCode: 200 };
  }
  return {
    authorized: false,
    statusCode: 403,
    error: 'Administrator lacks required permissions for this event.',
  };
}

export interface AdminFetchContext {
  config: ServerRuntimeConfig;
  store: AdminStoreContract;
  sharedAuthStore: SharedAdminAuthStore;
  clientIp?: string;
  nowMs?: number;
  checkEventPermission?: AdminEventPermissionChecker;
}

export async function performSharedAdminLogin(
  password: string,
  config: ServerRuntimeConfig,
  sharedAuthStore: SharedAdminAuthStore,
  nowMs?: number
): Promise<AdminLoginSuccess | AdminLoginFailure> {
  if (!hasAdminPassword(config)) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'ADMIN_PASSWORD_NOT_CONFIGURED',
      error:
        'Administrator password is not configured on the server. Set ADMIN_PASSWORD in your environment variables.',
    };
  }

  const valid = await verifyAdminPasswordAsync(password, config);
  if (!valid) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'INVALID_PASSWORD',
      error: 'Incorrect administrator password.',
    };
  }

  const session = await issueAdminSessionTokenAsync({
    config,
    sharedStore: sharedAuthStore,
    nowMs,
  });

  return {
    ok: true,
    accessToken: session.accessToken,
    expiresAt: session.expiresAt,
    expiresInSeconds: session.expiresInSeconds,
    admin: getSharedHostAdminPrincipal(),
  };
}

function asBodyRecord(rawBody: unknown): Record<string, unknown> {
  return rawBody && typeof rawBody === 'object'
    ? (rawBody as Record<string, unknown>)
    : {};
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export async function dispatchAdminFetchRequest(
  request: Request,
  subPath: string,
  parsedBody: unknown,
  ctx: AdminFetchContext
): Promise<Response> {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const normalizedPath = subPath.replace(/\/+$/, '') || '/';
  const body = asBodyRecord(parsedBody);
  const checkPermission = ctx.checkEventPermission ?? defaultCheckEventPermission;

  // 1. Public non-sensitive admin configuration status
  if (method === 'GET' && normalizedPath === '/auth-status') {
    return jsonApiResponse(
      {
        ok: true,
        passwordConfigured: hasAdminPassword(ctx.config),
      },
      200
    );
  }

  // 2. Shared-password login with distributed rate limiting
  if (method === 'POST' && normalizedPath === '/login') {
    const clientIp = getTrustedClientIp(request, ctx.clientIp);
    const limitStatus = await ctx.sharedAuthStore.checkLoginRateLimit(
      clientIp,
      ctx.nowMs
    );
    if (!limitStatus.allowed) {
      return jsonApiResponse(
        {
          ok: false,
          errorCode: 'RATE_LIMITED',
          retryAfterSeconds: limitStatus.retryAfterSeconds,
          error: `Too many incorrect password attempts. Try again in ${Math.ceil(limitStatus.retryAfterSeconds / 60)} minute(s).`,
        },
        429,
        { 'Retry-After': String(limitStatus.retryAfterSeconds) }
      );
    }

    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) {
      return jsonApiResponse(
        { ok: false, error: 'Administrator password is required.' },
        400
      );
    }

    try {
      const result = await performSharedAdminLogin(
        password,
        ctx.config,
        ctx.sharedAuthStore,
        ctx.nowMs
      );
      if (!result.ok) {
        if (result.statusCode === 401) {
          const failureLimit = await ctx.sharedAuthStore.recordLoginFailure(
            clientIp,
            ctx.nowMs
          );
          if (failureLimit.locked) {
            return jsonApiResponse(
              {
                ok: false,
                errorCode: 'RATE_LIMITED',
                retryAfterSeconds: failureLimit.retryAfterSeconds,
                error: `Too many incorrect password attempts. Try again in ${Math.ceil(failureLimit.retryAfterSeconds / 60)} minute(s).`,
              },
              429,
              { 'Retry-After': String(failureLimit.retryAfterSeconds) }
            );
          }
        }
        return jsonApiResponse(
          {
            ok: false,
            errorCode: result.errorCode,
            error: result.error,
          },
          result.statusCode
        );
      }

      await ctx.sharedAuthStore.resetLoginRateLimit(clientIp);
      return jsonApiResponse(result, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // 3. Authenticate every remaining /api/admin/* endpoint
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return jsonApiResponse(
      {
        ok: false,
        error: 'Authentication required. Please sign in to the admin dashboard.',
      },
      401
    );
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return jsonApiResponse(
      { ok: false, error: 'Authentication token is empty.' },
      401
    );
  }

  const verified = await verifyAdminSessionTokenWithState(token, {
    config: ctx.config,
    sharedStore: ctx.sharedAuthStore,
    nowMs: ctx.nowMs,
  });

  if (!verified.valid) {
    const error =
      verified.reason === 'expired'
        ? 'Your administrator session has expired. Please sign in again.'
        : verified.reason === 'revoked'
          ? 'Your administrator session was signed out. Please sign in again.'
          : 'Invalid authentication session.';
    return jsonApiResponse({ ok: false, error }, 401);
  }

  const principal = getSharedHostAdminPrincipal();
  const expiresAt = verified.payload.exp;

  return dispatchAuthenticatedAdminRequest(request, normalizedPath, body, {
    config: ctx.config,
    store: ctx.store,
    sharedAuthStore: ctx.sharedAuthStore,
    principal,
    expiresAt,
    token,
    nowMs: ctx.nowMs,
    checkEventPermission: checkPermission,
  });
}

export interface AuthenticatedAdminContext {
  config: ServerRuntimeConfig;
  store: AdminStoreContract;
  sharedAuthStore: SharedAdminAuthStore;
  principal: AdminPrincipal;
  expiresAt: number | null;
  token?: string;
  nowMs?: number;
  checkEventPermission?: AdminEventPermissionChecker;
}

export async function dispatchAuthenticatedAdminRequest(
  request: Request,
  normalizedPath: string,
  rawBody: unknown,
  ctx: AuthenticatedAdminContext
): Promise<Response> {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const body = asBodyRecord(rawBody);
  const checkPermission = ctx.checkEventPermission ?? defaultCheckEventPermission;
  const principal = ctx.principal;

  // 4. Protected routes
  if (method === 'POST' && normalizedPath === '/logout') {
    if (ctx.token) {
      await revokeAdminSessionTokenWithState(ctx.token, {
        config: ctx.config,
        sharedStore: ctx.sharedAuthStore,
        nowMs: ctx.nowMs,
      });
    }
    return jsonApiResponse({ ok: true }, 200);
  }

  if (method === 'GET' && normalizedPath === '/me') {
    return jsonApiResponse(
      {
        ok: true,
        admin: principal,
        expiresAt: ctx.expiresAt,
      },
      200
    );
  }

  if (method === 'GET' && normalizedPath === '/events') {
    try {
      const events = await ctx.store.listAdminEvents(
        principal.id,
        principal.isSuperAdmin
      );
      return jsonApiResponse({ ok: true, events }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  if (method === 'POST' && normalizedPath === '/events') {
    if (!principal.isSuperAdmin) {
      return jsonApiResponse(
        {
          ok: false,
          error: 'Only super-administrators may create new events.',
        },
        403
      );
    }

    const {
      slug,
      name,
      totalCapacity,
      maxPartySize = 2,
      eventType = 'celebration',
      description = '',
      status = 'draft',
    } = body;

    if (
      typeof slug !== 'string' ||
      !slug.trim() ||
      typeof name !== 'string' ||
      !name.trim() ||
      !Number.isInteger(Number(totalCapacity)) ||
      Number(totalCapacity) <= 0
    ) {
      return jsonApiResponse(
        {
          ok: false,
          error:
            'Valid slug, name, and positive integer totalCapacity are required.',
        },
        400
      );
    }

    try {
      const created = await ctx.store.callAdminRpc('create_event', {
        p_admin_user_id: principal.id,
        p_slug: slug.trim(),
        p_name: name.trim(),
        p_total_capacity: Number(totalCapacity),
        p_max_party_size: Number(maxPartySize),
        p_event_type: String(eventType),
        p_description: String(description),
        p_status: String(status),
      });
      return jsonApiResponse({ ok: true, event: created }, 201);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // Match /events/:eventId and nested routes
  const eventBaseMatch = normalizedPath.match(/^\/events\/([^/]+)(\/.*)?$/);
  if (!eventBaseMatch) {
    return jsonApiResponse({ ok: false, error: 'Not found.' }, 404);
  }

  const decodedEventId = decodeSegment(eventBaseMatch[1]);
  if (decodedEventId === null) {
    return jsonApiResponse({ ok: false, error: 'Invalid eventId format.' }, 400);
  }
  const eventId = decodedEventId.trim();
  const sub = eventBaseMatch[2] || '';

  async function requireEventAccess(
    allowedRoles: AdminEventRole[] = ['owner', 'manager', 'checkin_staff']
  ): Promise<Response | null> {
    const perm = await checkPermission(principal, eventId, allowedRoles);
    if (!perm.authorized) {
      return jsonApiResponse(
        { ok: false, error: perm.error ?? 'Forbidden.' },
        perm.statusCode
      );
    }
    return null;
  }

  // PATCH /events/:eventId
  if (method === 'PATCH' && sub === '') {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const {
      name = null,
      status = null,
      totalCapacity = null,
      maxPartySize = null,
      rsvpOpen = null,
      requireInvitationEligibility = null,
    } = body;

    try {
      const updated = await ctx.store.callAdminRpc(
        'update_event_configuration',
        {
          p_event_id: eventId,
          p_admin_user_id: principal.id,
          p_name: name,
          p_status: status,
          p_total_capacity:
            totalCapacity === null ? null : Number(totalCapacity),
          p_max_party_size:
            maxPartySize === null ? null : Number(maxPartySize),
          p_rsvp_open: rsvpOpen,
          p_require_invitation_eligibility: requireInvitationEligibility,
        }
      );
      return jsonApiResponse({ ok: true, event: updated }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // DELETE /events/:eventId
  if (method === 'DELETE' && sub === '') {
    const denied = await requireEventAccess(['owner']);
    if (denied) return denied;

    try {
      const result = await ctx.store.callAdminRpc(
        'delete_unused_draft_event',
        {
          p_event_id: eventId,
          p_admin_user_id: principal.id,
        }
      );
      return jsonApiResponse(result, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // GET /events/:eventId/overview
  if (method === 'GET' && sub === '/overview') {
    const denied = await requireEventAccess();
    if (denied) return denied;

    try {
      const overview = await ctx.store.getEventAdminOverview(eventId);
      return jsonApiResponse({ ok: true, ...overview }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/zones
  if (method === 'POST' && sub === '/zones') {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const {
      zoneId = null,
      name,
      slug,
      description = '',
      sortOrder = 0,
      isActive = true,
    } = body;

    if (zoneId !== null && !isValidUuid(zoneId)) {
      return jsonApiResponse({ ok: false, error: 'Invalid zoneId format.' }, 400);
    }
    if (!zoneId && (typeof name !== 'string' || typeof slug !== 'string')) {
      return jsonApiResponse(
        {
          ok: false,
          error: 'name and slug are required when creating a seating zone.',
        },
        400
      );
    }

    try {
      const zone = await ctx.store.callAdminRpc('upsert_seating_zone', {
        p_event_id: eventId,
        p_admin_user_id: principal.id,
        p_zone_id: zoneId,
        p_name: name ?? null,
        p_slug: slug ?? null,
        p_description: description,
        p_sort_order: Number(sortOrder),
        p_is_active: Boolean(isActive),
      });
      return jsonApiResponse({ ok: true, zone }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/tables
  if (method === 'POST' && sub === '/tables') {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const {
      tableId = null,
      zoneId = null,
      tableCode = null,
      label = null,
      capacity = null,
      sortOrder = 0,
      isActive = true,
    } = body;

    if (tableId !== null && !isValidUuid(tableId)) {
      return jsonApiResponse(
        { ok: false, error: 'Invalid tableId format.' },
        400
      );
    }
    if (zoneId !== null && !isValidUuid(zoneId)) {
      return jsonApiResponse({ ok: false, error: 'Invalid zoneId format.' }, 400);
    }
    if (
      !tableId &&
      (!zoneId ||
        typeof tableCode !== 'string' ||
        typeof label !== 'string' ||
        !Number.isInteger(Number(capacity)) ||
        Number(capacity) <= 0)
    ) {
      return jsonApiResponse(
        {
          ok: false,
          error:
            'zoneId, tableCode, label, and positive integer capacity are required when creating a table.',
        },
        400
      );
    }

    try {
      const table = await ctx.store.callAdminRpc(
        'upsert_seating_table_and_sync_seats',
        {
          p_event_id: eventId,
          p_admin_user_id: principal.id,
          p_table_id: tableId,
          p_zone_id: zoneId,
          p_table_code: tableCode,
          p_label: label,
          p_capacity: capacity === null ? null : Number(capacity),
          p_sort_order: Number(sortOrder),
          p_is_active: Boolean(isActive),
        }
      );
      return jsonApiResponse({ ok: true, table }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/categories
  if (method === 'POST' && sub === '/categories') {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const { code, label, sortOrder = 0, isActive = true } = body;
    if (typeof code !== 'string' || typeof label !== 'string') {
      return jsonApiResponse(
        { ok: false, error: 'code and label are required.' },
        400
      );
    }

    try {
      const category = await ctx.store.callAdminRpc(
        'upsert_relationship_category',
        {
          p_event_id: eventId,
          p_admin_user_id: principal.id,
          p_code: code.trim(),
          p_label: label.trim(),
          p_sort_order: Number(sortOrder),
          p_is_active: Boolean(isActive),
        }
      );
      return jsonApiResponse({ ok: true, category }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/category-rules
  if (method === 'POST' && sub === '/category-rules') {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const {
      ruleType,
      categoryId,
      zoneId,
      tableId,
      priority = 1,
      enabled = true,
    } = body;

    if (!isValidUuid(categoryId)) {
      return jsonApiResponse(
        { ok: false, error: 'Valid categoryId required.' },
        400
      );
    }

    try {
      if (ruleType === 'zone') {
        if (!isValidUuid(zoneId)) {
          return jsonApiResponse(
            { ok: false, error: 'Valid zoneId required.' },
            400
          );
        }
        const result = await ctx.store.callAdminRpc('set_category_zone_rule', {
          p_event_id: eventId,
          p_admin_user_id: principal.id,
          p_category_id: categoryId,
          p_zone_id: zoneId,
          p_priority: Number(priority),
          p_enabled: Boolean(enabled),
        });
        return jsonApiResponse(result, 200);
      }

      if (ruleType === 'table') {
        if (!isValidUuid(tableId)) {
          return jsonApiResponse(
            { ok: false, error: 'Valid tableId required.' },
            400
          );
        }
        const result = await ctx.store.callAdminRpc('set_category_table_rule', {
          p_event_id: eventId,
          p_admin_user_id: principal.id,
          p_category_id: categoryId,
          p_table_id: tableId,
          p_priority: Number(priority),
          p_enabled: Boolean(enabled),
        });
        return jsonApiResponse(result, 200);
      }

      return jsonApiResponse(
        { ok: false, error: 'ruleType must be "zone" or "table".' },
        400
      );
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/eligibility
  if (method === 'POST' && sub === '/eligibility') {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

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
    } = body;

    if (eligibilityId !== null && !isValidUuid(eligibilityId)) {
      return jsonApiResponse(
        { ok: false, error: 'Invalid eligibilityId format.' },
        400
      );
    }
    if (categoryId !== null && !isValidUuid(categoryId)) {
      return jsonApiResponse(
        { ok: false, error: 'Invalid categoryId format.' },
        400
      );
    }
    if (!eligibilityId && (typeof guestName !== 'string' || !guestName.trim())) {
      return jsonApiResponse(
        {
          ok: false,
          error: 'guestName is required when creating an eligibility record.',
        },
        400
      );
    }

    try {
      const record = await ctx.store.callAdminRpc(
        'upsert_invitation_eligibility',
        {
          p_event_id: eventId,
          p_admin_user_id: principal.id,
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
      return jsonApiResponse({ ok: true, record }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/seats/:seatId/block
  const seatBlockMatch = sub.match(/^\/seats\/([^/]+)\/block$/);
  if (method === 'POST' && seatBlockMatch) {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const decodedSeatId = decodeSegment(seatBlockMatch[1]);
    const seatId = decodedSeatId ? decodedSeatId.trim() : '';
    if (!isValidUuid(seatId)) {
      return jsonApiResponse({ ok: false, error: 'Invalid seatId format.' }, 400);
    }

    const block = Boolean(body.block);
    try {
      const seat = await ctx.store.callAdminRpc('toggle_seat_block', {
        p_seat_id: seatId,
        p_admin_user_id: principal.id,
        p_block: block,
      });
      return jsonApiResponse({ ok: true, seat }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/rsvps/:rsvpId/reassign
  const rsvpReassignMatch = sub.match(/^\/rsvps\/([^/]+)\/reassign$/);
  if (method === 'POST' && rsvpReassignMatch) {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const decodedRsvpId = decodeSegment(rsvpReassignMatch[1]);
    const rsvpId = decodedRsvpId ? decodedRsvpId.trim() : '';
    if (!isValidUuid(rsvpId)) {
      return jsonApiResponse({ ok: false, error: 'Invalid rsvpId format.' }, 400);
    }

    const targetSeatIds = body.targetSeatIds;
    if (
      !Array.isArray(targetSeatIds) ||
      targetSeatIds.length === 0 ||
      !targetSeatIds.every((id) => isValidUuid(id))
    ) {
      return jsonApiResponse(
        {
          ok: false,
          error: 'targetSeatIds must be a non-empty array of valid seat UUIDs.',
        },
        400
      );
    }

    try {
      const registration = await ctx.store.callAdminRpc('reassign_rsvp_seats', {
        p_rsvp_id: rsvpId,
        p_target_seat_ids: targetSeatIds,
        p_admin_user_id: principal.id,
      });
      return jsonApiResponse({ ok: true, registration }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/rsvps/:rsvpId/cancel
  const rsvpCancelMatch = sub.match(/^\/rsvps\/([^/]+)\/cancel$/);
  if (method === 'POST' && rsvpCancelMatch) {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const decodedRsvpId = decodeSegment(rsvpCancelMatch[1]);
    const rsvpId = decodedRsvpId ? decodedRsvpId.trim() : '';
    if (!isValidUuid(rsvpId)) {
      return jsonApiResponse({ ok: false, error: 'Invalid rsvpId format.' }, 400);
    }

    try {
      const result = await ctx.store.callAdminRpc('cancel_rsvp', {
        p_rsvp_id: rsvpId,
        p_admin_user_id: principal.id,
      });
      return jsonApiResponse(result, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // PATCH /events/:eventId/rsvps/:rsvpId
  const rsvpItemMatch = sub.match(/^\/rsvps\/([^/]+)$/);
  if (method === 'PATCH' && rsvpItemMatch) {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const decodedRsvpId = decodeSegment(rsvpItemMatch[1]);
    const rsvpId = decodedRsvpId ? decodedRsvpId.trim() : '';
    if (!isValidUuid(rsvpId)) {
      return jsonApiResponse({ ok: false, error: 'Invalid rsvpId format.' }, 400);
    }

    const {
      primaryName,
      email,
      phone = null,
      categoryCode = null,
      partySize,
      companionName = null,
    } = body;

    if (typeof primaryName !== 'string' || !primaryName.trim()) {
      return jsonApiResponse(
        { ok: false, error: 'Primary guest full name is required.' },
        400
      );
    }

    const cleanEmail =
      typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return jsonApiResponse(
        { ok: false, error: 'A valid email address is required.' },
        400
      );
    }

    const parsedPartySize = Number(partySize);
    if (
      !Number.isInteger(parsedPartySize) ||
      parsedPartySize < 1 ||
      parsedPartySize > 2
    ) {
      return jsonApiResponse(
        { ok: false, error: 'Attendance count must be 1 or 2 guests.' },
        400
      );
    }

    try {
      const result = (await ctx.store.callAdminRpc('admin_update_rsvp_details', {
        p_event_id: eventId,
        p_admin_user_id: principal.id,
        p_rsvp_id: rsvpId,
        p_primary_name: primaryName.trim(),
        p_email: cleanEmail,
        p_phone:
          typeof phone === 'string' && phone.trim() ? phone.trim() : null,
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
        return jsonApiResponse(result, status);
      }

      return jsonApiResponse(result ?? { ok: true }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // DELETE /events/:eventId/rsvps/:rsvpId
  if (method === 'DELETE' && rsvpItemMatch) {
    const denied = await requireEventAccess(['owner', 'manager']);
    if (denied) return denied;

    const decodedRsvpId = decodeSegment(rsvpItemMatch[1]);
    const rsvpId = decodedRsvpId ? decodedRsvpId.trim() : '';
    if (!isValidUuid(rsvpId)) {
      return jsonApiResponse({ ok: false, error: 'Invalid rsvpId format.' }, 400);
    }

    try {
      const result = (await ctx.store.callAdminRpc('admin_delete_rsvp', {
        p_event_id: eventId,
        p_admin_user_id: principal.id,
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
        return jsonApiResponse(result, status);
      }

      return jsonApiResponse(result ?? { ok: true }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/attendees/:attendeeId/checkin
  const checkinMatch = sub.match(/^\/attendees\/([^/]+)\/checkin$/);
  if (method === 'POST' && checkinMatch) {
    const denied = await requireEventAccess([
      'owner',
      'manager',
      'checkin_staff',
    ]);
    if (denied) return denied;

    const decodedAttendeeId = decodeSegment(checkinMatch[1]);
    const attendeeId = decodedAttendeeId ? decodedAttendeeId.trim() : '';
    if (!isValidUuid(attendeeId)) {
      return jsonApiResponse(
        { ok: false, error: 'Invalid attendeeId format.' },
        400
      );
    }

    try {
      const result = await ctx.store.callAdminRpc('checkin_attendee', {
        p_attendee_id: attendeeId,
        p_admin_user_id: principal.id,
      });
      return jsonApiResponse(result, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // POST /events/:eventId/attendees/:attendeeId/undo-checkin
  const undoCheckinMatch = sub.match(/^\/attendees\/([^/]+)\/undo-checkin$/);
  if (method === 'POST' && undoCheckinMatch) {
    const denied = await requireEventAccess([
      'owner',
      'manager',
      'checkin_staff',
    ]);
    if (denied) return denied;

    const decodedAttendeeId = decodeSegment(undoCheckinMatch[1]);
    const attendeeId = decodedAttendeeId ? decodedAttendeeId.trim() : '';
    if (!isValidUuid(attendeeId)) {
      return jsonApiResponse(
        { ok: false, error: 'Invalid attendeeId format.' },
        400
      );
    }

    try {
      const result = await ctx.store.callAdminRpc('undo_attendee_checkin', {
        p_attendee_id: attendeeId,
        p_admin_user_id: principal.id,
      });
      return jsonApiResponse(result, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  // GET /events/:eventId/vouchers/verify
  if (method === 'GET' && sub === '/vouchers/verify') {
    const denied = await requireEventAccess([
      'owner',
      'manager',
      'checkin_staff',
    ]);
    if (denied) return denied;

    const voucherCode = (url.searchParams.get('voucherCode') ?? '').trim();
    const verificationToken = (
      url.searchParams.get('verificationToken') ?? ''
    ).trim();

    if (!voucherCode && !verificationToken) {
      return jsonApiResponse(
        {
          ok: false,
          error:
            'voucherCode or verificationToken query parameter is required.',
        },
        400
      );
    }

    try {
      const voucher = await ctx.store.verifyVoucherByCodeOrToken(
        eventId,
        voucherCode || undefined,
        verificationToken || undefined
      );
      if (!voucher) {
        return jsonApiResponse({ ok: false, error: 'Voucher not found.' }, 404);
      }
      return jsonApiResponse({ ok: true, voucher }, 200);
    } catch (err) {
      return mapDomainErrorToResponse(err);
    }
  }

  return jsonApiResponse({ ok: false, error: 'Not found.' }, 404);
}
