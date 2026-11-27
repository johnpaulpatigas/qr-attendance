import type { AttendanceRecord, StudentWithSection } from '@qr-attendance/types';

export interface WeeklyStatusCounts {
  present: number;
  late: number;
  absent: number;
  excused: number;
  unrecorded: number;
}

export interface WeeklyStudentRow {
  studentId: string;
  lrn: string;
  studentName: string;
  sex: string;
  counts: WeeklyStatusCounts;
}

export interface WeeklyReportData {
  sectionName: string;
  gradeLevel: number;
  weekStart: string;
  weekEnd: string;
  schoolDays: string[];
  students: WeeklyStudentRow[];
  totals: WeeklyStatusCounts;
  enrollment: number;
}

function emptyCounts(): WeeklyStatusCounts {
  return { present: 0, late: 0, absent: 0, excused: 0, unrecorded: 0 };
}

function toUtcDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Monday–Sunday range containing the supplied YYYY-MM-DD date. */
export function getWeekRange(dateStr: string): { start: string; end: string } {
  const date = toUtcDate(dateStr);
  const weekday = date.getUTCDay(); // 0 = Sunday
  const offset = weekday === 0 ? -6 : 1 - weekday;
  const start = new Date(date.getTime() + offset * 86_400_000);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  return { start: toIsoDate(start), end: toIsoDate(end) };
}

/** School days (Monday–Friday) within an inclusive ISO date range. */
export function getSchoolDays(start: string, end: string): string[] {
  const days: string[] = [];
  const cursor = toUtcDate(start);
  const last = toUtcDate(end);
  while (cursor.getTime() <= last.getTime()) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(toIsoDate(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function fullName(student: StudentWithSection): string {
  const suffix = student.suffix ? ` ${student.suffix}` : '';
  return `${student.last_name}, ${student.first_name} ${student.middle_name || ''}${suffix}`.trim();
}

export function buildWeeklyReport(input: {
  sectionName: string;
  gradeLevel: number;
  weekStart: string;
  weekEnd: string;
  students: StudentWithSection[];
  attendance: AttendanceRecord[];
}): WeeklyReportData {
  const schoolDays = getSchoolDays(input.weekStart, input.weekEnd);
  // One status per student per day, matching the daily report's last-record-wins rule.
  const attendanceByStudentDay = new Map<string, string>();
  for (const record of input.attendance) {
    attendanceByStudentDay.set(`${record.student_id}_${record.attendance_date}`, record.status);
  }

  const totals = emptyCounts();
  const students = input.students.map((student) => {
    const counts = emptyCounts();
    for (const day of schoolDays) {
      const status = attendanceByStudentDay.get(`${student.id}_${day}`);
      if (
        status === 'present' ||
        status === 'late' ||
        status === 'absent' ||
        status === 'excused'
      ) {
        counts[status]++;
      } else {
        counts.unrecorded++;
      }
    }
    (Object.keys(counts) as Array<keyof WeeklyStatusCounts>).forEach((key) => {
      totals[key] += counts[key];
    });
    return {
      studentId: student.id,
      lrn: student.lrn,
      studentName: fullName(student),
      sex: student.sex,
      counts,
    };
  });

  return {
    sectionName: input.sectionName,
    gradeLevel: input.gradeLevel,
    weekStart: input.weekStart,
    weekEnd: input.weekEnd,
    schoolDays,
    students,
    totals,
    enrollment: students.length,
  };
}
