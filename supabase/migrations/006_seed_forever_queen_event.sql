-- Forever Queen Stage 2 — Migration 006
-- Seeds the Forever Queen 70th Birthday event record (capacity 130, max party size 2).
-- Deliberately omits seating zones, table counts, and table capacities so administrators
-- configure them explicitly without hardcoded assumptions.

DO $$
DECLARE
  v_event_id uuid;
BEGIN
  SELECT e.id INTO v_event_id
  FROM public.events e
  WHERE e.slug = 'forever-queen-70th';

  IF v_event_id IS NULL THEN
    v_event_id := gen_random_uuid();
    PERFORM public.acquire_event_lock(v_event_id);

    INSERT INTO public.events (
      id,
      slug,
      name,
      description,
      event_type,
      status,
      total_capacity,
      max_party_size,
      starts_at,
      venue_address
    )
    VALUES (
      v_event_id,
      'forever-queen-70th',
      'Forever Queen — 70th Birthday Celebration',
      'Honouring seventy remarkable years of Justina Ehimen.',
      'birthday',
      'published',
      130,
      2,
      '2027-01-05T13:00:00+01:00',
      '1A Yomi Ishola Street, off Kike Adeyemi Street, off Ailegun Road, Ejigbo, Lagos State, Nigeria'
    );

    INSERT INTO public.event_settings (
      event_id,
      allow_split_party_fallback,
      require_consecutive_for_multi_seat,
      require_invitation_eligibility,
      voucher_prefix,
      rsvp_open
    )
    VALUES (
      v_event_id,
      false,
      true,
      true,
      'FQ',
      true
    );
  END IF;
END;
$$;
