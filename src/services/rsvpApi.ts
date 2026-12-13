export const FOREVER_QUEEN_EVENT_SLUG = 'forever-queen-70th';

export type EventStatus = 'draft' | 'published' | 'completed' | 'archived';
export type SeatStatus = 'available' | 'reserved' | 'blocked';
export type RsvpStatus = 'confirmed' | 'cancelled';
export type VoucherStatus =
  | 'active'
  | 'partially_checked_in'
  | 'checked_in'
  | 'void';

export interface PublicEventAvailability {
  ok: true;
  event: {
    id: string;
    slug: string;
    name: string;
    description: string;
    eventType: string;
    status: EventStatus;
    totalCapacity: number;
    maxPartySize: number;
    startsAt: string | null;
    venueName: string | null;
    venueAddress: string | null;
  };
  rsvpOpen: boolean;
}

export interface VoucherGuestSeat {
  attendeeId: string;
  fullName: string | null;
  isPrimary: boolean;
  checkedIn: boolean;
  checkedInAt: string | null;
  seatId: string | null;
  seatNumber: number | null;
  seatLabel: string | null;
  tableCode: string | null;
  tableLabel: string | null;
  zoneName: string | null;
}

export interface VoucherRegistration {
  voucher_id: string;
  event_id: string;
  event_slug: string;
  event_name: string;
  rsvp_id: string;
  rsvp_reference: string;
  rsvp_status: RsvpStatus;
  primary_email: string;
  party_size: number;
  category_code: string | null;
  category_label: string | null;
  voucher_code: string;
  verification_token: string;
  voucher_status: VoucherStatus;
  issued_at: string;
  guests: VoucherGuestSeat[];
}

export interface RsvpRegisterPayload {
  eventSlug: string;
  primaryName: string;
  email: string;
  phone?: string;
  partySize: number;
  companionName?: string;
  categoryCode: string;
}

export interface RsvpRegisterResponse {
  ok: boolean;
  error?: string;
  errorCode?: string;
  rsvpReference?: string;
  voucherCode?: string;
  maxPartySize?: number;
  remainingCapacity?: number;
  registration?: VoucherRegistration;
}

export interface RsvpLookupResponse {
  found: boolean;
  registration?: VoucherRegistration;
}

export interface AdminPrincipal {
  id: string | null;
  role?: 'host_admin';
  fullName: string;
  isSuperAdmin: boolean;
}

export interface AdminLoginResponse {
  ok: true;
  accessToken: string;
  expiresAt: number | null;
  expiresInSeconds?: number;
  admin: AdminPrincipal;
}

export interface AdminEventRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  event_type: string;
  status: EventStatus;
  total_capacity: number;
  max_party_size: number;
  starts_at: string | null;
  venue_name: string | null;
  venue_address: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminEventSettingsRow {
  event_id: string;
  allow_split_party_fallback: boolean;
  require_consecutive_for_multi_seat: boolean;
  require_invitation_eligibility: boolean;
  voucher_prefix: string;
  rsvp_open: boolean;
  updated_at: string;
}

export interface AdminCategoryBreakdownItem {
  categoryId: string;
  code: string;
  label: string;
  submissions: number;
  attendees: number;
  checkedIn: number;
}

export interface AdminOverviewMetrics {
  totalCapacity: number;
  remainingCapacity: number;
  configuredActiveTableCapacity: number;
  unconfiguredCapacity: number;
  reservedSeats: number;
  availableSeats: number;
  blockedSeats: number;
  confirmedRsvps: number;
  totalRegisteredGuests: number;
  soloRsvps: number;
  withCompanionRsvps: number;
  totalCompanionAttendees: number;
  checkedInAttendees: number;
  awaitingCheckinAttendees: number;
  cancelledRsvps: number;
  categoryBreakdown: AdminCategoryBreakdownItem[];
}

export interface AdminSeatingZone {
  id: string;
  event_id: string;
  name: string;
  slug: string;
  description: string;
  sort_order: number;
  is_active: boolean;
}

export interface AdminSeatingTable {
  id: string;
  event_id: string;
  zone_id: string;
  table_code: string;
  label: string;
  capacity: number;
  sort_order: number;
  is_active: boolean;
}

export interface AdminSeatRow {
  id: string;
  event_id: string;
  table_id: string;
  seat_number: number;
  seat_label: string;
  status: SeatStatus;
  block_reason: 'manual_admin' | 'table_inactive' | null;
  rsvp_id: string | null;
  attendee_id: string | null;
  assigned_at: string | null;
}

export interface AdminRelationshipCategory {
  id: string;
  event_id: string;
  code: string;
  label: string;
  sort_order: number;
  is_active: boolean;
}

export interface AdminCategoryZoneRule {
  id: string;
  event_id: string;
  category_id: string;
  zone_id: string;
  priority: number;
}

export interface AdminCategoryTableRule {
  id: string;
  event_id: string;
  category_id: string;
  table_id: string;
  priority: number;
}

