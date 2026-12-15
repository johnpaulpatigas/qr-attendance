import type { SessionType } from '@qr-attendance/types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A session id can only be sent to Postgres (a UUID column/filter) when it is a
 * real server-issued UUID. Client-invented ids such as `offline_sess_...`,
 * `fallback_...`, or `manual_sess_...` must be resolved to a server session
 * first; sending them verbatim fails with "invalid input syntax for type uuid".
 */
export function isServerSessionId(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/**
 * Queued/cached scans from older builds may carry the legacy `morning` /
 * `afternoon` session types removed by the time_in/time_out migration.
 */
export function normalizeSessionType(value: string | null | undefined): SessionType {
  return value === 'time_out' || value === 'afternoon' ? 'time_out' : 'time_in';
}
