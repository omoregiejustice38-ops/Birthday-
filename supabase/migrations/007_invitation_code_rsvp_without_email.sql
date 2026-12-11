-- Invitation-code RSVP does not require collecting an email address.
ALTER TABLE public.rsvps ALTER COLUMN primary_email DROP NOT NULL;
ALTER TABLE public.rsvps DROP CONSTRAINT IF EXISTS rsvps_primary_email_check;

DO $migration$
DECLARE
  v_definition text;
BEGIN
  v_definition := pg_get_functiondef(
    'public.create_rsvp_with_seat_allocation(uuid,text,text,text,integer,text,text,text)'::regprocedure
  );

  -- Make this migration safe to reapply if the function has already been updated.
  IF position('ELSIF v_norm_email IS NOT NULL THEN' in v_definition) = 0 THEN
    v_definition := replace(
      v_definition,
      'v_norm_email        text := lower(btrim(COALESCE(p_email, '''')));',
      'v_norm_email        text := NULLIF(lower(btrim(COALESCE(p_email, ''''))), '''');'
    );
    v_definition := replace(
      v_definition,
      'IF v_primary_name = '''' OR v_norm_email = '''' THEN',
      'IF v_primary_name = '''' THEN'
    );
    v_definition := replace(
      v_definition,
      E'  ELSE\n    SELECT * INTO v_elig\n    FROM public.invitation_eligibility ie\n    WHERE ie.event_id = p_event_id\n      AND ie.email_normalized = v_norm_email\n    FOR UPDATE;\n  END IF;',
      E'  ELSIF v_norm_email IS NOT NULL THEN\n    SELECT * INTO v_elig\n    FROM public.invitation_eligibility ie\n    WHERE ie.event_id = p_event_id\n      AND ie.email_normalized = v_norm_email\n    FOR UPDATE;\n  END IF;'
    );

    IF position('v_norm_email        text := NULLIF' in v_definition) = 0
       OR position('IF v_primary_name = '''' THEN' in v_definition) = 0
       OR position('ELSIF v_norm_email IS NOT NULL THEN' in v_definition) = 0 THEN
      RAISE EXCEPTION 'Could not safely update RSVP function for optional email.';
    END IF;

    EXECUTE v_definition;
  END IF;
END;
$migration$;
