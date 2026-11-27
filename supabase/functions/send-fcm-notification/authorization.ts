/**
 * Pure authorization helpers for the notification function.
 * Kept free of Deno imports so they can be unit tested with Vitest.
 */

export const INTERNAL_TOKEN_HEADER = 'x-internal-notification-token';

export interface AttendanceBinding {
  id: string;
  student_id: string;
  status: string;
}

/** Only the record-attendance function knows the shared internal secret. */
export function isInternalRequest(headerValue: string | null, expectedSecret: string): boolean {
  if (!headerValue || !expectedSecret) return false;
  return headerValue === expectedSecret;
}

/** Notification content must come from the persisted attendance record. */
export function isBoundAttendance(
  record: AttendanceBinding | null | undefined,
  studentId: string
): boolean {
  return Boolean(record && record.id && record.student_id === studentId);
}
