# LelaUtilities

A utility-meter reading app for property managers (PMs). PMs manage properties, units, and meters, kick off periodic "reading rounds," and send tenants a tokenized link to submit their own meter readings — no tenant account required. Readings can be entered manually or captured via camera photo with OCR auto-fill, and submissions work offline and sync automatically once connectivity returns.

## How it works

**Property manager side**
1. Sign in via Supabase email auth (`/auth/login`).
2. Add properties, units, and meters (electricity/gas/water/heat) from the dashboard.
3. Start a reading round for a property — this generates one tokenized reading link per meter.
4. Copy/send each tenant their link. Watch submissions land in real time on the property page.

**Tenant side** (no login)
1. Open the emailed/shared link at `/read/[token]`.
2. Confirm the meter shown is theirs.
3. Take a photo of the meter display — Google Cloud Vision OCR extracts the numeric reading automatically, or the tenant can type it manually.
4. Submit. If offline, the reading (value + photo + geolocation) is queued in IndexedDB on-device and flushed automatically the next time the browser is online.

Reading links expire after 7 days and are single-use (`pending` → `submitted`).

## Tech stack

- **Next.js 16** (App Router, Turbopack, `proxy.ts` — the Next 16 successor to `middleware.ts`)
- **React 19**
- **Supabase** — Postgres + Auth + Storage + Realtime (`@supabase/ssr`, `@supabase/supabase-js`)
- **Google Cloud Vision API** — `TEXT_DETECTION` for meter OCR
- **Tailwind CSS 4**
- **TypeScript**

> This repo runs a newer Next.js release with API/convention changes from older docs and training data (e.g. `middleware.ts` → `proxy.ts`, `params`/`cookies()` are async). See `AGENTS.md` and `node_modules/next/dist/docs/` before making framework-level changes.

## Project structure

```
src/
  app/
    (pm)/                    PM-only routes (auth-gated by proxy.ts)
      layout.tsx             Nav shell + auth check
      dashboard/             List/add properties
      properties/[id]/       Units, meters, reading rounds for one property
    auth/
      login/                 Email sign-in
      callback/               Supabase auth callback
    read/[token]/             Public tenant reading flow (no auth)
      page.tsx                Server-side token validation + meter lookup
      MeterReadingFlow.tsx    Client flow: confirm → capture → review → submit
    api/
      ocr/                    Google Cloud Vision proxy + digit extraction
      submit-reading/         Validates token, uploads photo, persists reading
  components/                 PM dashboard forms/widgets (AddPropertyForm, RoundsList, etc.)
  lib/
    supabase/                 Browser + server (service role) Supabase clients
    offlineQueue.ts           IndexedDB queue for offline reading submissions
    types.ts                  Generated-style Supabase Database types
  proxy.ts                    Auth-gating proxy (Next 16 middleware equivalent)
supabase/migrations/
  001_initial.sql             Schema (pms, properties, units, meters, reading_rounds, readings) + RLS
  002_storage.sql              `meter-photos` storage bucket + public-read policy
```

## Data model

| Table | Purpose |
|---|---|
| `pms` | One row per property manager (mirrors `auth.users`, auto-created via trigger on first login) |
| `properties` | Owned by a PM (`owner_pm_id`) |
| `units` | Belong to a property |
| `meters` | `strom` / `gas` / `wasser` / `waerme`; attached to a unit or directly to a property |
| `reading_rounds` | A batch of reading requests for a property (`active` / `completed`) |
| `readings` | One per meter per round; carries the tokenized public link, expiry, status (`pending` / `submitted` / `expired`), value, and photo URL |

Row Level Security scopes every table to the owning PM via `auth.uid()`. The tenant-facing routes (`/read/[token]`, `/api/ocr`, `/api/submit-reading`) use a Supabase **service role** client to bypass RLS, since tenants aren't authenticated — token validation (UUID format, expiry, single-use) is the access control for that path instead.

## Getting started

### Prerequisites
- Node.js 20+
- A [Supabase](https://supabase.com) project
- A [Google Cloud](https://console.cloud.google.com) project with the **Cloud Vision API** enabled

### Setup

```bash
npm install
cp .env.local.example .env.local
```

Fill in `.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
GOOGLE_CLOUD_VISION_API_KEY=
```

Apply the database migrations (via the Supabase SQL editor or CLI):

```bash
supabase db push
# or paste supabase/migrations/001_initial.sql then 002_storage.sql
# into the Supabase project's SQL editor, in order
```

Run the dev server:

```bash
npm run dev
```

Open [http://localhost:3200](http://localhost:3200). (Port 3200 is fixed in `package.json` since 3000 is commonly occupied by other local projects/containers on this machine.)

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the dev server (Turbopack) |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |

## Status

- **Phase 1** — Auth, data model, PM dashboard, tokenized reader links.
- **Phase 2** — Camera capture + OCR auto-fill, offline queue with auto-sync, realtime dashboard updates, photo storage.
- No automated test suite yet.

## Deployment

Configured for [Vercel](https://vercel.com) (see `vercel.json`). Set the same environment variables from `.env.local` in the Vercel project settings before deploying.
