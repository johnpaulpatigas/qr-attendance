import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.43.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-health-check-token',
};

interface Heartbeat {
  last_check_at: string;
  check_count: number;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return json({ status: 'error', message: 'Method not allowed' }, 405);
  }

  const healthCheckSecret = Deno.env.get('HEALTH_CHECK_SECRET');
  if (healthCheckSecret && req.headers.get('x-health-check-token') !== healthCheckSecret) {
    return json({ status: 'error', message: 'Unauthorized' }, 401);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error('Supabase server configuration is missing');
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const startedAt = Date.now();

    const { data, error } = await supabase.rpc('record_health_check');

    if (error) {
      throw error;
    }

    const heartbeat = Array.isArray(data) ? data[0] : (data as Heartbeat | null);
    if (!heartbeat?.last_check_at) {
      throw new Error('Health check RPC returned no heartbeat');
    }

    return json({
      status: 'ok',
      message: 'Database heartbeat recorded',
      last_check_at: heartbeat.last_check_at,
      check_count: heartbeat.check_count,
      latency_ms: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Health check failed';

    return json({ status: 'error', message }, 500);
  }
});
