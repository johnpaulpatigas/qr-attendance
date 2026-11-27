import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import pg from 'pg';

/**
 * RLS authorization tests against a disposable PostgreSQL database.
 *
 * Opt in with RLS_TEST_DATABASE_URL. Never point this at production: every test
 * runs inside a transaction that is always rolled back.
 */
const { Pool } = pg;
type Client = pg.PoolClient;

const connectionString = process.env.RLS_TEST_DATABASE_URL;
const pool = connectionString ? new Pool({ connectionString }) : null;

afterAll(async () => {
  await pool?.end();
});

const describeRls = pool ? describe : describe.skip;

type Role = 'teacher' | 'parent' | 'student';

interface Identity {
  id: string;
}

interface Fixtures {
  teacherA: Identity;
  teacherB: Identity;
  parentA: Identity;
  parentB: Identity;
  studentSelf: Identity;
  classA: string;
  classB: string;
  studentA: string;
  studentB: string;
  sessionA: string;
  sessionB: string;
  attendanceA: string;
  attendanceB: string;
  parentAToken: string;
  parentBToken: string;
}

let nextLrn = 100000000000;
const lrn = () => String(nextLrn++);

async function createUser(client: Client, role: Role, label: string): Promise<Identity> {
  const id = randomUUID();
  await client.query('INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)', [
    id,
    `${label}.${id.slice(0, 8)}@example.test`,
    JSON.stringify({ role, full_name: label }),
  ]);
  return { id };
}

async function createFixtures(client: Client): Promise<Fixtures> {
  const teacherA = await createUser(client, 'teacher', 'TeacherA');
  const teacherB = await createUser(client, 'teacher', 'TeacherB');
  const parentA = await createUser(client, 'parent', 'ParentA');
  const parentB = await createUser(client, 'parent', 'ParentB');
  const studentSelf = await createUser(client, 'student', 'StudentSelf');

  const schoolYear = await client.query<{ id: string }>(
    `INSERT INTO school_years (name, start_date, end_date, is_active)
     VALUES ($1, '2026-01-01', '2026-12-31', true) RETURNING id`,
    [`RLS-${randomUUID()}`]
  );
  const schoolYearId = schoolYear.rows[0].id;

  const createClass = async (teacher: Identity, name: string) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO class_sections (grade_level, section_name, school_year_id, teacher_id, adviser_id)
       VALUES (10, $1, $2, $3, $3) RETURNING id`,
      [name, schoolYearId, teacher.id]
    );
    return result.rows[0].id;
  };
  const classA = await createClass(teacherA, `RLSA-${randomUUID().slice(0, 6)}`);
  const classB = await createClass(teacherB, `RLSB-${randomUUID().slice(0, 6)}`);

  const createStudent = async (sectionId: string) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO students
         (id, lrn, last_name, first_name, sex, birth_date, grade_level, section_id, school_year_id, qr_identifier)
       VALUES ($1, $2, 'Test', 'Learner', 'MALE', '2010-01-01', 10, $3, $4, $5)
       RETURNING id`,
      [randomUUID(), lrn(), sectionId, schoolYearId, randomUUID()]
    );
    return result.rows[0].id;
  };
  const studentA = await createStudent(classA);
  const studentB = await createStudent(classB);

  const createSession = async (classId: string, teacher: Identity) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO attendance_sessions (class_id, teacher_id, attendance_date, session_type, started_at)
       VALUES ($1, $2, CURRENT_DATE, 'time_in', NOW()) RETURNING id`,
      [classId, teacher.id]
    );
    return result.rows[0].id;
  };
  const sessionA = await createSession(classA, teacherA);
  const sessionB = await createSession(classB, teacherB);

  const createAttendance = async (
    studentId: string,
    classId: string,
    sessionId: string,
    teacher: Identity
  ) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO attendance
         (id, student_id, class_id, attendance_session_id, attendance_date, attendance_type, status, recorded_by, source, recorded_at)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, 'time_in', 'present', $5, 'qr_scan', NOW())
       RETURNING id`,
      [randomUUID(), studentId, classId, sessionId, teacher.id]
    );
    return result.rows[0].id;
  };
  const attendanceA = await createAttendance(studentA, classA, sessionA, teacherA);
  const attendanceB = await createAttendance(studentB, classB, sessionB, teacherB);

  await client.query(
    `INSERT INTO attendance_events (attendance_id, student_id, teacher_id, event_type)
     VALUES ($1, $2, $3, 'scanned'), ($4, $5, $6, 'scanned')`,
    [attendanceA, studentA, teacherA.id, attendanceB, studentB, teacherB.id]
  );

  const createParentRecord = async (profileId: string) => {
    const result = await client.query<{ id: string }>(
      'INSERT INTO parents (id, profile_id) VALUES ($1, $2) RETURNING id',
      [randomUUID(), profileId]
    );
    return result.rows[0].id;
  };
  const parentRecordA = await createParentRecord(parentA.id);
  const parentRecordB = await createParentRecord(parentB.id);
  const selfParentRecord = await createParentRecord(studentSelf.id);

  await client.query(
    `INSERT INTO student_parents (student_id, parent_id, relationship, is_primary)
     VALUES ($1, $2, 'Parent', true), ($3, $4, 'Parent', true), ($1, $5, 'Student (Self)', false)`,
    [studentA, parentRecordA, studentB, parentRecordB, selfParentRecord]
  );

  const parentAToken = `rls-token-a-${randomUUID()}`;
  const parentBToken = `rls-token-b-${randomUUID()}`;
  await client.query(
    'INSERT INTO device_tokens (profile_id, fcm_token) VALUES ($1, $2), ($3, $4)',
    [parentA.id, parentAToken, parentB.id, parentBToken]
  );

  return {
    teacherA,
    teacherB,
    parentA,
    parentB,
    studentSelf,
    classA,
    classB,
    studentA,
    studentB,
    sessionA,
    sessionB,
    attendanceA,
    attendanceB,
    parentAToken,
    parentBToken,
  };
}

