/**
 * Server-side attendance status rules.
 *
 * Kept free of Deno imports so the same rules can be unit tested with Vitest.
 * The school operates in Asia/Manila (UTC+8, no DST). Keep this cutoff in sync
 * with the database trigger in
 * supabase/migrations/20261127000002_enforce_server_attendance_status.sql.
 */

export type AttendanceType = 'time_in' | 'time_out';
export type AttendanceStatus = 'present' | 'late';

export const SCHOOL_UTC_OFFSET_HOURS = 8;
export const TIME_IN_CUTOFF_HOUR = 7;
export const TIME_IN_CUTOFF_MINUTE = 45;
export const TIME_IN_CUTOFF_SECOND = 59;
export const TIME_IN_CUTOFF_MILLISECOND = 999;
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HOUR_MS = 60 * 60 * 1000;

function isValidDateString(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/** Calendar date at the school's local time for a given instant. */
export function toSchoolLocalDate(instant: Date): string {
  return new Date(instant.getTime() + SCHOOL_UTC_OFFSET_HOURS * HOUR_MS).toISOString().slice(0, 10);
}

/** The instant corresponding to the time-in cutoff on a school date. */
export function getTimeInCutoff(attendanceDate: string): Date | null {
  if (!isValidDateString(attendanceDate)) return null;
  const [year, month, day] = attendanceDate.split('-').map(Number);
  return new Date(
    Date.UTC(
      year,
      month - 1,
      day,
      TIME_IN_CUTOFF_HOUR - SCHOOL_UTC_OFFSET_HOURS,
      TIME_IN_CUTOFF_MINUTE,
      TIME_IN_CUTOFF_SECOND,
      TIME_IN_CUTOFF_MILLISECOND
    )
  );
}

/**
 * Status is always derived by the server. Time out scans are never late.
 */
export function calculateAttendanceStatus(
  attendanceType: AttendanceType,
  attendanceDate: string,
  scanTime: Date
): AttendanceStatus {
  if (attendanceType === 'time_out') return 'present';
  const cutoff = getTimeInCutoff(attendanceDate);
  if (!cutoff) return 'present';
  return scanTime.getTime() > cutoff.getTime() ? 'late' : 'present';
}

/**
 * Offline scans may be synced days later, so the original client timestamp is
 * useful — but only when it is plausible. Reject future timestamps and
 * timestamps from a different school date, falling back to server time.
 */
export function resolveScanTime(
  attendanceDate: string,
  clientRecordedAt: string | undefined,
  serverNow: Date
): Date {
  if (!clientRecordedAt) return serverNow;

  const parsed = new Date(clientRecordedAt);
  if (Number.isNaN(parsed.getTime())) return serverNow;
  if (parsed.getTime() > serverNow.getTime() + MAX_FUTURE_SKEW_MS) return serverNow;
  if (toSchoolLocalDate(parsed) !== attendanceDate) return serverNow;

  return parsed;
}
