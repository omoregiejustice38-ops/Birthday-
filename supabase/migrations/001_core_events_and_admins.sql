-- Forever Queen Stage 2 — Migration 001
-- Core multi-event configuration, administrator identity, event permissions, and append-only audit log.
-- Strictly preserves cross-event isolation and historical retention (ON DELETE RESTRICT).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Events
CREATE TABLE IF NOT EXISTS public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  description text NOT NULL DEFAULT '',
  event_type text NOT NULL DEFAULT 'celebration',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'completed', 'archived')),
  total_capacity integer NOT NULL CHECK (total_capacity > 0),
  max_party_size integer NOT NULL DEFAULT 2 CHECK (max_party_size BETWEEN 1 AND 10),
  starts_at timestamptz NULL,
  venue_name text NULL,
  venue_address text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_events_status ON public.events (status);

-- 2. Event Settings (1:1 per event)
CREATE TABLE IF NOT EXISTS public.event_settings (
  event_id uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE RESTRICT,
  allow_split_party_fallback boolean NOT NULL DEFAULT false,
  require_consecutive_for_multi_seat boolean NOT NULL DEFAULT true,
  require_invitation_eligibility boolean NOT NULL DEFAULT true,
  voucher_prefix text NOT NULL DEFAULT 'FQ' CHECK (voucher_prefix ~ '^[A-Z0-9]{2,8}$'),
  rsvp_open boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Global Admin Accounts (mapped to Supabase Auth UID when signed in)
CREATE TABLE IF NOT EXISTS public.admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE NULL,
  email text NOT NULL,
  email_normalized text GENERATED ALWAYS AS (lower(btrim(email))) STORED UNIQUE,
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) > 0),
  is_super_admin boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Event-Scoped Admin Permissions
CREATE TABLE IF NOT EXISTS public.event_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  admin_user_id uuid NOT NULL REFERENCES public.admin_users(id) ON DELETE RESTRICT,
  role text NOT NULL DEFAULT 'manager' CHECK (role IN ('owner', 'manager', 'checkin_staff')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, admin_user_id)
);

CREATE INDEX IF NOT EXISTS idx_event_admins_admin_user ON public.event_admins (admin_user_id);

-- 5. Append-Only Admin Audit Logs
-- event_id uses non-deferrable ON DELETE SET NULL strictly for controlled unused draft deletion,
-- while event_id_snapshot and event_slug_snapshot permanently retain event identity.
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NULL REFERENCES public.events(id) ON DELETE SET NULL,
  event_id_snapshot uuid NULL,
  event_slug_snapshot text NULL,
  admin_user_id uuid NULL REFERENCES public.admin_users(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (char_length(btrim(action)) > 0),
  entity_type text NOT NULL CHECK (char_length(btrim(entity_type)) > 0),
  entity_id uuid NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_event_created
  ON public.admin_audit_logs (event_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_snapshot_created
  ON public.admin_audit_logs (event_id_snapshot, created_at DESC);
