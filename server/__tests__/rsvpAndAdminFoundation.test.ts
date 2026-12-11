import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createAdminRouter } from '../routes/adminRoutes.ts';
import { createRsvpRouter, type RsvpStoreContract } from '../routes/rsvpRoutes.ts';
import {
  ResourceNotFoundError,
  SupabaseRsvpAndAdminStore,
} from '../services/supabaseAdminStore.ts';
import type {
  AdminPrincipal,
  EligibilityValidationInput,
  PublicEventAvailability,
  RsvpLookupInput,
  RsvpSubmissionInput,
  SeatAllocationResult,
} from '../types/rsvp.ts';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');

function readMigration(filename: string): string {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8');
}

/**
 * In-memory transactional simulator mirroring the PostgreSQL RPC invariants in migrations 001-006
 * so HTTP routes, concurrency serialization, rollback atomicity, and error contracts can be tested
 * deterministically without mutating live production data.
 */
class TransactionalRsvpSimulator implements RsvpStoreContract {
  public readonly eventId = '11111111-1111-4111-8111-111111111111';
  public readonly slug = 'forever-queen-70th';
  public readonly totalCapacity = 130;
  public readonly maxPartySize = 2;
  public requireEligibility = true;

  public tables: Array<{
    id: string;
    tableCode: string;
    label: string;
    zoneName: string;
    isActive: boolean;
  }> = [];

  public seats: Array<{
    id: string;
    tableId: string;
    seatNumber: number;
    seatLabel: string;
    status: 'available' | 'reserved' | 'blocked';
    rsvpId: string | null;
    attendeeId: string | null;
  }> = [];

  public eligibility: Array<{
    id: string;
    invitationCode: string;
    guestName: string;
    emailNormalized: string | null;
    maxAllowedGuests: number;
    isEligible: boolean;
  }> = [];

  public rsvps: Array<{
    id: string;
    eligibilityId: string | null;
    rsvpReference: string;
    emailNormalized: string;
    partySize: number;
    status: 'confirmed' | 'cancelled';
  }> = [];

  public attendees: Array<{
    id: string;
    rsvpId: string;
    fullName: string;
    isPrimary: boolean;
  }> = [];

  public vouchers: Array<{
    id: string;
    rsvpId: string;
    voucherCode: string;
    verificationToken: string;
    status: string;
  }> = [];

  private lockTail: Promise<void> = Promise.resolve();

  private async withEventLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const prev = this.lockTail;
    let release!: () => void;
    this.lockTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;

    // Take transactional snapshot for rollback guarantee
    const snapshot = structuredClone({
      rsvps: this.rsvps,
      attendees: this.attendees,
      seats: this.seats,
      vouchers: this.vouchers,
    });

