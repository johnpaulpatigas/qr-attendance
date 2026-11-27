import { getSupabaseClient } from '@qr-attendance/supabase';
import type { SF1ImportSummary } from '@qr-attendance/types';
import type { SF1ValidatedRecord } from './sf1Validator';

interface ImportSf1Response {
  success: boolean;
  message?: string;
  summary?: SF1ImportSummary;
}

/**
 * Builds the Edge Function request from the previewed rows. Invalid and
 * duplicate rows are dropped here for efficiency; the Edge Function revalidates
 * every remaining row before writing anything.
 */
export function buildImportSf1Request(records: SF1ValidatedRecord[]) {
  return {
    rows: records
      .filter((record) => record.isValid && !record.isDuplicateInFile)
      .map((record) => ({
        row_index: record.rowIndex,
        lrn: record.data.lrn,
        last_name: record.data.last_name,
        first_name: record.data.first_name,
        middle_name: record.data.middle_name,
        suffix: record.data.suffix,
        sex: record.data.sex,
        birth_date: record.data.birth_date,
        grade_level: record.data.grade_level,
        section_name: record.data.section_name,
        school_year: record.data.school_year,
      })),
  };
}

/** All student writes happen in the authorized import-sf1 Edge Function. */
export async function executeSF1Import(records: SF1ValidatedRecord[]): Promise<SF1ImportSummary> {
  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke<ImportSf1Response>('import-sf1', {
    body: buildImportSf1Request(records),
  });

  if (error) throw new Error(error.message || 'SF1 import failed.');
  if (!data?.success || !data.summary) {
    throw new Error(data?.message || 'SF1 import failed.');
  }
  return data.summary;
}
