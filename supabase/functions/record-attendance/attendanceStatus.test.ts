import { describe, expect, it } from 'vitest';
import { calculateAttendanceStatus, resolveScanTime, toSchoolLocalDate } from './attendanceStatus';

const attendanceDate = '2026-08-21';

const atSchoolTime = (hour: number, minute = 0): Date =>
  new Date(Date.UTC(2026, 7, 21, hour - 8, minute, 0, 0));

describe('calculateAttendanceStatus', () => {
  it('marks a time_in scan before 7:45:59.999 school time as present', () => {
    const scanTime = atSchoolTime(7, 45);
    expect(calculateAttendanceStatus('time_in', attendanceDate, scanTime)).toBe('present');
  });

  it('marks a time_in scan after the cutoff as late', () => {
    const scanTime = atSchoolTime(8, 5);
    expect(calculateAttendanceStatus('time_in', attendanceDate, scanTime)).toBe('late');
  });

  it('never marks time_out scans as late', () => {
    expect(calculateAttendanceStatus('time_out', attendanceDate, atSchoolTime(6))).toBe('present');
    expect(calculateAttendanceStatus('time_out', attendanceDate, atSchoolTime(17))).toBe('present');
  });

  it('uses the school date cutoff even when the server is in a different timezone', () => {
    // 08:05 school time is 00:05 UTC on the same calendar day.
    const scanTime = new Date('2026-08-21T00:05:00.000Z');
    expect(calculateAttendanceStatus('time_in', attendanceDate, scanTime)).toBe('late');
  });
});

describe('resolveScanTime', () => {
  const syncedAt = new Date('2026-08-22T02:00:00.000Z'); // 10:00 school time, next day

  it('uses the original scan time for an offline scan synced later', () => {
    const originalScan = new Date('2026-08-21T00:05:00.000Z'); // 08:05 school time
    expect(resolveScanTime(attendanceDate, originalScan.toISOString(), syncedAt)).toEqual(
      originalScan
    );
    expect(
      calculateAttendanceStatus(
        'time_in',
        attendanceDate,
        resolveScanTime(attendanceDate, originalScan.toISOString(), syncedAt)
      )
    ).toBe('late');
  });

  it('ignores a future client timestamp', () => {
    const future = new Date('2026-08-22T00:00:00.000Z');
    expect(resolveScanTime(attendanceDate, future.toISOString(), syncedAt)).toEqual(syncedAt);
  });

  it('ignores a timestamp from a different school date', () => {
    const otherDay = new Date('2026-08-19T23:00:00.000Z'); // 07:00 school time, previous day
    expect(resolveScanTime(attendanceDate, otherDay.toISOString(), syncedAt)).toEqual(syncedAt);
  });

  it('ignores an invalid timestamp', () => {
    expect(resolveScanTime(attendanceDate, 'not-a-date', syncedAt)).toEqual(syncedAt);
  });

  it('falls back to server time when no timestamp is supplied', () => {
    expect(resolveScanTime(attendanceDate, undefined, syncedAt)).toEqual(syncedAt);
  });
});

describe('toSchoolLocalDate', () => {
  it('converts UTC instants to the Asia/Manila calendar date', () => {
    expect(toSchoolLocalDate(new Date('2026-08-20T16:00:00.000Z'))).toBe('2026-08-21');
    expect(toSchoolLocalDate(new Date('2026-08-21T00:05:00.000Z'))).toBe('2026-08-21');
  });
});
