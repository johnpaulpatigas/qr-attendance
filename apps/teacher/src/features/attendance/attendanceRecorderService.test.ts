import { describe, it, expect } from 'vitest';
import {
  buildRecordAttendanceRequest,
  calculateAttendanceStatus,
} from './attendanceRecorderService';

describe('calculateAttendanceStatus', () => {
  it('marks time_in on past date as late when scanned on the next day', () => {
    const scanTime = new Date(2026, 7, 21, 0, 33, 0);
    const status = calculateAttendanceStatus('time_in', '2026-08-20', scanTime);
    expect(status).toBe('late');
  });

  it('marks time_in before 7:45 AM as present', () => {
    const scanTime = new Date(2026, 7, 21, 7, 20, 0);
    const status = calculateAttendanceStatus('time_in', '2026-08-21', scanTime);
    expect(status).toBe('present');
  });

  it('marks time_in after 7:45 AM as late', () => {
    const scanTime = new Date(2026, 7, 21, 8, 5, 0);
    const status = calculateAttendanceStatus('time_in', '2026-08-21', scanTime);
    expect(status).toBe('late');
  });

  it('marks time_out always as present regardless of time', () => {
    const earlyDeparture = new Date(2026, 7, 21, 11, 45, 0);
    const lateDeparture = new Date(2026, 7, 21, 16, 30, 0);
    expect(calculateAttendanceStatus('time_out', '2026-08-21', earlyDeparture)).toBe('present');
    expect(calculateAttendanceStatus('time_out', '2026-08-21', lateDeparture)).toBe('present');
  });
});

describe('buildRecordAttendanceRequest', () => {
  it('never sends a client-chosen status to the Edge Function', () => {
    const request = buildRecordAttendanceRequest({
      qr_payload: 'ATTENDANCE:student-uuid',
      class_id: 'class-uuid',
      attendance_date: '2026-08-21',
      status: 'present',
      recorded_at: '2026-08-21T00:05:00.000Z',
    });

    expect(request).not.toHaveProperty('status');
    expect(request.recorded_at).toBe('2026-08-21T00:05:00.000Z');
    expect(request.attendance_type).toBe('time_in');
  });
});
