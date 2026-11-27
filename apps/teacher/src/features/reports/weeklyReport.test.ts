import { describe, expect, it } from 'vitest';
import type { AttendanceRecord, StudentWithSection } from '@qr-attendance/types';
import { buildWeeklyReport, getSchoolDays, getWeekRange } from './weeklyReport';

function student(id: string, overrides: Partial<StudentWithSection> = {}): StudentWithSection {
  return {
    id,
    lrn: `1082349812${id.padStart(2, '0')}`,
    last_name: 'Dela Cruz',
    first_name: 'Juan',
    middle_name: null,
    suffix: null,
    sex: 'MALE',
    birth_date: '2008-05-14',
    grade_level: 10,
    section_id: 'section-1',
    school_year_id: 'sy-1',
    qr_identifier: `qr-${id}`,
    created_at: '2026-08-01T00:00:00Z',
    updated_at: '2026-08-01T00:00:00Z',
    ...overrides,
  };
}

function attendance(
  studentId: string,
  date: string,
  status: AttendanceRecord['status']
): AttendanceRecord {
  return {
    id: `${studentId}-${date}`,
    student_id: studentId,
    class_id: 'section-1',
    attendance_session_id: 'session-1',
    attendance_date: date,
    attendance_type: 'time_in',
    status,
    recorded_at: `${date}T07:30:00Z`,
    recorded_by: 'teacher-1',
    source: 'qr_scan',
    notes: null,
    created_at: `${date}T07:30:00Z`,
    updated_at: `${date}T07:30:00Z`,
  };
}

describe('getWeekRange', () => {
  it('returns Monday through Sunday for a weekday', () => {
    expect(getWeekRange('2026-11-25')).toEqual({ start: '2026-11-23', end: '2026-11-29' });
  });

  it('treats Sunday as the end of the week, not the start', () => {
    expect(getWeekRange('2026-11-29')).toEqual({ start: '2026-11-23', end: '2026-11-29' });
  });

  it('handles a month boundary', () => {
    expect(getWeekRange('2026-12-01')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });
});

describe('getSchoolDays', () => {
  it('includes only Monday through Friday', () => {
    const days = getSchoolDays('2026-11-23', '2026-11-29');
    expect(days).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
  });

  it('returns an empty list when the range is only a weekend', () => {
    expect(getSchoolDays('2026-11-28', '2026-11-29')).toEqual([]);
  });
});

describe('buildWeeklyReport', () => {
  it('counts one status per student per school day and reports unrecorded days', () => {
    const report = buildWeeklyReport({
      sectionName: 'STEM A',
      gradeLevel: 10,
      weekStart: '2026-11-23',
      weekEnd: '2026-11-29',
      students: [student('1')],
      attendance: [
        attendance('1', '2026-11-23', 'present'),
        attendance('1', '2026-11-24', 'late'),
        attendance('1', '2026-11-25', 'excused'),
        // Weekend dates and out-of-range dates must not be counted.
        attendance('1', '2026-11-28', 'present'),
        attendance('1', '2026-11-30', 'present'),
      ],
    });

    expect(report.schoolDays).toHaveLength(5);
    expect(report.students[0].counts).toEqual({
      present: 1,
      late: 1,
      absent: 0,
      excused: 1,
      unrecorded: 2,
    });
    expect(report.totals).toEqual(report.students[0].counts);
    expect(report.enrollment).toBe(1);
  });

  it('uses the last attendance record when a student has multiple scans in a day', () => {
    const report = buildWeeklyReport({
      sectionName: 'STEM A',
      gradeLevel: 10,
      weekStart: '2026-11-23',
      weekEnd: '2026-11-23',
      students: [student('1'), student('2')],
      attendance: [
        attendance('1', '2026-11-23', 'present'),
        attendance('1', '2026-11-23', 'late'),
        attendance('2', '2026-11-23', 'absent'),
      ],
    });

    expect(report.students[0].counts.late).toBe(1);
    expect(report.students[0].counts.present).toBe(0);
    expect(report.totals).toEqual({
      present: 0,
      late: 1,
      absent: 1,
      excused: 0,
      unrecorded: 0,
    });
  });
});
