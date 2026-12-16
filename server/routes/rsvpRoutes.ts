import { Router, type Response } from '../workerRouterCompat.ts';
import {
  DomainOperationError,
  ResourceNotFoundError,
  ServiceConfigurationError,
  SupabaseRsvpAndAdminStore,
  defaultRsvpAdminStore,
} from '../services/supabaseAdminStore.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function handleRouteError(res: Response, err: unknown): void {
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

export function createRsvpRouter(
  store: RsvpStoreContract = defaultRsvpAdminStore
): Router {
  const router = Router();

  // Public non-PII event summary & open RSVP status
  router.get('/event/:slug', async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? req.params.slug.trim() : '';
    if (!slug) {
      res.status(400).json({ ok: false, error: 'Event slug is required.' });
      return;
    }

    try {
      const availability = await store.getPublicEventAvailability(slug);
      res.status(200).json({ ok: true, ...availability });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Direct RSVP registration (no invitation codes or seat-booking steps)
  router.post('/register', async (req, res) => {
    const {
      eventSlug,
      primaryName,
      email,
      phone,
      partySize,
      companionName,
      categoryCode,
    } = req.body ?? {};

    if (typeof eventSlug !== 'string' || !eventSlug.trim()) {
      res.status(400).json({ ok: false, error: 'eventSlug is required.' });
      return;
    }
    if (typeof primaryName !== 'string' || !primaryName.trim()) {
      res.status(400).json({ ok: false, error: 'Your full name is required.' });
      return;
    }
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      res.status(400).json({ ok: false, error: 'A valid email address is required.' });
      return;
    }

    const cleanCategoryCode =
      typeof categoryCode === 'string' ? categoryCode.trim().toLowerCase() : '';
    if (!cleanCategoryCode || !VALID_RELATIONSHIPS.has(cleanCategoryCode)) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_RELATIONSHIP',
        error: 'Please select your relationship to the celebrant.',
      });
      return;
    }

    const parsedPartySize = Number(partySize);
    if (!Number.isInteger(parsedPartySize) || parsedPartySize < 1 || parsedPartySize > 2) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PARTY_SIZE',
        error: 'Attendance is limited to 1 or 2 people total.',
      });
      return;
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
          res.status(409).json(result);
          return;
        }
        if (result.errorCode === 'RSVP_CLOSED') {
          res.status(403).json(result);
          return;
        }
        res.status(400).json(result);
        return;
      }

      res.status(201).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Lookup existing RSVP confirmation by email (no invitation codes)
  router.post('/lookup', async (req, res) => {
    const { eventSlug, email, rsvpReference } = req.body ?? {};
    if (typeof eventSlug !== 'string' || !eventSlug.trim()) {
      res.status(400).json({ ok: false, error: 'eventSlug is required.' });
      return;
    }
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      res.status(400).json({ ok: false, error: 'A valid email address is required.' });
      return;
    }

    try {
      const result = await store.lookupGuestRsvp({
        eventSlug,
        email: email.trim(),
        rsvpReference:
          typeof rsvpReference === 'string' ? rsvpReference.trim() : undefined,
      });
      res.status(200).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  return router;
}