export interface AdminEligibilityRecord {
  id: string;
  event_id: string;
  invitation_code: string;
  guest_name: string;
  email: string | null;
  phone: string | null;
  category_id: string | null;
  max_allowed_guests: number;
  is_eligible: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface AdminRsvpRow {
  id: string;
  event_id: string;
  eligibility_id: string | null;
  category_id: string | null;
  rsvp_reference: string;
  primary_email: string;
  primary_phone: string | null;
  party_size: number;
  status: RsvpStatus;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAttendeeRow {
  id: string;
  event_id: string;
  rsvp_id: string;
  full_name: string | null;
  is_primary: boolean;
  checked_in: boolean;
  checked_in_at: string | null;
  checked_in_by: string | null;
  created_at: string;
}

export interface AdminEventOverview {
  ok: true;
  event: AdminEventRow;
  settings: AdminEventSettingsRow | null;
  metrics: AdminOverviewMetrics;
  zones: AdminSeatingZone[];
  tables: AdminSeatingTable[];
  seats: AdminSeatRow[];
  categories: AdminRelationshipCategory[];
  categoryZoneRules?: AdminCategoryZoneRule[];
  categoryTableRules?: AdminCategoryTableRule[];
  eligibilityRecords: AdminEligibilityRecord[];
  rsvps: AdminRsvpRow[];
  attendees: AdminAttendeeRow[];
  vouchers: VoucherRegistration[];
}

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly payload: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    payload: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.payload = payload;
  }
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { error: text };
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  allowStatuses: number[] = []
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  const data = await parseJsonSafe(res);
  if (!res.ok && !allowStatuses.includes(res.status)) {
    const message =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed with status ${res.status}.`;
    throw new ApiRequestError(message, res.status, data);
  }
  return data as unknown as T;
}

function authHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

// --- Public Guest RSVP APIs ---

export function fetchPublicEventAvailability(
  slug: string = FOREVER_QUEEN_EVENT_SLUG
): Promise<PublicEventAvailability> {
  return requestJson<PublicEventAvailability>(
    `/api/rsvp/event/${encodeURIComponent(slug)}`,
    { method: 'GET' }
  );
}

export function registerGuestRsvpApi(
  payload: RsvpRegisterPayload
): Promise<RsvpRegisterResponse> {
  return requestJson<RsvpRegisterResponse>(
    '/api/rsvp/register',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    [400, 403, 409]
  );
}

export function lookupGuestRsvpApi(payload: {
  eventSlug?: string;
  email: string;
  rsvpReference?: string;
}): Promise<RsvpLookupResponse> {
  return requestJson<RsvpLookupResponse>('/api/rsvp/lookup', {
    method: 'POST',
    body: JSON.stringify({
      eventSlug: payload.eventSlug ?? FOREVER_QUEEN_EVENT_SLUG,
      email: payload.email,
      rsvpReference: payload.rsvpReference || undefined,
    }),
  });
}

// --- Admin Portal APIs (Bearer session token strictly kept in memory by caller) ---

export function fetchAdminAuthStatusApi(): Promise<{
  ok: true;
  passwordConfigured: boolean;
}> {
  return requestJson<{
    ok: true;
    passwordConfigured: boolean;
  }>('/api/admin/auth-status', { method: 'GET' });
}

export function adminLoginApi(password: string): Promise<AdminLoginResponse> {
  return requestJson<AdminLoginResponse>('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export function adminLogoutApi(token: string): Promise<{ ok: true }> {
  return requestJson<{ ok: true }>('/api/admin/logout', {
    method: 'POST',
    headers: authHeader(token),
    body: JSON.stringify({}),
  });
}

export function fetchAdminEventsApi(
  token: string
): Promise<{ ok: true; events: AdminEventRow[] }> {
  return requestJson<{ ok: true; events: AdminEventRow[] }>(
    '/api/admin/events',
    {
      method: 'GET',
      headers: authHeader(token),
    }
  );
}

export function fetchAdminOverviewApi(
  token: string,
  eventId: string
): Promise<AdminEventOverview> {
  return requestJson<AdminEventOverview>(
    `/api/admin/events/${encodeURIComponent(eventId)}/overview`,
    {
      method: 'GET',
      headers: authHeader(token),
    }
  );
}

export function createAdminEventApi(
  token: string,
  payload: {
    slug: string;
    name: string;
    totalCapacity: number;
    maxPartySize?: number;
    eventType?: string;
    description?: string;
    status?: EventStatus;
  }
) {
  return requestJson<{ ok: true; event: AdminEventRow }>('/api/admin/events', {
    method: 'POST',
    headers: authHeader(token),
    body: JSON.stringify(payload),
  });
}

export function updateAdminEventConfigApi(
  token: string,
  eventId: string,
  payload: {
    name?: string | null;
    status?: EventStatus | null;
    totalCapacity?: number | null;
    maxPartySize?: number | null;
    rsvpOpen?: boolean | null;
    requireInvitationEligibility?: boolean | null;
  }
) {
  return requestJson<{ ok: true; event: AdminEventRow }>(
    `/api/admin/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }
  );
}

