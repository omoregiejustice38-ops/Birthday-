export type EventStatus = 'draft' | 'published' | 'completed' | 'archived';
export type AdminEventRole = 'owner' | 'manager' | 'checkin_staff';
export type SeatStatus = 'available' | 'reserved' | 'blocked';
export type SeatBlockReason = 'manual_admin' | 'table_inactive' | null;
export type RsvpStatus = 'confirmed' | 'cancelled';
export type VoucherStatus =
  | 'active'
  | 'partially_checked_in'
  | 'checked_in'
  | 'void';

export interface AdminPrincipal {
  id: string | null;
  role: 'host_admin';
  fullName: string;
  isSuperAdmin: boolean;
}

export interface EventSummary {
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
}

export interface PublicEventAvailability {
  event: EventSummary;
  rsvpOpen: boolean;
}

export interface RsvpSubmissionInput {
  eventSlug: string;
  primaryName: string;
  email: string;
  phone?: string;
  partySize: number;
  companionName?: string;
  categoryCode: string;
}

export interface RsvpLookupInput {
  eventSlug: string;
  email: string;
  rsvpReference?: string;
}

export interface SeatAllocationResult {
  ok: boolean;
  errorCode?: string;
  rsvpReference?: string;
  voucherCode?: string;
  maxPartySize?: number;
  remainingCapacity?: number;
  registration?: Record<string, unknown>;
}
