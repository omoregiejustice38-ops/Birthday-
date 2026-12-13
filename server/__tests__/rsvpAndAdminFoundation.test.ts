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
 * In-memory transactional simulator mirroring the PostgreSQL RPC invariants in migrations 001-008
 * so HTTP routes, concurrency serialization, capacity limits, optional seating, rollback atomicity,
 * and admin headcount calculations can be tested deterministically without mutating live production data.
 */
class TransactionalRsvpSimulator implements RsvpStoreContract {
  public readonly eventId = '11111111-1111-4111-8111-111111111111';
  public readonly slug = 'forever-queen-70th';
  public totalCapacity = 130;
  public readonly maxPartySize = 2;
  public rsvpOpen = true;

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

  public rsvps: Array<{
    id: string;
    categoryCode: string;
    rsvpReference: string;
    emailNormalized: string;
    phone: string | null;
    partySize: number;
    status: 'confirmed' | 'cancelled';
  }> = [];

  public attendees: Array<{
    id: string;
    rsvpId: string;
    fullName: string | null;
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

    const snapshot = structuredClone({
      rsvps: this.rsvps,
      attendees: this.attendees,
      seats: this.seats,
      vouchers: this.vouchers,
    });

    try {
      return await fn();
    } catch (err) {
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

  async getPublicEventAvailability(
    slug: string
  ): Promise<PublicEventAvailability> {
    if (slug.trim().toLowerCase() !== this.slug) {
      throw new ResourceNotFoundError('Event not found');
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
        venueAddress:
          '1A Yomi Ishola Street, off Kike Adeyemi Street, off Ailegun Road, Ejigbo, Lagos State, Nigeria',
      },
      rsvpOpen: this.rsvpOpen,
    };
  }

  async createRsvpWithSeatAllocation(
    input: RsvpSubmissionInput
  ): Promise<SeatAllocationResult> {
    if (input.eventSlug.trim().toLowerCase() !== this.slug) {
      throw new ResourceNotFoundError('Event not found');
    }

    return this.withEventLock(() => {
      if (!this.rsvpOpen) {
        return { ok: false, errorCode: 'RSVP_CLOSED' };
      }

      if (input.partySize < 1 || input.partySize > this.maxPartySize) {
        return {
          ok: false,
          errorCode: 'INVALID_PARTY_SIZE',
          maxPartySize: this.maxPartySize,
        };
      }

      const email = input.email.trim().toLowerCase();
      const existing = this.rsvps.find(
        (r) => r.status === 'confirmed' && r.emailNormalized === email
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

      const confirmedGuests = this.rsvps
        .filter((r) => r.status === 'confirmed')
        .reduce((sum, r) => sum + r.partySize, 0);

      if (confirmedGuests + input.partySize > this.totalCapacity) {
        return {
          ok: false,
          errorCode: 'EVENT_AT_CAPACITY',
          remainingCapacity: Math.max(0, this.totalCapacity - confirmedGuests),
        };
      }

      // Background seat allocation is strictly optional when tables/seats are configured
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

      const rsvpId = crypto.randomUUID();
      const rsvpReference = `RSVP-${rsvpId.slice(0, 8).toUpperCase()}`;
      const categoryCode = input.categoryCode.trim().toLowerCase();
      const categoryLabel =
        categoryCode.charAt(0).toUpperCase() + categoryCode.slice(1);

      this.rsvps.push({
        id: rsvpId,
        categoryCode,
        rsvpReference,
        emailNormalized: email,
        phone: input.phone?.trim() || null,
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

      if (selectedSeats.length === input.partySize) {
        selectedSeats[0].status = 'reserved';
        selectedSeats[0].rsvpId = rsvpId;
        selectedSeats[0].attendeeId = att1Id;
      }

      if (input.partySize === 2) {
        const att2Id = crypto.randomUUID();
        const trimmedComp = input.companionName?.trim() || null;
        this.attendees.push({
          id: att2Id,
          rsvpId,
          fullName: trimmedComp,
          isPrimary: false,
        });
        if (selectedSeats.length === 2) {
          selectedSeats[1].status = 'reserved';
          selectedSeats[1].rsvpId = rsvpId;
          selectedSeats[1].attendeeId = att2Id;
        }
      }

      const voucherCode = `FQ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      this.vouchers.push({
        id: crypto.randomUUID(),
        rsvpId,
        voucherCode,
        verificationToken: crypto.randomBytes(16).toString('hex'),
        status: 'active',
      });

      const rsvpAttendees = this.attendees.filter((a) => a.rsvpId === rsvpId);
      return {
        ok: true,
        registration: {
          rsvp_id: rsvpId,
          rsvp_reference: rsvpReference,
          voucher_code: voucherCode,
          primary_email: email,
          category_code: categoryCode,
          category_label: categoryLabel,
          party_size: input.partySize,
          rsvp_status: 'confirmed',
          voucher_status: 'active',
          seats:
            selectedSeats.length === input.partySize
              ? selectedSeats.map((s) => s.seatLabel)
              : [],
          guests: rsvpAttendees.map((a, idx) => ({
            attendeeId: a.id,
            fullName: a.fullName,
            isPrimary: a.isPrimary,
            seatLabel:
              selectedSeats.length === input.partySize
                ? selectedSeats[idx]?.seatLabel ?? null
                : null,
          })),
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
    const rsvpAttendees = this.attendees.filter((a) => a.rsvpId === rsvp.id);
    return {
      found: true,
      registration: {
        rsvp_id: rsvp.id,
        rsvp_reference: rsvp.rsvpReference,
        voucher_code: voucher?.voucherCode,
        primary_email: rsvp.emailNormalized,
        category_code: rsvp.categoryCode,
        category_label:
          rsvp.categoryCode.charAt(0).toUpperCase() + rsvp.categoryCode.slice(1),
        party_size: rsvp.partySize,
        guests: rsvpAttendees.map((a) => ({
          attendeeId: a.id,
          fullName: a.fullName,
          isPrimary: a.isPrimary,
        })),
      },
    };
  }

  getAdminHeadcountSummary() {
    const confirmed = this.rsvps.filter((r) => r.status === 'confirmed');
    return {
      confirmedRsvps: confirmed.length,
      totalRegisteredGuests: confirmed.reduce((sum, r) => sum + r.partySize, 0),
      soloRsvps: confirmed.filter((r) => r.partySize === 1).length,
      withCompanionRsvps: confirmed.filter((r) => r.partySize === 2).length,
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
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve()))
      ),
  };
}

test('SQL migrations 001-008 maintain dependency ordering, open RSVP defaults, RLS, and zero email verification', () => {
  const m1 = readMigration('001_core_events_and_admins.sql');
  const m2 = readMigration('002_seating_and_categories.sql');
  const m3 = readMigration('003_invitations_rsvps_guests_seats_vouchers.sql');
  const m4 = readMigration('004_locks_triggers_and_rls.sql');
  const m5 = readMigration('005_rsvp_seat_allocation_and_admin_rpcs.sql');
  const m6 = readMigration('006_seed_forever_queen_event.sql');
  const m7 = readMigration('007_optional_companion_and_categories.sql');
  const m8 = readMigration('008_simplify_open_rsvp.sql');

  const allSql = [m1, m2, m3, m4, m5, m6, m7, m8].join('\n');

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

  assert.doesNotMatch(
    executableSql,
    /email_verifications|email_logs|resend|smtp|magic.?link|\botp\b/i
  );

  assert.match(m4, /ENABLE ROW LEVEL SECURITY/);
  assert.match(
    m4,
    /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE[\s\S]*FROM PUBLIC, anon, authenticated, service_role/
  );
  assert.match(m4, /pg_advisory_xact_lock\(public\.event_lock_key/);
  assert.match(m4, /pg_catalog\.pg_locks/);

  assert.match(m6, /'forever-queen-70th'/);
  assert.match(m6, /\b130\b/);
  assert.doesNotMatch(
    m6,
    /INSERT INTO public\.seating_zones|INSERT INTO public\.seating_tables/i
  );

  // Migration 007 allows nullable companion name & seeds the 5 relationship categories
  assert.match(m7, /ALTER COLUMN full_name DROP NOT NULL/);
  assert.match(m7, /'family'.*'friend'.*'cousin'.*'church'.*'other'/s);
  assert.doesNotMatch(m7, /COMPANION_NAME_REQUIRED/);

  // Migration 008 removes invitation-code gating and enforces overall headcount cap without requiring pre-seeded tables
  assert.match(m8, /require_invitation_eligibility\s*=\s*false/i);
  assert.match(m8, /SET DEFAULT false/i);
  assert.match(m8, /EVENT_AT_CAPACITY/);
  assert.match(m8, /INVALID_PARTY_SIZE/);
  assert.doesNotMatch(m8, /INVITATION_NOT_ELIGIBLE|INVITATION_REVOKED|INSUFFICIENT_SEATS_FOR_PARTY/);
  assert.match(
    m8,
    /GRANT EXECUTE ON FUNCTION public\.create_rsvp_with_seat_allocation[\s\S]*TO service_role/
  );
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
      const rsvpRes = await fetch(
        `${baseUrl}/api/rsvp/event/forever-queen-70th`
      );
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

test('Direct open RSVP flow works without invitation codes, removes eligibility endpoint, enforces max 2 attendees, and tracks accurate headcount', async () => {
  const sim = new TransactionalRsvpSimulator();
  // Note: deliberately zero seating tables configured to confirm guests are never blocked by missing tables

  const app = express();
  app.use(express.json());
  app.use('/api/rsvp', createRsvpRouter(sim));

  const { baseUrl, close } = await startTestApp(app);
  try {
    // 1. Public event availability does not expose invitation gating or seat counters
    const availRes = await fetch(`${baseUrl}/api/rsvp/event/forever-queen-70th`);
    assert.equal(availRes.status, 200);
    const availBody = await availRes.json();
    assert.equal(availBody.ok, true);
    assert.equal(availBody.rsvpOpen, true);
    assert.equal(availBody.event.maxPartySize, 2);
    assert.equal('requireInvitationEligibility' in availBody, false);
    assert.equal('configuredSeatCount' in availBody, false);

    // 2. Invitation eligibility endpoint is completely removed (404)
    const removedEligRes = await fetch(`${baseUrl}/api/rsvp/eligibility`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventSlug: 'forever-queen-70th', invitationCode: 'ANY' }),
    });
    assert.equal(removedEligRes.status, 404);

    // 3. Relationship is required & validated
    const missingRelRes = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Ada Lovelace',
        email: 'ada@example.com',
        partySize: 1,
      }),
    });
    assert.equal(missingRelRes.status, 400);
    assert.equal((await missingRelRes.json()).errorCode, 'INVALID_RELATIONSHIP');

    // 4. Reject > 2 attendees
    const overMaxRes = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Ada Lovelace',
        email: 'ada@example.com',
        partySize: 3,
        categoryCode: 'family',
      }),
    });
    assert.equal(overMaxRes.status, 400);
    assert.equal((await overMaxRes.json()).errorCode, 'INVALID_PARTY_SIZE');

    // 5. Submit 1-person RSVP directly without invitation code or tables
    const soloRes = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+2348000000001',
        partySize: 1,
        categoryCode: 'family',
      }),
    });
    assert.equal(soloRes.status, 201);
    const soloBody = await soloRes.json();
    assert.equal(soloBody.ok, true);
    assert.equal(soloBody.registration.party_size, 1);
    assert.equal(soloBody.registration.category_code, 'family');

    // 6. Duplicate email rejected with 409; lookup still returns confirmation
    const dupRes = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Ada Lovelace',
        email: 'ada@example.com',
        partySize: 1,
        categoryCode: 'family',
      }),
    });
    assert.equal(dupRes.status, 409);
    assert.equal((await dupRes.json()).errorCode, 'DUPLICATE_REGISTRATION');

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
    assert.equal(
      lookupBody.registration.rsvp_reference,
      soloBody.registration.rsvp_reference
    );

    // 7. Submit 2-person RSVP WITHOUT companion name (optional) + with companion name across remaining 4 categories
    for (const [cat, comp] of [
      ['friend', ''],
      ['cousin', 'Tolu Adeyemi'],
      ['church', undefined],
      ['other', 'Chidi Okafor'],
    ] as const) {
      const r = await fetch(`${baseUrl}/api/rsvp/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          eventSlug: 'forever-queen-70th',
          primaryName: `Guest ${cat}`,
          email: `${cat}@example.com`,
          partySize: 2,
          companionName: comp,
          categoryCode: cat,
        }),
      });
      assert.equal(r.status, 201);
      const body = await r.json();
      assert.equal(body.registration.category_code, cat);
      assert.equal(body.registration.party_size, 2);
      assert.equal(
        body.registration.guests[1].fullName,
        comp && comp.trim() ? comp.trim() : null
      );
    }

    // 8. Verify Admin headcount metrics: 5 RSVP submissions = 1 solo + 4 with companion = 9 total guests
    const summary = sim.getAdminHeadcountSummary();
    assert.equal(summary.confirmedRsvps, 5);
    assert.equal(summary.soloRsvps, 1);
    assert.equal(summary.withCompanionRsvps, 4);
    assert.equal(summary.totalRegisteredGuests, 9);
  } finally {
    await close();
  }
});

