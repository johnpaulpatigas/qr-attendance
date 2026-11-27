import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.43.4';
import { INTERNAL_TOKEN_HEADER, isRetryableNotification, isUuid } from './retryAuthorization.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * A parent retries only their own failed delivery. The browser never holds the
 * notification secret: this function verifies the caller's JWT and linkage,
 * then asks the internal-only send function to dispatch again.
 */
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ success: false, message: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const internalSecret = Deno.env.get('NOTIFICATION_INTERNAL_SECRET') || '';
  const authHeader = req.headers.get('Authorization');

  if (!authHeader) return json({ success: false, message: 'Missing Authorization header' }, 401);
  if (!internalSecret) {
    return json({ success: false, message: 'Notification service is not configured' }, 503);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const token = authHeader.replace('Bearer ', '');
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(token);
  if (authError || !user) {
    return json({ success: false, message: 'Invalid authentication token' }, 401);
  }

  let body: { log_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ success: false, message: 'Invalid JSON body' }, 400);
  }
  if (!isUuid(body.log_id)) {
    return json({ success: false, message: 'A valid log_id is required' }, 400);
  }

  const { data: log } = await supabase
    .from('notification_logs')
    .select('id, recipient_profile_id, student_id, attendance_id, status')
    .eq('id', body.log_id)
    .maybeSingle();

  const studentId = log?.student_id || '';
  if (!log || !isRetryableNotification(log, user.id, studentId)) {
    return json({ success: false, message: 'This notification is not eligible for retry' }, 403);
  }

  // Linkage is checked explicitly because the service role bypasses RLS.
  const { data: parent } = await supabase
    .from('parents')
    .select('id')
    .eq('profile_id', user.id)
    .maybeSingle();
  if (!parent) {
    return json({ success: false, message: 'Only linked guardians can retry alerts' }, 403);
  }

  const { data: link } = await supabase
    .from('student_parents')
    .select('student_id')
    .eq('student_id', studentId)
    .eq('parent_id', parent.id)
    .maybeSingle();
  if (!link) {
    return json({ success: false, message: 'Student is not linked to this account' }, 403);
  }

  const { count: failedAttempts } = await supabase
    .from('notification_logs')
    .select('id', { count: 'exact', head: true })
    .eq('attendance_id', log.attendance_id)
    .eq('recipient_profile_id', user.id)
    .eq('status', 'failed');

  if (!isRetryableNotification(log, user.id, studentId, failedAttempts || 1)) {
    return json({ success: false, message: 'Retry limit reached for this notification' }, 429);
  }

  const { data: sentLog } = await supabase
    .from('notification_logs')
    .select('id')
    .eq('attendance_id', log.attendance_id)
    .eq('status', 'sent')
    .limit(1)
    .maybeSingle();
  if (sentLog) {
    return json({ success: true, skipped: true, reason: 'already_notified' });
  }

  const { data: result, error } = await supabase.functions.invoke('send-fcm-notification', {
    headers: { [INTERNAL_TOKEN_HEADER]: internalSecret },
    body: { student_id: studentId, attendance_id: log.attendance_id },
  });

  if (error || !result?.success) {
    // The original failed log remains untouched; the parent can try again later.
    return json({ success: false, message: 'Notification delivery is still unavailable' }, 502);
  }

  return json({
    success: true,
    sent_count: Number(result.sent_count) || 0,
    failed_count: Number(result.failed_count) || 0,
  });
});
