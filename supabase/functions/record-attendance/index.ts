import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.43.4';
import { calculateAttendanceStatus, resolveScanTime } from './attendanceStatus.ts';
import { isServerSessionId, normalizeSessionType } from './sessionId.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface RecordAttendancePayload {
  qr_payload: string;
  class_id: string;
  session_id?: string;
  attendance_date: string;
  session_type?: 'time_in' | 'time_out';
  attendance_type?: 'time_in' | 'time_out';
  /** Original client scan time, used for offline scans. Never trusted for status. */
  recorded_at?: string;
  client_event_id?: string;
  subject_name?: string | null;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'unauthorized',
          message: 'Missing Authorization header',
        }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const token = authHeader.replace('Bearer ', '');
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);

    if (authError || !user) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'unauthorized',
          message: 'Invalid authentication token',
        }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role, full_name')
      .eq('id', user.id)
      .single();

    if (profileError || !profile || (profile.role !== 'teacher' && profile.role !== 'admin')) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'unauthorized',
          message: 'Only teachers and administrators can record attendance.',
        }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body: RecordAttendancePayload = await req.json();
    const {
      qr_payload,
      class_id,
      session_id,
      attendance_date,
      session_type,
      attendance_type,
      recorded_at,
      subject_name,
    } = body;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(attendance_date || '')) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'invalid_date',
          message: 'Invalid attendance date format. Expected YYYY-MM-DD.',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Offline queues from older builds may carry legacy morning/afternoon.
    const effectiveType: 'time_in' | 'time_out' = normalizeSessionType(
      attendance_type || session_type
    );
    // Status and recorded time are decided here, never accepted from the browser.
    const serverNow = new Date();
    const scanTime = resolveScanTime(attendance_date, recorded_at, serverNow);
    const authoritativeStatus = calculateAttendanceStatus(effectiveType, attendance_date, scanTime);

    if (profile.role !== 'admin') {
      const { data: classSection, error: classError } = await supabase
        .from('class_sections')
        .select('id, teacher_id, adviser_id')
        .eq('id', class_id)
        .single();

      const isAdviser = Boolean(
        classSection &&
          (classSection.teacher_id === user.id ||
            classSection.adviser_id === user.id ||
            (!classSection.teacher_id && !classSection.adviser_id))
      );

      let isSubjectTeacher = false;
      if (!isAdviser) {
        const { data: subjectAssignment } = await supabase
          .from('section_subject_teachers')
          .select('id')
          .eq('class_id', class_id)
          .eq('teacher_id', user.id)
          .limit(1)
          .maybeSingle();

        isSubjectTeacher = Boolean(subjectAssignment);
      }

      if (classError || (!isAdviser && !isSubjectTeacher)) {
        return new Response(
          JSON.stringify({
            success: false,
            status: 'unauthorized',
            message: 'You are not authorized to record attendance for this class.',
          }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    const QR_PREFIX = 'ATTENDANCE:';
    if (!qr_payload || !qr_payload.startsWith(QR_PREFIX)) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'invalid_qr',
          message: 'Invalid Student QR format.',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const qrIdentifier = qr_payload.slice(QR_PREFIX.length).trim();
    if (!qrIdentifier) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'invalid_qr',
          message: 'Empty student QR identifier.',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: student, error: studentError } = await supabase
      .from('students')
      .select('id, lrn, first_name, last_name, middle_name, suffix, section_id')
      .eq('qr_identifier', qrIdentifier)
      .maybeSingle();

    if (studentError || !student) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'invalid_qr',
          message: 'Student QR code not found in database.',
        }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (student.section_id !== class_id) {
      const { data: actualSec } = await supabase
        .from('class_sections')
        .select('grade_level, section_name')
        .eq('id', student.section_id)
        .maybeSingle();

      const cleanActualSec = actualSec?.section_name
        ? actualSec.section_name
            .replace(/^(?:grade\s*\d+|gr\.\s*\d+|g\d+|\d+)\s*[-—–:]?\s*/i, '')
            .trim() || actualSec.section_name
        : '';
      const actualSecName = actualSec
        ? `Grade ${actualSec.grade_level} — ${cleanActualSec}`
        : 'another class section';
      const studentFullName = `${student.first_name} ${student.last_name}`.trim();

      return new Response(
        JSON.stringify({
          success: false,
          status: 'not_enrolled',
          message: `Student Not Enrolled: ${studentFullName} is enrolled in ${actualSecName}.`,
          student: {
            id: student.id,
            lrn: student.lrn,
            first_name: student.first_name,
            last_name: student.last_name,
            middle_name: student.middle_name,
            suffix: student.suffix,
          },
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: existingAttendance } = await supabase
      .from('attendance')
      .select('*')
      .eq('student_id', student.id)
      .eq('attendance_date', attendance_date)
      .eq('attendance_type', effectiveType)
      .maybeSingle();

    const studentFullName = `${student.first_name} ${student.last_name}`.trim();
    const typeLabel =
      effectiveType === 'time_in'
        ? 'TIME IN'
        : effectiveType === 'time_out'
          ? 'TIME OUT'
          : effectiveType.toUpperCase();

    if (existingAttendance) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'already_recorded',
          message: `Already Recorded: ${studentFullName} has already recorded ${typeLabel} today at ${new Date(existingAttendance.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
          student: {
            id: student.id,
            lrn: student.lrn,
            first_name: student.first_name,
            last_name: student.last_name,
            middle_name: student.middle_name,
            suffix: student.suffix,
          },
          attendance: existingAttendance,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let serverSessionId = session_id;
    // Any non-UUID id is client-invented (offline_sess_..., fallback_..., ...)
    // and must be resolved to a real server session before the insert below.
    if (!isServerSessionId(serverSessionId)) {
      let sessionQuery = supabase
        .from('attendance_sessions')
        .select('id')
        .eq('class_id', class_id)
        .eq('attendance_date', attendance_date)
        .eq('session_type', effectiveType);

      sessionQuery = subject_name
        ? sessionQuery.eq('subject_name', subject_name)
        : sessionQuery.is('subject_name', null);

      const { data: sessionData } = await sessionQuery.maybeSingle();

      if (sessionData) {
        serverSessionId = sessionData.id;
      } else {
        const { data: newSession } = await supabase
          .from('attendance_sessions')
          .insert({
            class_id: class_id,
            teacher_id: user.id,
            attendance_date: attendance_date,
            session_type: effectiveType,
            subject_name: subject_name || null,
            started_at: new Date().toISOString(),
          })
          .select('id')
          .single();

        serverSessionId = newSession?.id;
      }
    }

    if (!isServerSessionId(serverSessionId)) {
      return new Response(
        JSON.stringify({
          success: false,
          status: 'error',
          message: 'Could not create an attendance session for this class and date.',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const newAttendance = {
      student_id: student.id,
      class_id: class_id,
      attendance_session_id: serverSessionId,
      attendance_date: attendance_date,
      attendance_type: effectiveType,
      subject_name: subject_name || null,
      status: authoritativeStatus,
      recorded_by: user.id,
      source: 'qr_scan',
      recorded_at: scanTime.toISOString(),
    };

    const { data: attendanceRecord, error: insertError } = await supabase
      .from('attendance')
      .insert(newAttendance)
      .select()
      .single();

    if (insertError) {
      if (insertError.code === '23505') {
        return new Response(
          JSON.stringify({
            success: false,
            status: 'already_recorded',
            message: `Already Recorded: ${studentFullName} has already recorded ${typeLabel} today.`,
            student: {
              id: student.id,
              lrn: student.lrn,
              first_name: student.first_name,
              last_name: student.last_name,
              middle_name: student.middle_name,
              suffix: student.suffix,
            },
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ success: false, status: 'error', message: insertError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    await supabase.from('attendance_events').insert({
      attendance_id: attendanceRecord.id,
      student_id: student.id,
      teacher_id: user.id,
      event_type: 'scanned',
      timestamp: scanTime.toISOString(),
      metadata: {
        source: 'qr_scan',
        attendance_type: effectiveType,
        session_type: effectiveType,
        status: authoritativeStatus,
        teacher_name: profile.full_name,
        // Offline scans legitimately arrive late; flag older client timestamps
        // so backdated scans remain visible in the audit trail.
        backdated_scan: serverNow.getTime() - scanTime.getTime() > 5 * 60 * 1000,
      },
    });

    const notificationSecret = Deno.env.get('NOTIFICATION_INTERNAL_SECRET') || '';
    if (!notificationSecret) {
      console.warn(
        'NOTIFICATION_INTERNAL_SECRET is not configured; attendance notification skipped'
      );
    } else {
      try {
        supabase.functions
          .invoke('send-fcm-notification', {
            headers: { 'x-internal-notification-token': notificationSecret },
            body: {
              student_id: student.id,
              attendance_id: attendanceRecord.id,
            },
          })
          .catch((e: Error) => console.warn('Background FCM dispatch non-blocking error:', e));
      } catch {
        // Non-blocking notification dispatch
      }
    }

    const recordedTime = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
    }).format(scanTime);

    return new Response(
      JSON.stringify({
        success: true,
        status: 'recorded',
        message: `${studentFullName} marked ${authoritativeStatus.toUpperCase()} for ${typeLabel} at ${recordedTime}`,
        student: {
          id: student.id,
          lrn: student.lrn,
          first_name: student.first_name,
          last_name: student.last_name,
          middle_name: student.middle_name,
          suffix: student.suffix,
        },
        attendance: attendanceRecord,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: unknown) {
    return new Response(
      JSON.stringify({
        success: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Internal server error',
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
