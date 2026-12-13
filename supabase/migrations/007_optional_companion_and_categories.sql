-- Forever Queen Stage 2 — Migration 007
-- 1. Allow optional accompanying guest name (`attendees.full_name` nullable when `is_primary = false`).
-- 2. Seed the standard guest relationship categories (Family, Friend, Cousin, Church, Other).
-- 3. Update `create_rsvp_with_seat_allocation` to enforce a maximum of 2 attendees total,
--    accept a blank companion name without error or placeholders, and save the guest's
--    selected relationship category cleanly.

-- 1. Allow optional companion name while keeping primary guest name strictly required
ALTER TABLE public.attendees
  ALTER COLUMN full_name DROP NOT NULL;

ALTER TABLE public.attendees
  DROP CONSTRAINT IF EXISTS attendees_full_name_check;

ALTER TABLE public.attendees
  DROP CONSTRAINT IF EXISTS chk_attendees_primary_name_required;

ALTER TABLE public.attendees
  ADD CONSTRAINT chk_attendees_primary_name_required
  CHECK (
    (is_primary = true AND full_name IS NOT NULL AND char_length(btrim(full_name)) > 0) OR
    (is_primary = false AND (full_name IS NULL OR char_length(btrim(full_name)) > 0))
  );

-- 2. Seed standard relationship categories for `forever-queen-70th`
DO $$
DECLARE
  v_event_id uuid;
BEGIN
  SELECT e.id INTO v_event_id
  FROM public.events e
  WHERE e.slug = 'forever-queen-70th';

  IF v_event_id IS NOT NULL THEN
    PERFORM public.acquire_event_lock(v_event_id);

    INSERT INTO public.relationship_categories (event_id, code, label, sort_order, is_active)
    VALUES
      (v_event_id, 'family', 'Family', 1, true),
      (v_event_id, 'friend', 'Friend', 2, true),
      (v_event_id, 'cousin', 'Cousin', 3, true),
      (v_event_id, 'church', 'Church', 4, true),
      (v_event_id, 'other', 'Other', 5, true)
    ON CONFLICT (event_id, code) DO UPDATE SET
      label = EXCLUDED.label,
      is_active = true;
  END IF;
END;
$$;

-- 3. Update atomic RSVP registration RPC: max 2 attendees total, optional companion name, category priority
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
  v_norm_cat_code     text := NULLIF(lower(btrim(COALESCE(p_category_code, ''))), '');
  v_primary_name      text := btrim(COALESCE(p_primary_name, ''));
  v_companion_name    text := NULLIF(btrim(COALESCE(p_companion_name, '')), '');
  v_max_allowed_party integer;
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

  v_max_allowed_party := LEAST(COALESCE(v_event.max_party_size, 2), 2);
  IF p_party_size IS NULL OR p_party_size < 1 OR p_party_size > v_max_allowed_party THEN
    RETURN jsonb_build_object(
      'ok', false,
      'errorCode', 'INVALID_PARTY_SIZE',
      'maxPartySize', v_max_allowed_party
    );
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
    IF p_party_size > LEAST(v_elig.max_allowed_guests, 2) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'errorCode', 'PARTY_EXCEEDS_INVITATION_LIMIT',
        'maxAllowedGuests', LEAST(v_elig.max_allowed_guests, 2)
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

  -- Resolve relationship category: prefer explicit guest selection if active, else eligibility preset
  IF v_norm_cat_code IS NOT NULL THEN
    SELECT rc.id INTO v_category_id
    FROM public.relationship_categories rc
    WHERE rc.event_id = p_event_id
      AND rc.code = v_norm_cat_code
      AND rc.is_active = true;
  END IF;

  IF v_category_id IS NULL THEN
    v_category_id := v_elig.category_id;
  END IF;

  -- Step 4: Locate and lock required seats BEFORE inserting RSVP/attendee/voucher rows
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

  -- Step 5: Generate unique references and persist RSVP, attendees (optional companion name), seat assignments, and voucher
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

REVOKE ALL ON FUNCTION public.create_rsvp_with_seat_allocation(uuid, text, text, text, integer, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_rsvp_with_seat_allocation(uuid, text, text, text, integer, text, text, text) TO service_role;