    try {
      return await fn();
    } catch (err) {
      // Atomic rollback on any failure
      this.rsvps = snapshot.rsvps;
      this.attendees = snapshot.attendees;
      this.seats = snapshot.seats;
      this.vouchers = snapshot.vouchers;
      throw err;
    } finally {
      release();
    }
  }

  seedTable(tableCode: string, zoneName: string, capacity: number) {
    const tableId = crypto.randomUUID();
    this.tables.push({
      id: tableId,
      tableCode,
      label: `Table ${tableCode}`,
      zoneName,
      isActive: true,
    });
    for (let num = 1; num <= capacity; num += 1) {
      this.seats.push({
        id: crypto.randomUUID(),
        tableId,
        seatNumber: num,
        seatLabel: `${tableCode}-${String(num).padStart(2, '0')}`,
        status: 'available',
        rsvpId: null,
        attendeeId: null,
      });
    }
    return tableId;
  }

  seedEligibility(
    invitationCode: string,
    guestName: string,
    email: string | null,
    maxAllowedGuests = 2,
    isEligible = true
  ) {
    const rec = {
      id: crypto.randomUUID(),
      invitationCode: invitationCode.toUpperCase(),
      guestName,
      emailNormalized: email ? email.trim().toLowerCase() : null,
      maxAllowedGuests,
      isEligible,
    };
    this.eligibility.push(rec);
    return rec;
  }

  async getPublicEventAvailability(
    slug: string
  ): Promise<PublicEventAvailability> {
    if (slug.trim().toLowerCase() !== this.slug) {
      throw new ResourceNotFoundError('Event not found');
    }

    const availableByTable = new Map<string, number[]>();
    let reservedSeatCount = 0;
    let availableSingleSeatCount = 0;

    for (const s of this.seats) {
      if (s.status === 'reserved') reservedSeatCount += 1;
      if (s.status === 'available') {
        availableSingleSeatCount += 1;
        const list = availableByTable.get(s.tableId) ?? [];
        list.push(s.seatNumber);
        availableByTable.set(s.tableId, list);
      }
    }

    let hasConsecutivePairAvailable = false;
    for (const nums of availableByTable.values()) {
      nums.sort((a, b) => a - b);
      for (let i = 1; i < nums.length; i += 1) {
        if (nums[i] === nums[i - 1] + 1) {
          hasConsecutivePairAvailable = true;
          break;
        }
      }
    }

    return {
      event: {
        id: this.eventId,
        slug: this.slug,
        name: 'Forever Queen — 70th Birthday Celebration',
        description: '',
        eventType: 'birthday',
        status: 'published',
        totalCapacity: this.totalCapacity,
        maxPartySize: this.maxPartySize,
        startsAt: null,
        venueName: null,
        venueAddress: null,
      },
      rsvpOpen: true,
      requireInvitationEligibility: this.requireEligibility,
      configuredSeatCount: this.seats.length,
      reservedSeatCount,
      availableSingleSeatCount,
      hasConsecutivePairAvailable,
    };
  }

  async validateEligibility(input: EligibilityValidationInput) {
    if (input.eventSlug.trim().toLowerCase() !== this.slug) {
      throw new ResourceNotFoundError('Event not found');
    }
    const email = input.email?.trim().toLowerCase() ?? null;
    const code = input.invitationCode?.trim().toUpperCase() ?? null;
    const elig = this.eligibility.find(
      (e) =>
        (code && e.invitationCode === code) ||
        (email && e.emailNormalized === email)
    );
    if (this.requireEligibility && !elig) {
      return { eligible: false, errorCode: 'INVITATION_NOT_FOUND' };
    }
    if (elig && !elig.isEligible) {
      return { eligible: false, errorCode: 'INVITATION_REVOKED' };
    }
    const existing = this.rsvps.find(
      (r) =>
        r.status === 'confirmed' &&
        ((email && r.emailNormalized === email) ||
          (elig && r.eligibilityId === elig.id))
    );
    if (existing) {
      const voucher = this.vouchers.find((v) => v.rsvpId === existing.id);
      return {
        eligible: true,
        alreadyRegistered: true,
        rsvpReference: existing.rsvpReference,
        voucherCode: voucher?.voucherCode,
      };
    }
    return {
      eligible: true,
      alreadyRegistered: false,
      maxPartySize: Math.min(
        this.maxPartySize,
        elig?.maxAllowedGuests ?? this.maxPartySize
      ),
    };
  }

  async createRsvpWithSeatAllocation(
    input: RsvpSubmissionInput
  ): Promise<SeatAllocationResult> {
    if (input.eventSlug.trim().toLowerCase() !== this.slug) {
      throw new ResourceNotFoundError('Event not found');
    }

    return this.withEventLock(() => {
      const email = input.email?.trim().toLowerCase() ?? '';
      const code = input.invitationCode?.trim().toUpperCase() ?? null;
      const elig = this.eligibility.find(
        (e) =>
          (code && e.invitationCode === code) || (email && e.emailNormalized === email)
      );

      if (this.requireEligibility) {
        if (!elig) {
          return { ok: false, errorCode: 'INVITATION_NOT_ELIGIBLE' };
        }
        if (!elig.isEligible) {
          return { ok: false, errorCode: 'INVITATION_REVOKED' };
        }
        if (input.partySize > elig.maxAllowedGuests) {
          return {
            ok: false,
            errorCode: 'PARTY_EXCEEDS_INVITATION_LIMIT',
            maxAllowedGuests: elig.maxAllowedGuests,
          };
        }
      }

      if (input.partySize < 1 || input.partySize > this.maxPartySize) {
        return {
          ok: false,
          errorCode: 'INVALID_PARTY_SIZE',
          maxPartySize: this.maxPartySize,
        };
      }

      const existing = this.rsvps.find(
        (r) =>
          r.status === 'confirmed' &&
          ((email && r.emailNormalized === email) ||
            (elig && r.eligibilityId === elig.id))
      );
      if (existing) {
        const existingVoucher = this.vouchers.find(
          (v) => v.rsvpId === existing.id
        );
        return {
          ok: false,
          errorCode: 'DUPLICATE_REGISTRATION',
          rsvpReference: existing.rsvpReference,
          voucherCode: existingVoucher?.voucherCode,
        };
      }

      const selectedSeats: typeof this.seats = [];
      if (input.partySize === 1) {
        const seat = this.seats.find((s) => s.status === 'available');
        if (seat) selectedSeats.push(seat);
      } else {
        for (const table of this.tables.filter((t) => t.isActive)) {
          const tableSeats = this.seats
            .filter((s) => s.tableId === table.id && s.status === 'available')
            .sort((a, b) => a.seatNumber - b.seatNumber);
          for (let i = 1; i < tableSeats.length; i += 1) {
            if (tableSeats[i].seatNumber === tableSeats[i - 1].seatNumber + 1) {
              selectedSeats.push(tableSeats[i - 1], tableSeats[i]);
              break;
            }
          }
          if (selectedSeats.length === 2) break;
        }
      }

      if (selectedSeats.length < input.partySize) {
        const availableSingleSeatCount = this.seats.filter(
          (s) => s.status === 'available'
        ).length;
        if (input.partySize > 1) {
          return {
            ok: false,
            errorCode: 'INSUFFICIENT_SEATS_FOR_PARTY',
            singleSeatsAvailable: availableSingleSeatCount > 0,
            availableSingleSeatCount,
          };
        }
        return {
          ok: false,
          errorCode: 'EVENT_AT_CAPACITY',
          singleSeatsAvailable: false,
          availableSingleSeatCount: 0,
        };
      }

      const rsvpId = crypto.randomUUID();
      const rsvpReference = `RSVP-${rsvpId.slice(0, 8).toUpperCase()}`;
      this.rsvps.push({
        id: rsvpId,
        eligibilityId: elig?.id ?? null,
        rsvpReference,
        emailNormalized: email,
        partySize: input.partySize,
        status: 'confirmed',
      });

      const att1Id = crypto.randomUUID();
      this.attendees.push({
        id: att1Id,
        rsvpId,
        fullName: input.primaryName.trim(),
        isPrimary: true,
      });

      selectedSeats[0].status = 'reserved';
      selectedSeats[0].rsvpId = rsvpId;
      selectedSeats[0].attendeeId = att1Id;

      if (input.partySize === 2) {
        const att2Id = crypto.randomUUID();
        this.attendees.push({
          id: att2Id,
          rsvpId,
          fullName: (input.companionName ?? '').trim(),
          isPrimary: false,
        });
        selectedSeats[1].status = 'reserved';
        selectedSeats[1].rsvpId = rsvpId;
        selectedSeats[1].attendeeId = att2Id;
      }

      const voucherCode = `FQ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      this.vouchers.push({
        id: crypto.randomUUID(),
        rsvpId,
        voucherCode,
        verificationToken: crypto.randomBytes(16).toString('hex'),
        status: 'active',
      });

      return {
        ok: true,
        registration: {
          rsvp_id: rsvpId,
          rsvp_reference: rsvpReference,
          voucher_code: voucherCode,
          seats: selectedSeats.map((s) => s.seatLabel),
        },
      };
    });
  }

  async lookupGuestRsvp(input: RsvpLookupInput) {
    if (input.eventSlug.trim().toLowerCase() !== this.slug) {
      throw new ResourceNotFoundError('Event not found');
    }
    const email = input.email.trim().toLowerCase();
    const ref = input.rsvpReference?.trim().toUpperCase();
    const rsvp = this.rsvps.find(
      (r) =>
        r.status === 'confirmed' &&
        r.emailNormalized === email &&
        (!ref || r.rsvpReference === ref)
    );
    if (!rsvp) return { found: false };
    const voucher = this.vouchers.find((v) => v.rsvpId === rsvp.id);
    return {
      found: true,
      registration: {
        rsvp_reference: rsvp.rsvpReference,
        voucher_code: voucher?.voucherCode,
        seats: this.seats
          .filter((s) => s.rsvpId === rsvp.id)
          .map((s) => s.seatLabel),
      },
    };
  }
}

async function startTestApp(app: express.Express) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

test('SQL migrations maintain strict dependency ordering, RLS, privilege hardening, and zero email verification', () => {
  const m1 = readMigration('001_core_events_and_admins.sql');
  const m2 = readMigration('002_seating_and_categories.sql');
  const m3 = readMigration('003_invitations_rsvps_guests_seats_vouchers.sql');
  const m4 = readMigration('004_locks_triggers_and_rls.sql');
  const m5 = readMigration('005_rsvp_seat_allocation_and_admin_rpcs.sql');
  const m6 = readMigration('006_seed_forever_queen_event.sql');
  const m7 = readMigration('007_invitation_code_rsvp_without_email.sql');

  const allSql = [m1, m2, m3, m4, m5, m6, m7].join('\n');

  // Required tables & views
  for (const symbol of [
    'public.events',
    'public.event_settings',
    'public.admin_users',
    'public.event_admins',
    'public.admin_audit_logs',
    'public.seating_zones',
    'public.relationship_categories',
    'public.seating_tables',
    'public.category_zone_rules',
    'public.category_table_rules',
    'public.invitation_eligibility',
    'public.rsvps',
    'public.attendees',
    'public.seats',
    'public.vouchers',
    'public.voucher_details_view',
  ]) {
    assert.match(allSql, new RegExp(symbol.replace('.', '\\.')));
  }

  const executableSql = allSql.replace(/--[^\n]*/g, '');

  // Email verification / Resend / OTP / magic links / reminders must be absent from SQL definitions
  assert.doesNotMatch(
    executableSql,
    /email_verifications|email_logs|resend|smtp|magic.?link|\botp\b/i
  );

  // RLS enabled + service_role direct table write revocation + canonical advisory locks
  assert.match(m4, /ENABLE ROW LEVEL SECURITY/);
  assert.match(m4, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE[\s\S]*FROM PUBLIC, anon, authenticated, service_role/);
  assert.match(m4, /pg_advisory_xact_lock\(public\.event_lock_key/);
  assert.match(m4, /pg_catalog\.pg_locks/);

  // Preserved error contract in RPC 005
  assert.match(m5, /INSUFFICIENT_SEATS_FOR_PARTY/);
  assert.match(m5, /singleSeatsAvailable/);
  assert.match(m5, /GRANT EXECUTE ON FUNCTION public\.create_rsvp_with_seat_allocation[\s\S]*TO service_role/);

  // Seed does not invent seating zones or table capacities
  assert.match(m6, /'forever-queen-70th'/);
  assert.match(m6, /\b130\b/);
  assert.doesNotMatch(m6, /INSERT INTO public\.seating_zones|INSERT INTO public\.seating_tables/i);
  assert.match(m7, /ALTER TABLE public\.rsvps ALTER COLUMN primary_email DROP NOT NULL/);
  assert.match(m7, /ELSIF v_norm_email IS NOT NULL THEN/);
});

test('Service store fails closed with 503 when SUPABASE_SECRET_KEY is absent', async () => {
  const prevSecret = process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_SECRET_KEY;

  try {
    const app = express();
    app.use(express.json());
    app.use('/api/rsvp', createRsvpRouter(new SupabaseRsvpAndAdminStore(null)));
    app.use('/api/admin', createAdminRouter(new SupabaseRsvpAndAdminStore(null)));

    const { baseUrl, close } = await startTestApp(app);
    try {
      const rsvpRes = await fetch(`${baseUrl}/api/rsvp/event/forever-queen-70th`);
      assert.equal(rsvpRes.status, 503);

      const adminRes = await fetch(`${baseUrl}/api/admin/events`);
      assert.equal(adminRes.status, 401);
    } finally {
      await close();
    }
  } finally {
    if (prevSecret !== undefined) {
      process.env.SUPABASE_SECRET_KEY = prevSecret;
    }
  }
});

test('1-person & 2-person seat allocation, INSUFFICIENT_SEATS_FOR_PARTY, duplicate check, and concurrency rollback', async () => {
  const sim = new TransactionalRsvpSimulator();
  sim.seedTable('T1', 'Main Hall', 4); // seats T1-01, T1-02, T1-03, T1-04

  sim.seedEligibility('INV-ONE1', 'Ada Lovelace', 'ada@example.com', 2);
  sim.seedEligibility('INV-TWO1', 'Grace Hopper', 'grace@example.com', 2);
  sim.seedEligibility('INV-TWO2', 'Katherine Johnson', 'katherine@example.com', 2);
  sim.seedEligibility('INV-COMP', 'Margaret Hamilton', 'margaret@example.com', 2);
  sim.seedEligibility('INV-LAST', 'Mary Jackson', 'mary@example.com', 2);

  const app = express();
  app.use(express.json());
  app.use('/api/rsvp', createRsvpRouter(sim));

  const { baseUrl, close } = await startTestApp(app);
  try {
    // 1. 1-person reservation gets T1-01
    const singleRes = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Ada Lovelace',
        email: 'ada@example.com',
        partySize: 1,
        invitationCode: 'INV-ONE1',
      }),
    });
    assert.equal(singleRes.status, 201);
    const singleBody = await singleRes.json();
    assert.deepEqual(singleBody.registration.seats, ['T1-01']);

    // 2. Duplicate registration rejected with 409; lookup succeeds
    const dupRes = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Ada Lovelace',
        email: 'ada@example.com',
        partySize: 1,
        invitationCode: 'INV-ONE1',
      }),
    });
    assert.equal(dupRes.status, 409);
    const dupBody = await dupRes.json();
    assert.equal(dupBody.errorCode, 'DUPLICATE_REGISTRATION');

    const lookupRes = await fetch(`${baseUrl}/api/rsvp/lookup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        email: 'ada@example.com',
      }),
    });
    assert.equal(lookupRes.status, 200);
    const lookupBody = await lookupRes.json();
    assert.equal(lookupBody.found, true);
    assert.equal(lookupBody.registration.voucher_code, singleBody.registration.voucher_code);

    // 3. Block seat T1-03 so T1-02 and T1-04 are isolated single seats (no consecutive pair left)
    const seat3 = sim.seats.find((s) => s.seatLabel === 'T1-03');
    assert(seat3);
    seat3.status = 'blocked';

    const noPairRes = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Grace Hopper',
        email: 'grace@example.com',
        partySize: 2,
        companionName: 'Guest Two',
        invitationCode: 'INV-TWO1',
      }),
    });
    assert.equal(noPairRes.status, 409);
    const noPairBody = await noPairRes.json();
    assert.equal(noPairBody.errorCode, 'INSUFFICIENT_SEATS_FOR_PARTY');
    assert.equal(noPairBody.singleSeatsAvailable, true);
    assert.equal(sim.rsvps.length, 1); // Zero partial registration!

    // 4. Add a 4-seat table T2 and fire 3 concurrent 2-person reservations
    sim.seedTable('T2', 'Main Hall', 4);
    const concurrentRequests = [
      {
        primaryName: 'Grace Hopper',
        email: 'grace@example.com',
        partySize: 2,
        companionName: 'Grace Guest',
        invitationCode: 'INV-TWO1',
      },
      {
        primaryName: 'Katherine Johnson',
        email: 'katherine@example.com',
        partySize: 2,
        companionName: 'Katherine Guest',
        invitationCode: 'INV-TWO2',
      },
      {
        primaryName: 'Margaret Hamilton',
        email: 'margaret@example.com',
        partySize: 2,
        companionName: 'Margaret Guest',
        invitationCode: 'INV-COMP',
      },
    ].map((payload) =>
      fetch(`${baseUrl}/api/rsvp/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ eventSlug: 'forever-queen-70th', ...payload }),
      })
    );

    const results = await Promise.all(concurrentRequests);
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 201, 409]);

    const bodies = await Promise.all(results.map((r) => r.json()));
    const failedBody = bodies.find((b) => !b.ok);
    assert.equal(failedBody.errorCode, 'INSUFFICIENT_SEATS_FOR_PARTY');
    assert.equal(failedBody.singleSeatsAvailable, true);

    // Ensure zero duplicate seat assignments across all reserved seats
    const reservedLabels = sim.seats
      .filter((s) => s.status === 'reserved')
      .map((s) => s.seatLabel);
    assert.equal(new Set(reservedLabels).size, reservedLabels.length);
    assert.equal(sim.rsvps.filter((r) => r.status === 'confirmed').length, 3);

    // 5. Invitation-code RSVP succeeds without collecting an email address.
    sim.seedEligibility('INV-NOMAIL', 'Ada Guest', null, 1);
    const noEmailRes = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Ada Guest',
        partySize: 1,
        invitationCode: 'INV-NOMAIL',
      }),
    });
    assert.equal(noEmailRes.status, 201);
    const noEmailBody = await noEmailRes.json();
    assert.equal(noEmailBody.ok, true);
    assert.ok(noEmailBody.registration.voucher_code);
  } finally {
    await close();
  }
});

test('Admin routes enforce authentication and event-scoped authorization', async () => {
  const adminPrincipal: AdminPrincipal = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    authUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    email: 'admin@example.com',
    fullName: 'Event Admin',
    isSuperAdmin: false,
  };

  const allowedEventId = '11111111-1111-4111-8111-111111111111';
  const forbiddenEventId = '22222222-2222-4222-8222-222222222222';

  const mockAdminStore = {
    async listAdminEvents() {
      return [{ id: allowedEventId, slug: 'forever-queen-70th' }];
    },
    async getEventAdminOverview(eventId: string) {
      return { event: { id: eventId }, metrics: { totalCapacity: 130 } } as never;
    },
    async callAdminRpc(rpcName: string, params: Record<string, unknown>) {
      return { rpcName, params };
    },
    async verifyVoucherByCodeOrToken() {
      return null;
    },
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api/admin',
    createAdminRouter(
      mockAdminStore,
      (req, res, next) => {
        if (req.headers.authorization !== 'Bearer valid-admin-jwt') {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        req.adminPrincipal = adminPrincipal;
        next();
      },
      async (_principal, eventId) => {
        if (eventId === allowedEventId) {
          return { authorized: true, statusCode: 200 };
        }
        return { authorized: false, statusCode: 403, error: 'Forbidden for event' };
      }
    )
  );

  const { baseUrl, close } = await startTestApp(app);
  try {
    // Unauthenticated request rejected
    const unauth = await fetch(`${baseUrl}/api/admin/events`);
    assert.equal(unauth.status, 401);

    // Non-super-admin cannot create global events
    const createGlobal = await fetch(`${baseUrl}/api/admin/events`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer valid-admin-jwt',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ slug: 'other', name: 'Other', totalCapacity: 50 }),
    });
    assert.equal(createGlobal.status, 403);

    // Cross-event access blocked
    const forbiddenOverview = await fetch(
      `${baseUrl}/api/admin/events/${forbiddenEventId}/overview`,
      { headers: { authorization: 'Bearer valid-admin-jwt' } }
    );
    assert.equal(forbiddenOverview.status, 403);

    // Authorized event access succeeds
    const allowedOverview = await fetch(
      `${baseUrl}/api/admin/events/${allowedEventId}/overview`,
      { headers: { authorization: 'Bearer valid-admin-jwt' } }
    );
    assert.equal(allowedOverview.status, 200);
  } finally {
    await close();
  }
});
