import { describe, expect, it } from 'vitest';
import { INTERNAL_TOKEN_HEADER, isBoundAttendance, isInternalRequest } from './authorization';

describe('isInternalRequest', () => {
  it('accepts only the exact shared secret', () => {
    expect(isInternalRequest('correct-secret', 'correct-secret')).toBe(true);
    expect(isInternalRequest('wrong-secret', 'correct-secret')).toBe(false);
  });

  it('fails closed when the header or configured secret is missing', () => {
    expect(isInternalRequest(null, 'correct-secret')).toBe(false);
    expect(isInternalRequest('correct-secret', '')).toBe(false);
  });

  it('uses a header that is not exposed to browsers', () => {
    expect(INTERNAL_TOKEN_HEADER).toBe('x-internal-notification-token');
  });
});

describe('isBoundAttendance', () => {
  const studentId = 'student-uuid';

  it('requires an existing record belonging to the requested student', () => {
    expect(
      isBoundAttendance({ id: 'att-uuid', student_id: studentId, status: 'late' }, studentId)
    ).toBe(true);
    expect(
      isBoundAttendance({ id: 'att-uuid', student_id: 'other-student', status: 'late' }, studentId)
    ).toBe(false);
    expect(isBoundAttendance(null, studentId)).toBe(false);
  });
});
