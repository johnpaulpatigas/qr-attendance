/**
 * Server-authoritative SF1 row validation.
 *
 * Kept free of Deno imports so the same rules can be unit tested with Vitest.
 * These mirror the frontend rules in packages/validation/src/sf1.ts, but the
 * Edge Function re-applies them to every row before any database write.
 */

export interface Sf1ImportRowInput {
  row_index?: number;
  lrn: unknown;
  last_name: unknown;
  first_name: unknown;
  middle_name?: unknown;
  suffix?: unknown;
  sex: unknown;
  birth_date: unknown;
  grade_level: unknown;
  section_name: unknown;
  school_year: unknown;
}

export interface NormalizedSf1Row {
  row_index: number;
  lrn: string;
  last_name: string;
  first_name: string;
  middle_name: string | null;
  suffix: string | null;
  sex: 'MALE' | 'FEMALE';
  birth_date: string;
  grade_level: number;
  section_name: string;
  school_year: string;
}

export interface ValidatedImportRows {
  rows: NormalizedSf1Row[];
  errors: Array<{ row: number; lrn?: string; message: string }>;
  duplicateCount: number;
}

const LRN_REGEX = /^\d{12}$/;
const FEMALE_VALUES = new Set(['FEMALE', 'F', 'BABAE', 'GIRL']);
const MALE_VALUES = new Set(['MALE', 'M', 'LALAKI', 'BOY']);
const MAX_NAME_LENGTH = 100;
const MAX_SECTION_LENGTH = 100;

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function normalizeName(value: unknown, required: boolean): string | null {
  const name = trimmed(value);
  if (!name) return required ? null : '';
  if (name.length > MAX_NAME_LENGTH) return null;
  return name;
}

/** Accepts ISO (YYYY-MM-DD) and common MM/DD/YYYY or MM-DD-YYYY forms. */
export function normalizeBirthDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  const text = trimmed(value);
  if (!text) return null;

  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  let year: number;
  let month: number;
  let day: number;

  if (match) {
    [, year, month, day] = match.map(Number);
  } else {
    match = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/.exec(text);
    if (!match) return null;
    [, month, day, year] = match.map(Number);
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getTime() > Date.now()
  ) {
    return null;
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

function normalizeSex(value: unknown): 'MALE' | 'FEMALE' | null {
  const sex = trimmed(value).toUpperCase();
  if (FEMALE_VALUES.has(sex)) return 'FEMALE';
  if (MALE_VALUES.has(sex)) return 'MALE';
  return null;
}

function normalizeSchoolYear(value: unknown): string | null {
  const schoolYear = trimmed(value).replace(/[^\d-]/g, '');
  return /^\d{4}-\d{4}$/.test(schoolYear) ? schoolYear : null;
}

function normalizeRow(input: Sf1ImportRowInput, index: number): NormalizedSf1Row | string {
  const rowIndex = Number.isInteger(input.row_index) ? Number(input.row_index) : index + 1;

  const lrn = trimmed(input.lrn).replace(/\D/g, '');
  if (!LRN_REGEX.test(lrn)) return 'lrn: must be exactly 12 numeric digits';

  const lastName = normalizeName(input.last_name, true);
  if (!lastName) return 'last_name: is required (max 100 characters)';

  const firstName = normalizeName(input.first_name, true);
  if (!firstName) return 'first_name: is required (max 100 characters)';

  const middleName = normalizeName(input.middle_name, false);
  if (middleName === null) return 'middle_name: is too long';
  const suffix = normalizeName(input.suffix, false);
  if (suffix === null) return 'suffix: is too long';

  const sex = normalizeSex(input.sex);
  if (!sex) return 'sex: must be Male or Female';

  const birthDate = normalizeBirthDate(input.birth_date);
  if (!birthDate) return 'birth_date: invalid date';

  const gradeLevel = Number(input.grade_level);
  if (!Number.isInteger(gradeLevel) || gradeLevel < 1 || gradeLevel > 12) {
    return 'grade_level: must be between 1 and 12';
  }

  const sectionName = normalizeName(input.section_name, true);
  if (!sectionName || sectionName.length > MAX_SECTION_LENGTH) {
    return 'section_name: is required (max 100 characters)';
  }

  const schoolYear = normalizeSchoolYear(input.school_year);
  if (!schoolYear) return 'school_year: expected format YYYY-YYYY';

  return {
    row_index: rowIndex,
    lrn,
    last_name: lastName,
    first_name: firstName,
    middle_name: middleName || null,
    suffix: suffix || null,
    sex,
    birth_date: birthDate,
    grade_level: gradeLevel,
    section_name: sectionName,
    school_year: schoolYear,
  };
}

/** Re-validates every row and drops duplicates before any write is attempted. */
export function validateImportRows(inputs: unknown[]): ValidatedImportRows {
  const rows: NormalizedSf1Row[] = [];
  const errors: ValidatedImportRows['errors'] = [];
  const seenLrns = new Map<string, number>();
  let duplicateCount = 0;

  inputs.forEach((value, index) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      errors.push({ row: index + 1, message: 'Row must be an object' });
      return;
    }

    const input = value as Sf1ImportRowInput;
    const result = normalizeRow(input, index);
    if (typeof result === 'string') {
      errors.push({ row: Number(input.row_index) || index + 1, message: result });
      return;
    }

    const previousRow = seenLrns.get(result.lrn);
    if (previousRow !== undefined) {
      duplicateCount++;
      errors.push({
        row: result.row_index,
        lrn: result.lrn,
        message: `Duplicate LRN in file (first seen in row ${previousRow})`,
      });
      return;
    }
    seenLrns.set(result.lrn, result.row_index);
    rows.push(result);
  });

  return { rows, errors, duplicateCount };
}
