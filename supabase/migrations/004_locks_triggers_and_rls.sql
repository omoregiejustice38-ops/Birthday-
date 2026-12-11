-- Forever Queen Stage 2 — Migration 004
-- Advisory lock helpers, assert-only lock guards, audit-log immutability,
-- capacity & attendee integrity triggers, Row Level Security, and privilege hardening.

-- 1. Canonical 64-bit Advisory Lock Helpers
-- hashtextextended produces a 64-bit signed hash (collision approx P ≈ n(n-1)/2^65).
-- Every mutation uses this single key derivation so collisions serialize safely without cross-event mixing.
CREATE OR REPLACE FUNCTION public.event_lock_key(p_event_id uuid)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT pg_catalog.hashtextextended('event_lock:' || p_event_id::text, 0);
$$;

CREATE OR REPLACE FUNCTION public.acquire_event_lock(p_event_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_event_id IS NULL THEN
    RAISE EXCEPTION 'event_id is required to acquire event lock';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(public.event_lock_key(p_event_id));
END;
$$;

-- Exact pg_locks inspection for single-bigint pg_advisory_xact_lock(bigint)
-- (classid = upper 32 bits as unsigned oid, objid = lower 32 bits as unsigned oid, objsubid = 1)
CREATE OR REPLACE FUNCTION public.has_event_lock(p_event_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key     bigint;
  v_classid oid;
  v_objid   oid;
  v_db_oid  oid;
BEGIN
  IF p_event_id IS NULL THEN
    RETURN false;
  END IF;

  v_key     := public.event_lock_key(p_event_id);
  v_classid := ((v_key >> 32) & 4294967295::bigint)::oid;
  v_objid   := (v_key & 4294967295::bigint)::oid;

  SELECT d.oid
  INTO v_db_oid
  FROM pg_catalog.pg_database d
  WHERE d.datname = pg_catalog.current_database();

  RETURN EXISTS (
    SELECT 1
    FROM pg_catalog.pg_locks l
    WHERE l.pid = pg_catalog.pg_backend_pid()
      AND l.locktype = 'advisory'
      AND l.database = v_db_oid
      AND l.classid = v_classid
      AND l.objid = v_objid
      AND l.objsubid = 1
      AND l.mode = 'ExclusiveLock'
      AND l.granted = true
  );
END;
$$;

-- 2. Consolidated Assert-Only Guard for `events`
CREATE OR REPLACE FUNCTION public.guard_events_before_dml()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_max_existing_party integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.id IS NULL OR NOT public.has_event_lock(NEW.id) THEN
      RAISE EXCEPTION 'Event advisory lock must be acquired before inserting event';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'events.id is immutable';
    END IF;
    IF NOT public.has_event_lock(OLD.id) THEN
      RAISE EXCEPTION 'Event advisory lock must be acquired before updating event %', OLD.id;
    END IF;
    IF NEW.max_party_size < OLD.max_party_size THEN
      SELECT COALESCE(MAX(r.party_size), 0)
      INTO v_max_existing_party
      FROM public.rsvps r
      WHERE r.event_id = OLD.id
        AND r.status = 'confirmed';

      IF v_max_existing_party > NEW.max_party_size THEN
        RAISE EXCEPTION 'Cannot reduce max_party_size below existing confirmed RSVP party_size (%)', v_max_existing_party;
      END IF;
    END IF;
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
  END IF;

  -- DELETE
  IF NOT public.has_event_lock(OLD.id) THEN
    RAISE EXCEPTION 'Event advisory lock must be acquired before deleting event %', OLD.id;
  END IF;

  IF OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'Only unused draft events may be deleted; event % has status %', OLD.id, OLD.status;
  END IF;

  IF pg_catalog.current_setting('app.deleting_draft_event_id', true) IS DISTINCT FROM OLD.id::text THEN
    RAISE EXCEPTION 'Events can only be deleted via delete_unused_draft_event';
  END IF;

  IF EXISTS (SELECT 1 FROM public.rsvps r WHERE r.event_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.attendees a WHERE a.event_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.vouchers v WHERE v.event_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot delete event % because guest or voucher history exists', OLD.id;
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_00_guard_events_dml ON public.events;
CREATE TRIGGER trg_00_guard_events_dml
  BEFORE INSERT OR UPDATE OR DELETE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_events_before_dml();

-- 3. Assert-Only Guard for Event-Scoped Child Tables (enforces lock + immutable event_id)
CREATE OR REPLACE FUNCTION public.guard_event_child_before_dml()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.event_id IS NULL OR NOT public.has_event_lock(NEW.event_id) THEN
      RAISE EXCEPTION 'Event advisory lock must be acquired before inserting into %', TG_TABLE_NAME;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.event_id IS DISTINCT FROM OLD.event_id THEN
      RAISE EXCEPTION 'event_id is immutable on % and rows cannot move across events', TG_TABLE_NAME;
    END IF;
    IF NOT public.has_event_lock(OLD.event_id) THEN
      RAISE EXCEPTION 'Event advisory lock must be acquired before updating % for event %', TG_TABLE_NAME, OLD.event_id;
    END IF;
    RETURN NEW;
  END IF;

  -- DELETE
  IF NOT public.has_event_lock(OLD.event_id) THEN
    RAISE EXCEPTION 'Event advisory lock must be acquired before deleting from % for event %', TG_TABLE_NAME, OLD.event_id;
  END IF;
  RETURN OLD;
END;
$$;

DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'event_settings',
    'event_admins',
    'seating_zones',
    'seating_tables',
    'relationship_categories',
    'category_table_rules',
    'category_zone_rules',
    'invitation_eligibility',
    'rsvps',
    'attendees',
    'seats',
    'vouchers'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_00_guard_event_child_dml ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_00_guard_event_child_dml BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_event_child_before_dml()',
      v_table
    );
  END LOOP;
END;
$$;

-- 4. Consolidated Audit-Log Guard (lock check + snapshot population + append-only immutability)
CREATE OR REPLACE FUNCTION public.guard_admin_audit_logs_before_dml()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_slug text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.event_id IS NOT NULL THEN
      IF NOT public.has_event_lock(NEW.event_id) THEN
        RAISE EXCEPTION 'Event advisory lock must be acquired before recording audit entry for event %', NEW.event_id;
      END IF;

      SELECT e.slug INTO v_slug
      FROM public.events e
      WHERE e.id = NEW.event_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Referenced event % does not exist for audit log insert', NEW.event_id;
      END IF;

      NEW.event_id_snapshot := NEW.event_id;
      NEW.event_slug_snapshot := v_slug;
    ELSE
      NEW.event_id_snapshot := NULL;
      NEW.event_slug_snapshot := NULL;
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Permit ONLY the internal non-deferrable ON DELETE SET NULL RI update during draft deletion
    IF OLD.event_id IS NOT NULL
       AND NEW.event_id IS NULL
       AND public.has_event_lock(OLD.event_id)
       AND pg_catalog.current_setting('app.deleting_draft_event_id', true) = OLD.event_id::text
       AND NOT EXISTS (SELECT 1 FROM public.events e WHERE e.id = OLD.event_id)
       AND NEW.id IS NOT DISTINCT FROM OLD.id
       AND NEW.event_id_snapshot IS NOT DISTINCT FROM OLD.event_id_snapshot
       AND NEW.event_slug_snapshot IS NOT DISTINCT FROM OLD.event_slug_snapshot
       AND NEW.admin_user_id IS NOT DISTINCT FROM OLD.admin_user_id
       AND NEW.action IS NOT DISTINCT FROM OLD.action
       AND NEW.entity_type IS NOT DISTINCT FROM OLD.entity_type
       AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
       AND NEW.details IS NOT DISTINCT FROM OLD.details
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'admin_audit_logs are append-only and immutable';
  END IF;

  -- DELETE
  RAISE EXCEPTION 'admin_audit_logs are append-only and cannot be deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_00_guard_admin_audit_logs_dml ON public.admin_audit_logs;
CREATE TRIGGER trg_00_guard_admin_audit_logs_dml
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_admin_audit_logs_before_dml();

-- 5. Deferred Commit Integrity Triggers
CREATE OR REPLACE FUNCTION public.enforce_event_capacity_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_id          uuid;
  v_total_capacity    integer;
  v_active_table_cap  integer;
  v_reserved_seats    integer;
BEGIN
  v_event_id := CASE
    WHEN TG_TABLE_NAME = 'events' THEN COALESCE(NEW.id, OLD.id)
    ELSE COALESCE(NEW.event_id, OLD.event_id)
  END;

  IF v_event_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT e.total_capacity
  INTO v_total_capacity
  FROM public.events e
  WHERE e.id = v_event_id;

  -- If the draft event was deleted in this transaction, nothing remains to validate.
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(st.capacity), 0)
  INTO v_active_table_cap
  FROM public.seating_tables st
  WHERE st.event_id = v_event_id
    AND st.is_active = true;

  IF v_active_table_cap > v_total_capacity THEN
    RAISE EXCEPTION 'Configured active table capacity (%) exceeds event total_capacity (%)', v_active_table_cap, v_total_capacity;
  END IF;

  SELECT COUNT(*)
  INTO v_reserved_seats
  FROM public.seats s
  WHERE s.event_id = v_event_id
    AND s.status = 'reserved';

  IF v_reserved_seats > v_total_capacity THEN
    RAISE EXCEPTION 'Reserved seats (%) exceed event total_capacity (%)', v_reserved_seats, v_total_capacity;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_90_enforce_event_capacity_events ON public.events;
CREATE CONSTRAINT TRIGGER trg_90_enforce_event_capacity_events
  AFTER INSERT OR UPDATE ON public.events
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_capacity_limits();

DROP TRIGGER IF EXISTS trg_90_enforce_event_capacity_tables ON public.seating_tables;
CREATE CONSTRAINT TRIGGER trg_90_enforce_event_capacity_tables
  AFTER INSERT OR UPDATE OR DELETE ON public.seating_tables
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_capacity_limits();

DROP TRIGGER IF EXISTS trg_90_enforce_event_capacity_seats ON public.seats;
CREATE CONSTRAINT TRIGGER trg_90_enforce_event_capacity_seats
  AFTER INSERT OR UPDATE OR DELETE ON public.seats
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_capacity_limits();

CREATE OR REPLACE FUNCTION public.enforce_rsvp_attendee_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rsvp_id       uuid;
  v_rsvp          public.rsvps%ROWTYPE;
  v_attendee_cnt  integer;
  v_primary_cnt   integer;
BEGIN
  v_rsvp_id := CASE
    WHEN TG_TABLE_NAME = 'rsvps' THEN COALESCE(NEW.id, OLD.id)
    ELSE COALESCE(NEW.rsvp_id, OLD.rsvp_id)
  END;

  IF v_rsvp_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_rsvp
  FROM public.rsvps r
  WHERE r.id = v_rsvp_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_rsvp.status = 'confirmed' THEN
    SELECT
      COUNT(*),
      COUNT(*) FILTER (WHERE a.is_primary = true)
    INTO v_attendee_cnt, v_primary_cnt
    FROM public.attendees a
    WHERE a.rsvp_id = v_rsvp.id;

    IF v_attendee_cnt <> v_rsvp.party_size THEN
      RAISE EXCEPTION 'Confirmed RSVP % requires % attendees, found %', v_rsvp.id, v_rsvp.party_size, v_attendee_cnt;
    END IF;

    IF v_primary_cnt <> 1 THEN
      RAISE EXCEPTION 'Confirmed RSVP % requires exactly 1 primary attendee, found %', v_rsvp.id, v_primary_cnt;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_90_enforce_rsvp_integrity_rsvps ON public.rsvps;
CREATE CONSTRAINT TRIGGER trg_90_enforce_rsvp_integrity_rsvps
  AFTER INSERT OR UPDATE ON public.rsvps
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_rsvp_attendee_integrity();

DROP TRIGGER IF EXISTS trg_90_enforce_rsvp_integrity_attendees ON public.attendees;
CREATE CONSTRAINT TRIGGER trg_90_enforce_rsvp_integrity_attendees
  AFTER INSERT OR UPDATE OR DELETE ON public.attendees
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_rsvp_attendee_integrity();

-- 6. Row Level Security (RLS)
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'events',
    'event_settings',
    'admin_users',
    'event_admins',
    'admin_audit_logs',
    'seating_zones',
    'seating_tables',
    'relationship_categories',
    'category_zone_rules',
    'category_table_rules',
    'invitation_eligibility',
    'rsvps',
    'attendees',
    'seats',
    'vouchers'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
  END LOOP;
END;
$$;

-- Helper used inside RLS policies to check authenticated admin authorization without recursion
CREATE OR REPLACE FUNCTION public.is_event_admin(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    LEFT JOIN public.event_admins ea
      ON ea.admin_user_id = au.id
     AND ea.event_id = p_event_id
    WHERE au.auth_user_id = auth.uid()
      AND au.is_active = true
      AND (au.is_super_admin = true OR ea.id IS NOT NULL)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.auth_user_id = auth.uid()
      AND au.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.auth_user_id = auth.uid()
      AND au.is_active = true
      AND au.is_super_admin = true
  );
$$;

-- Published event metadata is readable for invitation routing; private guest data is never exposed publicly.
DROP POLICY IF EXISTS events_public_read ON public.events;
CREATE POLICY events_public_read
  ON public.events
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published' OR public.is_event_admin(id));

DROP POLICY IF EXISTS event_settings_admin_read ON public.event_settings;
CREATE POLICY event_settings_admin_read
  ON public.event_settings
  FOR SELECT
  TO authenticated
  USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS admin_users_self_or_super_read ON public.admin_users;
CREATE POLICY admin_users_self_or_super_read
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (
    auth_user_id = auth.uid()
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS event_admins_admin_read ON public.event_admins;
CREATE POLICY event_admins_admin_read
  ON public.event_admins
  FOR SELECT
  TO authenticated
  USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS admin_audit_logs_admin_read ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_admin_read
  ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    CASE
      WHEN event_id IS NOT NULL THEN public.is_event_admin(event_id)
      ELSE public.is_super_admin()
    END
  );

-- Seating structure & categories readable by admins only via direct table queries (public receives sanitized capacity summary via server API)
DROP POLICY IF EXISTS seating_zones_admin_read ON public.seating_zones;
CREATE POLICY seating_zones_admin_read ON public.seating_zones
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS seating_tables_admin_read ON public.seating_tables;
CREATE POLICY seating_tables_admin_read ON public.seating_tables
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS relationship_categories_admin_read ON public.relationship_categories;
CREATE POLICY relationship_categories_admin_read ON public.relationship_categories
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS category_zone_rules_admin_read ON public.category_zone_rules;
CREATE POLICY category_zone_rules_admin_read ON public.category_zone_rules
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS category_table_rules_admin_read ON public.category_table_rules;
CREATE POLICY category_table_rules_admin_read ON public.category_table_rules
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

-- Private guest, invitation, RSVP, seat-assignment, and voucher tables: strict admin-only direct SELECT; zero anon/guest exposure.
DROP POLICY IF EXISTS invitation_eligibility_admin_read ON public.invitation_eligibility;
CREATE POLICY invitation_eligibility_admin_read ON public.invitation_eligibility
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS rsvps_admin_read ON public.rsvps;
CREATE POLICY rsvps_admin_read ON public.rsvps
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS attendees_admin_read ON public.attendees;
CREATE POLICY attendees_admin_read ON public.attendees
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS seats_admin_read ON public.seats;
CREATE POLICY seats_admin_read ON public.seats
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

DROP POLICY IF EXISTS vouchers_admin_read ON public.vouchers;
CREATE POLICY vouchers_admin_read ON public.vouchers
  FOR SELECT TO authenticated USING (public.is_event_admin(event_id));

-- 7. Privilege Hardening
-- RLS alone does not block service_role (BYPASSRLS). Revoke ALL table privileges from PUBLIC/anon/authenticated
-- first, revoke ALL write DML from service_role, and grant SELECT only on the exact roles/tables required.
REVOKE ALL ON TABLE
  public.events,
  public.event_settings,
  public.admin_users,
  public.event_admins,
  public.admin_audit_logs,
  public.seating_zones,
  public.seating_tables,
  public.relationship_categories,
  public.category_zone_rules,
  public.category_table_rules,
  public.invitation_eligibility,
  public.rsvps,
  public.attendees,
  public.seats,
  public.vouchers
FROM PUBLIC, anon, authenticated;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE
  public.events,
  public.event_settings,
  public.admin_users,
  public.event_admins,
  public.admin_audit_logs,
  public.seating_zones,
  public.seating_tables,
  public.relationship_categories,
  public.category_zone_rules,
  public.category_table_rules,
  public.invitation_eligibility,
  public.rsvps,
  public.attendees,
  public.seats,
  public.vouchers
FROM service_role;

-- Explicit SELECT for service_role across operational/audit tables and live voucher view
GRANT SELECT ON TABLE
  public.events,
  public.event_settings,
  public.admin_users,
  public.event_admins,
  public.admin_audit_logs,
  public.seating_zones,
  public.seating_tables,
  public.relationship_categories,
  public.category_zone_rules,
  public.category_table_rules,
  public.invitation_eligibility,
  public.rsvps,
  public.attendees,
  public.seats,
  public.vouchers
TO service_role;

-- anon may read only published event metadata (via events_public_read RLS)
GRANT SELECT ON TABLE public.events TO anon, authenticated;

-- authenticated admins may read admin/event-scoped tables strictly under RLS policies
GRANT SELECT ON TABLE
  public.event_settings,
  public.admin_users,
  public.event_admins,
  public.admin_audit_logs,
  public.seating_zones,
  public.seating_tables,
  public.relationship_categories,
  public.category_zone_rules,
  public.category_table_rules,
  public.invitation_eligibility,
  public.rsvps,
  public.attendees,
  public.seats,
  public.vouchers
TO authenticated;

REVOKE ALL ON TABLE public.voucher_details_view FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.voucher_details_view TO service_role;

-- Revoke public execution of internal lock, guard, and trigger helpers
REVOKE ALL ON FUNCTION public.event_lock_key(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.acquire_event_lock(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.has_event_lock(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_events_before_dml() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_event_child_before_dml() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_admin_audit_logs_before_dml() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_event_capacity_limits() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_rsvp_attendee_integrity() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_event_admin(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_event_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;
