const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Client-invented ids (`offline_sess_...`, `fallback_...`, ...) are not server
 * sessions. Only a UUID may be written to the UUID attendance_session_id
 * column; anything else must be resolved to a server session first.
 */
export function isServerSessionId(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/**
 * Offline scans queued by older builds may carry the legacy morning/afternoon
 * session types that the time_in/time_out migration removed.
 */
export function normalizeSessionType(value: string | null | undefined): 'time_in' | 'time_out' {
  return value === 'time_out' || value === 'afternoon' ? 'time_out' : 'time_in';
}
