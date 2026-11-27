# MNHS QR-Based School Attendance System

A production-grade, full-stack monorepo for automated school attendance management designed for **Marigondon National High School (MNHS)**, supporting High School multi-subject teachers, Class Advisers, and DepEd standards (SF1 / SF2).

---

## Architecture Overview

The system is built as a single Git monorepo using npm workspaces, React 18, TypeScript, Tailwind CSS, and Supabase (PostgreSQL, Row Level Security, Auth, Edge Functions) with Firebase Cloud Messaging (FCM) push notifications.

```
qr-attendance/
├── apps/
│   ├── teacher/              # MNHS Teacher Portal (QR Scanner, SF1 Importer, SF2 Reports, High School Subjects)
│   └── parent/               # MNHS Parent & Student Portal (Live Daily Status, History, Stats, Alerts)
├── packages/
│   ├── types/                # Domain TypeScript interfaces and database models
│   ├── validation/           # Zod schemas, 12-digit LRN rules, QR payload validators
│   ├── ui/                   # Shared reusable design system (Button, Modal, Table, Badge, Card, etc.)
│   └── supabase/             # Typed Supabase client singleton & auth helpers
└── supabase/
    ├── migrations/           # Modular PostgreSQL schema & RLS migrations
    └── functions/
        ├── record-attendance/     # Edge Function: server-side JWT auth, enrollment checks, duplicate prevention
        ├── send-fcm-notification/ # Edge Function: FCM push dispatch to linked parents & delivery audit logs
        └── health-check/          # Edge Function: writes a database heartbeat to keep the project active
```

---

## Key Features

### 1. Teacher Application (apps/teacher — Port 3000)

- **High-Speed QR Barcode Scanner:** Real-time mobile back-camera and desktop webcam stream with animated laser viewfinder, 2-second debounce filter, synthesized Web Audio scan chimes, and automatic cross-section protection.
- **High School Multi-Subject & Adviser Support:** Separate homeroom (DepEd SF2) and subject-level attendance (Mathematics, Science, English, etc.) with class claiming and multi-teacher access.
- **Instant Attendance Feedback:** Visual alert banners (Present, Late, Already Recorded, Invalid QR, Student Not Enrolled with enrolled section info).
- **Live Session Metrics:** Real-time counters for Present, Late, Absent, and Unrecorded students.
- **MNHS / DepEd School Form 1 (SF1) Importer:** Parses .xlsx, .xls, and .csv files; auto-detects headers; validates 12-digit LRNs; detects duplicate LRN collisions; and auto-generates QR identifiers.
- **School Form 2 (SF2) Generator:** Generates monthly attendance registers segregated by Male/Female learners with official codes (/, T, X), Average Daily Attendance (ADA), attendance rate percentages, .xlsx spreadsheet export, and landscape A4 printable registers.
- **Offline Scan Queue & Auto-Reconciliation:** Tolerates spotty or disconnected school Wi-Fi by caching enrolled student rosters and queueing scans locally with client UUID idempotency keys. Automatically flushes and syncs to Supabase upon reconnection with live connection badges.
- **Student QR ID Passes:** Single-student printable ID badges with QR codes and whole-class batch printing.
- **Manual Attendance & Audit Trails:** Manual status corrections requiring explicit reason logs persisted in attendance_events.

### 2. Parent & Student Portal (apps/parent — Port 3001)

- **Multi-Child Switching:** Parents with multiple enrolled children can switch active profiles seamlessly.
- **Today's Live Status:** Real-time view of daily Time In and Time Out scans, exact timestamps, and recording teacher name.
- **Monthly Attendance History:** Chronological log of past attendance records with status badges and notes.
- **Punctuality & Attendance Statistics:** Cumulative attendance rate %, tardiness rate %, total school days, and present/late/absent counters.
- **FCM Push Notifications & Delivery Logs:** Real-time background notifications delivered via Service Worker whenever a student's QR is scanned.

### 3. Backend & Security (supabase/)

