-- Forever Queen Stage 2 — Migration 003
-- Invitation eligibility records, RSVP registrations, guest/attendee records,
-- individual/assigned seats, voucher records, and live voucher view.
-- No email OTP, magic-link, or email-reminder tables are included.

-- 1. Invitation Eligibility Records (managed by admins for direct guest eligibility checks)
CREATE TABLE IF NOT EXISTS public.invitation_eligibility (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  invitation_code text NOT NULL CHECK (invitation_code ~ '^[A-Z0-9-]{4,32}$'),
  guest_name text NOT NULL CHECK (char_length(btrim(guest_name)) > 0),
  guest_name_normalized text GENERATED ALWAYS AS (
    lower(regexp_replace(btrim(guest_name), '\s+', ' ', 'g'))
  ) STORED,
  email text NULL,
  email_normalized text GENERATED ALWAYS AS (
    NULLIF(lower(btrim(COALESCE(email, ''))), '')
  ) STORED,
  phone text NULL,
  category_id uuid NULL,
  max_allowed_guests integer NOT NULL DEFAULT 2 CHECK (max_allowed_guests BETWEEN 1 AND 10),
  is_eligible boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  UNIQUE (event_id, invitation_code),
  CONSTRAINT fk_invitation_eligibility_category
    FOREIGN KEY (event_id, category_id)
    REFERENCES public.relationship_categories(event_id, id)
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invitation_eligibility_event_email
  ON public.invitation_eligibility (event_id, email_normalized)
  WHERE email_normalized IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invitation_eligibility_event_name
  ON public.invitation_eligibility (event_id, guest_name_normalized);

-- 2. RSVP Registrations
CREATE TABLE IF NOT EXISTS public.rsvps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  eligibility_id uuid NULL,
  category_id uuid NULL,
  rsvp_reference text NOT NULL CHECK (char_length(btrim(rsvp_reference)) >= 6),
  primary_email text NOT NULL CHECK (primary_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  email_normalized text GENERATED ALWAYS AS (lower(btrim(primary_email))) STORED,
  primary_phone text NULL,
  party_size integer NOT NULL CHECK (party_size >= 1),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  cancelled_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  UNIQUE (event_id, rsvp_reference),
  CONSTRAINT fk_rsvps_eligibility
    FOREIGN KEY (event_id, eligibility_id)
    REFERENCES public.invitation_eligibility(event_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_rsvps_category
    FOREIGN KEY (event_id, category_id)
    REFERENCES public.relationship_categories(event_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_rsvps_cancelled_at
    CHECK (
      (status = 'confirmed' AND cancelled_at IS NULL) OR
      (status = 'cancelled' AND cancelled_at IS NOT NULL)
    )
);

-- Prevent duplicate active confirmations for the same email or invitation record within an event,
-- while preserving cancelled RSVP history cleanly.
CREATE UNIQUE INDEX IF NOT EXISTS uq_rsvps_event_confirmed_email
  ON public.rsvps (event_id, email_normalized)
  WHERE status = 'confirmed';

CREATE UNIQUE INDEX IF NOT EXISTS uq_rsvps_event_confirmed_eligibility
  ON public.rsvps (event_id, eligibility_id)
  WHERE status = 'confirmed' AND eligibility_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rsvps_event_status_created
  ON public.rsvps (event_id, status, created_at DESC);

-- 3. Guest Records (individual attendees per RSVP)
CREATE TABLE IF NOT EXISTS public.attendees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  rsvp_id uuid NOT NULL,
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) > 0),
  is_primary boolean NOT NULL DEFAULT false,
  checked_in boolean NOT NULL DEFAULT false,
  checked_in_at timestamptz NULL,
  checked_in_by uuid NULL REFERENCES public.admin_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  UNIQUE (event_id, rsvp_id, id),
  CONSTRAINT fk_attendees_rsvp
    FOREIGN KEY (event_id, rsvp_id)
    REFERENCES public.rsvps(event_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_attendees_checkin_consistency
    CHECK (
      (checked_in = false AND checked_in_at IS NULL) OR
      (checked_in = true AND checked_in_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_attendees_one_primary_per_rsvp
  ON public.attendees (rsvp_id)
  WHERE is_primary = true;

CREATE INDEX IF NOT EXISTS idx_attendees_event_rsvp
  ON public.attendees (event_id, rsvp_id);

-- 4. Individual Seats & Assigned Seats
CREATE TABLE IF NOT EXISTS public.seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  table_id uuid NOT NULL,
  seat_number integer NOT NULL CHECK (seat_number > 0),
  seat_label text NOT NULL CHECK (char_length(btrim(seat_label)) > 0),
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'blocked')),
  block_reason text NULL CHECK (block_reason IN ('manual_admin', 'table_inactive')),
  rsvp_id uuid NULL,
  attendee_id uuid NULL,
  assigned_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  UNIQUE (table_id, seat_number),
  CONSTRAINT uq_seats_event_seat_label
    UNIQUE (event_id, seat_label) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT uq_seats_attendee_id
    UNIQUE (attendee_id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT fk_seats_table
    FOREIGN KEY (event_id, table_id)
    REFERENCES public.seating_tables(event_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_seats_attendee_same_rsvp
    FOREIGN KEY (event_id, rsvp_id, attendee_id)
    REFERENCES public.attendees(event_id, rsvp_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_seats_state_consistency
    CHECK (
      (status = 'reserved' AND rsvp_id IS NOT NULL AND attendee_id IS NOT NULL AND assigned_at IS NOT NULL AND block_reason IS NULL) OR
      (status = 'available' AND rsvp_id IS NULL AND attendee_id IS NULL AND assigned_at IS NULL AND block_reason IS NULL) OR
      (status = 'blocked' AND rsvp_id IS NULL AND attendee_id IS NULL AND assigned_at IS NULL AND block_reason IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_seats_event_status_table_num
  ON public.seats (event_id, status, table_id, seat_number);

CREATE INDEX IF NOT EXISTS idx_seats_rsvp
  ON public.seats (event_id, rsvp_id)
  WHERE rsvp_id IS NOT NULL;

-- 5. Voucher Records
CREATE TABLE IF NOT EXISTS public.vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  rsvp_id uuid NOT NULL,
  voucher_code text NOT NULL UNIQUE,
  verification_token text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'partially_checked_in', 'checked_in', 'void')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  UNIQUE (event_id, rsvp_id),
  CONSTRAINT fk_vouchers_rsvp
    FOREIGN KEY (event_id, rsvp_id)
    REFERENCES public.rsvps(event_id, id)
    ON DELETE RESTRICT
);

-- 6. Live Voucher Details View (always reflects current seat reassignments & check-in state)
CREATE OR REPLACE VIEW public.voucher_details_view AS
SELECT
  v.id AS voucher_id,
  v.event_id,
  e.slug AS event_slug,
  e.name AS event_name,
  v.rsvp_id,
  r.rsvp_reference,
  r.status AS rsvp_status,
  r.primary_email,
  r.party_size,
  rc.code AS category_code,
  rc.label AS category_label,
  v.voucher_code,
  v.verification_token,
  v.status AS voucher_status,
  v.issued_at,
  COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'attendeeId', a.id,
        'fullName', a.full_name,
        'isPrimary', a.is_primary,
        'checkedIn', a.checked_in,
        'checkedInAt', a.checked_in_at,
        'seatId', s.id,
        'seatNumber', s.seat_number,
        'seatLabel', s.seat_label,
        'tableCode', st.table_code,
        'tableLabel', st.label,
        'zoneName', sz.name
      )
      ORDER BY a.is_primary DESC, s.seat_number ASC NULLS LAST, a.created_at ASC
    ),
    '[]'::jsonb
  ) AS guests
FROM public.vouchers v
JOIN public.events e ON e.id = v.event_id
JOIN public.rsvps r ON r.event_id = v.event_id AND r.id = v.rsvp_id
LEFT JOIN public.relationship_categories rc ON rc.event_id = r.event_id AND rc.id = r.category_id
LEFT JOIN public.attendees a ON a.event_id = r.event_id AND a.rsvp_id = r.id
LEFT JOIN public.seats s ON s.event_id = a.event_id AND s.attendee_id = a.id
LEFT JOIN public.seating_tables st ON st.event_id = s.event_id AND st.id = s.table_id
LEFT JOIN public.seating_zones sz ON sz.event_id = st.event_id AND sz.id = st.zone_id
GROUP BY
  v.id,
  v.event_id,
  e.slug,
  e.name,
  v.rsvp_id,
  r.rsvp_reference,
  r.status,
  r.primary_email,
  r.party_size,
  rc.code,
  rc.label,
  v.voucher_code,
  v.verification_token,
  v.status,
  v.issued_at;
