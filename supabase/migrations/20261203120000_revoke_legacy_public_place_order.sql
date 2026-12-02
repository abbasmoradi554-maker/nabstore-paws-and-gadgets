DO $$
BEGIN
  IF to_regprocedure('public.place_order(jsonb,jsonb)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.place_order(jsonb,jsonb) FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.place_order(jsonb,jsonb) TO service_role';
  END IF;
END
$$;
