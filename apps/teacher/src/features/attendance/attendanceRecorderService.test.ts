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

  it('strips client-invented session ids so they never reach a UUID column', () => {
    const request = buildRecordAttendanceRequest({
      qr_payload: 'ATTENDANCE:student-uuid',
      class_id: '594edfee-1125-460b-84f0-3e359eff8415',
      session_id: 'offline_sess_594edfee-1125-460b-84f0-3e359eff8415_2026-12-15_afternoon',
      attendance_date: '2026-12-15',
    });

    expect(request.session_id).toBeUndefined();
  });

  it('keeps a real server session UUID and normalizes legacy types', () => {
    const serverSessionId = '594edfee-1125-460b-84f0-3e359eff8415';
    const request = buildRecordAttendanceRequest({
      qr_payload: 'ATTENDANCE:student-uuid',
      class_id: 'class-uuid',
      session_id: serverSessionId,
      attendance_date: '2026-12-15',
      // Legacy values persisted by older builds; cast like a stored payload.
      attendance_type: 'afternoon' as never,
    });

    expect(request.session_id).toBe(serverSessionId);
    expect(request.attendance_type).toBe('time_out');
  });
});