test('Concurrent capacity enforcement prevents overbooking beyond total event capacity', async () => {
  const sim = new TransactionalRsvpSimulator();
  sim.totalCapacity = 5;
  sim.seedTable('T1', 'Hall', 5);

  const app = express();
  app.use(express.json());
  app.use('/api/rsvp', createRsvpRouter(sim));

  const { baseUrl, close } = await startTestApp(app);
  try {
    // 3 concurrent 2-person RSVPs against capacity 5 -> 2 succeed (4 guests), 1 fails with EVENT_AT_CAPACITY
    const requests = [1, 2, 3].map((i) =>
      fetch(`${baseUrl}/api/rsvp/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          eventSlug: 'forever-queen-70th',
          primaryName: `Guest ${i}`,
          email: `guest${i}@example.com`,
          partySize: 2,
          categoryCode: 'friend',
        }),
      })
    );

    const results = await Promise.all(requests);
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 201, 409]);

    const bodies = await Promise.all(results.map((r) => r.json()));
    const failed = bodies.find((b) => !b.ok);
    assert.equal(failed.errorCode, 'EVENT_AT_CAPACITY');
    assert.equal(failed.remainingCapacity, 1);

    // 1-person RSVP can still claim the final spot cleanly
    const finalSolo = await fetch(`${baseUrl}/api/rsvp/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventSlug: 'forever-queen-70th',
        primaryName: 'Final Guest',
        email: 'final@example.com',
        partySize: 1,
        categoryCode: 'church',
      }),
    });
    assert.equal(finalSolo.status, 201);
    assert.equal(sim.getAdminHeadcountSummary().totalRegisteredGuests, 5);
  } finally {
    await close();
  }
});

