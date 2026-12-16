import type { NextFunction, Request, Response } from '../workerRouterCompat.ts';
import {
  getSharedHostAdminPrincipal,
  verifyAdminSessionToken,
} from '../services/adminAuth.ts';
import type { AdminEventRole, AdminPrincipal } from '../types/rsvp.ts';

export interface AuthenticatedAdminRequest extends Request {
  adminPrincipal?: AdminPrincipal;
  adminSessionToken?: string;
  adminSessionExpiresAt?: number;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Verifies the caller's signed shared-password admin Bearer session token
 * (checking HMAC signature, expiration, and server-side logout revocation).
 */
export function requireAdminAuth(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      ok: false,
      error: 'Authentication required. Please sign in to the admin dashboard.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ ok: false, error: 'Authentication token is empty.' });
    return;
  }

  const verified = verifyAdminSessionToken(token);
  if (!verified.valid) {
    const error =
      verified.reason === 'expired'
        ? 'Your administrator session has expired. Please sign in again.'
        : verified.reason === 'revoked'
          ? 'Your administrator session was signed out. Please sign in again.'
          : 'Invalid authentication session.';
    res.status(401).json({ ok: false, error });
    return;
  }

  req.adminPrincipal = getSharedHostAdminPrincipal();
  req.adminSessionToken = token;
  req.adminSessionExpiresAt = verified.payload.exp;

  next();
}

/**
 * Validates eventId format and confirms host-admin authorization for the event.
 */
export async function assertEventAdminPermission(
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
