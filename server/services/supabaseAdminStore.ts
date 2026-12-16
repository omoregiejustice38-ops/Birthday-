import type { SupabaseClient } from '@supabase/supabase-js';
import type { ServerRuntimeConfig } from '../config/runtimeConfig.ts';
import { getServiceRoleSupabaseClient } from '../supabaseClient.ts';
import type {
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
  overrideClient?: SupabaseClient | null,
  config?: ServerRuntimeConfig
): SupabaseClient {
  const client =
    overrideClient !== undefined
      ? overrideClient
      : getServiceRoleSupabaseClient(config);
  if (!client) {
    throw new ServiceConfigurationError(
      'Server secret key (SUPABASE_SECRET_KEY) is not configured. Privileged database operations are unavailable.'
    );
  }
  return client;
}

function isSupabaseClientLike(value: unknown): value is SupabaseClient {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'from' in value &&
      typeof (value as SupabaseClient).from === 'function'
  );
}

export class SupabaseRsvpAndAdminStore {
  private readonly overrideClient?: SupabaseClient | null;
  private readonly config?: ServerRuntimeConfig;

  constructor(
    clientOrConfig?: SupabaseClient | ServerRuntimeConfig | null
  ) {
    if (clientOrConfig === null) {
      this.overrideClient = null;
    } else if (isSupabaseClientLike(clientOrConfig)) {
      this.overrideClient = clientOrConfig;
    } else if (clientOrConfig) {
      this.config = clientOrConfig;
    }
  }

  private getClient(): SupabaseClient {
    return requireServiceRoleClient(this.overrideClient, this.config);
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

    const { data: settings, error: settingsErr } = await client
      .from('event_settings')
      .select('rsvp_open')
      .eq('event_id', event.id)
      .maybeSingle();

    if (settingsErr) {
      throw new DomainOperationError(settingsErr.message, 500);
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
        maxPartySize: Math.min(2, Math.max(1, Number(event.max_party_size ?? 2))),
        startsAt: event.starts_at,
        venueName: event.venue_name,
        venueAddress: event.venue_address,
      },
      rsvpOpen: settings?.rsvp_open ?? true,
    };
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
        p_email: input.email.trim(),
        p_phone: input.phone?.trim() || null,
        p_party_size: input.partySize,
        p_companion_name: input.companionName?.trim() || null,
        p_invitation_code: null,
        p_category_code: input.categoryCode.trim().toLowerCase(),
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
      p_email: input.email.trim(),
      p_rsvp_reference: input.rsvpReference?.trim() || null,
    });

    if (error) {
      throw new DomainOperationError(error.message, 400);
    }

    return data;
  }

  // --- Admin operations (caller already authenticated & authorized via requireAdminAuth) ---

  async listAdminEvents(adminId: string | null, isSuperAdmin: boolean) {
    const client = this.getClient();

    if (isSuperAdmin || !adminId) {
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
      categoryZoneRulesRes,
      categoryTableRulesRes,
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
        .from('category_zone_rules')
        .select('*')
        .eq('event_id', eventId)
        .order('priority', { ascending: true }),
      client
        .from('category_table_rules')
        .select('*')
        .eq('event_id', eventId)
        .order('priority', { ascending: true }),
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
    const attendees = attendeesRes.data ?? [];
    const categories = categoriesRes.data ?? [];

    const activeTableCapacity = tables
      .filter((t) => t.is_active)
      .reduce((sum, t) => sum + Number(t.capacity ?? 0), 0);

    const confirmedList = rsvps.filter((r) => r.status === 'confirmed');
    const confirmedRsvpIds = new Set(confirmedList.map((r) => r.id));
    const confirmedAttendees = attendees.filter((a) =>
      confirmedRsvpIds.has(a.rsvp_id)
    );

    const totalRegisteredGuests = confirmedList.reduce(
      (sum, r) => sum + Number(r.party_size ?? 0),
      0
    );
    const soloRsvps = confirmedList.filter(
      (r) => Number(r.party_size) === 1
    ).length;
    const withCompanionRsvps = confirmedList.filter(
      (r) => Number(r.party_size) === 2
    ).length;
    const totalCompanionAttendees = confirmedAttendees.filter(
      (a) => !a.is_primary
    ).length;
    const checkedInAttendees = confirmedAttendees.filter(
      (a) => a.checked_in
    ).length;
    const awaitingCheckinAttendees = Math.max(
      0,
      totalRegisteredGuests - checkedInAttendees
    );
    const totalCapacity = Number(eventRes.data.total_capacity ?? 0);
    const remainingCapacity = Math.max(0, totalCapacity - totalRegisteredGuests);

    const checkedInByRsvpId = new Map<string, number>();
    for (const att of confirmedAttendees) {
      if (att.checked_in) {
        checkedInByRsvpId.set(
          att.rsvp_id,
          (checkedInByRsvpId.get(att.rsvp_id) ?? 0) + 1
        );
      }
    }

    const categoryBreakdown = categories
      .filter((c) => c.is_active)
      .map((cat) => {
        const matching = confirmedList.filter((r) => r.category_id === cat.id);
        return {
          categoryId: cat.id as string,
          code: cat.code as string,
          label: cat.label as string,
          submissions: matching.length,
          attendees: matching.reduce(
            (sum, r) => sum + Number(r.party_size ?? 0),
            0
          ),
          checkedIn: matching.reduce(
            (sum, r) => sum + (checkedInByRsvpId.get(r.id) ?? 0),
            0
          ),
        };
      });

    const unassignedRsvps = confirmedList.filter((r) => !r.category_id);
    if (unassignedRsvps.length > 0) {
      categoryBreakdown.push({
        categoryId: 'unassigned',
        code: 'unassigned',
        label: 'Unspecified',
        submissions: unassignedRsvps.length,
        attendees: unassignedRsvps.reduce(
          (sum, r) => sum + Number(r.party_size ?? 0),
          0
        ),
        checkedIn: unassignedRsvps.reduce(
          (sum, r) => sum + (checkedInByRsvpId.get(r.id) ?? 0),
          0
        ),
      });
    }

    const metrics = {
      totalCapacity,
      remainingCapacity,
      configuredActiveTableCapacity: activeTableCapacity,
      unconfiguredCapacity: Math.max(0, totalCapacity - activeTableCapacity),
      reservedSeats: seats.filter((s) => s.status === 'reserved').length,
      availableSeats: seats.filter((s) => s.status === 'available').length,
      blockedSeats: seats.filter((s) => s.status === 'blocked').length,
      confirmedRsvps: confirmedList.length,
      totalRegisteredGuests,
      soloRsvps,
      withCompanionRsvps,
      totalCompanionAttendees,
      checkedInAttendees,
      awaitingCheckinAttendees,
      cancelledRsvps: rsvps.filter((r) => r.status === 'cancelled').length,
      categoryBreakdown,
    };

    return {
      event: eventRes.data,
      settings: settingsRes.data,
      metrics,
      zones: zonesRes.data ?? [],
      tables,
      seats,
      categories,
      categoryZoneRules: categoryZoneRulesRes.data ?? [],
      categoryTableRules: categoryTableRulesRes.data ?? [],
      eligibilityRecords: eligibilityRes.data ?? [],
      rsvps,
      attendees,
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
