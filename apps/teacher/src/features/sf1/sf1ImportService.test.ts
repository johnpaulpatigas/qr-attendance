import { describe, expect, it } from 'vitest';
import { buildImportSf1Request } from './sf1ImportService';
import type { SF1ValidatedRecord } from './sf1Validator';
import type { SF1ParsedStudent } from '@qr-attendance/types';
import type { RawSF1Record } from './sf1Parser';

function record(
  rowIndex: number,
  lrn: string,
  overrides: Partial<SF1ValidatedRecord> = {}
): SF1ValidatedRecord {
  const data: SF1ParsedStudent = {
    lrn,
    last_name: 'Dela Cruz',
    first_name: 'Juan',
    middle_name: null,
    suffix: null,
    sex: 'MALE',
    birth_date: '2008-05-14',
    grade_level: 10,
    section_name: 'STEM A',
    school_year: '2026-2027',
    isValid: true,
    errors: [],
  };
  const raw: RawSF1Record = {
    lrn,
    last_name: 'Dela Cruz',
    first_name: 'Juan',
    sex: 'MALE',
    birth_date: '2008-05-14',
    grade_level: 10,
    section_name: 'STEM A',
    school_year: '2026-2027',
    originalRowIndex: rowIndex,
  };

  return {
    rowIndex,
    raw,
    data,
    isValid: true,
    isDuplicateInFile: false,
    isExistingInDb: false,
    errors: [],
    warnings: [],
    ...overrides,
  };
}

describe('buildImportSf1Request', () => {
  it('sends only preview-valid, non-duplicate rows', () => {
    const request = buildImportSf1Request([
      record(2, '108234981234'),
      record(3, '108234981235', { isValid: false }),
      record(4, '108234981234', { isDuplicateInFile: true }),
    ]);

    expect(request.rows).toHaveLength(1);
    expect(request.rows[0]).toMatchObject({
      row_index: 2,
      lrn: '108234981234',
      grade_level: 10,
      section_name: 'STEM A',
    });
  });

  it('does not send client-side trust flags to the server', () => {
    const request = buildImportSf1Request([record(2, '108234981234')]);
    expect(request.rows[0]).not.toHaveProperty('isValid');
    expect(request.rows[0]).not.toHaveProperty('isExistingInDb');
  });
});
