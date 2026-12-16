import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createWorkerFetchHandler } from '../../worker.ts';
import type {
  DurableObjectNamespaceBinding,
  WorkerEnvBindings,
} from '../config/runtimeConfig.ts';
import {
  AdminAuthState,
  type SqlCursorLike,
  type SqlStorageLike,
} from '../durableObjects/AdminAuthState.ts';
import type { AdminStoreContract } from '../handlers/adminHandlers.ts';
import type { RsvpStoreContract } from '../handlers/rsvpHandlers.ts';
import { issueAdminSessionTokenAsync } from '../services/adminAuth.ts';
import { ResourceNotFoundError } from '../services/supabaseAdminStore.ts';
import type {
  PublicEventAvailability,
  RsvpLookupInput,
  RsvpSubmissionInput,
  SeatAllocationResult,
} from '../types/rsvp.ts';

async function createSqliteBackedAdminAuthNamespace(): Promise<DurableObjectNamespaceBinding> {
  // Dynamically import node:sqlite so tsconfig (DOM lib + vite/client) stays clean
  const sqliteModuleName = 'node:sqlite';
  const { DatabaseSync } = (await import(sqliteModuleName)) as {
    DatabaseSync: new (path: string) => {
      exec(sql: string): void;
      prepare(sql: string): {
        all(...params: unknown[]): Array<Record<string, unknown>>;
        run(...params: unknown[]): void;
      };
    };
  };

  const db = new DatabaseSync(':memory:');
  const sqlStorage: SqlStorageLike = {
    exec(query: string, ...bindings: unknown[]): SqlCursorLike {
      const trimmed = query.trim();
      const firstKeyword = trimmed.split(/\s+/)[0]?.toUpperCase() ?? '';
      if (bindings.length === 0 && (trimmed.includes(';') || firstKeyword === 'CREATE')) {
        db.exec(query);
        return { toArray: () => [] };
      }
      const stmt = db.prepare(query);
      if (firstKeyword === 'SELECT') {
        const rows = stmt.all(...bindings);
        return { toArray: () => rows };
      }
      stmt.run(...bindings);
      return { toArray: () => [] };
    },
  };

  const durableObject = new AdminAuthState({ storage: { sql: sqlStorage } });

  return {
    idFromName(name: string) {
      return { name };
    },
    get(_id: unknown) {
      return {
        fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
          const req =
            input instanceof Request ? input : new Request(String(input), init);
          return durableObject.fetch(req);
        },
      };
    },
  };
}

