import type { SupabaseClient } from '@supabase/supabase-js';
import { getServiceRoleSupabaseClient } from '../supabaseClient.ts';
import type {
  EligibilityValidationInput,
  PublicEventAvailability,
  RsvpLookupInput,
  RsvpSubmissionInput,
  SeatAllocationResult,
} from '../types/rsvp.ts';

export class ServiceConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServiceConfigurationError';
  }
}

export class ResourceNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResourceNotFoundError';
  }
}

export class DomainOperationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'DomainOperationError';
    this.statusCode = statusCode;
  }
}

export function requireServiceRoleClient(
  overrideClient?: SupabaseClient | null
): SupabaseClient {
  const client = overrideClient ?? getServiceRoleSupabaseClient();
  if (!client) {
    throw new ServiceConfigurationError(
      'Server secret key (SUPABASE_SECRET_KEY) is not configured. Privileged database operations are unavailable.'
    );
  }
  return client;
}

export class SupabaseRsvpAndAdminStore {
  private readonly overrideClient?: SupabaseClient | null;

  constructor(overrideClient?: SupabaseClient | null) {
    this.overrideClient = overrideClient;
  }

  private getClient(): SupabaseClient {
    return requireServiceRoleClient(this.overrideClient);
  }

  async resolvePublishedEventBySlug(slug: string) {
    const client = this.getClient();
    const normalizedSlug = slug.trim().toLowerCase();

    const { data: event, error } = await client
      .from('events')
      .select(
        'id, slug, name, description, event_type, status, total_capacity, max_party_size, starts_at, venue_name, venue_address'
      )
      .eq('slug', normalizedSlug)
      .eq('status', 'published')
      .maybeSingle();

    if (error) {
      throw new DomainOperationError(error.message, 500);
    }
    if (!event) {
      throw new ResourceNotFoundError(`Published event "${normalizedSlug}" not found.`);
    }

    return event;
  }

  async getPublicEventAvailability(
    slug: string
  ): Promise<PublicEventAvailability> {
    const client = this.getClient();
    const event = await this.resolvePublishedEventBySlug(slug);

    const [{ data: settings }, { data: seats, error: seatsErr }, { data: categories, error: categoriesErr }] =
      await Promise.all([
        client
          .from('event_settings')
          .select('rsvp_open, require_invitation_eligibility')
          .eq('event_id', event.id)
          .maybeSingle(),
        client
          .from('seats')
          .select('table_id, seat_number, status')
          .eq('event_id', event.id),
        client
          .from('relationship_categories')
          .select('code, label')
          .eq('event_id', event.id)
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
      ]);

    if (seatsErr) throw new DomainOperationError(seatsErr.message, 500);
    if (categoriesErr) throw new DomainOperationError(categoriesErr.message, 500);

    const seatRows = seats ?? [];
    const availableByTable = new Map<string, number[]>();
    let reservedSeatCount = 0;
    let availableSingleSeatCount = 0;

    for (const row of seatRows) {
      if (row.status === 'reserved') {
        reservedSeatCount += 1;
      } else if (row.status === 'available') {
        availableSingleSeatCount += 1;
        const list = availableByTable.get(row.table_id) ?? [];
        list.push(row.seat_number);
        availableByTable.set(row.table_id, list);
      }
    }

    let hasConsecutivePairAvailable = false;
    for (const numbers of availableByTable.values()) {
      numbers.sort((a, b) => a - b);
      for (let i = 1; i < numbers.length; i += 1) {
        if (numbers[i] === numbers[i - 1] + 1) {
          hasConsecutivePairAvailable = true;
          break;
        }
      }
      if (hasConsecutivePairAvailable) {
        break;
      }
    }

    return {
      event: {
        id: event.id,
        slug: event.slug,
        name: event.name,
        description: event.description,
        eventType: event.event_type,
        status: event.status,
        totalCapacity: event.total_capacity,
        maxPartySize: event.max_party_size,
        startsAt: event.starts_at,
        venueName: event.venue_name,
        venueAddress: event.venue_address,
      },
      rsvpOpen: settings?.rsvp_open ?? true,
      requireInvitationEligibility:
        settings?.require_invitation_eligibility ?? true,
      configuredSeatCount: seatRows.length,
      reservedSeatCount,
      availableSingleSeatCount,
      hasConsecutivePairAvailable,
      categories: (categories ?? []).map((category) => ({ code: category.code, label: category.label })),
    };
  }

  async validateEligibility(input: EligibilityValidationInput) {
    const client = this.getClient();
    const event = await this.resolvePublishedEventBySlug(input.eventSlug);

    const { data, error } = await client.rpc('validate_guest_eligibility', {
      p_event_id: event.id,
      p_email: input.email?.trim() || null,
      p_invitation_code: input.invitationCode?.trim() || null,
    });

    if (error) {
      throw new DomainOperationError(error.message, 400);
    }

    return data;
  }

  async createRsvpWithSeatAllocation(
    input: RsvpSubmissionInput
  ): Promise<SeatAllocationResult> {
    const client = this.getClient();
    const event = await this.resolvePublishedEventBySlug(input.eventSlug);

    const { data, error } = await client.rpc(
      'create_rsvp_with_seat_allocation',
      {
        p_event_id: event.id,
        p_primary_name: input.primaryName.trim(),
        p_email: input.email?.trim() || null,
        p_phone: input.phone?.trim() || null,
        p_party_size: input.partySize,
        p_companion_name: input.companionName?.trim() || null,
        p_invitation_code: input.invitationCode?.trim() || null,
        p_category_code: input.categoryCode?.trim() || null,
      }
    );

    if (error) {
      throw new DomainOperationError(error.message, 400);
    }

    return data as SeatAllocationResult;
  }