export function upsertSeatingZoneApi(
  token: string,
  eventId: string,
  payload: {
    zoneId?: string | null;
    name?: string;
    slug?: string;
    description?: string;
    sortOrder?: number;
    isActive?: boolean;
  }
) {
  return requestJson<{ ok: true; zone: AdminSeatingZone }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/zones`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }
  );
}

export function upsertSeatingTableApi(
  token: string,
  eventId: string,
  payload: {
    tableId?: string | null;
    zoneId?: string | null;
    tableCode?: string | null;
    label?: string | null;
    capacity?: number | null;
    sortOrder?: number;
    isActive?: boolean;
  }
) {
  return requestJson<{ ok: true; table: AdminSeatingTable }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/tables`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }
  );
}

export function upsertRelationshipCategoryApi(
  token: string,
  eventId: string,
  payload: {
    code: string;
    label: string;
    sortOrder?: number;
    isActive?: boolean;
  }
) {
  return requestJson<{ ok: true; category: AdminRelationshipCategory }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/categories`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }
  );
}

export function setCategoryRuleApi(
  token: string,
  eventId: string,
  payload: {
    ruleType: 'zone' | 'table';
    categoryId: string;
    zoneId?: string;
    tableId?: string;
    priority?: number;
    enabled?: boolean;
  }
) {
  return requestJson<{ ok: boolean }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/category-rules`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }
  );
}

export function upsertEligibilityRecordApi(
  token: string,
  eventId: string,
  payload: {
    eligibilityId?: string | null;
    invitationCode?: string | null;
    guestName?: string | null;
    email?: string | null;
    phone?: string | null;
    categoryId?: string | null;
    maxAllowedGuests?: number;
    isEligible?: boolean;
    notes?: string;
  }
) {
  return requestJson<{ ok: true; record: AdminEligibilityRecord }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/eligibility`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }
  );
}

export function toggleSeatBlockApi(
  token: string,
  eventId: string,
  seatId: string,
  block: boolean
) {
  return requestJson<{ ok: true; seat: AdminSeatRow }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/seats/${encodeURIComponent(seatId)}/block`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify({ block }),
    }
  );
}

export function reassignRsvpSeatsApi(
  token: string,
  eventId: string,
  rsvpId: string,
  targetSeatIds: string[]
) {
  return requestJson<{ ok: true; registration: VoucherRegistration }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/rsvps/${encodeURIComponent(rsvpId)}/reassign`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify({ targetSeatIds }),
    }
  );
}

export function cancelRsvpApi(
  token: string,
  eventId: string,
  rsvpId: string
) {
  return requestJson<{ ok: boolean; alreadyCancelled?: boolean }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/rsvps/${encodeURIComponent(rsvpId)}/cancel`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify({}),
    }
  );
}

export function updateAdminRsvpApi(
  token: string,
  eventId: string,
  rsvpId: string,
  payload: {
    primaryName: string;
    email: string;
    phone?: string | null;
    categoryCode?: string | null;
    partySize: number;
    companionName?: string | null;
  }
) {
  return requestJson<{ ok: boolean; registration?: VoucherRegistration }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/rsvps/${encodeURIComponent(rsvpId)}`,
    {
      method: 'PATCH',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }
  );
}

export function deleteAdminRsvpApi(
  token: string,
  eventId: string,
  rsvpId: string
) {
  return requestJson<{ ok: boolean; deletedRsvpId?: string }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/rsvps/${encodeURIComponent(rsvpId)}`,
    {
      method: 'DELETE',
      headers: authHeader(token),
    }
  );
}

export function checkinAttendeeApi(
  token: string,
  eventId: string,
  attendeeId: string
) {
  return requestJson<{ ok: boolean; attendeeId: string; rsvpId: string }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/attendees/${encodeURIComponent(attendeeId)}/checkin`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify({}),
    }
  );
}

export function undoCheckinAttendeeApi(
  token: string,
  eventId: string,
  attendeeId: string
) {
  return requestJson<{ ok: boolean; attendeeId: string; rsvpId: string }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/attendees/${encodeURIComponent(attendeeId)}/undo-checkin`,
    {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify({}),
    }
  );
}

export function verifyVoucherAdminApi(
  token: string,
  eventId: string,
  query: { voucherCode?: string; verificationToken?: string }
): Promise<{ ok: true; voucher: VoucherRegistration }> {
  const params = new URLSearchParams();
  if (query.voucherCode) params.set('voucherCode', query.voucherCode);
  if (query.verificationToken) {
    params.set('verificationToken', query.verificationToken);
  }
  return requestJson<{ ok: true; voucher: VoucherRegistration }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/vouchers/verify?${params.toString()}`,
    {
      method: 'GET',
      headers: authHeader(token),
    }
  );
}
