# Finance Secretary's Integrated Management System

Internal web application for the Finance Department, Government of Telangana.

All dates, times, and alert rules use Asia/Kolkata (IST). All seed records are synthetic.

## Requirements

- Node.js 20+
- npm 10+
- PostgreSQL 15+ (configured for Neon PostgreSQL with pooled + direct URLs)

## Setup

1. Copy the example environment file:

   ```bash
   cp .env.example .env
   ```

2. Configure PostgreSQL connection variables in `.env` (never commit `.env`):

   - `DATABASE_URL`: Neon pooled connection URL (`-pooler` endpoint with `?sslmode=require&pgbouncer=true&connect_timeout=15`), used by the app at runtime.
   - `DIRECT_URL`: Neon direct connection URL (non-pooler endpoint with `?sslmode=require&connect_timeout=15`), used by Prisma Migrate and seeding.
   - `AUTH_SECRET`: random signing key (at least 16 characters).
   - `SEED_DEMO_PASSWORD`: password to assign to seeded demo accounts (at least 8 characters, required only when running `npm run db:seed`).

3. Install dependencies:

   ```bash
   npm install
   ```

4. Generate the Prisma client and apply PostgreSQL migrations (uses `DIRECT_URL` automatically):

   ```bash
   npx prisma generate
   npx prisma migrate deploy
   ```

5. Optionally seed synthetic demo data (refuses to run in production unless `ALLOW_SEED=true`):

   ```bash
   npm run db:seed
   ```

   Running `npm run db:seed` refreshes all synthetic records relative to the current IST date.

6. Start the development server:

   ```bash
   npm run dev
   ```

   Open http://localhost:3000.

   In development (`APP_ENV=development`), you can pass `?asOf=YYYY-MM-DD` on `/dashboard/secretary` (for example `/dashboard/secretary?asOf=2026-11-29`) to preview future dates. This parameter is disabled when `APP_ENV=production`.

## Production build

```bash
npm run build
npm run start
```

## Demo accounts (demo only, change before real use)

Demo credentials are not shown anywhere in the application UI. All seeded accounts use the password configured in `SEED_DEMO_PASSWORD`.

| Role | Scope | Email | Password |
| --- | --- | --- | --- |
| secretary | Finance Secretary's dashboard + compliance Pay/Send | secretary@finance.telangana.gov.in | `SEED_DEMO_PASSWORD` |
| advocate | Court cases + compliance Approve/Reject | advocate@finance.telangana.gov.in | `SEED_DEMO_PASSWORD` |
| assistant | Meetings only | assistant@finance.telangana.gov.in | `SEED_DEMO_PASSWORD` |
| department_user | Files and work items (Budget & Fiscal Policy only) | department@finance.telangana.gov.in | `SEED_DEMO_PASSWORD` |
| admin | All pages, users, and integrations | admin@finance.telangana.gov.in | `SEED_DEMO_PASSWORD` |

## Neon PostgreSQL notes

- `prisma/schema.prisma` uses `provider = "postgresql"` with `url = env("DATABASE_URL")` and `directUrl = env("DIRECT_URL")`.
- Runtime queries use `DATABASE_URL` (Neon PgBouncer pooler) with a short automatic retry in `src/lib/prisma.ts` to recover cleanly when Neon wakes from idle sleep.
- Schema migrations (`npx prisma migrate deploy`) use `DIRECT_URL` directly against the unpooled Neon endpoint.
- Historical SQLite migrations are archived in `prisma/migrations_sqlite_archive/`.

## Google Forms integration & persistent storage (Railway)

- Server-to-server intake endpoint: `POST /api/integrations/google-forms` (HMAC-SHA256 signed with `X-GF-Timestamp` and `X-GF-Signature`).
- Ready-to-paste Google Apps Script: `scripts/google-forms/Code.gs`.
- Required Railway environment variables to enable Google Forms intake:
  - `GOOGLE_FORMS_INTEGRATION_ENABLED=true`
  - `GOOGLE_FORMS_WEBHOOK_SECRET` (random string, at least 24–32 characters; must match Apps Script `WEBHOOK_SECRET`)
  - `GOOGLE_FORMS_ALLOWED_FORM_ID` (Google Form ID)
  - `GOOGLE_FORMS_MAX_SKEW_SECONDS=300`
  - `STORAGE_MODE=hybrid` (persists uploaded PDFs/DOC/DOCX and generated compliance reports to both disk and PostgreSQL `BYTEA` so downloads survive ephemeral Railway container redeploys even without a Volume; optionally attach a Railway Volume at `/app/storage`).
- Unverified Google Form submissions or submissions matching an existing active case enter the **Google Form Intake Queue** (Pending Review) on `/dashboard/court-cases` without affecting official dashboard counts until approved by an Advocate or Admin.

## Connecting real external APIs later

External integration adapters live in `src/lib/integrations/`:

- `src/lib/integrations/ecourts.ts` (`ECOURTS_API_*`)
- `src/lib/integrations/highcourt.ts` (`HIGHCOURT_API_*`)
- `src/lib/integrations/eoffice.ts` (`EOFFICE_API_*`)
- `src/lib/integrations/ifmis.ts` (`IFMIS_API_*`)

Each file exports an interface, a `Mock*Adapter`, and a `Real*Adapter` stub that throws `"not implemented"`. `src/lib/integrations/index.ts` picks mock or real based on `USE_MOCK_APIS`.

To wire a real service later:
1. Implement the HTTP calls inside the relevant `Real*Adapter` class using the config fields passed into its constructor (`baseUrl`, `apiKey`, `username`, `password`, `timeoutMs`).
2. Keep all adapter calls on the server; do not return secrets to client components.
3. Set the service's `*_API_BASE_URL`, credentials, and `*_API_ENABLED=true` in `.env`, and set `USE_MOCK_APIS=false` when ready.
4. Add a server-side admin endpoint and enable the "Test connection" button in `src/components/AdminIntegrationsClient.tsx`.

## Scripts

- `npm run dev` - development server
- `npm run build` - production build
- `npm run start` - start production server
- `npm run typecheck` - TypeScript check
- `npm run lint` - ESLint check
- `npm run db:seed` - seed synthetic data (requires `SEED_DEMO_PASSWORD`; blocked in production without `ALLOW_SEED=true`)
