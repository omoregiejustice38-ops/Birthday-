-- Forever Queen Stage 2 — Migration 005
-- Transactional SECURITY DEFINER PostgreSQL RPCs for eligibility validation,
-- concurrency-safe seat allocation, returning-guest lookup, seating management,
-- safe seat reassignment, check-in, and draft event lifecycle.

-- 1. Validate Guest Eligibility (no email OTP/magic links; matches invitation_eligibility records)
CREATE OR REPLACE FUNCTION public.validate_guest_eligibility(
  p_event_id uuid,
  p_email text DEFAULT NULL,
  p_invitation_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event         public.events%ROWTYPE;
  v_settings      public.event_settings%ROWTYPE;
  v_elig          public.invitation_eligibility%ROWTYPE;
  v_existing      public.rsvps%ROWTYPE;
  v_voucher       public.vouchers%ROWTYPE;
  v_norm_email    text := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');
  v_norm_code     text := NULLIF(upper(btrim(COALESCE(p_invitation_code, ''))), '');
BEGIN
  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  IF NOT FOUND OR v_event.status <> 'published' THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'errorCode', 'EVENT_UNAVAILABLE'
    );
  END IF;

  SELECT * INTO v_settings FROM public.event_settings WHERE event_id = p_event_id;

  IF v_norm_code IS NOT NULL THEN
    SELECT * INTO v_elig
    FROM public.invitation_eligibility ie
    WHERE ie.event_id = p_event_id
      AND ie.invitation_code = v_norm_code;
  ELSIF v_norm_email IS NOT NULL THEN
    SELECT * INTO v_elig
    FROM public.invitation_eligibility ie
    WHERE ie.event_id = p_event_id
      AND ie.email_normalized = v_norm_email;
  END IF;

  IF v_settings.require_invitation_eligibility AND v_elig.id IS NULL THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'errorCode', 'INVITATION_NOT_FOUND'
    );
  END IF;

  IF v_elig.id IS NOT NULL AND NOT v_elig.is_eligible THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'errorCode', 'INVITATION_REVOKED'
    );
  END IF;

  -- Check if guest already holds a confirmed RSVP
  SELECT * INTO v_existing
  FROM public.rsvps r
  WHERE r.event_id = p_event_id
    AND r.status = 'confirmed'
    AND (
      (v_norm_email IS NOT NULL AND r.email_normalized = v_norm_email) OR
      (v_elig.id IS NOT NULL AND r.eligibility_id = v_elig.id)
    )
  LIMIT 1;

  IF v_existing.id IS NOT NULL THEN
    SELECT * INTO v_voucher
    FROM public.vouchers v
    WHERE v.event_id = p_event_id
      AND v.rsvp_id = v_existing.id;

    RETURN jsonb_build_object(
      'eligible', true,
      'alreadyRegistered', true,
      'rsvpReference', v_existing.rsvp_reference,
      'voucherCode', v_voucher.voucher_code,
      'maxPartySize', LEAST(v_event.max_party_size, COALESCE(v_elig.max_allowed_guests, v_event.max_party_size)),
      'guestName', v_elig.guest_name
    );
  END IF;

  RETURN jsonb_build_object(
    'eligible', true,
    'alreadyRegistered', false,
    'rsvpOpen', COALESCE(v_settings.rsvp_open, true),
    'maxPartySize', LEAST(v_event.max_party_size, COALESCE(v_elig.max_allowed_guests, v_event.max_party_size)),
    'guestName', v_elig.guest_name,
    'categoryId', v_elig.category_id
  );
END;
$$;

