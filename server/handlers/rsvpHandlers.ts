import {
  jsonApiResponse,
  mapDomainErrorToResponse,
} from '../http/responseUtils.ts';
import type { SupabaseRsvpAndAdminStore } from '../services/supabaseAdminStore.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VALID_RELATIONSHIPS = new Set([
  'family',
  'friend',
  'cousin',
  'church',
  'other',
]);

export interface RsvpStoreContract {
  getPublicEventAvailability: SupabaseRsvpAndAdminStore['getPublicEventAvailability'];
  createRsvpWithSeatAllocation: SupabaseRsvpAndAdminStore['createRsvpWithSeatAllocation'];
  lookupGuestRsvp: SupabaseRsvpAndAdminStore['lookupGuestRsvp'];
}

export async function handleGetEventAvailability(
  rawSlug: string,
  store: RsvpStoreContract
): Promise<Response> {
  const slug = typeof rawSlug === 'string' ? rawSlug.trim() : '';
  if (!slug) {
    return jsonApiResponse({ ok: false, error: 'Event slug is required.' }, 400);
  }

  try {
    const availability = await store.getPublicEventAvailability(slug);
    return jsonApiResponse({ ok: true, ...availability }, 200);
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

export async function handleRegisterRsvp(
  rawBody: unknown,
  store: RsvpStoreContract
): Promise<Response> {
  const body =
    rawBody && typeof rawBody === 'object'
      ? (rawBody as Record<string, unknown>)
      : {};

  const {
    eventSlug,
    primaryName,
    email,
    phone,
    partySize,
    companionName,
    categoryCode,
  } = body;

  if (typeof eventSlug !== 'string' || !eventSlug.trim()) {
    return jsonApiResponse({ ok: false, error: 'eventSlug is required.' }, 400);
  }
  if (typeof primaryName !== 'string' || !primaryName.trim()) {
    return jsonApiResponse(
      { ok: false, error: 'Your full name is required.' },
      400
    );
  }
  if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
    return jsonApiResponse(
      { ok: false, error: 'A valid email address is required.' },
      400
    );
  }

  const cleanCategoryCode =
    typeof categoryCode === 'string' ? categoryCode.trim().toLowerCase() : '';
  if (!cleanCategoryCode || !VALID_RELATIONSHIPS.has(cleanCategoryCode)) {
    return jsonApiResponse(
      {
        ok: false,
        errorCode: 'INVALID_RELATIONSHIP',
        error: 'Please select your relationship to the celebrant.',
      },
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
      {
        ok: false,
        errorCode: 'INVALID_PARTY_SIZE',
        error: 'Attendance is limited to 1 or 2 people total.',
      },
      400
    );
  }

  const cleanCompanionName =
    typeof companionName === 'string' && companionName.trim()
      ? companionName.trim()
      : undefined;

  try {
    const result = await store.createRsvpWithSeatAllocation({
      eventSlug,
      primaryName: primaryName.trim(),
      email: email.trim(),
      phone: typeof phone === 'string' ? phone.trim() : undefined,
      partySize: parsedPartySize,
      companionName: cleanCompanionName,
      categoryCode: cleanCategoryCode,
    });

    if (!result.ok) {
      if (
        result.errorCode === 'EVENT_AT_CAPACITY' ||
        result.errorCode === 'DUPLICATE_REGISTRATION'
      ) {
        return jsonApiResponse(result, 409);
      }
      if (result.errorCode === 'RSVP_CLOSED') {
        return jsonApiResponse(result, 403);
      }
      return jsonApiResponse(result, 400);
    }

    return jsonApiResponse(result, 201);
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

export async function handleLookupRsvp(
  rawBody: unknown,
  store: RsvpStoreContract
): Promise<Response> {
  const body =
    rawBody && typeof rawBody === 'object'
      ? (rawBody as Record<string, unknown>)
      : {};
  const { eventSlug, email, rsvpReference } = body;

  if (typeof eventSlug !== 'string' || !eventSlug.trim()) {
    return jsonApiResponse({ ok: false, error: 'eventSlug is required.' }, 400);
  }
  if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
    return jsonApiResponse(
      { ok: false, error: 'A valid email address is required.' },
      400
    );
  }

  try {
    const result = await store.lookupGuestRsvp({
      eventSlug,
      email: email.trim(),
      rsvpReference:
        typeof rsvpReference === 'string' ? rsvpReference.trim() : undefined,
    });
    return jsonApiResponse(result, 200);
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

export async function dispatchRsvpFetchRequest(
  request: Request,
  subPath: string,
  parsedBody: unknown,
  store: RsvpStoreContract
): Promise<Response> {
  const method = request.method.toUpperCase();
  const normalizedPath = subPath.replace(/\/+$/, '') || '/';

  if (method === 'GET') {
    const eventMatch = normalizedPath.match(/^\/event\/([^/]+)$/);
    if (eventMatch) {
      let decodedSlug = '';
      try {
        decodedSlug = decodeURIComponent(eventMatch[1]);
      } catch {
        return jsonApiResponse({ ok: false, error: 'Invalid event slug.' }, 400);
      }
      return handleGetEventAvailability(decodedSlug, store);
    }
  }

  if (method === 'POST' && normalizedPath === '/register') {
    return handleRegisterRsvp(parsedBody, store);
  }

  if (method === 'POST' && normalizedPath === '/lookup') {
    return handleLookupRsvp(parsedBody, store);
  }

  return jsonApiResponse({ ok: false, error: 'Not found.' }, 404);
}
