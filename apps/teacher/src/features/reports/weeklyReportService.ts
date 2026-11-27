import { getSupabaseClient } from '@qr-attendance/supabase';
import type { AttendanceRecord, StudentWithSection } from '@qr-attendance/types';
import { buildWeeklyReport, getWeekRange, type WeeklyReportData } from './weeklyReport';

/** Loads one class's attendance for the Monday–Sunday week containing `date`. */
export async function fetchWeeklyReport(classId: string, date: string): Promise<WeeklyReportData> {
  const client = getSupabaseClient();
  const { start, end } = getWeekRange(date);

  const [{ data: students }, { data: attendance }, { data: section }] = await Promise.all([
    client
      .from('students')
      .select('*')
      .eq('section_id', classId)
      .order('last_name', { ascending: true }),
    client
      .from('attendance')
      .select('*')
      .eq('class_id', classId)
      .gte('attendance_date', start)
      .lte('attendance_date', end),
    client
      .from('class_sections')
      .select('section_name, grade_level')
      .eq('id', classId)
      .maybeSingle(),
  ]);

  return buildWeeklyReport({
    sectionName: section?.section_name || 'Unassigned',
    gradeLevel: section?.grade_level || students?.[0]?.grade_level || 0,
    weekStart: start,
    weekEnd: end,
    students: (students || []) as StudentWithSection[],
    attendance: (attendance || []) as AttendanceRecord[],
  });
}