-- 2. Atomic RSVP Creation + Concurrency-Safe Seat Allocation
CREATE OR REPLACE FUNCTION public.create_rsvp_with_seat_allocation(
  p_event_id uuid,
  p_primary_name text,
  p_email text,
  p_phone text DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_companion_name text DEFAULT NULL,
  p_invitation_code text DEFAULT NULL,
  p_category_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event             public.events%ROWTYPE;
  v_settings          public.event_settings%ROWTYPE;
  v_elig              public.invitation_eligibility%ROWTYPE;
  v_category_id       uuid;
  v_existing_rsvp     public.rsvps%ROWTYPE;
  v_existing_voucher  public.vouchers%ROWTYPE;
  v_norm_email        text := lower(btrim(COALESCE(p_email, '')));
  v_norm_code         text := NULLIF(upper(btrim(COALESCE(p_invitation_code, ''))), '');
  v_primary_name      text := btrim(COALESCE(p_primary_name, ''));
  v_companion_name    text := NULLIF(btrim(COALESCE(p_companion_name, '')), '');
  v_seat_ids          uuid[] := ARRAY[]::uuid[];
  v_single_avail      integer := 0;
  v_rsvp_id           uuid := gen_random_uuid();
  v_primary_att_id    uuid := gen_random_uuid();
  v_comp_att_id       uuid := gen_random_uuid();
  v_voucher_id        uuid := gen_random_uuid();
  v_rsvp_ref          text;
  v_voucher_code      text;
  v_verify_token      text;
  v_details           jsonb;
BEGIN
  IF p_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'INVALID_EVENT');
  END IF;

  -- Step 1: Acquire per-event advisory lock BEFORE touching any rows
  PERFORM public.acquire_event_lock(p_event_id);

  SELECT * INTO v_event
  FROM public.events e
  WHERE e.id = p_event_id
  FOR UPDATE;

  IF NOT FOUND OR v_event.status <> 'published' THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'EVENT_UNAVAILABLE');
  END IF;

  SELECT * INTO v_settings
  FROM public.event_settings es
  WHERE es.event_id = p_event_id;

  IF NOT COALESCE(v_settings.rsvp_open, true) THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'RSVP_CLOSED');
  END IF;

  IF v_primary_name = '' OR v_norm_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'INVALID_GUEST_INPUT');
  END IF;

  IF p_party_size IS NULL OR p_party_size < 1 OR p_party_size > v_event.max_party_size THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'INVALID_PARTY_SIZE',
      'maxPartySize', v_event.max_party_size
    );
  END IF;

  IF p_party_size > 1 AND v_companion_name IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'errorCode', 'COMPANION_NAME_REQUIRED');
  END IF;

  -- Step 2: Resolve invitation eligibility (no email OTP/magic links)
  IF v_norm_code IS NOT NULL THEN
    SELECT * INTO v_elig
    FROM public.invitation_eligibility ie
    WHERE ie.event_id = p_event_id
      AND ie.invitation_code = v_norm_code
    FOR UPDATE;
  ELSE
    SELECT * INTO v_elig
    FROM public.invitation_eligibility ie
    WHERE ie.event_id = p_event_id
      AND ie.email_normalized = v_norm_email
    FOR UPDATE;
  END IF;

  IF COALESCE(v_settings.require_invitation_eligibility, true) THEN
    IF v_elig.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'errorCode', 'INVITATION_NOT_ELIGIBLE');
    END IF;
    IF NOT v_elig.is_eligible THEN
      RETURN jsonb_build_object('ok', false, 'errorCode', 'INVITATION_REVOKED');
    END IF;
    IF p_party_size > v_elig.max_allowed_guests THEN
      RETURN jsonb_build_object(
        'ok', false,
        'errorCode', 'PARTY_EXCEEDS_INVITATION_LIMIT',
        'maxAllowedGuests', v_elig.max_allowed_guests
      );
    END IF;
  END IF;

  -- Step 3: Prevent duplicate confirmed registrations
  SELECT * INTO v_existing_rsvp
  FROM public.rsvps r
  WHERE r.event_id = p_event_id
    AND r.status = 'confirmed'
    AND (
      r.email_normalized = v_norm_email OR
      (v_elig.id IS NOT NULL AND r.eligibility_id = v_elig.id)
    )
  LIMIT 1;

  IF v_existing_rsvp.id IS NOT NULL THEN
    SELECT * INTO v_existing_voucher
    FROM public.vouchers v
    WHERE v.event_id = p_event_id
      AND v.rsvp_id = v_existing_rsvp.id;

    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'DUPLICATE_REGISTRATION',
      'rsvpReference', v_existing_rsvp.rsvp_reference,
      'voucherCode', v_existing_voucher.voucher_code
    );
  END IF;

  -- Resolve relationship category
  v_category_id := v_elig.category_id;
  IF v_category_id IS NULL AND p_category_code IS NOT NULL THEN
    SELECT rc.id INTO v_category_id
    FROM public.relationship_categories rc
    WHERE rc.event_id = p_event_id
      AND rc.code = lower(btrim(p_category_code))
      AND rc.is_active = true;
  END IF;

  -- Step 4: Locate and lock required seats BEFORE inserting RSVP/attendee/voucher rows
  -- Prioritized active tables: category table rule -> category zone rule -> remaining active tables
  IF p_party_size = 1 THEN
    SELECT ARRAY[cand.seat_id]
    INTO v_seat_ids
    FROM (
      SELECT s.id AS seat_id
      FROM public.seats s
      JOIN public.seating_tables st ON st.event_id = s.event_id AND st.id = s.table_id
      JOIN public.seating_zones sz ON sz.event_id = st.event_id AND sz.id = st.zone_id
      LEFT JOIN public.category_table_rules ctr
        ON ctr.event_id = s.event_id AND ctr.table_id = st.id AND ctr.category_id = v_category_id
      LEFT JOIN public.category_zone_rules czr
        ON czr.event_id = s.event_id AND czr.zone_id = sz.id AND czr.category_id = v_category_id
      WHERE s.event_id = p_event_id
        AND s.status = 'available'
        AND st.is_active = true
        AND sz.is_active = true
      ORDER BY
        CASE WHEN ctr.id IS NOT NULL THEN 0 WHEN czr.id IS NOT NULL THEN 1 ELSE 2 END,
        COALESCE(ctr.priority, czr.priority, 9999),
        sz.sort_order,
        st.sort_order,
        st.table_code,
        s.seat_number
      LIMIT 1
    ) cand;
  ELSE
    -- Multi-guest party (e.g., party_size = 2): requires consecutive available seats on the same active table
    SELECT ARRAY[cand.s1_id, cand.s2_id]
    INTO v_seat_ids
    FROM (
      SELECT
        s1.id AS s1_id,
        s2.id AS s2_id
      FROM public.seats s1
      JOIN public.seats s2
        ON s2.event_id = s1.event_id
       AND s2.table_id = s1.table_id
       AND s2.seat_number = s1.seat_number + 1
       AND s2.status = 'available'
      JOIN public.seating_tables st ON st.event_id = s1.event_id AND st.id = s1.table_id
      JOIN public.seating_zones sz ON sz.event_id = st.event_id AND sz.id = st.zone_id
      LEFT JOIN public.category_table_rules ctr
        ON ctr.event_id = s1.event_id AND ctr.table_id = st.id AND ctr.category_id = v_category_id
      LEFT JOIN public.category_zone_rules czr
        ON czr.event_id = s1.event_id AND czr.zone_id = sz.id AND czr.category_id = v_category_id
      WHERE s1.event_id = p_event_id
        AND s1.status = 'available'
        AND st.is_active = true
        AND sz.is_active = true
      ORDER BY
        CASE WHEN ctr.id IS NOT NULL THEN 0 WHEN czr.id IS NOT NULL THEN 1 ELSE 2 END,
        COALESCE(ctr.priority, czr.priority, 9999),
        sz.sort_order,
        st.sort_order,
        st.table_code,
        s1.seat_number
      LIMIT 1
    ) cand;
  END IF;

  IF COALESCE(array_length(v_seat_ids, 1), 0) < p_party_size THEN
    SELECT COUNT(*)
    INTO v_single_avail
    FROM public.seats s
    JOIN public.seating_tables st ON st.event_id = s.event_id AND st.id = s.table_id
    JOIN public.seating_zones sz ON sz.event_id = st.event_id AND sz.id = st.zone_id
    WHERE s.event_id = p_event_id
      AND s.status = 'available'
      AND st.is_active = true
      AND sz.is_active = true;

    IF p_party_size > 1 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'errorCode', 'INSUFFICIENT_SEATS_FOR_PARTY',
        'singleSeatsAvailable', (v_single_avail > 0),
        'availableSingleSeatCount', v_single_avail
      );
    END IF;

    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'EVENT_AT_CAPACITY',
      'singleSeatsAvailable', false,
      'availableSingleSeatCount', 0
    );
  END IF;

  -- Lock selected seats deterministically
  PERFORM 1
  FROM public.seats s
  WHERE s.event_id = p_event_id
    AND s.id = ANY(v_seat_ids)
    AND s.status = 'available'
  ORDER BY s.id
  FOR UPDATE;

  -- Step 5: Generate unique references and persist RSVP, attendees, seat assignments, and voucher
  v_rsvp_ref := 'RSVP-' || upper(substr(replace(v_rsvp_id::text, '-', ''), 1, 8));
  v_voucher_code := COALESCE(v_settings.voucher_prefix, 'FQ') || '-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8));
  v_verify_token := replace(pg_catalog.gen_random_uuid()::text, '-', '');

  INSERT INTO public.rsvps (
    id, event_id, eligibility_id, category_id, rsvp_reference,
    primary_email, primary_phone, party_size, status
  )
  VALUES (
    v_rsvp_id, p_event_id, v_elig.id, v_category_id, v_rsvp_ref,
    v_norm_email, NULLIF(btrim(COALESCE(p_phone, '')), ''), p_party_size, 'confirmed'
  );

  INSERT INTO public.attendees (id, event_id, rsvp_id, full_name, is_primary)
  VALUES (v_primary_att_id, p_event_id, v_rsvp_id, v_primary_name, true);

  UPDATE public.seats
  SET
    status = 'reserved',
    rsvp_id = v_rsvp_id,
    attendee_id = v_primary_att_id,
    assigned_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  WHERE event_id = p_event_id
    AND id = v_seat_ids[1];

  IF p_party_size = 2 THEN
    INSERT INTO public.attendees (id, event_id, rsvp_id, full_name, is_primary)
    VALUES (v_comp_att_id, p_event_id, v_rsvp_id, v_companion_name, false);

    UPDATE public.seats
    SET
      status = 'reserved',
      rsvp_id = v_rsvp_id,
      attendee_id = v_comp_att_id,
      assigned_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
    WHERE event_id = p_event_id
      AND id = v_seat_ids[2];
  END IF;

  INSERT INTO public.vouchers (id, event_id, rsvp_id, voucher_code, verification_token, status)
  VALUES (v_voucher_id, p_event_id, v_rsvp_id, v_voucher_code, v_verify_token, 'active');

  SELECT to_jsonb(vdv) INTO v_details
  FROM public.voucher_details_view vdv
  WHERE vdv.event_id = p_event_id
    AND vdv.rsvp_id = v_rsvp_id;

  RETURN jsonb_build_object(
    'ok', true,
    'registration', v_details
  );
