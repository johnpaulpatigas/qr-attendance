import { describe, expect, it } from 'vitest';
import type { DailyReportRow } from './reportService';
import type { WeeklyReportData } from './weeklyReport';
import { buildDailyReportRows, buildWeeklyReportRows, toCsv } from './reportExporter';

const weeklyReport: WeeklyReportData = {
  sectionName: 'STEM A',
  gradeLevel: 10,
  weekStart: '2026-11-23',
  weekEnd: '2026-11-29',
  schoolDays: ['2026-11-23', '2026-11-24'],
  students: [
    {
      studentId: 'student-1',
      lrn: '108234981234',
      studentName: 'Dela Cruz, Juan',
      sex: 'MALE',
      counts: { present: 1, late: 1, absent: 0, excused: 0, unrecorded: 0 },
    },
  ],
  totals: { present: 1, late: 1, absent: 0, excused: 0, unrecorded: 0 },
  enrollment: 1,
};

const dailyRow: DailyReportRow = {
  studentId: 'student-1',
  lrn: '108234981234',
  studentName: 'Dela Cruz, Juan',
  sex: 'MALE',
  status: 'present',
  recordedAt: '2026-11-23T07:30:00Z',
  source: 'qr_scan',
};

describe('toCsv', () => {
  it('escapes commas, quotes and newlines', () => {
    expect(
      toCsv([
        ['Dela Cruz, "Juan"', 'line1\nline2'],
        [1, 'plain'],
      ])
    ).toBe('"Dela Cruz, ""Juan""","line1\nline2"\r\n1,plain');
  });
});

describe('buildWeeklyReportRows', () => {
  it('includes metadata, per-student counts and totals', () => {
    const rows = buildWeeklyReportRows(weeklyReport);
    expect(rows).toContainEqual(['Grade & Section', 'Grade 10 — STEM A']);
    expect(rows).toContainEqual([1, '108234981234', 'Dela Cruz, Juan', 'MALE', 1, 1, 0, 0, 0]);
    expect(rows.at(-1)).toEqual(['', '', 'TOTAL', '', 1, 1, 0, 0, 0]);
  });
});

describe('buildDailyReportRows', () => {
  it('formats the date and normalizes the source label', () => {
    const rows = buildDailyReportRows([dailyRow], '2026-11-23');
    expect(rows).toContainEqual(['Date', '2026-11-23']);
    expect(rows).toContainEqual([
      '108234981234',
      'Dela Cruz, Juan',
      'MALE',
      'present',
      expect.any(String),
      'qr scan',
    ]);
  });
});