class WorkerMockRsvpStore implements RsvpStoreContract {
  public readonly eventId = '11111111-1111-4111-8111-111111111111';
  public readonly slug = 'forever-queen-70th';
  public totalCapacity = 130;
  public readonly maxPartySize = 2;
  private records: Array<{
    rsvpId: string;
    rsvpReference: string;
    voucherCode: string;
    email: string;
    primaryName: string;
    companionName: string | null;
    partySize: number;
    categoryCode: string;
  }> = [];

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
        venueAddress: '1A Yomi Ishola Street, Ejigbo, Lagos',
      },
      rsvpOpen: true,
    };
  }

  async createRsvpWithSeatAllocation(
    input: RsvpSubmissionInput
  ): Promise<SeatAllocationResult> {
    if (input.eventSlug.trim().toLowerCase() !== this.slug) {
      throw new ResourceNotFoundError('Event not found');
    }
    const email = input.email.trim().toLowerCase();
    const existing = this.records.find((r) => r.email === email);
    if (existing) {
      return {
        ok: false,
        errorCode: 'DUPLICATE_REGISTRATION',
        rsvpReference: existing.rsvpReference,
        voucherCode: existing.voucherCode,
      };
    }
    const used = this.records.reduce((sum, r) => sum + r.partySize, 0);
    if (used + input.partySize > this.totalCapacity) {
      return {
        ok: false,
        errorCode: 'EVENT_AT_CAPACITY',
        remainingCapacity: Math.max(0, this.totalCapacity - used),
      };
    }
    const rsvpId = `44444444-4444-4444-8444-4444444444${String(this.records.length + 10)}`;
    const rsvpReference = `RSVP-TEST${this.records.length + 1}`;
    const voucherCode = `FQ-TEST${this.records.length + 1}`;
    this.records.push({
      rsvpId,
      rsvpReference,
      voucherCode,
      email,
      primaryName: input.primaryName,
      companionName: input.companionName ?? null,
      partySize: input.partySize,
      categoryCode: input.categoryCode,
    });
    return {
      ok: true,
      registration: {
        rsvp_id: rsvpId,
        rsvp_reference: rsvpReference,
        voucher_code: voucherCode,
        primary_email: email,
        category_code: input.categoryCode,
        category_label: input.categoryCode,
        party_size: input.partySize,
        rsvp_status: 'confirmed',
        voucher_status: 'active',
        seats: [],
        guests: [
          {
            attendeeId: 'att-1',
            fullName: input.primaryName,
            isPrimary: true,
            seatLabel: null,
          },
        ],
      },
    };
  }

  async lookupGuestRsvp(input: RsvpLookupInput) {
    if (input.eventSlug.trim().toLowerCase() !== this.slug) {
      throw new ResourceNotFoundError('Event not found');
    }
    const found = this.records.find(
      (r) => r.email === input.email.trim().toLowerCase()
    );
    if (!found) return { found: false };
    return {
      found: true,
      registration: {
        rsvp_id: found.rsvpId,
        rsvp_reference: found.rsvpReference,
        voucher_code: found.voucherCode,
        primary_email: found.email,
        category_code: found.categoryCode,
        category_label: found.categoryCode,
        party_size: found.partySize,
        guests: [
          {
            attendeeId: 'att-1',
            fullName: found.primaryName,
            isPrimary: true,
          },
        ],
      },
    };
  }
}

test('Worker bundle excludes express, body-parser, raw-body, iconv-lite, node:crypto, and Buffer', () => {
  const workerEntry = fs.readFileSync(path.resolve(process.cwd(), 'worker.ts'), 'utf8');
  assert.doesNotMatch(workerEntry, /express|cloudflare:node|workerRouterCompat/);

  const workerPathModules = [
    'worker.ts',
    'server/config/runtimeConfig.ts',
    'server/durableObjects/AdminAuthState.ts',
    'server/http/responseUtils.ts',
    'server/handlers/rsvpHandlers.ts',
    'server/handlers/adminHandlers.ts',
    'server/worker/apiHandler.ts',
    'server/services/adminAuth.ts',
    'server/supabaseClient.ts',
    'server/services/supabaseAdminStore.ts',
  ];

  for (const relPath of workerPathModules) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /from ['"]express['"]|from ['"]node:crypto['"]|from ['"]node:http['"]|\bBuffer\./,
      `${relPath} must not import Express, Node HTTP, node:crypto, or Buffer`
    );
  }
});

