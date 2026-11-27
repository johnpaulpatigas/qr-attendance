import { describe, expect, it } from 'vitest';
import { normalizeBirthDate, validateImportRows, type Sf1ImportRowInput } from './validation';

const validRow: Sf1ImportRowInput = {
  row_index: 2,
  lrn: '1082-3498-1234',
  last_name: ' Dela Cruz ',
  first_name: 'Juan',
  middle_name: 'Mercado',
  suffix: '',
  sex: 'M',
  birth_date: '2008-05-14',
  grade_level: 10,
  section_name: 'STEM A',
  school_year: 'SY 2026-2027',
};

describe('normalizeBirthDate', () => {
  it('accepts ISO and US-style dates', () => {
    expect(normalizeBirthDate('2008-05-14')).toBe('2008-05-14');
    expect(normalizeBirthDate('05/14/2008')).toBe('2008-05-14');
  });

  it('rejects impossible or future dates', () => {
    expect(normalizeBirthDate('2008-02-30')).toBeNull();
    expect(normalizeBirthDate('2099-01-01')).toBeNull();
    expect(normalizeBirthDate('not a date')).toBeNull();
  });
});

describe('validateImportRows', () => {
  it('normalizes a complete row without losing the original row number', () => {
    const result = validateImportRows([validRow]);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      {
        row_index: 2,
        lrn: '108234981234',
        last_name: 'Dela Cruz',
        first_name: 'Juan',
        middle_name: 'Mercado',
        suffix: null,
        sex: 'MALE',
        birth_date: '2008-05-14',
        grade_level: 10,
        section_name: 'STEM A',
        school_year: '2026-2027',
      },
    ]);
  });

  it('rejects malformed LRNs, names, sex, dates and grades', () => {
    const result = validateImportRows([
      { ...validRow, lrn: '12345' },
      { ...validRow, lrn: '108234981234', last_name: '' },
      { ...validRow, lrn: '108234981235', sex: 'UNKNOWN' },
      { ...validRow, lrn: '108234981236', grade_level: 13 },
    ]);

    expect(result.rows).toEqual([]);
    expect(result.errors).toHaveLength(4);
    expect(result.errors[0].message).toContain('12 numeric digits');
    expect(result.errors[3].message).toContain('grade_level');
  });

  it('detects duplicate LRNs before insertion', () => {
    const result = validateImportRows([validRow, { ...validRow, row_index: 3 }]);
    expect(result.rows).toHaveLength(1);
    expect(result.duplicateCount).toBe(1);
    expect(result.errors[0].message).toContain('Duplicate LRN');
  });

  it('ignores non-object rows safely', () => {
    const result = validateImportRows([null, 42]);
    expect(result.rows).toEqual([]);
    expect(result.errors).toHaveLength(2);
  });
});
