import { Router, type Response } from 'express';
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

export interface RsvpStoreContract {
  getPublicEventAvailability: SupabaseRsvpAndAdminStore['getPublicEventAvailability'];
  validateEligibility: SupabaseRsvpAndAdminStore['validateEligibility'];
  createRsvpWithSeatAllocation: SupabaseRsvpAndAdminStore['createRsvpWithSeatAllocation'];
  lookupGuestRsvp: SupabaseRsvpAndAdminStore['lookupGuestRsvp'];
}

export function createRsvpRouter(
  store: RsvpStoreContract = defaultRsvpAdminStore
): Router {
  const router = Router();

  // Public non-PII event summary & live availability metrics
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

  // Validate invitation eligibility (via invitation records; no email verification)
  router.post('/eligibility', async (req, res) => {
    const { eventSlug, email, invitationCode } = req.body ?? {};
    if (typeof eventSlug !== 'string' || !eventSlug.trim()) {
      res.status(400).json({ ok: false, error: 'eventSlug is required.' });
      return;
    }

    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanCode =
      typeof invitationCode === 'string' ? invitationCode.trim() : '';

    if (!cleanEmail && !cleanCode) {
      res.status(400).json({
        ok: false,
        error: 'Either email or invitationCode is required.',
      });
      return;
    }

    if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
      res.status(400).json({ ok: false, error: 'Invalid email address.' });
      return;
    }

    try {
      const result = await store.validateEligibility({
        eventSlug,
        email: cleanEmail || undefined,
        invitationCode: cleanCode || undefined,
      });
      res.status(200).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Register RSVP + atomic consecutive seat allocation + voucher creation
  router.post('/register', async (req, res) => {
    const {
      eventSlug,
      primaryName,
      email,
      phone,
      partySize,
      companionName,
      invitationCode,
      categoryCode,
    } = req.body ?? {};

    if (typeof eventSlug !== 'string' || !eventSlug.trim()) {
      res.status(400).json({ ok: false, error: 'eventSlug is required.' });
      return;
    }
    if (typeof primaryName !== 'string' || !primaryName.trim()) {
      res.status(400).json({ ok: false, error: 'primaryName is required.' });
      return;
    }
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
      res.status(400).json({ ok: false, error: 'Invalid email address.' });
      return;
    }
    if (typeof invitationCode !== 'string' || !invitationCode.trim()) {
      res.status(400).json({ ok: false, error: 'A valid invitation code is required.' });
      return;
    }

    const parsedPartySize = Number(partySize);
    if (!Number.isInteger(parsedPartySize) || parsedPartySize < 1 || parsedPartySize > 10) {
      res.status(400).json({
        ok: false,
        error: 'partySize must be a valid positive integer.',
      });
      return;
    }
    if (
      parsedPartySize > 1 &&
      (typeof companionName !== 'string' || !companionName.trim())
    ) {
      res.status(400).json({
        ok: false,
        errorCode: 'COMPANION_NAME_REQUIRED',
        error: 'Companion name is required for multi-guest reservations.',
      });
      return;
    }

    try {
      const result = await store.createRsvpWithSeatAllocation({
        eventSlug,
        primaryName: primaryName.trim(),
        email: cleanEmail || undefined,
        phone: typeof phone === 'string' ? phone.trim() : undefined,
        partySize: parsedPartySize,
        companionName:
          typeof companionName === 'string' ? companionName.trim() : undefined,
        invitationCode:
          typeof invitationCode === 'string'
            ? invitationCode.trim()
            : undefined,
        categoryCode:
          typeof categoryCode === 'string' ? categoryCode.trim() : undefined,
      });

      if (!result.ok) {
        if (
          result.errorCode === 'INSUFFICIENT_SEATS_FOR_PARTY' ||
          result.errorCode === 'EVENT_AT_CAPACITY' ||
          result.errorCode === 'DUPLICATE_REGISTRATION'
        ) {
          res.status(409).json(result);
          return;
        }
        if (
          result.errorCode === 'INVITATION_NOT_ELIGIBLE' ||
          result.errorCode === 'INVITATION_REVOKED' ||
          result.errorCode === 'RSVP_CLOSED'
        ) {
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

  // Returning guest lookup without creating a duplicate RSVP
  router.post('/lookup', async (req, res) => {
    const { eventSlug, email, rsvpReference } = req.body ?? {};
    if (typeof eventSlug !== 'string' || !eventSlug.trim()) {
      res.status(400).json({ ok: false, error: 'eventSlug is required.' });
      return;
    }
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
      res.status(400).json({ ok: false, error: 'Invalid email address.' });
      return;
    }
    if (typeof invitationCode !== 'string' || !invitationCode.trim()) {
      res.status(400).json({ ok: false, error: 'A valid invitation code is required.' });
      return;
    }

    try {
      const result = await store.lookupGuestRsvp({
        eventSlug,
        email: cleanEmail || undefined,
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
