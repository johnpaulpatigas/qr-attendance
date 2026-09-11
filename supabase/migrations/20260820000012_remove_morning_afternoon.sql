-- Migration: Remove morning and afternoon from session_type enum and schema defaults

-- 1. Deduplicate any potential sessions/attendance before updating
DO $$
DECLARE
  dup RECORD;
BEGIN
  -- For each class_id, attendance_date where both morning and time_in exist:
  -- Point attendance from morning session to time_in session, then delete morning session
  FOR dup IN
    SELECT s_old.id AS old_id, s_new.id AS new_id
    FROM public.attendance_sessions s_old
    JOIN public.attendance_sessions s_new 
      ON s_old.class_id = s_new.class_id 
      AND s_old.attendance_date = s_new.attendance_date
    WHERE s_old.session_type::text = 'morning' AND s_new.session_type::text = 'time_in'
  LOOP
    UPDATE public.attendance SET attendance_session_id = dup.new_id WHERE attendance_session_id = dup.old_id;
    DELETE FROM public.attendance_sessions WHERE id = dup.old_id;
  END LOOP;

  -- Same for afternoon and time_out:
  FOR dup IN
    SELECT s_old.id AS old_id, s_new.id AS new_id
    FROM public.attendance_sessions s_old
    JOIN public.attendance_sessions s_new 
      ON s_old.class_id = s_new.class_id 
      AND s_old.attendance_date = s_new.attendance_date
    WHERE s_old.session_type::text = 'afternoon' AND s_new.session_type::text = 'time_out'
  LOOP
    UPDATE public.attendance SET attendance_session_id = dup.new_id WHERE attendance_session_id = dup.old_id;
    DELETE FROM public.attendance_sessions WHERE id = dup.old_id;
  END LOOP;
END $$;

-- If both morning and time_in exist for the same student on the same date, delete the old morning one:
DELETE FROM public.attendance a_old
USING public.attendance a_new
WHERE a_old.student_id = a_new.student_id
  AND a_old.attendance_date = a_new.attendance_date
  AND a_old.attendance_type::text = 'morning'
  AND a_new.attendance_type::text = 'time_in';

-- If both afternoon and time_out exist for the same student on the same date, delete the old afternoon one:
DELETE FROM public.attendance a_old
USING public.attendance a_new
WHERE a_old.student_id = a_new.student_id
  AND a_old.attendance_date = a_new.attendance_date
  AND a_old.attendance_type::text = 'afternoon'
  AND a_new.attendance_type::text = 'time_out';

-- 2. Update remaining morning/afternoon records to time_in/time_out
UPDATE public.attendance_sessions SET session_type = 'time_in' WHERE session_type::text = 'morning';
UPDATE public.attendance_sessions SET session_type = 'time_out' WHERE session_type::text = 'afternoon';
UPDATE public.attendance SET attendance_type = 'time_in' WHERE attendance_type::text = 'morning';
UPDATE public.attendance SET attendance_type = 'time_out' WHERE attendance_type::text = 'afternoon';

-- 3. Rename old enum and create new enum strictly with ('time_in', 'time_out')
ALTER TYPE public.session_type RENAME TO session_type_old;

CREATE TYPE public.session_type AS ENUM ('time_in', 'time_out');

-- 4. Update attendance_sessions table
ALTER TABLE public.attendance_sessions 
  ALTER COLUMN session_type DROP DEFAULT,
  ALTER COLUMN session_type TYPE public.session_type USING (
    CASE 
      WHEN session_type::text = 'afternoon' OR session_type::text = 'time_out' THEN 'time_out'::public.session_type
      ELSE 'time_in'::public.session_type
    END
  ),
  ALTER COLUMN session_type SET DEFAULT 'time_in';

-- 5. Update attendance table
ALTER TABLE public.attendance 
  ALTER COLUMN attendance_type DROP DEFAULT,
  ALTER COLUMN attendance_type TYPE public.session_type USING (
    CASE 
      WHEN attendance_type::text = 'afternoon' OR attendance_type::text = 'time_out' THEN 'time_out'::public.session_type
      ELSE 'time_in'::public.session_type
    END
  ),
  ALTER COLUMN attendance_type SET DEFAULT 'time_in';

-- 6. Drop old enum
DROP TYPE public.session_type_old;