test('Admin routes enforce authentication and event-scoped authorization', async () => {
  const adminPrincipal: AdminPrincipal = {
    id: null,
    role: 'host_admin',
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
        return {
          authorized: false,
          statusCode: 403,
          error: 'Forbidden for event',
        };
      }
    )
  );

  const { baseUrl, close } = await startTestApp(app);
  try {
    const unauth = await fetch(`${baseUrl}/api/admin/events`);
    assert.equal(unauth.status, 401);

    const createGlobal = await fetch(`${baseUrl}/api/admin/events`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer valid-admin-jwt',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ slug: 'other', name: 'Other', totalCapacity: 50 }),
    });
    assert.equal(createGlobal.status, 403);

    const forbiddenOverview = await fetch(
      `${baseUrl}/api/admin/events/${forbiddenEventId}/overview`,
      { headers: { authorization: 'Bearer valid-admin-jwt' } }
    );
    assert.equal(forbiddenOverview.status, 403);

    const allowedOverview = await fetch(
      `${baseUrl}/api/admin/events/${allowedEventId}/overview`,
      { headers: { authorization: 'Bearer valid-admin-jwt' } }
    );
    assert.equal(allowedOverview.status, 200);
  } finally {
    await close();
  }
});

test('Shared-password admin auth enforces fail-closed config, login, rate limiting, expiry, logout revocation, and unauthenticated API rejection', async () => {
  const {
    AdminLoginRateLimiter,
    clearRevokedAdminTokensForTesting,
    issueAdminSessionToken,
    verifyAdminSessionToken,
  } = await import('../services/adminAuth.ts');
  const { assertEventAdminPermission, requireAdminAuth } = await import(
    '../middleware/requireAdminAuth.ts'
  );

  const prevAdminPassword = process.env.ADMIN_PASSWORD;
  clearRevokedAdminTokensForTesting();

  const eventId = '11111111-1111-4111-8111-111111111111';
  const rsvpId = '33333333-3333-4333-8333-333333333333';

  const mockAdminStore = {
    async listAdminEvents() {
      return [{ id: eventId, slug: 'forever-queen-70th' }];
    },
    async getEventAdminOverview(reqEventId: string) {
      return { event: { id: reqEventId }, metrics: { totalCapacity: 130 } } as never;
    },
    async callAdminRpc(rpcName: string, params: Record<string, unknown>) {
      return { ok: true, rpcName, params };
    },
    async verifyVoucherByCodeOrToken() {
      return null;
    },
  };

  let fakeNowMs = 1_750_000_000_000;
  const rateLimiter = new AdminLoginRateLimiter({
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    lockoutMs: 15 * 60 * 1000,
    nowFn: () => fakeNowMs,
  });

  const app = express();
  app.use(express.json());
  app.use(
    '/api/admin',
    createAdminRouter(
      mockAdminStore,
      requireAdminAuth,
      assertEventAdminPermission,
      undefined,
      { rateLimiter }
    )
  );

  const { baseUrl, close } = await startTestApp(app);
  try {
    // 1. Fail-closed when ADMIN_PASSWORD is unset
    delete process.env.ADMIN_PASSWORD;
    const unconfiguredStatus = await fetch(`${baseUrl}/api/admin/auth-status`);
    assert.equal(unconfiguredStatus.status, 200);
    assert.deepEqual(await unconfiguredStatus.json(), {
      ok: true,
      passwordConfigured: false,
    });

    const unconfiguredLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'anything' }),
    });
    assert.equal(unconfiguredLogin.status, 503);
    assert.equal(
      (await unconfiguredLogin.json()).errorCode,
      'ADMIN_PASSWORD_NOT_CONFIGURED'
    );

    // 2. Configure shared password -> auth-status reports true
    process.env.ADMIN_PASSWORD = 'Queen70!SharedHostPass';
    const configuredStatus = await fetch(`${baseUrl}/api/admin/auth-status`);
    assert.deepEqual(await configuredStatus.json(), {
      ok: true,
      passwordConfigured: true,
    });

    // Empty password -> 400
    const emptyLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: '' }),
    });
    assert.equal(emptyLogin.status, 400);

    // 3. Unauthenticated access rejected on protected /api/admin/* endpoints
    for (const [method, path] of [
      ['GET', '/api/admin/me'],
      ['GET', '/api/admin/events'],
      ['GET', `/api/admin/events/${eventId}/overview`],
      ['PATCH', `/api/admin/events/${eventId}/rsvps/${rsvpId}`],
      ['DELETE', `/api/admin/events/${eventId}/rsvps/${rsvpId}`],
      ['POST', '/api/admin/logout'],
    ] as const) {
      const res = await fetch(`${baseUrl}${path}`, { method });
      assert.equal(res.status, 401, `${method} ${path} must reject unauthenticated callers`);
    }

    const tamperedRes = await fetch(`${baseUrl}/api/admin/events`, {
      headers: { authorization: 'Bearer forged.token' },
    });
    assert.equal(tamperedRes.status, 401);

    // 4. Incorrect password rejection (401) & rate limiting (429 on 5th failure)
    for (let i = 1; i <= 4; i++) {
      const badRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: `wrong-password-${i}` }),
      });
      assert.equal(badRes.status, 401);
      assert.equal((await badRes.json()).errorCode, 'INVALID_PASSWORD');
    }

    const fifthBadRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'wrong-password-5' }),
    });
    assert.equal(fifthBadRes.status, 429);
    assert.ok(fifthBadRes.headers.get('retry-after'));
    assert.equal((await fifthBadRes.json()).errorCode, 'RATE_LIMITED');

    // Even the correct password is blocked while locked out
    const blockedValidRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'Queen70!SharedHostPass' }),
    });
    assert.equal(blockedValidRes.status, 429);

    // Advance time past lockout window -> valid login succeeds
    fakeNowMs += 16 * 60 * 1000;
    const okLoginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'Queen70!SharedHostPass' }),
    });
    assert.equal(okLoginRes.status, 200);
    assert.equal(okLoginRes.headers.get('cache-control'), 'no-store');
    const loginBody = await okLoginRes.json();
    assert.equal(loginBody.ok, true);
    assert.ok(typeof loginBody.accessToken === 'string' && loginBody.accessToken.length > 20);
    assert.ok(typeof loginBody.expiresAt === 'number');
    assert.equal(loginBody.admin.role, 'host_admin');
    assert.equal(loginBody.admin.id, null);
    assert.equal(loginBody.admin.isSuperAdmin, true);

    // 5. Authenticated requests succeed with Bearer token
    const meRes = await fetch(`${baseUrl}/api/admin/me`, {
      headers: { authorization: `Bearer ${loginBody.accessToken}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.ok, true);
    assert.equal(meBody.expiresAt, loginBody.expiresAt);

    const eventsRes = await fetch(`${baseUrl}/api/admin/events`, {
      headers: { authorization: `Bearer ${loginBody.accessToken}` },
    });
    assert.equal(eventsRes.status, 200);
    assert.equal((await eventsRes.json()).events[0].id, eventId);

    // 6. Session expiry rejected by verifier & live middleware (401)
    const expiredSession = issueAdminSessionToken({
      ttlSeconds: 5,
      nowMs: Date.now() - 60_000,
    });
    assert.deepEqual(verifyAdminSessionToken(expiredSession.accessToken), {
      valid: false,
      reason: 'expired',
    });

    const expiredEventsRes = await fetch(`${baseUrl}/api/admin/events`, {
      headers: { authorization: `Bearer ${expiredSession.accessToken}` },
    });
    assert.equal(expiredEventsRes.status, 401);
    assert.match((await expiredEventsRes.json()).error, /expired/i);

    // 7. Logout revokes active token immediately on server
    const logoutRes = await fetch(`${baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: { authorization: `Bearer ${loginBody.accessToken}` },
    });
    assert.equal(logoutRes.status, 200);
    assert.deepEqual(await logoutRes.json(), { ok: true });

    const afterLogoutMe = await fetch(`${baseUrl}/api/admin/me`, {
      headers: { authorization: `Bearer ${loginBody.accessToken}` },
    });
    assert.equal(afterLogoutMe.status, 401);

    const afterLogoutEvents = await fetch(`${baseUrl}/api/admin/events`, {
      headers: { authorization: `Bearer ${loginBody.accessToken}` },
    });
    assert.equal(afterLogoutEvents.status, 401);
  } finally {
    clearRevokedAdminTokensForTesting();
    if (prevAdminPassword === undefined) {
      delete process.env.ADMIN_PASSWORD;
    } else {
      process.env.ADMIN_PASSWORD = prevAdminPassword;
    }
    await close();
  }
});