- **Strict 12-Digit Numeric LRN Validation:** Enforced by database regex constraints (^\d{12}$) and Zod schemas.
- **Zero Duplicate Scans:** Guaranteed by database unique constraints (UNIQUE(student_id, attendance_session_id) and UNIQUE(student_id, attendance_date, attendance_type)).
- **Privacy-Preserving QR Codes:** QR codes encode only ATTENDANCE:<uuid> without sensitive PII.
- **Server-Side Authorization:** Edge Functions verify teacher class assignments before recording attendance.
- **Row Level Security (RLS):** Parents access only their linked children; teachers access only assigned sections.
- **Immutable Audit Events:** Every scan and manual correction is recorded in attendance_events.

---

## Getting Started

### Prerequisites

- Node.js `^22.13.0 || ^24.0.0 || >=26.0.0` (required by Vitest 5)
- npm >= 9.0.0

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd qr-attendance

# Install all monorepo dependencies
npm install
```

> **Note:** The Teacher App uses SheetJS for SF1 import and SF2 export. The `xlsx`
> package on the npm registry is unmaintained at 0.18.5 and has known high-severity
> advisories, so it is installed from SheetJS's official CDN at
> `https://cdn.sheetjs.com/xlsx-0.20.3/...` instead. Installs therefore require
> network access to `cdn.sheetjs.com`. Do not replace it with the npm-registry version.

### Environment Configuration

Copy .env.example to create local .env files where needed:

```bash
cp .env.example .env
```

Client frontend variables (safe for client apps):

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key-here
VITE_FIREBASE_API_KEY=your-firebase-api-key
VITE_FIREBASE_PROJECT_ID=your-firebase-project-id
VITE_FIREBASE_MESSAGING_SENDER_ID=your-sender-id
VITE_FIREBASE_APP_ID=your-app-id
VITE_FIREBASE_VAPID_KEY=your-vapid-public-key
```

Server-side Edge Function secrets (never exposed to clients):

```env
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
FCM_SERVER_KEY=your-firebase-server-key
NOTIFICATION_INTERNAL_SECRET=your-long-random-shared-secret
```

---

## Development Commands

| Command                    | Description                                                                |
| -------------------------- | -------------------------------------------------------------------------- |
| `npm run dev`              | Start both Teacher App (port 3000) and Parent App (port 3001) concurrently |
| `npm run dev:teacher`      | Start Teacher App dev server on http://localhost:3000                      |
| `npm run dev:parent`       | Start Parent App dev server on http://localhost:3001                       |
| `npm run typecheck`        | Run TypeScript typechecking across all workspaces                          |
| `npm test`                 | Run Vitest unit & integration test suite                                   |
| `npm run build`            | Build production bundles for all apps and packages                         |
| `npm run cap:sync`         | Build both apps and sync web bundles into Android projects                 |
| `npm run cap:open:teacher` | Open Teacher App in Android Studio                                         |
| `npm run cap:open:parent`  | Open Parent App in Android Studio                                          |

---

## Database Migrations

Apply SQL migrations in sequential order using the Supabase CLI:

```bash
# Apply all database schema and RLS migrations
supabase db push
# Or apply individually:
supabase migration apply 20260820000001_create_profiles_and_school_years.sql
supabase migration apply 20260820000002_create_class_sections.sql
supabase migration apply 20260820000003_create_students_and_parents.sql
supabase migration apply 20260820000004_create_attendance_and_events.sql
supabase migration apply 20260820000005_create_device_tokens_and_notifications.sql
supabase migration apply 20261127000001_create_health_checks.sql
supabase migration apply 20261127000002_enforce_server_attendance_status.sql
```

> **Attendance status authority:** `present` / `late` is derived by the
> `record-attendance` Edge Function and enforced again by a database trigger for
> every `qr_scan` record (including offline fallback inserts). Time-in cutoff is
> `07:45:59.999 Asia/Manila`; manual records and corrections are unaffected.

---

## Edge Functions Deployment

```bash
# Deploy Edge Functions (JWT verification stays enabled)
supabase functions deploy record-attendance
supabase functions deploy send-fcm-notification
supabase functions deploy retry-notification
supabase functions deploy import-sf1
supabase functions deploy health-check --no-verify-jwt

