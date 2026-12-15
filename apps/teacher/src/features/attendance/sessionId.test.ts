import { describe, expect, it } from 'vitest';
import { isServerSessionId, normalizeSessionType } from './sessionId';

describe('isServerSessionId', () => {
  it('accepts a real server UUID', () => {
    expect(isServerSessionId('594edfee-1125-460b-84f0-3e359eff8415')).toBe(true);
  });

  it('rejects client-invented session ids that caused the uuid scan error', () => {
    expect(
      isServerSessionId('offline_sess_594edfee-1125-460b-84f0-3e359eff8415_2026-12-15_afternoon')
    ).toBe(false);
    expect(isServerSessionId('offline_sess_class-123_2026-12-15_time_in')).toBe(false);
    expect(isServerSessionId('fallback_1734300000000')).toBe(false);
    expect(isServerSessionId('manual_sess_1734300000000')).toBe(false);
  });

  it('rejects missing values', () => {
    expect(isServerSessionId(undefined)).toBe(false);
    expect(isServerSessionId(null)).toBe(false);
    expect(isServerSessionId('')).toBe(false);
  });
});

describe('normalizeSessionType', () => {
  it('passes through current session types', () => {
    expect(normalizeSessionType('time_in')).toBe('time_in');
    expect(normalizeSessionType('time_out')).toBe('time_out');
  });

  it('maps legacy morning/afternoon values from stale queues and caches', () => {
    expect(normalizeSessionType('morning')).toBe('time_in');
    expect(normalizeSessionType('afternoon')).toBe('time_out');
  });

  it('defaults unknown values to time_in', () => {
    expect(normalizeSessionType(undefined)).toBe('time_in');
    expect(normalizeSessionType('whatever')).toBe('time_in');
  });
});
