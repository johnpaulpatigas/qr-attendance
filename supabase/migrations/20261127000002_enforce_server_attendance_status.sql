-- ==============================================================================
-- Migration: Enforce server-side attendance status for QR scans
-- ==============================================================================
-- The browser must never decide whether a scan is present or late. The
-- record-attendance Edge Function derives the status, but the client also has a
-- direct-insert fallback for poor connectivity. This trigger makes the database
-- the final authority for every QR scan, regardless of the write path.
--
-- Cutoff: 07:45:59.999 Asia/Manila (UTC+8, no DST). Keep in sync with
-- supabase/functions/record-attendance/attendanceStatus.ts.
-- Manual records and corrections (source <> 'qr_scan') are left untouched.

CREATE OR REPLACE FUNCTION public.apply_server_attendance_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  should_normalize BOOLEAN;
  cutoff TIMESTAMPTZ;
BEGIN
  IF NEW.source::text <> 'qr_scan' THEN
    RETURN NEW;
  END IF;

  -- Normalize implausible client timestamps before deriving status. Original
  -- scan times from offline queues are preserved when they are plausible.
  should_normalize := TG_OP = 'INSERT';
  IF TG_OP = 'UPDATE' AND NEW.recorded_at IS DISTINCT FROM OLD.recorded_at THEN
    should_normalize := TRUE;
  END IF;

  IF should_normalize THEN
    IF NEW.recorded_at > NOW() + INTERVAL '5 minutes'
       OR (NEW.recorded_at AT TIME ZONE 'Asia/Manila')::date <> NEW.attendance_date THEN
      NEW.recorded_at := NOW();
    END IF;
  END IF;

  IF NEW.attendance_type::text = 'time_out' THEN
    NEW.status := 'present'::public.attendance_status;
  ELSE
    cutoff := (NEW.attendance_date + TIME '07:45:59.999') AT TIME ZONE 'Asia/Manila';
    NEW.status := CASE
      WHEN NEW.recorded_at > cutoff THEN 'late'::public.attendance_status
      ELSE 'present'::public.attendance_status
    END;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_apply_server_attendance_status ON public.attendance;

CREATE TRIGGER trg_apply_server_attendance_status
BEFORE INSERT OR UPDATE ON public.attendance
FOR EACH ROW
EXECUTE FUNCTION public.apply_server_attendance_status();