  async lookupGuestRsvp(input: RsvpLookupInput) {
    const client = this.getClient();
    const event = await this.resolvePublishedEventBySlug(input.eventSlug);

    const { data, error } = await client.rpc('lookup_guest_rsvp', {
      p_event_id: event.id,
      p_email: input.email?.trim() || null,
      p_rsvp_reference: input.rsvpReference?.trim() || null,
    });

    if (error) {
      throw new DomainOperationError(error.message, 400);
    }

    return data;
  }

  // --- Admin operations (caller already authenticated & authorized via requireAdminAuth) ---

  async listAdminEvents(adminId: string, isSuperAdmin: boolean) {
    const client = this.getClient();

    if (isSuperAdmin) {
      const { data, error } = await client
        .from('events')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw new DomainOperationError(error.message, 500);
      return data ?? [];
    }

    const { data: memberships, error: memErr } = await client
      .from('event_admins')
      .select('event_id, role')
      .eq('admin_user_id', adminId);

    if (memErr) throw new DomainOperationError(memErr.message, 500);
    const eventIds = (memberships ?? []).map((m) => m.event_id);
    if (eventIds.length === 0) return [];

    const { data: events, error: evErr } = await client
      .from('events')
      .select('*')
      .in('id', eventIds)
      .order('created_at', { ascending: false });

    if (evErr) throw new DomainOperationError(evErr.message, 500);
    return events ?? [];
  }

  async getEventAdminOverview(eventId: string) {
    const client = this.getClient();

    const [
      eventRes,
      settingsRes,
      zonesRes,
      tablesRes,
      seatsRes,
      categoriesRes,
      eligibilityRes,
      rsvpsRes,
      attendeesRes,
      vouchersRes,
    ] = await Promise.all([
      client.from('events').select('*').eq('id', eventId).maybeSingle(),
      client
        .from('event_settings')
        .select('*')
        .eq('event_id', eventId)
        .maybeSingle(),
      client
        .from('seating_zones')
        .select('*')
        .eq('event_id', eventId)
        .order('sort_order', { ascending: true }),
      client
        .from('seating_tables')
        .select('*')
        .eq('event_id', eventId)
        .order('sort_order', { ascending: true }),
      client
        .from('seats')
        .select('*')
        .eq('event_id', eventId)
        .order('seat_number', { ascending: true }),
      client
        .from('relationship_categories')
        .select('*')
        .eq('event_id', eventId)
        .order('sort_order', { ascending: true }),
      client
        .from('invitation_eligibility')
        .select('*')
        .eq('event_id', eventId)
        .order('created_at', { ascending: false }),
      client
        .from('rsvps')
        .select('*')
        .eq('event_id', eventId)
        .order('created_at', { ascending: false }),
      client
        .from('attendees')
        .select('*')
        .eq('event_id', eventId)
        .order('created_at', { ascending: true }),
      client
        .from('voucher_details_view')
        .select('*')
        .eq('event_id', eventId)
        .order('issued_at', { ascending: false }),
    ]);

    if (eventRes.error) throw new DomainOperationError(eventRes.error.message, 500);
    if (!eventRes.data) throw new ResourceNotFoundError('Event not found.');

    const seats = seatsRes.data ?? [];
    const tables = tablesRes.data ?? [];
    const rsvps = rsvpsRes.data ?? [];

    const activeTableCapacity = tables
      .filter((t) => t.is_active)
      .reduce((sum, t) => sum + Number(t.capacity ?? 0), 0);

    const metrics = {
      totalCapacity: eventRes.data.total_capacity,
      configuredActiveTableCapacity: activeTableCapacity,
      unconfiguredCapacity: Math.max(
        0,
        Number(eventRes.data.total_capacity) - activeTableCapacity
      ),
      reservedSeats: seats.filter((s) => s.status === 'reserved').length,
      availableSeats: seats.filter((s) => s.status === 'available').length,
      blockedSeats: seats.filter((s) => s.status === 'blocked').length,
      confirmedRsvps: rsvps.filter((r) => r.status === 'confirmed').length,
      cancelledRsvps: rsvps.filter((r) => r.status === 'cancelled').length,
    };

    return {
      event: eventRes.data,
      settings: settingsRes.data,
      metrics,
      zones: zonesRes.data ?? [],
      tables,
      seats,
      categories: categoriesRes.data ?? [],
      eligibilityRecords: eligibilityRes.data ?? [],
      rsvps,
      attendees: attendeesRes.data ?? [],
      vouchers: vouchersRes.data ?? [],
    };
  }

  async callAdminRpc(rpcName: string, params: Record<string, unknown>) {
    const client = this.getClient();
    const { data, error } = await client.rpc(rpcName, params);
    if (error) {
      throw new DomainOperationError(error.message, 400);
    }
    return data;
  }

  async verifyVoucherByCodeOrToken(
    eventId: string,
    voucherCode?: string,
    verificationToken?: string
  ) {
    const client = this.getClient();
    let query = client
      .from('voucher_details_view')
      .select('*')
      .eq('event_id', eventId);

    if (voucherCode) {
      query = query.eq('voucher_code', voucherCode.trim().toUpperCase());
    }
    if (verificationToken) {
      query = query.eq('verification_token', verificationToken.trim());
    }

    const { data, error } = await query.maybeSingle();
    if (error) throw new DomainOperationError(error.message, 500);
    return data;
  }
}

export const defaultRsvpAdminStore = new SupabaseRsvpAndAdminStore();