# Set Edge Function secrets
supabase secrets set FCM_SERVER_KEY="your-fcm-server-key"
supabase secrets set NOTIFICATION_INTERNAL_SECRET="$(openssl rand -hex 32)"
supabase secrets set HEALTH_CHECK_SECRET="$(openssl rand -hex 32)"
```

`send-fcm-notification` uses the service role, so it is gated in three ways:
the Supabase gateway verifies the caller's JWT, the function requires the
`x-internal-notification-token` header sent only by `record-attendance`, and it
derives notification content from the persisted attendance record. It also
skips records that already have a successful notification log entry, leaving
failed deliveries eligible for retry. If
`NOTIFICATION_INTERNAL_SECRET` is unset, `record-attendance` still persists
attendance but skips the notification (never a rollback).

`retry-notification` lets a guardian resend a failed delivery from the parent
app. It verifies the caller's JWT, confirms the log belongs to that guardian and
their linked child, caps attempts at three, and delegates dispatch to the
internal-only `send-fcm-notification` function. The browser never holds the
notification secret, and a failed retry never changes attendance.

`import-sf1` also uses the service role, but verifies the caller's JWT, requires
a `teacher` or `admin` profile, and refuses to write into a section assigned to
another teacher. The spreadsheet is still parsed in the browser for preview
only; the Edge Function revalidates every row, detects duplicate LRNs, generates
QR identifiers, and performs all student/section writes. A maximum of 1,000 rows
per request is enforced server-side.

---

## Health Check / Keep-Alive

The `health-check` function calls the `public.record_health_check()` RPC using the
service role, which updates one singleton row in `public.health_checks`. This
database write registers project activity and helps prevent an inactive Supabase
project from being paused. The endpoint is public unless `HEALTH_CHECK_SECRET`
is set; when set, callers must send the shared secret in the
`x-health-check-token` header.

```bash
curl -sS https://<project-ref>.supabase.co/functions/v1/health-check \
  -H "x-health-check-token: $HEALTH_CHECK_SECRET"
```

Successful response:

```json
{
  "status": "ok",
  "message": "Database heartbeat recorded",
  "last_check_at": "2026-11-27T00:00:00.000Z",
  "check_count": 1,
  "latency_ms": 42
}
```

For automatic keep-alive, create a cron job with cron-job.org:

- URL: `https://<project-ref>.supabase.co/functions/v1/health-check`
- Method: `GET`
- Schedule: `0 3 * * *` daily, or `0 3 */2 * * *` every two days
- Custom header: `x-health-check-token: <HEALTH_CHECK_SECRET>`

Keep the secret in the header only; do not put it in the URL or commit it.

---

## Testing & Validation

The system includes automated tests for LRN constraints, QR serialization, SF1 row parsing, and correction rules:

```bash
npm test
```

All 17 tests validate:

- 12-digit numeric LRN validation.
- ATTENDANCE:<uuid> QR payload encoding and decoding.
- SF1 row parser and error diagnostic generator.
- Minimum reason length (3 chars) for manual attendance corrections.
- Authentication schemas.

### RLS authorization tests

Database-level authorization tests are opt-in because they require a disposable
PostgreSQL database with the schema applied. They create fixtures inside a
transaction that is always rolled back.

```bash
# Bootstrap Supabase-compatible roles/auth on a fresh disposable database
psql "$RLS_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/bootstrap.sql

# Apply migrations in order, then run the tests
for f in supabase/migrations/[0-9]*.sql; do
  psql "$RLS_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"
done

npm run test:rls
```

Never set `RLS_TEST_DATABASE_URL` to a production database. When the variable
is unset, these tests are skipped by `npm test`.

---

## DepEd Form Compliance

- **School Form 1 (SF1):** Ingests official learner masterlists, automatically extracts LRN, names, sex, birth dates, and grade/section.
- **School Form 2 (SF2):** Generates compliant monthly daily attendance registers with separate male/female tables, daily presence (/), tardiness (T), absence (X), Average Daily Attendance (ADA), and attendance rates. Exportable as .xlsx or landscape printable documents.
