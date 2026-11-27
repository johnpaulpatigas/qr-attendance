import { formatGradeSection } from '@qr-attendance/validation';
import type { DailyReportRow } from './reportService';
import type { WeeklyReportData } from './weeklyReport';

export type ExportCell = string | number;
export type ExportRows = ExportCell[][];

/** RFC 4180 escaping: quote cells containing delimiters/newlines and double quotes. */
export function toCsv(rows: ExportRows): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? '');
          return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
        })
        .join(',')
    )
    .join('\r\n');
}

function safeFilename(value: string): string {
  return value.replace(/[^a-zA-Z0-9-_]+/g, '_').replace(/^_+|_+$/g, '') || 'report';
}

export function buildWeeklyReportRows(report: WeeklyReportData): ExportRows {
  const rows: ExportRows = [
    ['Weekly Attendance Summary'],
    ['Grade & Section', formatGradeSection(report.gradeLevel, report.sectionName)],
    ['Week', `${report.weekStart} to ${report.weekEnd}`],
    ['School Days', report.schoolDays.length],
    ['Enrollment', report.enrollment],
    [],
    ['No.', 'LRN', "Learner's Name", 'Sex', 'Present', 'Late', 'Absent', 'Excused', 'Unrecorded'],
  ];

  report.students.forEach((student, index) => {
    rows.push([
      index + 1,
      student.lrn,
      student.studentName,
      student.sex,
      student.counts.present,
      student.counts.late,
      student.counts.absent,
      student.counts.excused,
      student.counts.unrecorded,
    ]);
  });

  rows.push([
    '',
    '',
    'TOTAL',
    '',
    report.totals.present,
    report.totals.late,
    report.totals.absent,
    report.totals.excused,
    report.totals.unrecorded,
  ]);
  return rows;
}

export function buildDailyReportRows(rows: DailyReportRow[], date: string): ExportRows {
  const exportRows: ExportRows = [
    ['Daily Attendance Log'],
    ['Date', date],
    ['Students', rows.length],
    [],
    ['LRN', "Learner's Name", 'Sex', 'Status', 'Time In', 'Recording Method'],
  ];

  rows.forEach((row) => {
    exportRows.push([
      row.lrn,
      row.studentName,
      row.sex,
      row.status,
      row.recordedAt ? new Date(row.recordedAt).toLocaleTimeString() : '',
      row.source.replace(/_/g, ' '),
    ]);
  });
  return exportRows;
}

function downloadCsv(filename: string, rows: ExportRows) {
  // BOM keeps Excel from misreading UTF-8 student names.
  const blob = new Blob([`\uFEFF${toCsv(rows)}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function exportWeeklyToCsv(report: WeeklyReportData) {
  downloadCsv(
    `weekly_attendance_${safeFilename(report.sectionName)}_${report.weekStart}.csv`,
    buildWeeklyReportRows(report)
  );
}

export function exportDailyToCsv(rows: DailyReportRow[], date: string) {
  downloadCsv(`daily_attendance_${date}.csv`, buildDailyReportRows(rows, date));
}

export async function exportWeeklyToExcel(report: WeeklyReportData) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(buildWeeklyReportRows(report));
  XLSX.utils.book_append_sheet(workbook, sheet, 'Weekly Attendance');
  XLSX.writeFile(
    workbook,
    `weekly_attendance_${safeFilename(report.sectionName)}_${report.weekStart}.xlsx`
  );
}

export async function exportDailyToExcel(rows: DailyReportRow[], date: string) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(buildDailyReportRows(rows, date));
  XLSX.utils.book_append_sheet(workbook, sheet, 'Daily Attendance');
  XLSX.writeFile(workbook, `daily_attendance_${date}.xlsx`);
}
