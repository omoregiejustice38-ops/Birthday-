-- Forever Queen Stage 2 — Migration 009
-- Admin dashboard completion RPCs:
-- 1. Atomic one-time first-administrator bootstrap (`bootstrap_first_admin`), locked once any active admin exists.
-- 2. Host edit/correction of RSVP & guest details (`admin_update_rsvp_details`), enforcing event capacity and optional companion name.
-- 3. Permanent removal of duplicate/invalid RSVP records (`admin_delete_rsvp`) with immutable audit trail.

-- 1. One-Time First-Administrator Bootstrap RPC
CREATE OR REPLACE FUNCTION public.bootstrap_first_admin(
  p_auth_user_id uuid,
  p_email text,
  p_full_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm_email  text := lower(btrim(COALESCE(p_email, '')));
  v_clean_name  text := btrim(COALESCE(p_full_name, ''));
  v_admin       public.admin_users%ROWTYPE;
  v_event       record;
BEGIN
  IF p_auth_user_id IS NULL OR v_norm_email = '' OR v_clean_name = '' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'INVALID_BOOTSTRAP_INPUT',
      'error', 'Valid auth user ID, email, and full name are required.'
    );
  END IF;

  -- Global bootstrap serialization lock so concurrent setup requests cannot race
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('forever_queen_admin_bootstrap', 0)
  );

  IF EXISTS (SELECT 1 FROM public.admin_users au) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'ADMIN_ALREADY_INITIALIZED',
      'error', 'An administrator account has already been initialized.'
    );
  END IF;

  INSERT INTO public.admin_users (
    auth_user_id,
    email,
    full_name,
    is_super_admin,
    is_active
  )
  VALUES (
    p_auth_user_id,
    v_norm_email,
    v_clean_name,
    true,
    true
  )
  ON CONFLICT DO NOTHING
  RETURNING * INTO v_admin;

  IF v_admin.id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'ADMIN_ALREADY_INITIALIZED',
      'error', 'An administrator account already exists and cannot be overwritten.'
    );
  END IF;

  -- Assign owner access across existing events using required per-event advisory locks
  FOR v_event IN SELECT e.id FROM public.events e ORDER BY e.created_at ASC LOOP
    PERFORM public.acquire_event_lock(v_event.id);

    INSERT INTO public.event_admins (event_id, admin_user_id, role)
    VALUES (v_event.id, v_admin.id, 'owner')
    ON CONFLICT (event_id, admin_user_id) DO UPDATE SET role = 'owner';

    INSERT INTO public.admin_audit_logs (
      event_id, admin_user_id, action, entity_type, entity_id, details
    )
    VALUES (
      v_event.id,
      v_admin.id,
      'first_admin_initialized',
      'admin_user',
      v_admin.id,
      jsonb_build_object('email', v_admin.email, 'fullName', v_admin.full_name)
    );
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'admin', jsonb_build_object(
      'id', v_admin.id,
      'authUserId', v_admin.auth_user_id,
      'email', v_admin.email,
      'fullName', v_admin.full_name,
      'isSuperAdmin', v_admin.is_super_admin
    )
  );
END;
$$;