test('Worker routing serves SPA assets via ASSETS binding, isolates /api/* 404s, enforces JSON limits/types, and applies CORS/security headers', async () => {
  const rsvpStore = new WorkerMockRsvpStore();
  let assetCalls = 0;

  const env: WorkerEnvBindings = {
    APP_URL: 'https://forever-queen-70th.foreverqueen.workers.dev',
    CORS_ALLOWED_ORIGINS:
      'https://forever-queen-70th.foreverqueen.workers.dev,https://forever-queen-invite.vercel.app',
    ASSETS: {
      async fetch(req: Request) {
        assetCalls += 1;
        return new Response(`<html>SPA:${new URL(req.url).pathname}</html>`, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  const worker = createWorkerFetchHandler({ rsvpStore });

  // 1. Non-API paths delegate to ASSETS and attach asset security headers
  const spaRes = await worker.fetch(
    new Request('https://forever-queen-70th.foreverqueen.workers.dev/rsvp'),
    env
  );
  assert.equal(spaRes.status, 200);
  assert.equal(assetCalls, 1);
  assert.equal(spaRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(
    spaRes.headers.get('referrer-policy'),
    'strict-origin-when-cross-origin'
  );
  assert.match(await spaRes.text(), /SPA:\/rsvp/);

  // 2. Unknown /api/* route MUST return 404 JSON and never hit ASSETS
  const unknownApiRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/nonexistent-endpoint'
    ),
    env
  );
  assert.equal(unknownApiRes.status, 404);
  assert.equal(assetCalls, 1);
  assert.equal(unknownApiRes.headers.get('cache-control'), 'no-store');
  assert.equal((await unknownApiRes.json()).ok, false);

  // 3. Removed eligibility endpoint returns 404 JSON
  const removedEligRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/eligibility',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ eventSlug: 'forever-queen-70th' }),
      }
    ),
    env
  );
  assert.equal(removedEligRes.status, 404);
  assert.equal(assetCalls, 1);

  // 4. Health check without SUPABASE_SECRET_KEY fails closed with 503 JSON
  const healthRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/health/supabase'
    ),
    env
  );
  assert.equal(healthRes.status, 503);
  assert.equal((await healthRes.json()).connected, false);

  // 5. CORS preflight allows allowlisted origin and blocks arbitrary origin (never *)
  const allowedPreflight = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/register',
      {
        method: 'OPTIONS',
        headers: { Origin: 'https://forever-queen-invite.vercel.app' },
      }
    ),
    env
  );
  assert.equal(allowedPreflight.status, 204);
  assert.equal(
    allowedPreflight.headers.get('access-control-allow-origin'),
    'https://forever-queen-invite.vercel.app'
  );

  const disallowedPreflight = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/register',
      {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.net' },
      }
    ),
    env
  );
  assert.equal(disallowedPreflight.status, 403);
  assert.equal(
    disallowedPreflight.headers.get('access-control-allow-origin'),
    null
  );

  // 6. Reject wrong content-type (415), malformed JSON (400), and >32KB UTF-8 payload (413)
  const wrongTypeRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/register',
      {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: '{}',
      }
    ),
    env
  );
  assert.equal(wrongTypeRes.status, 415);

  const badJsonRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/register',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"broken": ',
      }
    ),
    env
  );
  assert.equal(badJsonRes.status, 400);

  // Use multibyte UTF-8 characters so UTF-8 byte count > 32KB while string length < 32K
  const multibytePayload = JSON.stringify({
    eventSlug: 'forever-queen-70th',
    primaryName: '👑'.repeat(9000),
    email: 'queen@example.com',
    partySize: 1,
    categoryCode: 'family',
  });
  assert.ok(multibytePayload.length < 32768);
  assert.ok(new TextEncoder().encode(multibytePayload).byteLength > 32768);

  const oversizedRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/register',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: multibytePayload,
      }
    ),
    env
  );
  assert.equal(oversizedRes.status, 413);

  // 7. End-to-end public RSVP flow on Worker fetch
  const availRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/event/forever-queen-70th'
    ),
    env
  );
  assert.equal(availRes.status, 200);
  const availJson = await availRes.json();
  assert.equal(availJson.event.totalCapacity, 130);
  assert.equal(availJson.event.maxPartySize, 2);

  const registerRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/register',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          eventSlug: 'forever-queen-70th',
          primaryName: 'Grace Hopper',
          email: 'grace@example.com',
          partySize: 2,
          categoryCode: 'friend',
        }),
      }
    ),
    env
  );
  assert.equal(registerRes.status, 201);

  const lookupRes = await worker.fetch(
    new Request(
      'https://forever-queen-70th.foreverqueen.workers.dev/api/rsvp/lookup',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          eventSlug: 'forever-queen-70th',
          email: 'grace@example.com',
        }),
      }
    ),
    env
  );
  assert.equal(lookupRes.status, 200);
  assert.equal((await lookupRes.json()).found, true);
});

