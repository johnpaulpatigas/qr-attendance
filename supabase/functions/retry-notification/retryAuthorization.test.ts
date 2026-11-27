import { describe, expect, it } from 'vitest';
import {
  isRetryableNotification,
  isUuid,
  MAX_FAILED_ATTEMPTS,
  type RetryableLogBinding,
} from './retryAuthorization';

const log: RetryableLogBinding = {
  id: '11111111-1111-4111-8111-111111111111',
  recipient_profile_id: 'parent-1',
  student_id: 'student-1',
  attendance_id: '22222222-2222-4222-8222-222222222222',
  status: 'failed',
};

describe('isUuid', () => {
  it('accepts UUIDs and rejects other values', () => {
    expect(isUuid(log.attendance_id)).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid(null)).toBe(false);
  });
});

describe('isRetryableNotification', () => {
  it('allows the original recipient to retry their own failed log', () => {
    expect(isRetryableNotification(log, 'parent-1', 'student-1')).toBe(true);
  });

  it('rejects successful, pending and missing logs', () => {
    expect(isRetryableNotification({ ...log, status: 'sent' }, 'parent-1', 'student-1')).toBe(
      false
    );
    expect(isRetryableNotification({ ...log, status: 'pending' }, 'parent-1', 'student-1')).toBe(
      false
    );
    expect(isRetryableNotification(null, 'parent-1', 'student-1')).toBe(false);
  });

  it('rejects a different recipient or child', () => {
    expect(isRetryableNotification(log, 'parent-2', 'student-1')).toBe(false);
    expect(isRetryableNotification(log, 'parent-1', 'student-2')).toBe(false);
  });

  it('requires a real attendance binding', () => {
    expect(isRetryableNotification({ ...log, attendance_id: null }, 'parent-1', 'student-1')).toBe(
      false
    );
  });

  it('caps retries at three failed attempts', () => {
    expect(isRetryableNotification(log, 'parent-1', 'student-1', 2)).toBe(true);
    expect(isRetryableNotification(log, 'parent-1', 'student-1', MAX_FAILED_ATTEMPTS)).toBe(true);
    expect(isRetryableNotification(log, 'parent-1', 'student-1', MAX_FAILED_ATTEMPTS + 1)).toBe(
      false
    );
  });
});