-- 2. Admin Edit / Correction of Guest & RSVP Details
CREATE OR REPLACE FUNCTION public.admin_update_rsvp_details(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_rsvp_id uuid,
  p_primary_name text,
  p_email text,
  p_phone text DEFAULT NULL,
  p_category_code text DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_companion_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event             public.events%ROWTYPE;
  v_rsvp              public.rsvps%ROWTYPE;
  v_primary_att       public.attendees%ROWTYPE;
  v_comp_att          public.attendees%ROWTYPE;
  v_norm_email        text := lower(btrim(COALESCE(p_email, '')));
  v_clean_name        text := btrim(COALESCE(p_primary_name, ''));
  v_clean_phone       text := NULLIF(btrim(COALESCE(p_phone, '')), '');
  v_clean_cat_code    text := NULLIF(lower(btrim(COALESCE(p_category_code, ''))), '');
  v_clean_companion   text := NULLIF(btrim(COALESCE(p_companion_name, '')), '');
  v_category_id       uuid;
  v_max_allowed       integer;
  v_confirmed_others  integer := 0;
  v_new_comp_id       uuid := gen_random_uuid();
  v_avail_seat_id     uuid;
  v_total_att         integer := 0;
  v_checked_att       integer := 0;
  v_details           jsonb;
BEGIN
  IF p_event_id IS NULL OR p_rsvp_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'INVALID_INPUT', 'error', 'Event ID and RSVP ID are required.');
  END IF;

  IF v_clean_name = '' OR v_norm_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'INVALID_GUEST_INPUT', 'error', 'Primary guest name and email are required.');
  END IF;

  PERFORM public.acquire_event_lock(p_event_id);

  SELECT * INTO v_event
  FROM public.events e
  WHERE e.id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'EVENT_NOT_FOUND', 'error', 'Event not found.');
  END IF;

  SELECT * INTO v_rsvp
  FROM public.rsvps r
  WHERE r.event_id = p_event_id
    AND r.id = p_rsvp_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'RSVP_NOT_FOUND', 'error', 'RSVP record not found.');
  END IF;

  v_max_allowed := LEAST(COALESCE(v_event.max_party_size, 2), 2);
  IF p_party_size IS NULL OR p_party_size < 1 OR p_party_size > v_max_allowed THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'INVALID_PARTY_SIZE',
      'error', format('Attendance must be between 1 and %s guests.', v_max_allowed)
    );
  END IF;

  -- Ensure email doesn't duplicate another confirmed RSVP in the same event
  IF v_rsvp.status = 'confirmed' AND EXISTS (
    SELECT 1
    FROM public.rsvps other_r
    WHERE other_r.event_id = p_event_id
      AND other_r.id <> v_rsvp.id
      AND other_r.status = 'confirmed'
      AND other_r.email_normalized = v_norm_email
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'DUPLICATE_EMAIL',
      'error', 'Another confirmed RSVP already uses this email address.'
    );
  END IF;

  -- Enforce event capacity when confirmed party size increases
  IF v_rsvp.status = 'confirmed' THEN
    SELECT COALESCE(SUM(r.party_size), 0)
    INTO v_confirmed_others
    FROM public.rsvps r
    WHERE r.event_id = p_event_id
      AND r.status = 'confirmed'
      AND r.id <> v_rsvp.id;

    IF v_confirmed_others + p_party_size > v_event.total_capacity THEN
      RETURN jsonb_build_object(
        'ok', false,
        'errorCode', 'EVENT_AT_CAPACITY',
        'error', 'Updating this party size exceeds total event capacity.'
      );
    END IF;
  END IF;

  -- Resolve relationship category
  IF v_clean_cat_code IS NOT NULL THEN
    SELECT rc.id INTO v_category_id
    FROM public.relationship_categories rc
    WHERE rc.event_id = p_event_id
      AND rc.code = v_clean_cat_code;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'ok', false,
        'errorCode', 'INVALID_RELATIONSHIP',
        'error', 'Selected relationship category was not found for this event.'
      );
    END IF;
  ELSE
    v_category_id := v_rsvp.category_id;
  END IF;

  SELECT * INTO v_primary_att
  FROM public.attendees a
  WHERE a.event_id = p_event_id
    AND a.rsvp_id = v_rsvp.id
    AND a.is_primary = true
  LIMIT 1;

  SELECT * INTO v_comp_att
  FROM public.attendees a
  WHERE a.event_id = p_event_id
    AND a.rsvp_id = v_rsvp.id
    AND a.is_primary = false
  LIMIT 1;

  -- Guard shrinking 2 -> 1 if companion is currently checked in
  IF v_rsvp.party_size = 2 AND p_party_size = 1 AND v_comp_att.id IS NOT NULL AND v_comp_att.checked_in THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'COMPANION_CHECKED_IN',
      'error', 'Undo check-in for the companion before reducing party size to 1.'
    );
  END IF;

  -- Update primary attendee
  IF v_primary_att.id IS NOT NULL THEN
    UPDATE public.attendees
    SET
      full_name = v_clean_name,
      updated_at = pg_catalog.now()
    WHERE event_id = p_event_id
      AND id = v_primary_att.id;
  END IF;

  -- Reconcile companion attendee row
  IF p_party_size = 2 THEN
    IF v_comp_att.id IS NOT NULL THEN
      UPDATE public.attendees
      SET
        full_name = v_clean_companion,
        updated_at = pg_catalog.now()
      WHERE event_id = p_event_id
        AND id = v_comp_att.id;
    ELSE
      INSERT INTO public.attendees (id, event_id, rsvp_id, full_name, is_primary)
      VALUES (v_new_comp_id, p_event_id, v_rsvp.id, v_clean_companion, false);

      -- If this confirmed RSVP already holds a seat and another active seat is free, reserve it
      IF v_rsvp.status = 'confirmed' AND EXISTS (
        SELECT 1 FROM public.seats s WHERE s.event_id = p_event_id AND s.rsvp_id = v_rsvp.id
      ) THEN
        SELECT s.id INTO v_avail_seat_id
        FROM public.seats s
        JOIN public.seating_tables st ON st.event_id = s.event_id AND st.id = s.table_id
        JOIN public.seating_zones sz ON sz.event_id = st.event_id AND sz.id = st.zone_id
        WHERE s.event_id = p_event_id
          AND s.status = 'available'
          AND st.is_active = true
          AND sz.is_active = true
        ORDER BY sz.sort_order, st.sort_order, st.table_code, s.seat_number
        LIMIT 1;

        IF v_avail_seat_id IS NOT NULL THEN
          UPDATE public.seats
          SET
            status = 'reserved',
            rsvp_id = v_rsvp.id,
            attendee_id = v_new_comp_id,
            assigned_at = pg_catalog.now(),
            updated_at = pg_catalog.now()
          WHERE event_id = p_event_id
            AND id = v_avail_seat_id;
        END IF;
      END IF;
    END IF;
  ELSIF p_party_size = 1 AND v_comp_att.id IS NOT NULL THEN
    UPDATE public.seats
    SET
      status = 'available',
      rsvp_id = NULL,
      attendee_id = NULL,
      assigned_at = NULL,
      updated_at = pg_catalog.now()
    WHERE event_id = p_event_id
      AND attendee_id = v_comp_att.id;

    DELETE FROM public.attendees
    WHERE event_id = p_event_id
      AND id = v_comp_att.id;
  END IF;

  UPDATE public.rsvps
  SET
    primary_email = v_norm_email,
    primary_phone = v_clean_phone,
    category_id = v_category_id,
    party_size = p_party_size,
    updated_at = pg_catalog.now()
  WHERE event_id = p_event_id
    AND id = v_rsvp.id;

  IF v_rsvp.status = 'confirmed' THEN
    SELECT COUNT(*), COUNT(*) FILTER (WHERE checked_in)
    INTO v_total_att, v_checked_att
    FROM public.attendees a
    WHERE a.event_id = p_event_id
      AND a.rsvp_id = v_rsvp.id;

    UPDATE public.vouchers
    SET
      status = CASE
        WHEN v_checked_att = 0 THEN 'active'
        WHEN v_checked_att >= v_total_att THEN 'checked_in'
        ELSE 'partially_checked_in'
      END,
      updated_at = pg_catalog.now()
    WHERE event_id = p_event_id
      AND rsvp_id = v_rsvp.id;
  END IF;

  INSERT INTO public.admin_audit_logs (
    event_id, admin_user_id, action, entity_type, entity_id, details
  )
  VALUES (
    p_event_id,
    p_admin_user_id,
    'rsvp_updated',
    'rsvp',
    v_rsvp.id,
    jsonb_build_object(
      'rsvpReference', v_rsvp.rsvp_reference,
      'primaryName', v_clean_name,
      'primaryEmail', v_norm_email,
      'partySize', p_party_size
    )
  );

  SELECT to_jsonb(vdv) INTO v_details
  FROM public.voucher_details_view vdv
  WHERE vdv.event_id = p_event_id
    AND vdv.rsvp_id = v_rsvp.id;

  RETURN jsonb_build_object(
    'ok', true,
    'registration', v_details
  );
