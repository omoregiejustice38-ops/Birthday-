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
  id: string;
  authUserId: string;
  email: string;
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
  requireInvitationEligibility: boolean;
  configuredSeatCount: number;
  reservedSeatCount: number;
  availableSingleSeatCount: number;
  hasConsecutivePairAvailable: boolean;
  categories?: Array<{ code: string; label: string }>;
}

export interface EligibilityValidationInput {
  eventSlug: string;
  email?: string;
  invitationCode?: string;
}

export interface RsvpSubmissionInput {
  eventSlug: string;
  primaryName: string;
  email?: string;
  phone?: string;
  partySize: number;
  companionName?: string;
  invitationCode?: string;
  categoryCode?: string;
}

export interface RsvpLookupInput {
  eventSlug: string;
  email: string;
  rsvpReference?: string;
}

export interface SeatAllocationResult {
  ok: boolean;
  errorCode?: string;
  singleSeatsAvailable?: boolean;
  availableSingleSeatCount?: number;
  rsvpReference?: string;
  voucherCode?: string;
  maxPartySize?: number;
  maxAllowedGuests?: number;
  registration?: Record<string, unknown>;
}
