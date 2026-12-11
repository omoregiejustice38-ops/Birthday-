import type { NextFunction, Request, Response } from 'express';
import {
  getAuthSupabaseClient,
  getServiceRoleSupabaseClient,
} from '../supabaseClient.ts';
import type { AdminEventRole, AdminPrincipal } from '../types/rsvp.ts';

export interface AuthenticatedAdminRequest extends Request {
  adminPrincipal?: AdminPrincipal;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Authenticates the caller's Supabase Auth JWT on the server and resolves
 * an active `admin_users` record before any privileged RPC can run.
 */
export async function requireAdminAuth(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentication required. Missing Bearer token.',
    });
    return;
  }

  const jwt = authHeader.slice('Bearer '.length).trim();
  if (!jwt) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  const authClient = getAuthSupabaseClient();
  const serviceClient = getServiceRoleSupabaseClient();

  if (!authClient || !serviceClient) {
    res.status(503).json({
      error:
        'Server authentication or SUPABASE_SECRET_KEY is not configured. Admin operations are disabled.',
    });
    return;
  }

  const { data: userData, error: userErr } = await authClient.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }

  const { data: adminRow, error: adminErr } = await serviceClient
    .from('admin_users')
    .select('id, auth_user_id, email, full_name, is_super_admin, is_active')
    .eq('auth_user_id', userData.user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (adminErr) {
    res.status(500).json({ error: 'Failed to verify administrator status.' });
    return;
  }

  if (!adminRow) {
    res.status(403).json({
      error: 'Caller is not authorized as an active administrator.',
    });
    return;
  }

  req.adminPrincipal = {
    id: adminRow.id,
    authUserId: adminRow.auth_user_id,
    email: adminRow.email,
    fullName: adminRow.full_name,
    isSuperAdmin: Boolean(adminRow.is_super_admin),
  };

  next();
}

/**
 * Verifies that the authenticated admin holds event-scoped permission
 * (or super-admin status) for the requested `eventId`.
 */
export async function assertEventAdminPermission(
  principal: AdminPrincipal,
  eventId: string,
  allowedRoles: AdminEventRole[] = ['owner', 'manager', 'checkin_staff']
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

  const serviceClient = getServiceRoleSupabaseClient();
  if (!serviceClient) {
    return {
      authorized: false,
      statusCode: 503,
      error: 'SUPABASE_SECRET_KEY is not configured.',
    };
  }

  const { data: assignment, error } = await serviceClient
    .from('event_admins')
    .select('role')
    .eq('event_id', eventId)
    .eq('admin_user_id', principal.id)
    .maybeSingle();

  if (error) {
    return {
      authorized: false,
      statusCode: 500,
      error: 'Failed to verify event-level permissions.',
    };
  }

  if (
    !assignment ||
    !allowedRoles.includes(assignment.role as AdminEventRole)
  ) {
    return {
      authorized: false,
      statusCode: 403,
      error: 'Administrator lacks required permissions for this event.',
    };
  }

  return { authorized: true, statusCode: 200 };
}
