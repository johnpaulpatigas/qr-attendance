-- ==============================================================================
-- Migration: Create Database-Backed Health Check Heartbeat
-- ==============================================================================
-- A single row is updated on every health check so repeated calls cannot grow
-- the table without bound. Only the service role can read or write it.

-- 1. Singleton heartbeat table
CREATE TABLE IF NOT EXISTS public.health_checks (
  id TEXT PRIMARY KEY DEFAULT 'system' CHECK (id = 'system'),
  last_check_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  check_count BIGINT NOT NULL DEFAULT 0 CHECK (check_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.health_checks (id)
VALUES ('system')
ON CONFLICT (id) DO NOTHING;

-- 2. Lock down direct client access
ALTER TABLE public.health_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.health_checks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.health_checks TO service_role;

-- 3. Service-role RPC used by the health-check Edge Function
CREATE OR REPLACE FUNCTION public.record_health_check()
RETURNS TABLE (last_check_at TIMESTAMPTZ, check_count BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.health_checks (id, last_check_at, check_count, updated_at)
  VALUES ('system', NOW(), 1, NOW())
  ON CONFLICT (id) DO UPDATE
    SET last_check_at = EXCLUDED.last_check_at,
        check_count = public.health_checks.check_count + 1,
        updated_at = EXCLUDED.updated_at;

  RETURN QUERY
    SELECT h.last_check_at, h.check_count
    FROM public.health_checks h
    WHERE h.id = 'system';
END;
$$;

REVOKE ALL ON FUNCTION public.record_health_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_health_check() TO service_role;