END;
$$;

-- 3. Returning Guest Lookup (retrieves guest's own confirmed RSVP/voucher without exposing others)
CREATE OR REPLACE FUNCTION public.lookup_guest_rsvp(
  p_event_id uuid,
  p_email text,
  p_rsvp_reference text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm_email text := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');
  v_norm_ref   text := NULLIF(upper(btrim(COALESCE(p_rsvp_reference, ''))), '');
  v_details    jsonb;
BEGIN
  IF p_event_id IS NULL OR v_norm_email IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT to_jsonb(vdv)
  INTO v_details
  FROM public.voucher_details_view vdv
  WHERE vdv.event_id = p_event_id
    AND lower(vdv.primary_email) = v_norm_email
    AND vdv.rsvp_status = 'confirmed'
    AND (v_norm_ref IS NULL OR upper(vdv.rsvp_reference) = v_norm_ref)
  LIMIT 1;

  IF v_details IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'registration', v_details
  );
END;
$$;

-- 4. Admin Seating Zone Management
CREATE OR REPLACE FUNCTION public.upsert_seating_zone(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_zone_id uuid DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_slug text DEFAULT NULL,
  p_description text DEFAULT '',
  p_sort_order integer DEFAULT 0,
  p_is_active boolean DEFAULT true
)
RETURNS public.seating_zones
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_zone      public.seating_zones%ROWTYPE;
  v_norm_slug text := lower(btrim(COALESCE(p_slug, '')));
BEGIN
  PERFORM public.acquire_event_lock(p_event_id);

  IF p_zone_id IS NOT NULL THEN
    UPDATE public.seating_zones
    SET
      name = COALESCE(NULLIF(btrim(p_name), ''), name),
      slug = COALESCE(NULLIF(v_norm_slug, ''), slug),
      description = COALESCE(p_description, description),
      sort_order = COALESCE(p_sort_order, sort_order),
      is_active = COALESCE(p_is_active, is_active),
      updated_at = pg_catalog.now()
    WHERE event_id = p_event_id
      AND id = p_zone_id
    RETURNING * INTO v_zone;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Seating zone % not found for event %', p_zone_id, p_event_id;
    END IF;
  ELSE
    INSERT INTO public.seating_zones (event_id, name, slug, description, sort_order, is_active)
    VALUES (p_event_id, btrim(p_name), v_norm_slug, COALESCE(p_description, ''), COALESCE(p_sort_order, 0), COALESCE(p_is_active, true))
    RETURNING * INTO v_zone;
  END IF;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (
    p_event_id,
    p_admin_user_id,
    CASE WHEN p_zone_id IS NULL THEN 'seating_zone_created' ELSE 'seating_zone_updated' END,
    'seating_zone',
    v_zone.id,
    jsonb_build_object('name', v_zone.name, 'slug', v_zone.slug, 'isActive', v_zone.is_active)
  );

  RETURN v_zone;
END;
$$;

-- 5. Admin Table Creation/Update & Safe Seat Inventory Synchronization
CREATE OR REPLACE FUNCTION public.upsert_seating_table_and_sync_seats(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_table_id uuid DEFAULT NULL,
  p_zone_id uuid DEFAULT NULL,
  p_table_code text DEFAULT NULL,
  p_label text DEFAULT NULL,
  p_capacity integer DEFAULT NULL,
  p_sort_order integer DEFAULT 0,
  p_is_active boolean DEFAULT true
)
RETURNS public.seating_tables
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_table              public.seating_tables%ROWTYPE;
  v_old_capacity       integer := 0;
  v_old_active         boolean := true;
  v_old_table_code     text;
  v_reserved_beyond    integer := 0;
  v_seat_num           integer;
  v_code               text := upper(btrim(COALESCE(p_table_code, '')));
BEGIN
  PERFORM public.acquire_event_lock(p_event_id);

  IF p_table_id IS NOT NULL THEN
    SELECT * INTO v_table
    FROM public.seating_tables st
    WHERE st.event_id = p_event_id
      AND st.id = p_table_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Seating table % not found for event %', p_table_id, p_event_id;
    END IF;

    v_old_capacity := v_table.capacity;
    v_old_active := v_table.is_active;
    v_old_table_code := v_table.table_code;

    IF p_capacity IS NOT NULL AND p_capacity < v_old_capacity THEN
      SELECT COUNT(*)
      INTO v_reserved_beyond
      FROM public.seats s
      WHERE s.event_id = p_event_id
        AND s.table_id = v_table.id
        AND s.seat_number > p_capacity
        AND s.status = 'reserved';

      IF v_reserved_beyond > 0 THEN
        RAISE EXCEPTION 'Cannot reduce table capacity to %: % occupied seats above that number must be reassigned first', p_capacity, v_reserved_beyond;
      END IF;
    END IF;

    UPDATE public.seating_tables
    SET
      zone_id = COALESCE(p_zone_id, zone_id),
      table_code = COALESCE(NULLIF(v_code, ''), table_code),
      label = COALESCE(NULLIF(btrim(p_label), ''), label),
      capacity = COALESCE(p_capacity, capacity),
      sort_order = COALESCE(p_sort_order, sort_order),
      is_active = COALESCE(p_is_active, is_active),
      updated_at = pg_catalog.now()
    WHERE event_id = p_event_id
      AND id = v_table.id
    RETURNING * INTO v_table;

    -- Refresh seat labels safely if table_code changed (preserves seat IDs, assignments, and RSVP links)
    IF v_table.table_code IS DISTINCT FROM v_old_table_code THEN
      UPDATE public.seats s
      SET
        seat_label = v_table.table_code || '-' || pg_catalog.lpad(s.seat_number::text, 2, '0'),
        updated_at = pg_catalog.now()
      WHERE s.event_id = p_event_id
        AND s.table_id = v_table.id;
    END IF;

    -- Remove unreserved seats above reduced capacity
    IF v_table.capacity < v_old_capacity THEN
      DELETE FROM public.seats s
      WHERE s.event_id = p_event_id
        AND s.table_id = v_table.id
        AND s.seat_number > v_table.capacity
        AND s.status <> 'reserved';
    END IF;

    -- Handle table deactivation/reactivation preserving manual_admin blocks
    IF v_old_active = true AND v_table.is_active = false THEN
      UPDATE public.seats s
      SET
        status = 'blocked',
        block_reason = 'table_inactive',
        updated_at = pg_catalog.now()
      WHERE s.event_id = p_event_id
        AND s.table_id = v_table.id
        AND s.status = 'available';
    ELSIF v_old_active = false AND v_table.is_active = true THEN
      UPDATE public.seats s
      SET
        status = 'available',
        block_reason = NULL,
        updated_at = pg_catalog.now()
      WHERE s.event_id = p_event_id
        AND s.table_id = v_table.id
        AND s.status = 'blocked'
        AND s.block_reason = 'table_inactive';
    END IF;
  ELSE
    INSERT INTO public.seating_tables (event_id, zone_id, table_code, label, capacity, sort_order, is_active)
    VALUES (p_event_id, p_zone_id, v_code, btrim(p_label), p_capacity, COALESCE(p_sort_order, 0), COALESCE(p_is_active, true))
    RETURNING * INTO v_table;
  END IF;

  -- Synchronize seat rows idempotently up to v_table.capacity
  FOR v_seat_num IN 1..v_table.capacity LOOP
    INSERT INTO public.seats (
      event_id, table_id, seat_number, seat_label, status, block_reason
    )
    VALUES (
      p_event_id,
      v_table.id,
      v_seat_num,
      v_table.table_code || '-' || lpad(v_seat_num::text, 2, '0'),
      CASE WHEN v_table.is_active THEN 'available' ELSE 'blocked' END,
      CASE WHEN v_table.is_active THEN NULL ELSE 'table_inactive' END
    )
    ON CONFLICT (table_id, seat_number) DO NOTHING;
  END LOOP;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (
    p_event_id,
    p_admin_user_id,
    CASE WHEN p_table_id IS NULL THEN 'seating_table_created' ELSE 'seating_table_updated' END,
    'seating_table',
    v_table.id,
    jsonb_build_object('tableCode', v_table.table_code, 'capacity', v_table.capacity, 'isActive', v_table.is_active)
  );

  RETURN v_table;
END;
$$;

-- 6. Admin Category & Invitation Eligibility Management
CREATE OR REPLACE FUNCTION public.upsert_relationship_category(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_code text,
  p_label text,
  p_sort_order integer DEFAULT 0,
  p_is_active boolean DEFAULT true
)
RETURNS public.relationship_categories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cat public.relationship_categories%ROWTYPE;
BEGIN
  PERFORM public.acquire_event_lock(p_event_id);

  INSERT INTO public.relationship_categories (event_id, code, label, sort_order, is_active)
  VALUES (p_event_id, lower(btrim(p_code)), btrim(p_label), COALESCE(p_sort_order, 0), COALESCE(p_is_active, true))
  ON CONFLICT (event_id, code) DO UPDATE SET
    label = EXCLUDED.label,
    sort_order = EXCLUDED.sort_order,
    is_active = EXCLUDED.is_active
  RETURNING * INTO v_cat;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (p_event_id, p_admin_user_id, 'category_upserted', 'relationship_category', v_cat.id, jsonb_build_object('code', v_cat.code, 'label', v_cat.label));

  RETURN v_cat;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_invitation_eligibility(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_eligibility_id uuid DEFAULT NULL,
  p_invitation_code text DEFAULT NULL,
  p_guest_name text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_max_allowed_guests integer DEFAULT 2,
  p_is_eligible boolean DEFAULT true,
  p_notes text DEFAULT ''
)
RETURNS public.invitation_eligibility
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec       public.invitation_eligibility%ROWTYPE;
  v_code      text := upper(btrim(COALESCE(p_invitation_code, '')));
BEGIN
  PERFORM public.acquire_event_lock(p_event_id);

  IF p_eligibility_id IS NOT NULL THEN
    UPDATE public.invitation_eligibility
    SET
      invitation_code = COALESCE(NULLIF(v_code, ''), invitation_code),
      guest_name = COALESCE(NULLIF(btrim(p_guest_name), ''), guest_name),
      email = CASE WHEN p_email IS NOT NULL THEN NULLIF(lower(btrim(p_email)), '') ELSE email END,
      phone = CASE WHEN p_phone IS NOT NULL THEN NULLIF(btrim(p_phone), '') ELSE phone END,
      category_id = COALESCE(p_category_id, category_id),
      max_allowed_guests = COALESCE(p_max_allowed_guests, max_allowed_guests),
      is_eligible = COALESCE(p_is_eligible, is_eligible),
      notes = COALESCE(p_notes, notes),
      updated_at = pg_catalog.now()
    WHERE event_id = p_event_id
      AND id = p_eligibility_id
    RETURNING * INTO v_rec;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invitation eligibility record % not found for event %', p_eligibility_id, p_event_id;
    END IF;
  ELSE
    IF v_code = '' THEN
      v_code := 'INV-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));
    END IF;

    INSERT INTO public.invitation_eligibility (
      event_id, invitation_code, guest_name, email, phone,
      category_id, max_allowed_guests, is_eligible, notes
    )
    VALUES (
      p_event_id, v_code, btrim(p_guest_name),
      NULLIF(lower(btrim(COALESCE(p_email, ''))), ''),
      NULLIF(btrim(COALESCE(p_phone, '')), ''),
      p_category_id, COALESCE(p_max_allowed_guests, 2), COALESCE(p_is_eligible, true), COALESCE(p_notes, '')
    )
    RETURNING * INTO v_rec;
  END IF;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (
    p_event_id,
    p_admin_user_id,
    CASE WHEN p_eligibility_id IS NULL THEN 'invitation_eligibility_created' ELSE 'invitation_eligibility_updated' END,
    'invitation_eligibility',
    v_rec.id,
    jsonb_build_object('invitationCode', v_rec.invitation_code, 'isEligible', v_rec.is_eligible, 'maxAllowedGuests', v_rec.max_allowed_guests)
  );

  RETURN v_rec;
END;
$$;

-- 7. Manual Seat Blocking & Reserve-First Reassignment
CREATE OR REPLACE FUNCTION public.toggle_seat_block(
  p_seat_id uuid,
  p_admin_user_id uuid,
  p_block boolean
)
RETURNS public.seats
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_id uuid;
  v_seat     public.seats%ROWTYPE;
BEGIN
  SELECT event_id INTO v_event_id FROM public.seats WHERE id = p_seat_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Seat % not found', p_seat_id;
  END IF;

  PERFORM public.acquire_event_lock(v_event_id);

  SELECT * INTO v_seat
  FROM public.seats s
  WHERE s.id = p_seat_id
    AND s.event_id = v_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Seat % no longer exists for event %', p_seat_id, v_event_id;
  END IF;

  IF v_seat.status = 'reserved' THEN
    RAISE EXCEPTION 'Cannot block or unblock an occupied seat';
  END IF;

  IF p_block THEN
    UPDATE public.seats
    SET status = 'blocked', block_reason = 'manual_admin', updated_at = pg_catalog.now()
    WHERE event_id = v_event_id AND id = v_seat.id
    RETURNING * INTO v_seat;
  ELSE
    IF v_seat.block_reason = 'table_inactive' THEN
      RAISE EXCEPTION 'Cannot unblock seat belonging to an inactive table; reactivate the table instead';
    END IF;
    UPDATE public.seats
    SET status = 'available', block_reason = NULL, updated_at = pg_catalog.now()
    WHERE event_id = v_event_id AND id = v_seat.id
    RETURNING * INTO v_seat;
  END IF;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (v_event_id, p_admin_user_id, CASE WHEN p_block THEN 'seat_blocked' ELSE 'seat_unblocked' END, 'seat', v_seat.id, jsonb_build_object('seatLabel', v_seat.seat_label));

  RETURN v_seat;
END;
$$;

-- Reserve replacement seats FIRST, then release original seats (enabled by deferrable uq_seats_attendee_id)
CREATE OR REPLACE FUNCTION public.reassign_rsvp_seats(
  p_rsvp_id uuid,
  p_target_seat_ids uuid[],
  p_admin_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_id         uuid;
  v_rsvp             public.rsvps%ROWTYPE;
  v_attendee_ids     uuid[];
  v_old_seat_ids     uuid[];
  v_target_count     integer;
  v_idx              integer;
  v_details          jsonb;
BEGIN
  SELECT event_id INTO v_event_id FROM public.rsvps WHERE id = p_rsvp_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RSVP % not found', p_rsvp_id;
  END IF;

  PERFORM public.acquire_event_lock(v_event_id);

  SELECT * INTO v_rsvp
  FROM public.rsvps r
  WHERE r.id = p_rsvp_id
    AND r.event_id = v_event_id
  FOR UPDATE;

  IF NOT FOUND OR v_rsvp.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Only confirmed RSVPs can be reassigned';
  END IF;

  SELECT ARRAY_AGG(a.id ORDER BY a.is_primary DESC, a.created_at ASC)
  INTO v_attendee_ids
  FROM public.attendees a
  WHERE a.event_id = v_event_id
    AND a.rsvp_id = v_rsvp.id;

  v_target_count := COALESCE(array_length(p_target_seat_ids, 1), 0);
  IF v_target_count <> array_length(v_attendee_ids, 1) THEN
    RAISE EXCEPTION 'Replacement seat count (%) must match party size (%)', v_target_count, array_length(v_attendee_ids, 1);
  END IF;

  SELECT ARRAY_AGG(s.id ORDER BY s.seat_number)
  INTO v_old_seat_ids
  FROM public.seats s
  WHERE s.event_id = v_event_id
    AND s.rsvp_id = v_rsvp.id;

  -- Verify all replacement seats exist, belong to the same event, and are available on active tables
  IF (
    SELECT COUNT(*)
    FROM public.seats s
    JOIN public.seating_tables st ON st.event_id = s.event_id AND st.id = s.table_id
    JOIN public.seating_zones sz ON sz.event_id = st.event_id AND sz.id = st.zone_id
    WHERE s.event_id = v_event_id
      AND s.id = ANY(p_target_seat_ids)
      AND s.status = 'available'
      AND st.is_active = true
      AND sz.is_active = true
  ) <> v_target_count THEN
    RAISE EXCEPTION 'One or more replacement seats are unavailable or belong to inactive tables';
  END IF;

  -- Step A: Reserve replacement seats FIRST
  FOR v_idx IN 1..v_target_count LOOP
    UPDATE public.seats
    SET
      status = 'reserved',
      rsvp_id = v_rsvp.id,
      attendee_id = v_attendee_ids[v_idx],
      assigned_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
    WHERE event_id = v_event_id
      AND id = p_target_seat_ids[v_idx];
  END LOOP;

  -- Step B: Release original seats AFTER replacement reservation succeeded
  UPDATE public.seats
  SET
    status = 'available',
    rsvp_id = NULL,
    attendee_id = NULL,
    assigned_at = NULL,
    updated_at = pg_catalog.now()
  WHERE event_id = v_event_id
    AND id = ANY(v_old_seat_ids);

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (
    v_event_id,
    p_admin_user_id,
    'seats_reassigned',
    'rsvp',
    v_rsvp.id,
    jsonb_build_object('previousSeats', v_old_seat_ids, 'newSeats', p_target_seat_ids)
  );

  SELECT to_jsonb(vdv) INTO v_details
  FROM public.voucher_details_view vdv
  WHERE vdv.event_id = v_event_id
    AND vdv.rsvp_id = v_rsvp.id;

  RETURN v_details;
END;
$$;

-- 8. Check-In, Undo Check-In, and RSVP Cancellation
CREATE OR REPLACE FUNCTION public.checkin_attendee(
  p_attendee_id uuid,
  p_admin_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_id      uuid;
  v_att           public.attendees%ROWTYPE;
  v_total_att     integer;
  v_checked_att   integer;
BEGIN
  SELECT event_id INTO v_event_id FROM public.attendees WHERE id = p_attendee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendee % not found', p_attendee_id;
  END IF;

  PERFORM public.acquire_event_lock(v_event_id);

  SELECT * INTO v_att
  FROM public.attendees a
  WHERE a.id = p_attendee_id
    AND a.event_id = v_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendee % no longer exists for event %', p_attendee_id, v_event_id;
  END IF;

  UPDATE public.attendees
  SET checked_in = true, checked_in_at = pg_catalog.now(), checked_in_by = p_admin_user_id, updated_at = pg_catalog.now()
  WHERE event_id = v_event_id AND id = v_att.id;

  SELECT COUNT(*), COUNT(*) FILTER (WHERE checked_in)
  INTO v_total_att, v_checked_att
  FROM public.attendees a
  WHERE a.event_id = v_event_id AND a.rsvp_id = v_att.rsvp_id;

  UPDATE public.vouchers
  SET
    status = CASE WHEN v_checked_att >= v_total_att THEN 'checked_in' ELSE 'partially_checked_in' END,
    updated_at = pg_catalog.now()
  WHERE event_id = v_event_id AND rsvp_id = v_att.rsvp_id;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (v_event_id, p_admin_user_id, 'attendee_checked_in', 'attendee', v_att.id, jsonb_build_object('rsvpId', v_att.rsvp_id));

  RETURN jsonb_build_object('ok', true, 'attendeeId', v_att.id, 'rsvpId', v_att.rsvp_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_rsvp(
  p_rsvp_id uuid,
  p_admin_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_id uuid;
  v_rsvp     public.rsvps%ROWTYPE;
BEGIN
  SELECT event_id INTO v_event_id FROM public.rsvps WHERE id = p_rsvp_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RSVP % not found', p_rsvp_id;
  END IF;

  PERFORM public.acquire_event_lock(v_event_id);

  SELECT * INTO v_rsvp
  FROM public.rsvps r
  WHERE r.id = p_rsvp_id
    AND r.event_id = v_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RSVP % no longer exists for event %', p_rsvp_id, v_event_id;
  END IF;

  IF v_rsvp.status = 'cancelled' THEN
    RETURN jsonb_build_object('ok', true, 'alreadyCancelled', true);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendees a
    WHERE a.event_id = v_event_id AND a.rsvp_id = v_rsvp.id AND a.checked_in = true
  ) THEN
    RAISE EXCEPTION 'Cannot cancel RSVP % while an attendee is checked in', v_rsvp.id;
  END IF;

  UPDATE public.seats
  SET status = 'available', rsvp_id = NULL, attendee_id = NULL, assigned_at = NULL, updated_at = pg_catalog.now()
  WHERE event_id = v_event_id AND rsvp_id = v_rsvp.id;

  UPDATE public.rsvps
  SET status = 'cancelled', cancelled_at = pg_catalog.now(), updated_at = pg_catalog.now()
  WHERE event_id = v_event_id AND id = v_rsvp.id;

  UPDATE public.vouchers
  SET status = 'void', updated_at = pg_catalog.now()
  WHERE event_id = v_event_id AND rsvp_id = v_rsvp.id;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (v_event_id, p_admin_user_id, 'rsvp_cancelled', 'rsvp', v_rsvp.id, jsonb_build_object('rsvpReference', v_rsvp.rsvp_reference));

  RETURN jsonb_build_object('ok', true, 'rsvpId', v_rsvp.id, 'status', 'cancelled');
END;
$$;

-- 9. Controlled Draft Event Lifecycle (create & delete unused draft)
CREATE OR REPLACE FUNCTION public.create_event(
  p_admin_user_id uuid,
  p_slug text,
  p_name text,
  p_total_capacity integer,
  p_max_party_size integer DEFAULT 2,
  p_event_type text DEFAULT 'celebration',
  p_description text DEFAULT '',
  p_status text DEFAULT 'draft'
)
RETURNS public.events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_id uuid := gen_random_uuid();
  v_event    public.events%ROWTYPE;
BEGIN
  PERFORM public.acquire_event_lock(v_event_id);

  INSERT INTO public.events (id, slug, name, description, event_type, status, total_capacity, max_party_size)
  VALUES (v_event_id, lower(btrim(p_slug)), btrim(p_name), COALESCE(p_description, ''), COALESCE(p_event_type, 'celebration'), COALESCE(p_status, 'draft'), p_total_capacity, COALESCE(p_max_party_size, 2))
  RETURNING * INTO v_event;

  INSERT INTO public.event_settings (event_id) VALUES (v_event.id);

  IF p_admin_user_id IS NOT NULL THEN
    INSERT INTO public.event_admins (event_id, admin_user_id, role)
    VALUES (v_event.id, p_admin_user_id, 'owner')
    ON CONFLICT (event_id, admin_user_id) DO NOTHING;
  END IF;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (v_event.id, p_admin_user_id, 'event_created', 'event', v_event.id, jsonb_build_object('slug', v_event.slug, 'totalCapacity', v_event.total_capacity));

  RETURN v_event;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_unused_draft_event(
  p_event_id uuid,
  p_admin_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event public.events%ROWTYPE;
BEGIN
  PERFORM public.acquire_event_lock(p_event_id);

  SELECT * INTO v_event
  FROM public.events e
  WHERE e.id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event % not found', p_event_id;
  END IF;

  IF v_event.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft events may be deleted';
  END IF;

  IF EXISTS (SELECT 1 FROM public.rsvps r WHERE r.event_id = p_event_id)
     OR EXISTS (SELECT 1 FROM public.attendees a WHERE a.event_id = p_event_id)
     OR EXISTS (SELECT 1 FROM public.vouchers v WHERE v.event_id = p_event_id) THEN
    RAISE EXCEPTION 'Cannot delete event % because guest or voucher records exist', p_event_id;
  END IF;

  -- Record final audit row while event still exists so snapshots are captured
  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (p_event_id, p_admin_user_id, 'draft_event_deleted', 'event', p_event_id, jsonb_build_object('slug', v_event.slug));

  -- Clear empty draft setup rows in reverse FK order
  DELETE FROM public.seats WHERE event_id = p_event_id;
  DELETE FROM public.category_table_rules WHERE event_id = p_event_id;
  DELETE FROM public.category_zone_rules WHERE event_id = p_event_id;
  DELETE FROM public.invitation_eligibility WHERE event_id = p_event_id;
  DELETE FROM public.relationship_categories WHERE event_id = p_event_id;
  DELETE FROM public.seating_tables WHERE event_id = p_event_id;
  DELETE FROM public.seating_zones WHERE event_id = p_event_id;
  DELETE FROM public.event_settings WHERE event_id = p_event_id;
  DELETE FROM public.event_admins WHERE event_id = p_event_id;

  PERFORM pg_catalog.set_config('app.deleting_draft_event_id', p_event_id::text, true);
  DELETE FROM public.events WHERE id = p_event_id;
  PERFORM pg_catalog.set_config('app.deleting_draft_event_id', '', true);

  RETURN jsonb_build_object('ok', true, 'deletedEventId', p_event_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.undo_attendee_checkin(
  p_attendee_id uuid,
  p_admin_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_id    uuid;
  v_att         public.attendees%ROWTYPE;
  v_checked_att integer;
BEGIN
  SELECT event_id INTO v_event_id FROM public.attendees WHERE id = p_attendee_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendee % not found', p_attendee_id;
  END IF;

  PERFORM public.acquire_event_lock(v_event_id);

  SELECT * INTO v_att
  FROM public.attendees a
  WHERE a.id = p_attendee_id
    AND a.event_id = v_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendee % no longer exists for event %', p_attendee_id, v_event_id;
  END IF;

  UPDATE public.attendees
  SET checked_in = false, checked_in_at = NULL, checked_in_by = NULL, updated_at = pg_catalog.now()
  WHERE event_id = v_event_id AND id = v_att.id;

  SELECT COUNT(*) FILTER (WHERE checked_in)
  INTO v_checked_att
  FROM public.attendees a
  WHERE a.event_id = v_event_id AND a.rsvp_id = v_att.rsvp_id;

  UPDATE public.vouchers
  SET
    status = CASE WHEN v_checked_att = 0 THEN 'active' ELSE 'partially_checked_in' END,
    updated_at = pg_catalog.now()
  WHERE event_id = v_event_id AND rsvp_id = v_att.rsvp_id;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (v_event_id, p_admin_user_id, 'attendee_checkin_undone', 'attendee', v_att.id, jsonb_build_object('rsvpId', v_att.rsvp_id));

  RETURN jsonb_build_object('ok', true, 'attendeeId', v_att.id, 'rsvpId', v_att.rsvp_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_event_configuration(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_name text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_total_capacity integer DEFAULT NULL,
  p_max_party_size integer DEFAULT NULL,
  p_rsvp_open boolean DEFAULT NULL,
  p_require_invitation_eligibility boolean DEFAULT NULL
)
RETURNS public.events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event public.events%ROWTYPE;
BEGIN
  PERFORM public.acquire_event_lock(p_event_id);

  UPDATE public.events
  SET
    name = COALESCE(NULLIF(btrim(p_name), ''), name),
    status = COALESCE(p_status, status),
    total_capacity = COALESCE(p_total_capacity, total_capacity),
    max_party_size = COALESCE(p_max_party_size, max_party_size),
    updated_at = pg_catalog.now()
  WHERE id = p_event_id
  RETURNING * INTO v_event;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event % not found', p_event_id;
  END IF;

  UPDATE public.event_settings
  SET
    rsvp_open = COALESCE(p_rsvp_open, rsvp_open),
    require_invitation_eligibility = COALESCE(p_require_invitation_eligibility, require_invitation_eligibility),
    updated_at = pg_catalog.now()
  WHERE event_id = p_event_id;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (
    p_event_id,
    p_admin_user_id,
    'event_updated',
    'event',
    p_event_id,
    jsonb_build_object('status', v_event.status, 'totalCapacity', v_event.total_capacity, 'maxPartySize', v_event.max_party_size)
  );

  RETURN v_event;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_category_zone_rule(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_category_id uuid,
  p_zone_id uuid,
  p_priority integer DEFAULT 1,
  p_enabled boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.acquire_event_lock(p_event_id);

  IF p_enabled THEN
    INSERT INTO public.category_zone_rules (event_id, category_id, zone_id, priority)
    VALUES (p_event_id, p_category_id, p_zone_id, COALESCE(p_priority, 1))
    ON CONFLICT (event_id, category_id, zone_id) DO UPDATE SET priority = EXCLUDED.priority;
  ELSE
    DELETE FROM public.category_zone_rules
    WHERE event_id = p_event_id AND category_id = p_category_id AND zone_id = p_zone_id;
  END IF;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (p_event_id, p_admin_user_id, 'category_zone_rule_updated', 'category_zone_rule', p_category_id, jsonb_build_object('zoneId', p_zone_id, 'enabled', p_enabled, 'priority', p_priority));

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_category_table_rule(
  p_event_id uuid,
  p_admin_user_id uuid,
  p_category_id uuid,
  p_table_id uuid,
  p_priority integer DEFAULT 1,
  p_enabled boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.acquire_event_lock(p_event_id);

  IF p_enabled THEN
    INSERT INTO public.category_table_rules (event_id, category_id, table_id, priority)
    VALUES (p_event_id, p_category_id, p_table_id, COALESCE(p_priority, 1))
    ON CONFLICT (event_id, category_id, table_id) DO UPDATE SET priority = EXCLUDED.priority;
  ELSE
    DELETE FROM public.category_table_rules
    WHERE event_id = p_event_id AND category_id = p_category_id AND table_id = p_table_id;
  END IF;

  INSERT INTO public.admin_audit_logs (event_id, admin_user_id, action, entity_type, entity_id, details)
  VALUES (p_event_id, p_admin_user_id, 'category_table_rule_updated', 'category_table_rule', p_category_id, jsonb_build_object('tableId', p_table_id, 'enabled', p_enabled, 'priority', p_priority));

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 10. Scope EXECUTE privileges strictly to service_role (never anon/authenticated)
REVOKE ALL ON FUNCTION public.validate_guest_eligibility(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_rsvp_with_seat_allocation(uuid, text, text, text, integer, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lookup_guest_rsvp(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_seating_zone(uuid, uuid, uuid, text, text, text, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_seating_table_and_sync_seats(uuid, uuid, uuid, uuid, text, text, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_relationship_category(uuid, uuid, text, text, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_invitation_eligibility(uuid, uuid, uuid, text, text, text, text, uuid, integer, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.toggle_seat_block(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reassign_rsvp_seats(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.checkin_attendee(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.undo_attendee_checkin(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_rsvp(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_event_configuration(uuid, uuid, text, text, integer, integer, boolean, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_category_zone_rule(uuid, uuid, uuid, uuid, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_category_table_rule(uuid, uuid, uuid, uuid, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_event(uuid, text, text, integer, integer, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_unused_draft_event(uuid, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.validate_guest_eligibility(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_rsvp_with_seat_allocation(uuid, text, text, text, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.lookup_guest_rsvp(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_seating_zone(uuid, uuid, uuid, text, text, text, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_seating_table_and_sync_seats(uuid, uuid, uuid, uuid, text, text, integer, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_relationship_category(uuid, uuid, text, text, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_invitation_eligibility(uuid, uuid, uuid, text, text, text, text, uuid, integer, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.toggle_seat_block(uuid, uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.reassign_rsvp_seats(uuid, uuid[], uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.checkin_attendee(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.undo_attendee_checkin(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_rsvp(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_event_configuration(uuid, uuid, text, text, integer, integer, boolean, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_category_zone_rule(uuid, uuid, uuid, uuid, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_category_table_rule(uuid, uuid, uuid, uuid, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_event(uuid, text, text, integer, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_unused_draft_event(uuid, uuid) TO service_role;