END;
$$;

-- 3. Permanent Removal of Duplicate or Invalid RSVP Records
CREATE OR REPLACE FUNCTION public.admin_delete_rsvp(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_rsvp_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rsvp          public.rsvps%ROWTYPE;
  v_primary_name  text;
BEGIN
  IF p_event_id IS NULL OR p_rsvp_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'INVALID_INPUT', 'error', 'Event ID and RSVP ID are required.');
  END IF;

  PERFORM public.acquire_event_lock(p_event_id);

  SELECT * INTO v_rsvp
  FROM public.rsvps r
  WHERE r.event_id = p_event_id
    AND r.id = p_rsvp_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'RSVP_NOT_FOUND', 'error', 'RSVP record not found.');
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.attendees a
    WHERE a.event_id = p_event_id
      AND a.rsvp_id = v_rsvp.id
      AND a.checked_in = true
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'ATTENDEE_CHECKED_IN',
      'error', 'Undo attendee check-in before permanently removing this RSVP.'
    );
  END IF;

  SELECT a.full_name INTO v_primary_name
  FROM public.attendees a
  WHERE a.event_id = p_event_id
    AND a.rsvp_id = v_rsvp.id
    AND a.is_primary = true
  LIMIT 1;

  -- Release reserved seats, then remove voucher, attendees, and RSVP in FK order
  UPDATE public.seats
  SET
    status = 'available',
    rsvp_id = NULL,
    attendee_id = NULL,
    assigned_at = NULL,
    updated_at = pg_catalog.now()
  WHERE event_id = p_event_id
    AND rsvp_id = v_rsvp.id;

  DELETE FROM public.vouchers
  WHERE event_id = p_event_id
    AND rsvp_id = v_rsvp.id;

  DELETE FROM public.attendees
  WHERE event_id = p_event_id
    AND rsvp_id = v_rsvp.id;

  DELETE FROM public.rsvps
  WHERE event_id = p_event_id
    AND id = v_rsvp.id;

  INSERT INTO public.admin_audit_logs (
    event_id, admin_user_id, action, entity_type, entity_id, details
  )
  VALUES (
    p_event_id,
    p_admin_user_id,
    'rsvp_deleted',
    'rsvp',
    v_rsvp.id,
    jsonb_build_object(
      'rsvpReference', v_rsvp.rsvp_reference,
      'primaryEmail', v_rsvp.primary_email,
      'primaryName', v_primary_name,
      'partySize', v_rsvp.party_size
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'deletedRsvpId', v_rsvp.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_first_admin(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_update_rsvp_details(uuid, uuid, uuid, text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_delete_rsvp(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.bootstrap_first_admin(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_update_rsvp_details(uuid, uuid, uuid, text, text, text, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_rsvp(uuid, uuid, uuid) TO service_role;
