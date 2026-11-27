import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.43.4';
import { validateImportRows } from './validation.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Bounds the work a single authenticated caller can request.
const MAX_ROWS = 1000;

interface ImportSummary {
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  duplicate_lrns: number;
  created_students: number;
  updated_students: number;
  sections_created: number;
  errors: Array<{ row: number; lrn?: string; message: string }>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function cleanSectionName(name: string): string {
  const cleaned = name.replace(/^(?:grade\s*\d+|gr\.\s*\d+|g\d+|\d+)\s*[-—–:]?\s*/i, '').trim();
  return cleaned || name.trim();
}

/**
 * The client parses the spreadsheet for preview only. Every row is revalidated
 * here and all writes use the service role with explicit authorization, so the
 * browser never decides what is inserted.
 */
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ success: false, message: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const authHeader = req.headers.get('Authorization');

  if (!authHeader) {
    return json({ success: false, message: 'Missing Authorization header' }, 401);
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

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile || (profile.role !== 'teacher' && profile.role !== 'admin')) {
    return json(
      { success: false, message: 'Only teachers and administrators can import students' },
      403
    );
  }

  let body: { rows?: unknown[] };
  try {
    body = await req.json();
  } catch {
    return json({ success: false, message: 'Invalid JSON body' }, 400);
  }

  if (!Array.isArray(body.rows)) {
    return json({ success: false, message: 'A rows array is required' }, 400);
  }
  if (body.rows.length === 0) {
    return json({ success: false, message: 'No student rows were supplied' }, 400);
  }
  if (body.rows.length > MAX_ROWS) {
    return json({ success: false, message: `Too many rows (limit ${MAX_ROWS})` }, 413);
  }

  const validated = validateImportRows(body.rows);
  const summary: ImportSummary = {
    total_rows: body.rows.length,
    valid_rows: validated.rows.length,
    invalid_rows: validated.errors.length,
    duplicate_lrns: validated.duplicateCount,
    created_students: 0,
    updated_students: 0,
    sections_created: 0,
    errors: validated.errors,
  };

  if (validated.rows.length === 0) {
    return json({ success: true, summary });
  }

  // Resolve the active school year, falling back to the one present in the file.
  let schoolYearId: string | undefined;
  const { data: activeYear } = await supabase
    .from('school_years')
    .select('id')
    .eq('is_active', true)
    .maybeSingle();
  if (activeYear?.id) {
    schoolYearId = activeYear.id;
  } else {
    const requestedYears = validated.rows.map((row) => row.school_year);
    const requestedYear = requestedYears.sort(
      (a, b) =>
        requestedYears.filter((value) => value === b).length -
        requestedYears.filter((value) => value === a).length
    )[0];
    const { data: matchingYear } = await supabase
      .from('school_years')
      .select('id')
      .eq('name', requestedYear)
      .maybeSingle();
    if (matchingYear?.id) {
      schoolYearId = matchingYear.id;
    } else {
      const startYear = Number(requestedYear.slice(0, 4));
      const { data: newYear, error: newYearError } = await supabase
        .from('school_years')
        .insert({
          name: requestedYear,
          start_date: `${startYear}-08-01`,
          end_date: `${startYear + 1}-05-31`,
          is_active: true,
        })
        .select('id')
        .single();
      if (newYearError || !newYear) {
        return json({ success: false, message: 'Failed to resolve school year' }, 500);
      }
      schoolYearId = newYear.id;
    }
  }

  const sectionCache = new Map<string, string>();

  for (const row of validated.rows) {
    try {
      const sectionKey = `${row.grade_level}_${cleanSectionName(row.section_name).toLowerCase()}`;
      let sectionId = sectionCache.get(sectionKey);

      if (!sectionId) {
        const cleanedName = cleanSectionName(row.section_name);
        // Compare names in memory so section text can never alter a PostgREST filter.
        const { data: sections } = await supabase
          .from('class_sections')
          .select('id, section_name, teacher_id, adviser_id')
          .eq('school_year_id', schoolYearId)
          .eq('grade_level', row.grade_level);

        const targetNames = new Set([
          cleanedName.toLowerCase(),
          row.section_name.trim().toLowerCase(),
        ]);
        const existingSection = (sections || []).find((section) =>
          targetNames.has(section.section_name.trim().toLowerCase())
        );

        if (existingSection) {
          const assignedTeachers = [existingSection.teacher_id, existingSection.adviser_id].filter(
            Boolean
          );
          if (
            profile.role !== 'admin' &&
            assignedTeachers.length > 0 &&
            !assignedTeachers.includes(user.id)
          ) {
            throw new Error('Section is assigned to another teacher');
          }
          if (profile.role !== 'admin' && assignedTeachers.length === 0) {
            const { error: assignError } = await supabase
              .from('class_sections')
              .update({ teacher_id: user.id, adviser_id: user.id })
              .eq('id', existingSection.id);
            if (assignError) throw new Error('Could not claim section');
          }
          sectionId = existingSection.id;
        } else {
          const { data: createdSection, error: createError } = await supabase
            .from('class_sections')
            .insert({
              school_year_id: schoolYearId,
              grade_level: row.grade_level,
              section_name: cleanedName,
              teacher_id: user.id,
              adviser_id: user.id,
            })
            .select('id')
            .single();
          if (createError || !createdSection) throw new Error('Could not create section');
          sectionId = createdSection.id;
          summary.sections_created++;
        }
        sectionCache.set(sectionKey, sectionId);
      }

      const { data: existingStudent } = await supabase
        .from('students')
        .select('id')
        .eq('lrn', row.lrn)
        .eq('school_year_id', schoolYearId)
        .maybeSingle();

      // QR identity is generated here and never changes on an update.
      const studentFields = {
        lrn: row.lrn,
        last_name: row.last_name,
        first_name: row.first_name,
        middle_name: row.middle_name,
        suffix: row.suffix,
        sex: row.sex,
        birth_date: row.birth_date,
        grade_level: row.grade_level,
        section_id: sectionId,
        school_year_id: schoolYearId,
        updated_at: new Date().toISOString(),
      };

      if (existingStudent) {
        const { error: updateError } = await supabase
          .from('students')
          .update(studentFields)
          .eq('id', existingStudent.id);
        if (updateError) throw new Error('Could not update student');
        summary.updated_students++;
      } else {
        const { error: insertError } = await supabase.from('students').insert({
          ...studentFields,
          qr_identifier: crypto.randomUUID(),
        });
        if (insertError) throw new Error('Could not insert student');
        summary.created_students++;
      }
    } catch (err) {
      summary.errors.push({
        row: row.row_index,
        lrn: row.lrn,
        message: err instanceof Error ? err.message : 'Import failed for this row',
      });
    }
  }

  return json({ success: true, summary });
});