async function asUser(client: Client, userId: string): Promise<void> {
  await client.query('RESET ROLE');
  await client.query('SELECT set_config($1, $2, true)', ['request.jwt.claim.sub', userId]);
  await client.query('SET LOCAL ROLE authenticated');
}

async function expectDenied(client: Client, sql: string, params: unknown[] = []): Promise<void> {
  await client.query('SAVEPOINT rls_denied');
  let error: { code?: string } | undefined;
  let rowCount = 0;
  try {
    const result = await client.query(sql, params);
    rowCount = result.rowCount ?? 0;
  } catch (err) {
    error = err as { code?: string };
  }
  await client.query('ROLLBACK TO SAVEPOINT rls_denied');
  await client.query('RELEASE SAVEPOINT rls_denied');

  // PostgreSQL reports an RLS violation as 42501 for writes that are rejected
  // by WITH CHECK, but silently filters rows out of UPDATE/DELETE when the
  // USING clause denies access. Both outcomes mean the write was denied.
  if (error) {
    expect(error.code).toBe('42501');
  } else {
    expect(rowCount).toBe(0);
  }
}

async function withFixtures(fn: (client: Client, fixtures: Fixtures) => Promise<void>) {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await fn(client, await createFixtures(client));
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

describeRls('row level security authorization', () => {
  it('restricts teachers to their assigned classes, students and attendance', async () => {
    await withFixtures(async (client, f) => {
      await asUser(client, f.teacherA.id);

      const classes = await client.query<{ id: string }>('SELECT id FROM class_sections');
      expect(classes.rows.map((row) => row.id)).toEqual([f.classA]);

      const students = await client.query<{ id: string }>('SELECT id FROM students');
      expect(students.rows.map((row) => row.id)).toEqual([f.studentA]);

      const attendance = await client.query<{ id: string }>('SELECT id FROM attendance');
      expect(attendance.rows.map((row) => row.id)).toEqual([f.attendanceA]);

      const events = await client.query<{ student_id: string }>(
        'SELECT student_id FROM attendance_events'
      );
      expect(events.rows.map((row) => row.student_id)).toEqual([f.studentA]);

      await expectDenied(
        client,
        `INSERT INTO attendance
           (student_id, class_id, attendance_session_id, attendance_date, attendance_type, status, recorded_by, source)
         VALUES ($1, $2, $3, CURRENT_DATE, 'time_in', 'present', $4, 'qr_scan')`,
        [f.studentB, f.classB, f.sessionB, f.teacherA.id]
      );
    });
  });

  it('prevents teachers from changing another class attendance', async () => {
    await withFixtures(async (client, f) => {
      await asUser(client, f.teacherA.id);

      const foreignUpdate = await client.query('UPDATE attendance SET notes = $1 WHERE id = $2', [
        'tampered',
        f.attendanceB,
      ]);
      expect(foreignUpdate.rowCount).toBe(0);

      const ownUpdate = await client.query('UPDATE attendance SET notes = $1 WHERE id = $2', [
        'verified',
        f.attendanceA,
      ]);
      expect(ownUpdate.rowCount).toBe(1);
    });
  });

  it('restricts parents to linked children and forbids attendance writes', async () => {
    await withFixtures(async (client, f) => {
      await asUser(client, f.parentA.id);

      const students = await client.query<{ id: string }>('SELECT id FROM students');
      expect(students.rows.map((row) => row.id)).toEqual([f.studentA]);

      const attendance = await client.query<{ id: string }>('SELECT id FROM attendance');
      expect(attendance.rows.map((row) => row.id)).toEqual([f.attendanceA]);

      const tokens = await client.query<{ fcm_token: string }>(
        'SELECT fcm_token FROM device_tokens'
      );
      expect(tokens.rows.map((row) => row.fcm_token)).toEqual([f.parentAToken]);

      const foreignToken = await client.query(
        'UPDATE device_tokens SET is_active = false WHERE fcm_token = $1',
        [f.parentBToken]
      );
      expect(foreignToken.rowCount).toBe(0);

      const statusBefore = await client.query<{ status: string }>(
        'SELECT status FROM attendance WHERE id = $1',
        [f.attendanceA]
      );
      await expectDenied(client, 'UPDATE attendance SET status = $1 WHERE id = $2', [
        'excused',
        f.attendanceA,
      ]);
      const statusAfter = await client.query<{ status: string }>(
        'SELECT status FROM attendance WHERE id = $1',
        [f.attendanceA]
      );
      expect(statusAfter.rows).toEqual(statusBefore.rows);

      await expectDenied(
        client,
        `INSERT INTO attendance
           (student_id, class_id, attendance_session_id, attendance_date, attendance_type, status, recorded_by, source)
         VALUES ($1, $2, $3, CURRENT_DATE, 'time_in', 'present', $4, 'qr_scan')`,
        [f.studentA, f.classA, f.sessionA, f.parentA.id]
      );
    });
  });

  it('gives student self accounts access only to their own record', async () => {
    await withFixtures(async (client, f) => {
      await asUser(client, f.studentSelf.id);

      const students = await client.query<{ id: string }>('SELECT id FROM students');
      expect(students.rows.map((row) => row.id)).toEqual([f.studentA]);

      const attendance = await client.query<{ id: string }>('SELECT id FROM attendance');
      expect(attendance.rows.map((row) => row.id)).toEqual([f.attendanceA]);

      const foreignStudent = await client.query('SELECT id FROM students WHERE id = $1', [
        f.studentB,
      ]);
      expect(foreignStudent.rowCount).toBe(0);

      const statusBefore = await client.query<{ status: string }>(
        'SELECT status FROM attendance WHERE id = $1',
        [f.attendanceA]
      );
      await expectDenied(client, 'UPDATE attendance SET status = $1 WHERE id = $2', [
        'excused',
        f.attendanceA,
      ]);
      const statusAfter = await client.query<{ status: string }>(
        'SELECT status FROM attendance WHERE id = $1',
        [f.attendanceA]
      );
      expect(statusAfter.rows).toEqual(statusBefore.rows);
    });
  });
});
