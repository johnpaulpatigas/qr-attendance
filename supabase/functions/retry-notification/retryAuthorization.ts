/**
 * Pure authorization helpers for the notification retry function.
 * Kept free of Deno imports so the rules can be unit tested with Vitest.
 */

/** Includes the current failed log; at most three failed attempts per delivery. */
export const MAX_FAILED_ATTEMPTS = 3;

export interface RetryableLogBinding {
  id: string;
  recipient_profile_id: string;
  student_id: string;
  attendance_id: string | null;
  status: string;
}

export function isUuid(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

/**
 * A retry is allowed only for the original recipient's own failed log, for the
 * same child, while the attempts cap has not been reached. This prevents a
 * caller from replaying someone else's log or retrying a successful delivery.
 */
export function isRetryableNotification(
  log: RetryableLogBinding | null | undefined,
  profileId: string,
  studentId: string,
  failedAttemptCount = 1
): log is RetryableLogBinding {
  return Boolean(
    log &&
      log.status === 'failed' &&
      log.recipient_profile_id === profileId &&
      log.student_id === studentId &&
      isUuid(log.attendance_id) &&
      Number.isInteger(failedAttemptCount) &&
      failedAttemptCount > 0 &&
      failedAttemptCount <= MAX_FAILED_ATTEMPTS
  );
}