test('Multi-isolate Worker admin portal enforces Durable Object shared rate limiting, logout revocation, expiry, and full endpoint parity', async () => {
  const sharedNamespace = await createSqliteBackedAdminAuthNamespace();

  const eventId = '11111111-1111-4111-8111-111111111111';
  const zoneId = '22222222-2222-4222-8222-222222222222';
  const tableId = '33333333-3333-4333-8333-333333333333';
  const categoryId = '44444444-4444-4444-8444-444444444444';
  const seatId = '55555555-5555-4555-8555-555555555555';
  const rsvpId = '66666666-6666-4666-8666-666666666666';
  const attendeeId = '77777777-7777-4777-8777-777777777777';

  const rpcCalls: Array<{ rpcName: string; params: Record<string, unknown> }> = [];
  const adminStore: AdminStoreContract = {
    async listAdminEvents() {
      return [{ id: eventId, slug: 'forever-queen-70th', totalCapacity: 130 }];
    },
    async getEventAdminOverview(reqEventId: string) {
      return { event: { id: reqEventId }, metrics: { totalCapacity: 130 } } as never;
    },
    async callAdminRpc(rpcName: string, params: Record<string, unknown>) {
      rpcCalls.push({ rpcName, params });
      return { ok: true, rpcName, params };
    },
    async verifyVoucherByCodeOrToken(_reqEventId, voucherCode) {
      if (voucherCode === 'FQ-VALID') {
        return { voucherCode: 'FQ-VALID', status: 'active' };
      }
      return null;
    },
  };

  let clockMs = 1_760_000_000_000;

  // Deliberately omit ADMIN_SESSION_SECRET to also prove cluster_secrets DO sharing across isolates
  const baseEnv: WorkerEnvBindings = {
    ADMIN_PASSWORD: 'Queen70!WorkerSecretPass',
    ADMIN_AUTH_DO: sharedNamespace,
  };

  // Two completely separate Worker instances simulating isolated Cloudflare Worker instances
  const workerIsolateA = createWorkerFetchHandler({
    adminStore,
    get nowMs() {
      return clockMs;
    },
  });
  const workerIsolateB = createWorkerFetchHandler({
    adminStore,
    get nowMs() {
      return clockMs;
    },
  });

  // 1. Every protected admin endpoint rejects unauthenticated callers
  for (const [method, urlPath] of [
    ['GET', '/api/admin/me'],
    ['GET', '/api/admin/events'],
    ['POST', '/api/admin/events'],
    ['PATCH', `/api/admin/events/${eventId}`],
    ['DELETE', `/api/admin/events/${eventId}`],
    ['GET', `/api/admin/events/${eventId}/overview`],
    ['POST', `/api/admin/events/${eventId}/zones`],
    ['POST', `/api/admin/events/${eventId}/tables`],
    ['POST', `/api/admin/events/${eventId}/categories`],
    ['POST', `/api/admin/events/${eventId}/category-rules`],
    ['POST', `/api/admin/events/${eventId}/eligibility`],
    ['POST', `/api/admin/events/${eventId}/seats/${seatId}/block`],
    ['POST', `/api/admin/events/${eventId}/rsvps/${rsvpId}/reassign`],
    ['POST', `/api/admin/events/${eventId}/rsvps/${rsvpId}/cancel`],
    ['PATCH', `/api/admin/events/${eventId}/rsvps/${rsvpId}`],
    ['DELETE', `/api/admin/events/${eventId}/rsvps/${rsvpId}`],
    ['POST', `/api/admin/events/${eventId}/attendees/${attendeeId}/checkin`],
    ['POST', `/api/admin/events/${eventId}/attendees/${attendeeId}/undo-checkin`],
    ['GET', `/api/admin/events/${eventId}/vouchers/verify?voucherCode=FQ-VALID`],
    ['POST', '/api/admin/logout'],
  ] as const) {
    const res = await workerIsolateA.fetch(
      new Request(`https://forever-queen-70th.foreverqueen.workers.dev${urlPath}`, {
        method,
      }),
      baseEnv
    );
    assert.equal(res.status, 401, `${method} ${urlPath} must return 401`);
  }

  // 2. Shared Durable Object rate limiting across isolates A -> B, using trusted CF-Connecting-IP
  for (let i = 1; i <= 4; i++) {
    const badRes = await workerIsolateA.fetch(
      new Request('https://forever-queen-70th.foreverqueen.workers.dev/api/admin/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cf-connecting-ip': '203.0.113.77',
          'x-forwarded-for': `198.51.100.${i}`, // spoofed header must not bypass limit
        },
        body: JSON.stringify({ password: `wrong-${i}` }),
      }),
      baseEnv
    );
    assert.equal(badRes.status, 401);
  }

  // 5th failed attempt hits Isolate B and immediately triggers cluster-wide lockout (429)
  const fifthBadOnB = await workerIsolateB.fetch(
    new Request('https://forever-queen-70th.foreverqueen.workers.dev/api/admin/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': '203.0.113.77',
        'x-forwarded-for': '198.51.100.250',
      },
      body: JSON.stringify({ password: 'wrong-5' }),
    }),
    baseEnv
  );
  assert.equal(fifthBadOnB.status, 429);
  assert.ok(fifthBadOnB.headers.get('retry-after'));
  assert.equal((await fifthBadOnB.json()).errorCode, 'RATE_LIMITED');

  // Even Isolate A blocks the real password while locked out
  const lockedOnA = await workerIsolateA.fetch(
    new Request('https://forever-queen-70th.foreverqueen.workers.dev/api/admin/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': '203.0.113.77',
      },
      body: JSON.stringify({ password: 'Queen70!WorkerSecretPass' }),
    }),
    baseEnv
  );
  assert.equal(lockedOnA.status, 429);

  // Advance clock past 15-minute lockout -> login succeeds on Isolate A
  clockMs += 16 * 60 * 1000;
  const loginRes = await workerIsolateA.fetch(
    new Request('https://forever-queen-70th.foreverqueen.workers.dev/api/admin/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': '203.0.113.77',
      },
      body: JSON.stringify({ password: 'Queen70!WorkerSecretPass' }),
    }),
    baseEnv
  );
  assert.equal(loginRes.status, 200);
  const { accessToken } = (await loginRes.json()) as { accessToken: string };
  assert.ok(accessToken.length > 20);

  // 3. Token issued on Isolate A works on Isolate B across all admin routes
  const authHeaders = {
    authorization: `Bearer ${accessToken}`,
    'content-type': 'application/json',
  };

  const routeChecks: Array<{
    method: string;
    path: string;
    body?: unknown;
    expectedStatus: number;
    expectedRpc?: string;
  }> = [
    { method: 'GET', path: '/api/admin/me', expectedStatus: 200 },
    { method: 'GET', path: '/api/admin/events', expectedStatus: 200 },
    {
      method: 'POST',
      path: '/api/admin/events',
      body: { slug: 'vip-dinner', name: 'VIP Dinner', totalCapacity: 50 },
      expectedStatus: 201,
      expectedRpc: 'create_event',
    },
    {
      method: 'PATCH',
      path: `/api/admin/events/${eventId}`,
      body: { totalCapacity: 130, rsvpOpen: true },
      expectedStatus: 200,
      expectedRpc: 'update_event_configuration',
    },
    {
      method: 'DELETE',
      path: `/api/admin/events/${eventId}`,
      expectedStatus: 200,
      expectedRpc: 'delete_unused_draft_event',
    },
    {
      method: 'GET',
      path: `/api/admin/events/${eventId}/overview`,
      expectedStatus: 200,
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/zones`,
      body: { name: 'Royal Hall', slug: 'royal-hall' },
      expectedStatus: 200,
      expectedRpc: 'upsert_seating_zone',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/tables`,
      body: { zoneId, tableCode: 'T1', label: 'Table 1', capacity: 10 },
      expectedStatus: 200,
      expectedRpc: 'upsert_seating_table_and_sync_seats',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/categories`,
      body: { code: 'family', label: 'Family' },
      expectedStatus: 200,
      expectedRpc: 'upsert_relationship_category',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/category-rules`,
      body: { ruleType: 'zone', categoryId, zoneId },
      expectedStatus: 200,
      expectedRpc: 'set_category_zone_rule',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/category-rules`,
      body: { ruleType: 'table', categoryId, tableId },
      expectedStatus: 200,
      expectedRpc: 'set_category_table_rule',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/eligibility`,
      body: { guestName: 'Chief Guest', maxAllowedGuests: 2 },
      expectedStatus: 200,
      expectedRpc: 'upsert_invitation_eligibility',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/seats/${seatId}/block`,
      body: { block: true },
      expectedStatus: 200,
      expectedRpc: 'toggle_seat_block',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/rsvps/${rsvpId}/reassign`,
      body: { targetSeatIds: [seatId] },
      expectedStatus: 200,
      expectedRpc: 'reassign_rsvp_seats',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/rsvps/${rsvpId}/cancel`,
      expectedStatus: 200,
      expectedRpc: 'cancel_rsvp',
    },
    {
      method: 'PATCH',
      path: `/api/admin/events/${eventId}/rsvps/${rsvpId}`,
      body: {
        primaryName: 'Queen Mother Guest',
        email: 'guest@example.com',
        partySize: 2,
        categoryCode: 'family',
        companionName: 'Companion Guest',
      },
      expectedStatus: 200,
      expectedRpc: 'admin_update_rsvp_details',
    },
    {
      method: 'DELETE',
      path: `/api/admin/events/${eventId}/rsvps/${rsvpId}`,
      expectedStatus: 200,
      expectedRpc: 'admin_delete_rsvp',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/attendees/${attendeeId}/checkin`,
      expectedStatus: 200,
      expectedRpc: 'checkin_attendee',
    },
    {
      method: 'POST',
      path: `/api/admin/events/${eventId}/attendees/${attendeeId}/undo-checkin`,
      expectedStatus: 200,
      expectedRpc: 'undo_attendee_checkin',
    },
    {
      method: 'GET',
      path: `/api/admin/events/${eventId}/vouchers/verify?voucherCode=FQ-VALID`,
      expectedStatus: 200,
    },
  ];

  for (const check of routeChecks) {
    const res = await workerIsolateB.fetch(
      new Request(
        `https://forever-queen-70th.foreverqueen.workers.dev${check.path}`,
        {
          method: check.method,
          headers: authHeaders,
          body: check.body ? JSON.stringify(check.body) : undefined,
        }
      ),
      baseEnv
    );
    assert.equal(
      res.status,
      check.expectedStatus,
      `${check.method} ${check.path} expected ${check.expectedStatus}, got ${res.status}`
    );
    if (check.expectedRpc) {
      assert.equal(rpcCalls.at(-1)?.rpcName, check.expectedRpc);
    }
  }

  // 4. Logout on Isolate A immediately revokes session on Isolate B
  const logoutRes = await workerIsolateA.fetch(
    new Request('https://forever-queen-70th.foreverqueen.workers.dev/api/admin/logout', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
    }),
    baseEnv
  );
  assert.equal(logoutRes.status, 200);

  const afterLogoutOnB = await workerIsolateB.fetch(
    new Request('https://forever-queen-70th.foreverqueen.workers.dev/api/admin/me', {
      headers: { authorization: `Bearer ${accessToken}` },
    }),
    baseEnv
  );
  assert.equal(afterLogoutOnB.status, 401);
  assert.match((await afterLogoutOnB.json()).error, /signed out/i);

  // 5. Expired token is rejected cleanly by Worker
  const expiredToken = await issueAdminSessionTokenAsync({
    ttlSeconds: 5,
    nowMs: clockMs - 60_000,
    config: {
      supabaseUrl: '',
      supabasePublishableKey: '',
      supabaseSecretKey: '',
      adminPassword: 'Queen70!WorkerSecretPass',
      adminSessionSecret: '',
      appUrl: '',
      corsAllowedOrigins: [],
    },
    sharedStore: {
      checkLoginRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      recordLoginFailure: async () => ({ locked: false, retryAfterSeconds: 0 }),
      resetLoginRateLimit: async () => {},
      revokeSessionToken: async () => {},
      isSessionTokenRevoked: async () => false,
      getFallbackSigningSecret: async () => {
        const res = await sharedNamespace
          .get(sharedNamespace.idFromName('forever-queen-admin-auth-v1'))
          .fetch('https://admin-auth-do.internal/signing-secret', {
            method: 'POST',
            body: '{}',
          });
        return ((await res.json()) as { secretHex: string }).secretHex;
      },
    },
  });

  const expiredRes = await workerIsolateB.fetch(
    new Request('https://forever-queen-70th.foreverqueen.workers.dev/api/admin/events', {
      headers: { authorization: `Bearer ${expiredToken.accessToken}` },
    }),
    baseEnv
  );
  assert.equal(expiredRes.status, 401);
  assert.match((await expiredRes.json()).error, /expired/i);
});