test('Migration 009 RSVP edit/delete routes enforce duplicate checks and CSV export safety', async () => {
  const m9 = readMigration('009_admin_dashboard_completion.sql');
  assert.match(m9, /CREATE OR REPLACE FUNCTION public\.admin_update_rsvp_details/);
  assert.match(m9, /CREATE OR REPLACE FUNCTION public\.admin_delete_rsvp/);
  assert.match(
    m9,
    /GRANT EXECUTE ON FUNCTION public\.admin_update_rsvp_details[\s\S]*TO service_role/
  );
  assert.match(
    m9,
    /GRANT EXECUTE ON FUNCTION public\.admin_delete_rsvp[\s\S]*TO service_role/
  );

  const eventId = '11111111-1111-4111-8111-111111111111';
  const rsvpId = '33333333-3333-4333-8333-333333333333';
  const rpcCalls: Array<{ rpcName: string; params: Record<string, unknown> }> =
    [];

  const adminPrincipal: AdminPrincipal = {
    id: null,
    role: 'host_admin',
    fullName: 'Celebration Host',
    isSuperAdmin: true,
  };

  const mockAdminStore = {
    async listAdminEvents() {
      return [{ id: eventId, slug: 'forever-queen-70th' }];
    },
    async getEventAdminOverview() {
      return {} as never;
    },
    async callAdminRpc(rpcName: string, params: Record<string, unknown>) {
      rpcCalls.push({ rpcName, params });
      if (params.p_email === 'taken@example.com') {
        return {
          ok: false,
          errorCode: 'DUPLICATE_EMAIL',
          error: 'Another confirmed RSVP already uses this email address.',
        };
      }
      return { ok: true, rpcName };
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
      async (_principal, reqEventId) => ({
        authorized: reqEventId === eventId,
        statusCode: reqEventId === eventId ? 200 : 403,
      })
    )
  );

  const { baseUrl, close } = await startTestApp(app);
  try {
    // PATCH RSVP details (optional companion blank succeeds; duplicate email returns 409)
    const patchOk = await fetch(
      `${baseUrl}/api/admin/events/${eventId}/rsvps/${rsvpId}`,
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer valid-admin-jwt',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          primaryName: 'Ada Lovelace',
          email: 'ada@example.com',
          phone: '+2348000000001',
          categoryCode: 'family',
          partySize: 2,
          companionName: '',
        }),
      }
    );
    assert.equal(patchOk.status, 200);
    assert.equal(rpcCalls[0]?.rpcName, 'admin_update_rsvp_details');
    assert.equal(rpcCalls[0]?.params.p_admin_user_id, null);
    assert.equal(rpcCalls[0]?.params.p_companion_name, null);

    const patchDup = await fetch(
      `${baseUrl}/api/admin/events/${eventId}/rsvps/${rsvpId}`,
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer valid-admin-jwt',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          primaryName: 'Ada Lovelace',
          email: 'taken@example.com',
          categoryCode: 'family',
          partySize: 1,
        }),
      }
    );
    assert.equal(patchDup.status, 409);

    // DELETE RSVP removes duplicate/invalid RSVP cleanly
    const delOk = await fetch(
      `${baseUrl}/api/admin/events/${eventId}/rsvps/${rsvpId}`,
      {
        method: 'DELETE',
        headers: { authorization: 'Bearer valid-admin-jwt' },
      }
    );
    assert.equal(delOk.status, 200);
    assert.equal(rpcCalls.at(-1)?.rpcName, 'admin_delete_rsvp');
  } finally {
    await close();
  }

  // 7. Verify CSV export builder handles quotes and neutralizes formula injection
  const { buildGuestRegisterCsv } = await import(
    '../../src/utils/csvExport.ts'
  );
  const csv = buildGuestRegisterCsv({
    rsvps: [
      {
        id: rsvpId,
        event_id: eventId,
        eligibility_id: null,
        category_id: 'cat-1',
        rsvp_reference: 'RSVP-1234ABCD',
        primary_email: 'guest@example.com',
        primary_phone: '+2348000000001',
        party_size: 2,
        status: 'confirmed',
        cancelled_at: null,
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: '2026-12-01T10:00:00.000Z',
      },
    ],
    attendeesByRsvpId: new Map([
      [
        rsvpId,
        [
          {
            id: 'att-1',
            event_id: eventId,
            rsvp_id: rsvpId,
            full_name: '=CMD("calc")',
            is_primary: true,
            checked_in: true,
            checked_in_at: '2026-12-01T12:00:00.000Z',
            checked_in_by: null,
            created_at: '2026-12-01T10:00:00.000Z',
          },
          {
            id: 'att-2',
            event_id: eventId,
            rsvp_id: rsvpId,
            full_name: 'Jane, Guest',
            is_primary: false,
            checked_in: false,
            checked_in_at: null,
            checked_in_by: null,
            created_at: '2026-12-01T10:00:00.000Z',
          },
        ],
      ],
    ]),
    categoryById: new Map([
      [
        'cat-1',
        {
          id: 'cat-1',
          event_id: eventId,
          code: 'family',
          label: 'Family',
          sort_order: 1,
          is_active: true,
        },
      ],
    ]),
  });

  assert.match(csv, /'=CMD/);
  assert.match(csv, /"Jane, Guest"/);
  assert.match(csv, /Partially Checked In \(1\/2\)/);
  assert.match(csv, /With Companion,2/);
});

