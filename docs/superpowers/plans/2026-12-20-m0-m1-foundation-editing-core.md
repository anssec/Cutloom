# Foundation + Editing Core (M0-M1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a self-hosted Next.js + TypeScript web app on the home server that turns a YouTube URL or an uploaded video into a reviewed, captioned, metadata-tagged MP4 ready for manual download and posting (YouTube metadata for both formats; Instagram metadata for shorts).

**Architecture:** pnpm workspace with `apps/web` (Next.js App Router + API, auth, uploads, media streaming), `apps/worker` (separate Node process that claims processing states from SQLite and runs ffmpeg/yt-dlp/Whisper/DeepSeek), and `packages/core` (shared state machine, zod schemas, SQLite repositories, auth primitives, job actions, LLM prompt builders). SQLite is the queue; the worker runs one job at a time and advances states until it reaches an owner-review gate.

**Tech Stack:** Next.js (App Router, TypeScript, React, Tailwind), Node 22+ (local dev Node 24), pnpm, better-sqlite3 (WAL) with hand-written migrations, zod, Vitest, DeepSeek `chat/completions` JSON mode, ffmpeg/ffprobe, yt-dlp, faster-whisper (tiny Python CLI helper), Docker Compose.

**Spec:** [docs/superpowers/specs/2026-12-20-ai-video-workflow-design.md](../specs/2026-12-20-ai-video-workflow-design.md)

## Global Constraints

- Server: `192.168.29.101` (Ubuntu 26.04.1 LTS, i3-6006U 2c/4t, 18 GiB RAM, no GPU, Docker 29 + Compose v5 active). Deploy files target this machine.
- **Port 3100 everywhere** (owner requested not 3000): `next dev -p 3100`, `next start -p 3100`, Compose `"3100:3100"`, container `PORT=3100`, `.env.example`.
- Media storage host path `/mnt/nas/video-workflow`, mounted at `/data` in containers. `DATA_DIR` defaults to `<repo>/data` for local dev/tests; Compose sets `DATA_DIR=/data`.
- SQLite via `better-sqlite3`, WAL, migrations in `packages/core/src/db/migrations.ts`; no ORM, no Redis/Celery.
- One worker process, concurrency 1. Processing states for this plan: `ingesting`, `transcribing`, `planning`, `rendering`, `generating_metadata`.
- Defaults: short 30-90 s (default 60), long 5-15 min (default 600 s); 1080p 30 fps H.264 `veryfast` crf 21 + AAC 192k 48 kHz stereo, `-movflags +faststart`, loudness about −14 LUFS; short = 1080×1920 (centre crop or blur-pad), long = 1920×1080; captions burned in from ASS; Whisper `small` int8 via Python helper.
- Auth: single owner, password hash in `APP_PASSWORD_HASH`, HMAC-signed HttpOnly cookie; every page/API requires it except `/login` and the login/logout endpoints. Never log secrets or send them to the LLM.
- All subprocess calls use argument arrays (no shell strings); user-supplied paths/URLs never become filter strings or shell fragments; media paths stay under `DATA_DIR/jobs/<id>/`.
- DeepSeek is only called from the worker. Base URL `https://api.deepseek.com`, model `deepseek-chat`, JSON mode + zod validation + at most 2 repair retries.
- Scope of this plan is M0-M1 only. Not built here: topic mode, script/voiceover states, samples/presets UI, AI visual generation, derived Reel, uploads to YouTube/Instagram, cloudflared, SSE. Schema fields/tables for them may exist, but no routes/UI yet. `/api/jobs` must reject `mode: "topic"` with HTTP 400 until M2.
- Tests are Vitest; ffmpeg/yt-dlp/Whisper-dependent tests skip cleanly when the binary/package is absent locally and are run for real inside the worker Docker image on the server.
- Owner-approved design takes precedence; deviations need to be flagged in the final report.

## Review Focus

1. **Double-click / two tabs on Approve, feedback, regenerate, complete** - only the first request may win; the second returns HTTP 409 without adding duplicate feedback or advancing the state. (Tests in Task 6 and Task 14.)
2. **DeepSeek returns invalid JSON, unreachable/overlapping timestamps, or segments longer than the target** - client retries schema failures up to 2 times, plan normalization clamps/trims, ffmpeg never receives out-of-range segments. (Tests in Tasks 4, 11, 12.)
3. **Upload is oversized or the connection drops mid-stream** - the route rejects with 413/400, leaves no partial `.part` file behind, and no job is created from a missing/empty upload; the wizard shows the error. (Tests in Task 7; ingest failure path in Task 10.)
4. **Source video has no audio track or no speech** - the job fails with a readable message and `errorState` set so Retry works; it never proceeds to an empty-plan render or crashes the worker. (Tests in Tasks 10, 12.)
5. **Worker restarts or is cancelled mid-step** - persisted state resumes (already-downloaded source and existing transcript are reused instead of re-downloading/re-moving uploads); a cancelled job ends in `cancelled`, never in `awaiting_video_review`. (Tests in Tasks 8, 10.)

---

### Task 1: Workspace scaffold and tooling

**Files:**
- Create: `.gitignore`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/src/index.ts`, `packages/core/src/domain/index.ts`
- Create: `apps/worker/package.json`, `apps/worker/tsconfig.json`, `apps/worker/src/index.ts`
- Create (via CLI): `apps/web/` Next.js app; modify `apps/web/package.json`, `apps/web/next.config.ts`
- Test: `packages/core/test/smoke.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: workspace packages `@video-workflow/core`, `@video-workflow/web`, `@video-workflow/worker`; root scripts `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm dev:web`, `pnpm dev:worker`.

- [ ] **Step 1: Install pnpm, init git, create the workspace files**

Run (Mac has nvm Node 24; `corepack` is present):
```bash
corepack enable pnpm || npm install -g pnpm
git init -b main
pnpm --version
```
Create `pnpm-workspace.yaml`:
```yaml
packages:
  - apps/*
  - packages/*
```
Create root `package.json` (then let pnpm fill versions):
```json
{
  "name": "video-workflow",
  "private": true,
  "scripts": {
    "dev:web": "dotenv -e .env -- pnpm --filter @video-workflow/web dev",
    "dev:worker": "dotenv -e .env -- pnpm --filter @video-workflow/worker dev",
    "test": "pnpm -r --if-present test",
    "typecheck": "pnpm -r --if-present typecheck",
    "build": "pnpm -r --if-present build"
  }
}
```
Create `tsconfig.base.json` with target ES2022, module ESNext, `moduleResolution: "Bundler"`, `strict: true`, `skipLibCheck: true`, `esModuleInterop: true`, `resolveJsonModule: true`, `noEmit: true`, `types: ["node"]`, `forceConsistentCasingInFileNames: true`.
Create `.gitignore` ignoring `node_modules/`, `.next/`, `out/`, `data/`, `.env`, `.env.*` (but not `.env.example`), `*.sqlite*`, `coverage/`, `.DS_Store`, `dist/`.

- [ ] **Step 2: Create core and worker packages**

`packages/core/package.json`: name `@video-workflow/core`, `"private": true`, `"type": "module"`, `"exports"` map to `./src/index.ts`, `./src/domain/index.ts`, `./src/db/index.ts`, `./src/auth/index.ts`, `./src/services/index.ts`, `./src/prompts/index.ts`, scripts `test: "vitest run --passWithNoTests"` and `typecheck: "tsc --noEmit"`. Install `zod better-sqlite3` and dev deps `typescript vitest @types/node @types/better-sqlite3` with `pnpm --filter @video-workflow/core add ...` (do the same for dev deps).

`packages/core/tsconfig.json` extends `../../tsconfig.base.json`. `src/index.ts` re-exports `.` later; for now:
```ts
export * from './domain';
```
`src/domain/index.ts` can be empty until Task 2.

`apps/worker/package.json`: name `@video-workflow/worker`, scripts `dev: "tsx watch src/index.ts"`, `start: "tsx src/index.ts"`, `test: "vitest run --passWithNoTests"`, `typecheck: "tsc --noEmit"`, dependency `"@video-workflow/core": "workspace:*"`; install dev deps `typescript vitest tsx @types/node`. `apps/worker/tsconfig.json` extends base; `src/index.ts` is a placeholder `console.log('worker placeholder')` until Task 8.

- [ ] **Step 3: Scaffold the Next.js app**

From repo root run:
```bash
pnpm dlx create-next-app@latest apps/web --typescript --tailwind --app --src-dir --import-alias "@/*" --use-pnpm --eslint
```
(Accept "no" for Turbopack only if asked; if a flag name differs in the current CLI, choose the equivalent options.) Add `"@video-workflow/core": "workspace:*"` to `apps/web/package.json`, set `"dev": "next dev -p 3100"`, `"start": "next start -p 3100"`, and add scripts `"test": "vitest run --passWithNoTests"`, `"typecheck": "tsc --noEmit"`; install dev deps `vitest @types/node`. Replace `apps/web/next.config.ts` with:
```ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@video-workflow/core'],
  serverExternalPackages: ['better-sqlite3'],
};

export default nextConfig;
```
Client components may import **only** from `@video-workflow/core/domain` (never the root or `/db`, `/auth`).

- [ ] **Step 4: Install and verify**

```bash
pnpm add -Dw typescript tsx dotenv-cli
pnpm install
pnpm --filter @video-workflow/web build
pnpm typecheck
```
Expected: install completes, Next build succeeds, all typechecks exit 0.

- [ ] **Step 5: Add a scope/port guard test and commit**

`packages/core/test/smoke.test.ts`:
```ts
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

it('web dev script uses port 3100, not 3000', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../../apps/web/package.json', import.meta.url), 'utf8'));
  expect(pkg.scripts.dev).toContain('3100');
  expect(pkg.scripts.start).toContain('3100');
});
```
Run: `pnpm --filter @video-workflow/core exec vitest run test/smoke.test.ts` → PASS.
```bash
git add .gitignore package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json packages apps docs
git commit -m "chore: scaffold pnpm workspace with Next.js web, worker and core"
```

---

### Task 2: Core job domain and state machine

**Files:**
- Create: `packages/core/src/domain/job.ts`
- Modify: `packages/core/src/domain/index.ts`
- Test: `packages/core/test/job.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces (from `@video-workflow/core/domain`):
  - `JobMode = 'url' | 'upload' | 'topic'`; `JobFormat = 'short' | 'long'`
  - `JobState` union and `JOB_STATES` tuple (all states from the design, including future ones)
  - `PROCESSING_STATES = ['ingesting','transcribing','planning','rendering','generating_metadata']`
  - `JOB_TRANSITIONS`, `canTransition(from: JobState, to: JobState): boolean`, `isProcessingState(state: JobState): boolean`
  - `TARGET_DURATION = { short: { min: 30, max: 90, default: 60 }, long: { min: 300, max: 900, default: 600 } }`
  - `JobInput = { url: string } | { uploadId: string; fileName: string } | { topic: string }`
  - `CreateJobInput = { mode: JobMode; format: JobFormat; targetDurationSec: number; input: JobInput; presetId?: string | null; visualMode?: 'stock' | 'hybrid' | 'ai' | null; makeReel?: boolean; reelTargetSec?: number | null }`
  - `Job` interface: `id`, `mode`, `format`, `targetDurationSec`, `input`, `presetId`, `visualMode`, `makeReel`, `reelTargetSec`, `state`, `stateChangedAt`, `error`, `errorState`, `cancelRequested`, `currentVideoVersion`, `currentReelVersion`, `tokenUsage`, `createdAt`, `updatedAt`

- [ ] **Step 1: Write the failing tests**

`packages/core/test/job.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { canTransition, isProcessingState, TARGET_DURATION } from '../src/domain/job';

describe('job state machine', () => {
  it('allows only the M1 pipeline and review transitions', () => {
    expect(canTransition('ingesting', 'transcribing')).toBe(true);
    expect(canTransition('transcribing', 'planning')).toBe(true);
    expect(canTransition('planning', 'rendering')).toBe(true);
    expect(canTransition('rendering', 'awaiting_video_review')).toBe(true);
    expect(canTransition('awaiting_video_review', 'generating_metadata')).toBe(true);
    expect(canTransition('awaiting_video_review', 'planning')).toBe(true);
    expect(canTransition('generating_metadata', 'awaiting_metadata_review')).toBe(true);
    expect(canTransition('awaiting_metadata_review', 'generating_metadata')).toBe(true);
    expect(canTransition('awaiting_metadata_review', 'awaiting_upload_approval')).toBe(true);
    expect(canTransition('awaiting_upload_approval', 'completed')).toBe(true);
    expect(canTransition('cancelled', 'planning')).toBe(false);
  });
  it('blocks skipping review gates', () => {
    expect(canTransition('rendering', 'completed')).toBe(false);
    expect(canTransition('awaiting_video_review', 'awaiting_upload_approval')).toBe(false);
    expect(canTransition('completed', 'planning')).toBe(false);
  });
  it('marks only worker-run states as processing', () => {
    expect(isProcessingState('planning')).toBe(true);
    expect(isProcessingState('awaiting_video_review')).toBe(false);
  });
  it('pins duration limits', () => {
    expect(TARGET_DURATION.short).toEqual({ min: 30, max: 90, default: 60 });
    expect(TARGET_DURATION.long).toEqual({ min: 300, max: 900, default: 600 });
  });
});
```
- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter @video-workflow/core exec vitest run test/job.test.ts`
Expected: FAIL because `../src/domain/job` does not exist.

- [ ] **Step 3: Implement `packages/core/src/domain/job.ts`**

Export the interfaces above. Build `JOB_TRANSITIONS: Record<JobState, readonly JobState[]>` with:
- `ingesting → transcribing | failed | cancelled`; `transcribing → planning | failed | cancelled`; `planning → rendering | failed | cancelled`; `rendering → awaiting_video_review | failed | cancelled`
- `awaiting_video_review → generating_metadata | planning | cancelled`
- `generating_metadata → awaiting_metadata_review | failed | cancelled`
- `awaiting_metadata_review → awaiting_upload_approval | generating_metadata | cancelled`
- `awaiting_upload_approval → completed | cancelled`; `completed → []`; `cancelled → []`
- `failed → ingesting | transcribing | planning | rendering | generating_metadata | cancelled` (retry; the actions service only allows the recorded `errorState`)
- All M2/M3 states exist in the union with empty transition arrays in this plan.
Export `canTransition` as a lookup; `isProcessingState` as `PROCESSING_STATES.includes(state)`.

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/core exec vitest run test/job.test.ts && pnpm --filter @video-workflow/core typecheck` → PASS.
```bash
git add packages/core/src/domain/job.ts packages/core/src/domain/index.ts packages/core/test/job.test.ts
git commit -m "feat(core): add job domain and M1 state machine"
```

---

### Task 3: SQLite schema, migrations and repositories

**Files:**
- Create: `packages/core/src/db/connection.ts`, `migrations.ts`, `jobs.ts`, `versions.ts`, `assets.ts`, `feedback.ts`, `usage.ts`, `index.ts`
- Test: `packages/core/test/db.test.ts`, `packages/core/test/repos.test.ts`

**Interfaces:**
- Consumes: Task 2 types.
- Produces (from `@video-workflow/core/db`):
  - `openDb(path: string): Db` (runs migrations; WAL + foreign_keys + busy_timeout)
  - `createJob(db, input: CreateJobInput): Job`; `getJob(db, id): Job | null`; `listJobs(db, limit = 50): Job[]`; `getNextProcessableJob(db): Job | null`
  - `transitionJob(db, id, from: JobState, to: JobState, extra?: { error?: string | null; errorState?: JobState | null; cancelRequested?: boolean }): boolean`
  - `updateJob(db, id, patch: { currentVideoVersion?: number; currentReelVersion?: number | null; tokenUsage?: number; cancelRequested?: boolean; error?: string | null; errorState?: JobState | null }): boolean`
  - `addJobEvent(db, jobId, type: string, message: string): void`; `listJobEvents(db, jobId): JobEvent[]`
  - `addVersion(db, input: { jobId; kind: VersionKind; target?: string; number?: number; payload?: unknown; payloadPath?: string; createdBy: 'generated' | 'owner_edit'; feedback?: string }): Version`
  - `listVersions(db, jobId, filter?: { kind?: VersionKind; target?: string }): Version[]`; `getLatestVersion(db, jobId, kind: VersionKind, target?: string): Version | null`
  - `addAsset(db, input: { jobId; kind: AssetKind; path: string; meta?: unknown }): Asset`; `getAsset(db, id): Asset | null`; `listAssets(db, jobId, kind?: AssetKind): Asset[]`
  - `addFeedback(db, input: { jobId; target: FeedbackTarget; versionBefore: number | null; text: string; action: 'revise' | 'regenerate' }): Feedback`; `listFeedback(db, jobId): Feedback[]`; `getLatestFeedback(db, jobId, target: FeedbackTarget): Feedback | null`
  - `addUsage(db, input: { jobId; task: string; provider: string; model: string; units: number; estimatedCostUsd?: number }): void`
  - `VersionKind = 'script' | 'voiceover' | 'plan' | 'video' | 'reel' | 'metadata'`; `AssetKind = 'source' | 'transcript' | 'voiceover' | 'narration' | 'stock' | 'ai_image' | 'ai_video' | 'music' | 'captions' | 'render' | 'reel'`; `FeedbackTarget = 'script' | 'video' | 'reel' | 'metadata'`
  - `Version.target` is `''` (empty string) for non-metadata kinds and `'youtube' | 'instagram'` for metadata.

- [ ] **Step 1: Write migration/connection tests**

`packages/core/test/db.test.ts`:
```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/connection';

const dirs: string[] = [];
const tempDb = () => {
  const dir = mkdtempSync(join(tmpdir(), 'vw-db-'));
  dirs.push(dir);
  return join(dir, 'app.sqlite3');
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('openDb', () => {
  it('creates the schema, uses WAL and is idempotent', () => {
    const path = tempDb();
    const db1 = openDb(path);
    expect(db1.prepare('PRAGMA journal_mode').pluck().get()).toBe('wal');
    const tables = db1.prepare("SELECT name FROM sqlite_master WHERE type='table'").pluck().all();
    expect(tables).toEqual(expect.arrayContaining(['jobs', 'job_events', 'versions', 'assets', 'feedback', 'usage', 'presets', 'samples', 'uploads']));
    db1.close();
    const db2 = openDb(path);
    expect(db2.prepare("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='schema_migrations'").pluck().get()).toBe(1);
    db2.close();
  });
});
```
Write similar tests in `repos.test.ts` for:
- `createJob`/`getJob` round-trip input JSON; initial state `ingesting`; `listJobs` newest first.
- `getNextProcessableJob` returns the oldest job in a processing state and ignores `awaiting_video_review`.
- `transitionJob` returns `true` only when `from` matches; a second call with the old state returns `false`; calling with a transition not allowed by `canTransition` throws `Error`.
- versions: auto-numbering per `(jobId, kind, target)`; `getLatestVersion` returns the highest number; plan/metadata payload JSON round-trips.
- assets: add/get/list by kind; feedback: latest for target; usage: row inserted.
- **Review Focus #1:** two `transitionJob` calls from `awaiting_video_review` to `generating_metadata` → first true, second false; only one transition row/event if the caller adds an event on success.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm --filter @video-workflow/core exec vitest run test/db.test.ts test/repos.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement connection/migrations and repositories**

Migration SQL (single migration `001_init`) with tables:
- `jobs` columns: `id TEXT PRIMARY KEY, mode TEXT NOT NULL, format TEXT NOT NULL, target_duration_sec INTEGER NOT NULL, input_json TEXT NOT NULL, preset_id TEXT, visual_mode TEXT, make_reel INTEGER NOT NULL DEFAULT 0, reel_target_sec INTEGER, state TEXT NOT NULL, state_changed_at TEXT NOT NULL, error TEXT, error_state TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0, current_video_version INTEGER NOT NULL DEFAULT 0, current_reel_version INTEGER, token_usage INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL`; index on `(state, created_at)`.
- `job_events (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, at TEXT NOT NULL, type TEXT NOT NULL, message TEXT NOT NULL)`.
- `versions (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, kind TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', number INTEGER NOT NULL, payload_json TEXT, payload_path TEXT, created_by TEXT NOT NULL, feedback TEXT, created_at TEXT NOT NULL, UNIQUE(job_id, kind, target, number))`.
- `assets (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, kind TEXT NOT NULL, path TEXT NOT NULL, meta_json TEXT, created_at TEXT NOT NULL)`.
- `feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, target TEXT NOT NULL, version_before INTEGER, text TEXT NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL)`.
- `presets`, `samples`, `uploads`, `usage (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, task TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, units REAL NOT NULL, estimated_cost_usd REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`, `settings`.
- `schema_migrations (id INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`.

`openDb` opens the file, runs `PRAGMA journal_mode = WAL` (skip failing for `:memory:`), `PRAGMA foreign_keys = ON`, `PRAGMA busy_timeout = 5000`, then applies pending migrations inside a transaction. IDs via `crypto.randomUUID()`; timestamps via `new Date().toISOString()`. JSON columns parsed/stringified in row mappers. `createJob` sets state `ingesting` and adds a `job_created` event. `transitionJob` uses `UPDATE ... WHERE id=? AND state=?`, throws if the transition is not allowed by `canTransition`, returns `changes > 0`; updates `state_changed_at` and `updated_at`, and applies provided extra fields (always set `error`/`error_state`/`cancel_requested` when passed). `getNextProcessableJob` uses `state IN (...PROCESSING_STATES)` ordered by `created_at ASC, id ASC`.

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/core exec vitest run test/db.test.ts test/repos.test.ts && pnpm --filter @video-workflow/core typecheck` → PASS.
```bash
git add packages/core/src/db packages/core/test/db.test.ts packages/core/test/repos.test.ts
git commit -m "feat(core): add SQLite schema, migrations and repositories"
```

---

### Task 4: Media-domain schemas and pure helpers

**Files:**
- Create: `packages/core/src/domain/transcript.ts`, `plan.ts`, `metadata.ts`, `url.ts`, `version.ts`
- Modify: `packages/core/src/domain/index.ts`
- Test: `packages/core/test/plan.test.ts`, `transcript.test.ts`, `metadata.test.ts`, `url.test.ts`

**Interfaces:**
- Consumes: nothing beyond zod.
- Produces (from `@video-workflow/core/domain`):
  - `Word { start: number; end: number; text: string }`; `Transcript { language: string; text: string; words: Word[] }`; `transcriptSchema`, `wordSchema`
  - `transcriptToLines(transcript: Transcript, maxWordsPerLine = 8): TranscriptLine[]` where `TranscriptLine { start; end; text }`
  - `TranscriptWindow { startSec; endSec; lines: TranscriptLine[] }`; `splitTranscriptWindows(lines, maxChars, overlapSec): TranscriptWindow[]`
  - `mapWordsToSegments(words: Word[], segments: EditSegment[]): { words: Word[]; durationSec: number }`
  - `transcriptTextForSegments(words: Word[], segments: EditSegment[]): string`
  - `editSegmentSchema`, `EditSegment { start; end; reason; score? }`, `editPlanSchema`, `EditPlan { title; hookText?; segments; musicMood? }`, `candidateSegmentsSchema`, `planHeaderSchema`
  - `normalizeEditPlan(plan, sourceDurationSec, targetDurationSec): EditPlan`; `selectCandidateSegments(candidates, sourceDurationSec, targetDurationSec): EditSegment[]`; `NoUsableSegmentsError`
  - `youtubeMetadataSchema`, `instagramMetadataSchema`, `metadataSchemaFor(platform: 'youtube' | 'instagram')`
  - `isAllowedSourceUrl(url: string): boolean`
  - `VERSION_KINDS`, `VersionKind`, `FEEDBACK_TARGETS`, `FeedbackTarget`, `FEEDBACK_ACTIONS`, `FeedbackAction`

- [ ] **Step 1: Write tests for plan normalization and candidate selection**

`packages/core/test/plan.test.ts` (key assertions):
```ts
import { describe, expect, it } from 'vitest';
import { normalizeEditPlan, selectCandidateSegments } from '../src/domain/plan';

describe('normalizeEditPlan', () => {
  it('clamps, removes overlaps, sorts and trims to target', () => {
    const plan = {
      title: 'Test',
      segments: [
        { start: 20, end: 28, reason: 'second' },
        { start: 0, end: 15, reason: 'first' },
        { start: 5, end: 9, reason: 'overlap' },
        { start: 50, end: 65, reason: 'clamped' },
      ],
    };
    const out = normalizeEditPlan(plan, 60, 20);
    expect(out.segments).toHaveLength(2);
    expect(out.segments[0]).toMatchObject({ start: 0, end: 15, reason: 'first' });
    expect(out.segments[1]).toMatchObject({ start: 20, end: 25, reason: 'second' });
  });
  it('throws when nothing usable remains', () => {
    expect(() => normalizeEditPlan({ title: 'x', segments: [{ start: 10, end: 10.1, reason: 'tiny' }] }, 60, 30)).toThrow();
  });
});

describe('selectCandidateSegments', () => {
  it('prefers high scores, skips overlaps and respects the target', () => {
    const picked = selectCandidateSegments([
      { start: 0, end: 8, reason: 'a', score: 90 },
      { start: 5, end: 12, reason: 'b', score: 95 },
      { start: 20, end: 30, reason: 'c', score: 80 },
    ], 60, 15);
    expect(picked.map((s) => s.reason)).toEqual(['a', 'c']);
    expect(picked.reduce((n, s) => n + s.end - s.start, 0)).toBeLessThanOrEqual(15);
  });
});
```
- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/core exec vitest run test/plan.test.ts` → FAIL.

- [ ] **Step 3: Implement helpers**

- `normalizeEditPlan`: clamp each segment to `[0, sourceDurationSec]`, drop segments shorter than 0.5 s, sort by start, resolve overlaps by moving each later start to the previous end (drop if remainder < 0.5 s), trim cumulative duration to `targetDurationSec`, cap segments at 40, trim title to 100 chars, hookText to 140, musicMood to 40, reasons to 300. Throw `NoUsableSegmentsError` if none remain.
- `selectCandidateSegments`: normalize/clamp candidates, drop < 0.5 s, sort by `score ?? 50` descending then start ascending, greedily accept non-overlapping segments while accumulating duration up to target (trim the final one to the remaining seconds; drop if < 0.5 s), return accepted sorted by start.
- `transcriptToLines`: group consecutive words into lines of up to `maxWordsPerLine`, trimming text and using first/last word times; skip words with empty text.
- `splitTranscriptWindows`: build windows of lines whose concatenated text stays under `maxChars` (always at least one line per window), advancing the next window start to the first line whose start is at or after `previousEndSec - overlapSec`; ensure forward progress; short input returns one window covering all lines. Include overlap test: long input produces >1 window, every line appears in some window, consecutive windows overlap (`next.startSec < prev.endSec`).
- `mapWordsToSegments`: iterate normalized segments in order with an output offset; a word belongs to a segment when its midpoint is inside `[start, end]`; clamp and shift word times onto the output timeline; drop others. `durationSec` = sum of segment durations.
- `transcriptTextForSegments`: join the belonging words with spaces.
- Metadata schemas: YouTube title 1-100 chars, description 1-5000, tags array ≤30 items each 1-60 chars, total joined tags ≤500; Instagram caption 1-2200, hashtags ≤30 each matching `/^#[^\s#]+$/`. `metadataSchemaFor` selects.
- `isAllowedSourceUrl`: parse with `new URL`; allow only `http:`/`https:`; reject `localhost`/`*.localhost`; reject IPv4 10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, 0.0.0.0, and IPv6 `::1`, `fc00::/7`, `fe80::/10` (strip `[]` from hostname before checks); malformed → false.
- `version.ts`: constants and types.

Add tests for transcript helpers (grouping, window coverage/overlap, mapping offsets, text join), metadata invalid lengths, and URL cases:
```ts
expect(isAllowedSourceUrl('https://www.youtube.com/watch?v=abc')).toBe(true);
expect(isAllowedSourceUrl('ftp://example.com/x')).toBe(false);
expect(isAllowedSourceUrl('http://localhost:8080/x')).toBe(false);
expect(isAllowedSourceUrl('http://192.168.1.5/x')).toBe(false);
expect(isAllowedSourceUrl('not a url')).toBe(false);
```

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/core exec vitest run test/plan.test.ts test/transcript.test.ts test/metadata.test.ts test/url.test.ts && pnpm --filter @video-workflow/core typecheck` → PASS.
```bash
git add packages/core/src/domain packages/core/test/plan.test.ts packages/core/test/transcript.test.ts packages/core/test/metadata.test.ts packages/core/test/url.test.ts
git commit -m "feat(core): add transcript, plan, metadata schemas and pure media helpers"
```

---

### Task 5: Auth primitives, login/logout and protected app shell

**Files:**
- Create: `packages/core/src/auth/password.ts`, `session.ts`, `index.ts`; `packages/core/test/auth.test.ts`
- Create: `scripts/hash-password.ts`; modify root `package.json` to add `"hash-password": "tsx scripts/hash-password.ts"`
- Create: `apps/web/src/lib/auth.ts`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/api/auth/login/route.ts`, `apps/web/src/app/api/auth/logout/route.ts`, `apps/web/src/app/(app)/layout.tsx`, `apps/web/src/app/(app)/page.tsx`, `apps/web/src/components/LoginForm.tsx`, `apps/web/src/components/LogoutButton.tsx`
- Delete/replace the scaffold `apps/web/src/app/page.tsx` (route conflict with `(app)/page.tsx`)
- Test: `packages/core/test/auth.test.ts`, `apps/web/test/login.test.ts`

**Interfaces:**
- Consumes: nothing (auth is independent).
- Produces:
  - `hashPassword(password: string): string` → `scrypt$<saltB64>$<hashB64>`; `verifyPassword(password: string, stored: string): boolean`
  - `SESSION_COOKIE = 'vw_session'`; `SessionPayload { sub: 'owner'; exp: number }`; `createSessionToken(secret: string, nowMs?: number, ttlSec?: number): string`; `verifySessionToken(secret: string, token: string, nowMs?: number): SessionPayload | null` (HMAC-SHA256 over base64url payload, timing-safe compare)
  - Web: `getOwnerFromRequest(req: Request): SessionPayload | null` (parses Cookie header), `requireOwnerPage(): Promise<SessionPayload>` (uses `cookies()`, redirects to `/login`), `unauthorizedJson(): Response`
  - API: `POST /api/auth/login` body `{ password }` → 200 `{ ok: true }` + `Set-Cookie` or 401 `{ error: 'invalid_password' }`; `POST /api/auth/logout` → clears cookie
  - Root script `pnpm hash-password <password>` prints the hash; rejects passwords shorter than 8 chars and exits 1.

- [ ] **Step 1: Write failing auth tests**

`packages/core/test/auth.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/password';
import { createSessionToken, verifySessionToken } from '../src/auth/session';

it('hashes and verifies passwords', () => {
  const hash = hashPassword('correct horse battery');
  expect(hash.startsWith('scrypt$')).toBe(true);
  expect(verifyPassword('correct horse battery', hash)).toBe(true);
  expect(verifyPassword('wrong', hash)).toBe(false);
});
it('signs, rejects tamper and expiry', () => {
  const token = createSessionToken('x'.repeat(32), 1_000_000, 60);
  expect(verifySessionToken('x'.repeat(32), token, 1_030_000)?.sub).toBe('owner');
  expect(verifySessionToken('x'.repeat(32), token, 1_061_000)).toBeNull();
  expect(verifySessionToken('y'.repeat(32), token, 1_030_000)).toBeNull();
  expect(verifySessionToken('x'.repeat(32), token + 'x', 1_030_000)).toBeNull();
});
```
`apps/web/test/login.test.ts`: set `APP_PASSWORD_HASH = hashPassword('test-password')` and `SESSION_SECRET = 's'.repeat(32)` before calling `POST`; assert wrong password → 401, right password → 200 with `set-cookie` containing `vw_session=`. Test `getOwnerFromRequest` round-trip.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/core exec vitest run test/auth.test.ts` → FAIL.

- [ ] **Step 3: Implement auth and web pages**

- Password: `scryptSync(password, salt, 64)` with random 16-byte salt, default scrypt params; compare with `timingSafeEqual`; malformed stored → false.
- Session: payload JSON base64url + `.` + HMAC-SHA256 base64url; verify shape/`sub`/`exp`, constant-time compare, reject expired or wrong secret.
- Login route: rate-limit to 5 failed attempts per 60 s per client (in-memory Map keyed by `x-forwarded-for` or `'local'`); verify env; on success set cookie `{ httpOnly: true, sameSite: 'lax', path: '/', maxAge: 7*24*3600, secure: process.env.COOKIE_SECURE === 'true' }`. On missing env return 500 `{ error: 'server_not_configured' }`. Logout clears cookie.
- `(app)/layout.tsx`: `await requireOwnerPage()`, render header nav (Dashboard `/`, New video `/jobs/new`) + `<LogoutButton />` + children. `(app)/page.tsx`: protected placeholder "Dashboard" (Task 7 expands).
- `LoginForm`: password input, submit to `/api/auth/login`, on success `window.location.href = '/'`, show error.
- `scripts/hash-password.ts`: import `hashPassword` from `@video-workflow/core/auth`; require argv[2] length ≥ 8; print hash.

- [ ] **Step 4: Run tests and build, commit**

Run: `pnpm --filter @video-workflow/core exec vitest run test/auth.test.ts && pnpm --filter @video-workflow/web exec vitest run test/login.test.ts && pnpm --filter @video-workflow/web build` → PASS.
```bash
git add packages/core/src/auth packages/core/test/auth.test.ts scripts/hash-password.ts package.json apps/web
git commit -m "feat: add single-owner auth and protected app shell"
```
(Include the deleted scaffold `src/app/page.tsx` in the add.)

---

### Task 6: Core job actions service (review gates, feedback, cancel, retry)

**Files:**
- Create: `packages/core/src/services/jobActions.ts`, `services/index.ts`
- Test: `packages/core/test/jobActions.test.ts`

**Interfaces:**
- Consumes: Task 2-4 types/repos, metadata schemas.
- Produces:
```ts
export type JobAction =
  | { type: 'approve_video' }
  | { type: 'request_video_changes'; feedback: string }
  | { type: 'regenerate_video'; feedback?: string }
  | { type: 'approve_metadata' }
  | { type: 'request_metadata_changes'; feedback: string }
  | { type: 'regenerate_metadata'; feedback?: string }
  | { type: 'save_metadata'; platform: 'youtube' | 'instagram'; metadata: unknown }
  | { type: 'complete' }
  | { type: 'cancel' }
  | { type: 'retry' };

export type JobActionResult =
  | { ok: true; job: Job }
  | { ok: false; code: 'not_found' | 'invalid_state' | 'invalid_input'; message: string };

export function performJobAction(db: Db, jobId: string, action: JobAction): JobActionResult;
```
- Semantics: each action runs in one SQLite transaction; validates current state; on invalid state returns `invalid_state` without changes.
  - `approve_video`: `awaiting_video_review → generating_metadata`; event.
  - `request_video_changes`: feedback non-empty (trimmed, ≤2000) → `addFeedback(target 'video', versionBefore currentVideoVersion, action 'revise')` → `planning`; `regenerate_video` → feedback action `'regenerate'` (text optional) → `planning`.
  - `approve_metadata`: `awaiting_metadata_review → awaiting_upload_approval`.
  - `request_metadata_changes` / `regenerate_metadata`: add feedback target `'metadata'` (versionBefore currentVideoVersion) → `generating_metadata`.
  - `save_metadata`: validate `metadata` with `metadataSchemaFor(platform)`; must be in `awaiting_metadata_review`; add version `kind 'metadata'`, `target platform`, `createdBy 'owner_edit'`, payload metadata; state unchanged.
  - `complete`: `awaiting_upload_approval → completed`.
  - `cancel`: if state is a processing state → `updateJob({ cancelRequested: true })`; if state is `awaiting_video_review | awaiting_metadata_review | awaiting_upload_approval | failed` → transition to `cancelled`; terminal states → `invalid_state`.
  - `retry`: only `failed` with `errorState` in `PROCESSING_STATES`; transition `failed → errorState` clearing `error`, `errorState`, `cancelRequested`.

- [ ] **Step 1: Write failing tests**

`packages/core/test/jobActions.test.ts`: setup helper creates a temp DB + job then moves it via `transitionJob` calls to the needed state. Tests:
```ts
it('only lets the first approve_video win', () => {
  // job in awaiting_video_review
  const first = performJobAction(db, jobId, { type: 'approve_video' });
  const second = performJobAction(db, jobId, { type: 'approve_video' });
  expect(first.ok).toBe(true);
  expect(second).toMatchObject({ ok: false, code: 'invalid_state' });
  expect(getJob(db, jobId)!.state).toBe('generating_metadata');
});
it('records video feedback and goes back to planning', () => {
  // job in awaiting_video_review
  expect(performJobAction(db, jobId, { type: 'request_video_changes', feedback: 'cut faster' }).ok).toBe(true);
  expect(getJob(db, jobId)!.state).toBe('planning');
  const fb = getLatestFeedback(db, jobId, 'video')!;
  expect(fb).toMatchObject({ text: 'cut faster', action: 'revise' });
});
it('rejects empty feedback', () => {
  // job in awaiting_video_review
  expect(performJobAction(db, jobId, { type: 'request_video_changes', feedback: '   ' })).toMatchObject({ ok: false, code: 'invalid_input' });
});
```
Also cover: `regenerate_video`, `approve_metadata`, `request_metadata_changes`, `regenerate_metadata`, `save_metadata` valid + invalid schema, `complete`, `cancel` awaiting → cancelled, `cancel` processing → flag only, `retry` from failed → errorState and cleared error, unknown id → not_found, `approve_metadata` from wrong state → invalid_state.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/core exec vitest run test/jobActions.test.ts` → FAIL.

- [ ] **Step 3: Implement `jobActions.ts`**

Use `db.transaction(() => {...})()`; map repos; add `job_events` rows with types like `video_approved`, `feedback`, `metadata_approved`, `metadata_saved`, `completed`, `cancel_requested`, `cancelled`, `retry_requested`. Keep feedback trimming/max-length checks in the action service. Use zod `metadataSchemaFor(platform).safeParse`.

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/core exec vitest run test/jobActions.test.ts && pnpm --filter @video-workflow/core typecheck` → PASS.
```bash
git add packages/core/src/services packages/core/test/jobActions.test.ts
git commit -m "feat(core): add job action service with review gates and feedback"
```

---

### Task 7: Web data access, streamed uploads, job creation and wizard

**Files:**
- Create: `apps/web/src/lib/db.ts`, `apps/web/src/lib/paths.ts`, `apps/web/src/app/api/uploads/route.ts`, `apps/web/src/app/api/jobs/route.ts`, `apps/web/src/lib/upload.ts`
- Create: `apps/web/src/components/NewJobWizard.tsx`, `apps/web/src/app/(app)/jobs/new/page.tsx`
- Modify: `apps/web/src/app/(app)/page.tsx` (dashboard job list)
- Test: `apps/web/test/uploads.test.ts`, `apps/web/test/jobs.test.ts`

**Interfaces:**
- Consumes: Task 5 auth helpers; Task 3 repos; Task 2 types; Task 4 `isAllowedSourceUrl`, `TARGET_DURATION`.
- Produces:
  - `apps/web/src/lib/db.ts`: `getDb(): Db` (singleton on `path.join(dataDir(), 'app.sqlite3')`), `resetDbForTests(): void`
  - `apps/web/src/lib/paths.ts`: `dataDir(): string` = `process.env.DATA_DIR ?? path.resolve(process.cwd(), '../../data')`; `uploadsDir(): string`; `maxUploadBytes(): number` = `Number(process.env.MAX_UPLOAD_MB ?? 2048) * 1024 * 1024`
  - `POST /api/uploads` (auth required): headers `x-file-name`, optional `Content-Type`; only extensions `.mp4 .mov .mkv .webm .m4v .avi` accepted (else 415); streams request body to `DATA_DIR/uploads/<uploadId>.part` then renames to `DATA_DIR/uploads/<uploadId>`; writes sidecar `DATA_DIR/uploads/<uploadId>.json` `{ id, fileName, size, contentType, createdAt }`; responses: 201 `{ uploadId, fileName, size }`, 413 `{ error: 'file_too_large' }` (nothing left behind), 400 `{ error: 'missing_file_name' }` / `empty_file`.
  - `POST /api/jobs` (auth): body `{ mode: 'url' | 'upload', format: 'short' | 'long', targetDurationSec?: number, input: { url?: string, uploadId?: string } }`; topic mode → 400 `{ error: 'topic_mode_not_available' }`; URL must pass `isAllowedSourceUrl`; upload must have an existing sidecar with size > 0; `targetDurationSec` defaults to `TARGET_DURATION[format].default` and must be within `[min, max]`; creates job (state `ingesting`, input `{url}` or `{uploadId, fileName}`). Returns 201 `{ job }`, 400 `{ error }`, 401.
  - `GET /api/jobs` (auth): returns `{ jobs }` newest first (limit 50).
  - Dashboard shows job links (`/jobs/<id>`, status, mode, format, created time) and `New video` link; wizard lets owner pick link/upload, format, duration, URL + required rights checkbox, or file with XHR progress; after create, navigates to `/jobs/<id>`. Topic card shown disabled with "Coming in M2".

- [ ] **Step 1: Write failing route tests**

`apps/web/test/uploads.test.ts` (set `DATA_DIR` to temp, `MAX_UPLOAD_MB='0.01'` for the cap test, `SESSION_SECRET`, `APP_PASSWORD_HASH`; create cookie header with `createSessionToken`):
```ts
it('streams an upload to disk and writes a sidecar', async () => {
  const res = await POST(new Request('http://localhost/api/uploads', {
    method: 'POST',
    headers: { cookie, 'x-file-name': 'clip.mp4', 'content-type': 'video/mp4' },
    body: new Uint8Array(1024),
  }));
  expect(res.status).toBe(201);
  const body = await res.json();
  expect(existsSync(join(dataDir, 'uploads', body.uploadId))).toBe(true);
  expect(JSON.parse(readFileSync(join(dataDir, 'uploads', `${body.uploadId}.json`), 'utf8')).fileName).toBe('clip.mp4');
});
it('rejects oversized uploads without leaving parts', async () => {
  // MAX_UPLOAD_MB=0.01, body 20000 bytes
  const res = await POST(/* same, body 20000 bytes */);
  expect(res.status).toBe(413);
  expect(readdirSync(join(dataDir, 'uploads'))).toEqual([]);
});
it('requires auth', async () => {
  expect((await POST(new Request('http://localhost/api/uploads', { method: 'POST' }))).status).toBe(401);
});
```
`apps/web/test/jobs.test.ts`: unauthorized 401; URL job → 201 + DB state `ingesting`, input `{url}`; upload job after writing sidecar → 201 + input `{uploadId,fileName}`; `http://192.168.1.5/x` → 400; `mode:'topic'` → 400; duration out of range → 400; missing upload sidecar → 400.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/web exec vitest run test/uploads.test.ts test/jobs.test.ts` → FAIL.

- [ ] **Step 3: Implement routes, helpers, dashboard and wizard**

- `lib/db.ts`: cache the DB, close+reset in `resetDbForTests`. `lib/paths.ts`: `dataDir()` and helpers; create directories with `mkdirSync(..., { recursive: true })` where needed.
- Upload route: `export const runtime = 'nodejs'`; auth via `getOwnerFromRequest`; validate `x-file-name` (basename, allowed extension); stream with `Readable.fromWeb(request.body as any)` into a write stream counting bytes; abort/destroy and unlink on limit; rename to final; write sidecar; catch errors → 400/500 and clean up. Do not buffer the body.
- Jobs route: same runtime; parse JSON with zod, use core `createJob`; upload sidecar read; event comes from `createJob`.
- `lib/upload.ts`: `uploadFile(file, onProgress): Promise<{ uploadId: string; fileName: string; size: number }>` using `XMLHttpRequest` POST to `/api/uploads` with `x-file-name` and `Content-Type`, progress events; reject with server error message if status ≥ 400.
- `NewJobWizard` client component: state for mode, format, duration (defaults 60/600 from `TARGET_DURATION`), URL + rights checkbox, file; on submit: for upload call `uploadFile` then `POST /api/jobs`; for URL check rights checkbox before POST; on success `router.push('/jobs/' + job.id)`; show errors. Use tailwind classes; keep it simple and responsive.
- Dashboard server component: `export const dynamic = 'force-dynamic'`; `const jobs = listJobs(getDb())`; render links with status; empty state.

- [ ] **Step 4: Run tests and build, commit**

Run: `pnpm --filter @video-workflow/web exec vitest run test/uploads.test.ts test/jobs.test.ts && pnpm --filter @video-workflow/web build` → PASS.
```bash
git add apps/web/src/lib apps/web/src/app/api/uploads apps/web/src/app/api/jobs/route.ts apps/web/src/components/NewJobWizard.tsx "apps/web/src/app/(app)/jobs/new" "apps/web/src/app/(app)/page.tsx" apps/web/test
git commit -m "feat(web): add streamed uploads, job creation and new-video wizard"
```

---

### Task 8: Worker runner (claim, advance, failures, cancel, retry safety)

**Files:**
- Create: `apps/worker/src/config.ts`, `apps/worker/src/runner.ts`, `apps/worker/src/index.ts` (replace placeholder)
- Test: `apps/worker/test/runner.test.ts`

**Interfaces:**
- Consumes: core DB/repos (`getJob`, `getNextProcessableJob`, `transitionJob`, `updateJob`, `addJobEvent`, `listJobEvents`), `PROCESSING_STATES`.
- Produces:
```ts
export interface StepContext {
  db: Db;
  job: Job;
  dataDir: string;
  signal: AbortSignal;
  log: (line: string) => void;
}
export type StepHandler = (ctx: StepContext) => Promise<void>;
export interface WorkerRuntime {
  steps: Partial<Record<JobState, StepHandler>>;
  pollMs?: number;        // default 2000
  cancelPollMs?: number;  // default 500
  sleep?: (ms: number) => Promise<void>;
}
export async function runNextJob(db: Db, runtime: WorkerRuntime): Promise<boolean>;
export async function runJob(db: Db, jobId: string, runtime: WorkerRuntime): Promise<void>;
```
- `runNextJob` returns false when nothing is processable; otherwise runs the oldest processable job and returns true.
- `runJob` loops while the job's state has a handler: checks `cancelRequested` before each step; creates an `AbortController`; polls `cancelRequested` every `cancelPollMs` and aborts; calls the handler; on handler rejection, marks `failed` with truncated message and `errorState` = state at failure unless `cancelRequested`, in which case marks `cancelled`; if a handler returns without changing state, throw/fail with "step did not advance job"; after each step, loops. Logs lines to `DATA_DIR/jobs/<id>/logs/worker.log` (create dirs). Adds `job_failed` / `job_cancelled` events.
- `worker/src/index.ts`: load config from env (`DATA_DIR`, `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL`, `WHISPER_MODEL`, `WHISPER_PYTHON`, `YTDLP_PATH`, `WORKER_POLL_MS`), open DB at `DATA_DIR/app.sqlite3`, build steps (Task 10/12/13), loop `runNextJob` + sleep; exit cleanly on SIGINT/SIGTERM. All steps implemented in later tasks - until then, the worker can import a `createSteps` placeholder; Task 10+ will wire real steps.

- [ ] **Step 1: Write failing runner tests**

`apps/worker/test/runner.test.ts` with temp DB + `createJob(db, {...})`:
```ts
it('advances through handlers until an awaiting state and emits events via handlers', async () => {
  // job in ingesting
  const steps = {
    ingesting: async (ctx) => { transitionJob(ctx.db, ctx.job.id, 'ingesting', 'transcribing'); },
    transcribing: async (ctx) => { transitionJob(ctx.db, ctx.job.id, 'transcribing', 'planning'); },
  };
  const ran = await runNextJob(db, { steps, pollMs: 1 });
  expect(ran).toBe(true);
  expect(getJob(db, jobId)!.state).toBe('planning'); // no planning handler -> stops
});
it('marks a handler failure as failed with errorState and message', async () => {
  const steps = { ingesting: async () => { throw new Error('boom'); } };
  await runNextJob(db, { steps, pollMs: 1 });
  const job = getJob(db, jobId)!;
  expect(job).toMatchObject({ state: 'failed', errorState: 'ingesting' });
  expect(job.error).toContain('boom');
});
it('honours cancellation during a step and never reaches an awaiting review state', async () => {
  // job in rendering; handler waits for ctx.signal abort then throws; setTimeout/another call sets cancelRequested=true
  // expect final state 'cancelled' and no 'awaiting_video_review' event
});
it('returns false when there is no processable job', async () => { ... });
```
Also test that a handler that returns without changing state results in `failed` with a message containing `did not advance`, and that the log file is written under `jobs/<id>/logs/worker.log`.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/runner.test.ts` → FAIL.

- [ ] **Step 3: Implement runner + config + main**

Implement `runNextJob`/`runJob`/`StepContext`. For cancellation during steps, use `const interval = setInterval(() => { if (getJob(db, jobId)?.cancelRequested) controller.abort(); }, runtime.cancelPollMs ?? 500)` and clear on finish. Compute `pendingSet = new Set(Object.keys(runtime.steps) as JobState[])` but pick jobs via core's `getNextProcessableJob` (all M1 processing states have handlers once wired; in tests the job's next state with no handler stops the loop). Only treat states present in `runtime.steps` as runnable. On failure: load current job; if it's already terminal, stop; use its current state as `errorState`; `transitionJob(db, id, currentState, 'failed', { error: message.slice(0, 1000), errorState: currentState })`; if that returns false, `updateJob` fallback? Keep simple: current state is processing so transition allowed. Log. On success step with state unchanged → throw new Error(`step ${state} did not advance job`).

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/runner.test.ts && pnpm --filter @video-workflow/worker typecheck` → PASS.
```bash
git add apps/worker/src apps/worker/test/runner.test.ts
git commit -m "feat(worker): add job runner with failure, cancel and retry-safe state handling"
```

---

### Task 9: Worker tool wrappers (exec, ffprobe, yt-dlp, Whisper helper)

**Files:**
- Create: `apps/worker/src/tools/exec.ts`, `ffprobe.ts`, `ytdlp.ts`, `whisper.ts`, `apps/worker/tools/transcribe.py`
- Test: `apps/worker/test/exec.test.ts`, `ffprobe.test.ts`, `ytdlp.test.ts`, `whisper.test.ts`

**Interfaces:**
- Consumes: nothing (worker-local).
- Produces:
  - `CommandError extends Error { code: number | null; stderr: string }`; `runCommand(command: string, args: string[], opts?: { signal?: AbortSignal; timeoutMs?: number; cwd?: string; maxBuffer?: number }): Promise<{ stdout: string; stderr: string }>`
  - `MediaInfo { durationSec: number; width: number; height: number; fps: number; hasVideo: boolean; hasAudio: boolean }`; `parseProbeOutput(json: string): MediaInfo`; `probeMedia(filePath: string): Promise<MediaInfo>`
  - `buildYtDlpArgs(url: string, destDir: string): string[]`; `downloadUrl(url: string, destDir: string, opts?: { signal?: AbortSignal; ytdlpPath?: string; timeoutMs?: number }): Promise<string>` (returns final file path)
  - `parseTranscriptJson(json: string): Transcript` (validates with zod, throws on invalid/empty words not allowed by schema? allow empty words here; steps check no-speech)
  - `buildTranscribeArgs(inputPath: string, outputPath: string, model: string, cacheDir: string): string[]`; `transcribeAudio(opts: { sourcePath: string; workDir: string; model: string; pythonBin: string; scriptPath: string; cacheDir: string; signal?: AbortSignal; runCommandImpl?: typeof runCommand }): Promise<{ transcript: Transcript; transcriptPath: string }>`
  - `apps/worker/tools/transcribe.py`: CLI `--input <wav> --output <json> --model <name> --cache-dir <dir>`; writes `{ language, text, words: [{ start, end, text }] }`; uses faster-whisper `WhisperModel(model, device='cpu', compute_type='int8', download_root=cacheDir)` and `transcribe(input, word_timestamps=True, vad_filter=True)`.

- [ ] **Step 1: Write failing tests**

- `exec.test.ts`: `runCommand(process.execPath, ['-e', "console.log('ok')"])` resolves stdout containing `ok`; non-zero child rejects with `CommandError` containing stderr; abort via AbortController kills a long child (`node -e "setTimeout(()=>{}, 10000)"`) within ~2 s.
- `ffprobe.test.ts`: `parseProbeOutput` with a fixture JSON (`video stream 1920x1080 avg_frame_rate "30000/1001"`, audio stream, format duration "12.5") → `{durationSec:12.5,width:1920,height:1080,fps:~29.97,hasVideo:true,hasAudio:true}`; no audio → `hasAudio:false`; invalid JSON throws.
- `ytdlp.test.ts`: `buildYtDlpArgs('https://www.youtube.com/watch?v=x', '/data/jobs/j/input')` includes `--no-playlist`, `-o`, `source.%(ext)s`, `--merge-output-format`, `mp4`, and the URL; `downloadUrl` with an injected fake runner? Add optional `runImpl` parameter or test via `downloadUrl` accepting `runCommandImpl` too. Parse `--print after_move:filepath` output (last non-empty line) and verify the returned path; fake runner returns `/data/jobs/j/input/source.mp4\n` (create temp file so existence check passes).
- `whisper.test.ts`: `parseTranscriptJson` accepts valid JSON and rejects missing fields; `buildTranscribeArgs` includes `--input`, `--output`, `--model`, `--cache-dir`; `transcribeAudio` with fake `runCommandImpl` that writes `{language:'en',text:'hi',words:[{start:0,end:0.5,text:'hi'}]}` to output and returns `{stdout:'',stderr:''}` → returns parsed transcript and path; missing output file → throws.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/exec.test.ts test/ffprobe.test.ts test/ytdlp.test.ts test/whisper.test.ts` → FAIL.

- [ ] **Step 3: Implement tools and Python helper**

- `exec.ts`: `spawn` with `{ cwd, stdio: ['ignore','pipe','pipe'] }`; collect stdout/stderr capped at `maxBuffer` (default 10 MB); kill process on abort/timeout (`SIGTERM`, then `SIGKILL` after 5 s); reject on spawn error or non-zero code with `CommandError`. No shell option.
- `ffprobe.ts`: run `ffprobe -v error -print_format json -show_format -show_streams <file>`; parse JSON in `parseProbeOutput` (find first video stream, optional audio stream, fps from `avg_frame_rate` or `r_frame_rate` fraction, duration from format or stream, numbers default 0). `probeMedia` calls `runCommand`, wraps parse; requires no timeout beyond default.
- `ytdlp.ts`: `buildYtDlpArgs`: `['--no-playlist','--no-progress','-f','bv*[height<=1080]+ba/b[height<=1080]/b','--merge-output-format','mp4','-o', path.join(destDir, 'source.%(ext)s'), '--print', 'after_move:filepath', url]`. `downloadUrl` uses `ytdlpPath ?? process.env.YTDLP_PATH ?? 'yt-dlp'`, `timeoutMs` default 30 min, parses the last non-empty stdout line as path, checks existence.
- `whisper.ts`: default script path `fileURLToPath(new URL('../../tools/transcribe.py', import.meta.url))` (adjust relative path from `src/tools` to `tools/`). `transcribeAudio`: `mkdirSync(workDir, {recursive:true})`; run ffmpeg `-y -i source -vn -ac 1 -ar 16000 <workDir>/source.wav` via `runCommandImpl`; write JSON to `<workDir>/transcript.json`; run python helper with args; parse JSON; throw if file missing. `pythonBin` default `WHISPER_PYTHON` or `python3`.
- `transcribe.py`: implementation per interface.

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/exec.test.ts test/ffprobe.test.ts test/ytdlp.test.ts test/whisper.test.ts && pnpm --filter @video-workflow/worker typecheck` → PASS.
```bash
git add apps/worker/src/tools apps/worker/tools/transcribe.py apps/worker/test/exec.test.ts apps/worker/test/ffprobe.test.ts apps/worker/test/ytdlp.test.ts apps/worker/test/whisper.test.ts
git commit -m "feat(worker): add command, ffprobe, yt-dlp and Whisper tool wrappers"
```

---

### Task 10: Ingest and transcribe steps

**Files:**
- Create: `apps/worker/src/steps/types.ts`, `ingest.ts`, `transcribe.ts`, `apps/worker/src/steps/index.ts` (partial; add remaining steps later)
- Test: `apps/worker/test/steps-ingest.test.ts`, `apps/worker/test/steps-transcribe.test.ts`

**Interfaces:**
- Consumes: Task 8 `StepContext`/`StepHandler`; Task 9 tools; core repos/assets.
- Produces:
```ts
export interface StepDeps {
  probeMedia: typeof probeMedia;
  downloadUrl: typeof downloadUrl;
  transcribeAudio: typeof transcribeAudio;
  llm: { completeJson: DeepSeekClient['completeJson'] };
  config: { whisperModel: string; whisperPython: string; transcribeScript: string; dataDir?: string };
}
export function createIngestStep(deps: StepDeps): StepHandler;
export function createTranscribeStep(deps: StepDeps): StepHandler;
```
- Ingest step:
  - If `job.input` has `url`: if `jobs/<id>/input/source.*` already exists (any file starting `source`), reuse it; else `downloadUrl(url, jobs/<id>/input)`.
  - If `uploadId`: if `input/source*` exists reuse; else move `DATA_DIR/uploads/<uploadId>` into `jobs/<id>/input/source<ext>` (ext from sidecar `fileName` if it matches `/\.[A-Za-z0-9]{1,8}$/`, else `''`); missing upload file → throw Error('upload_not_found').
  - `probeMedia(path)`; if `!hasVideo` → throw Error('source has no video stream'); if `!hasAudio` → throw Error('source has no audio track'); save asset kind `source` with meta (MediaInfo) and path; add event `source_ready`; `transitionJob(ingesting → transcribing)`. On probe throw, step throws (runner marks failed).
- Transcribe step: load latest source asset (or find `jobs/<id>/input/source*`); `workDir = jobs/<id>/audio`; if `workDir/transcript.json` exists and parses, reuse; else call `transcribeAudio({sourcePath, workDir, model, pythonBin, scriptPath, cacheDir: DATA_DIR/models/whisper, signal})`; if `transcript.words.length === 0` throw Error('no speech detected'); save asset kind `transcript` path `transcriptPath`; add event `transcript_ready`; transition `transcribing → planning`.

- [ ] **Step 1: Write failing step tests**

`apps/worker/test/steps-ingest.test.ts`:
- URL job in `ingesting`: fake `downloadUrl` creates `<input>/source.mp4` and returns path; fake `probeMedia` returns video+audio info. After handler: state `transcribing`; a `source` asset exists; event exists. 
- Upload job: create temp upload file + sidecar, fake probe; after handler: file moved to job input, state `transcribing`.
- No audio: fake probe `{hasAudio:false,...}` → `await expect(handler(ctx)).rejects.toThrow(/audio/i)`; job remains `ingesting` (runner handles failure).
- Restart idempotency: pre-create `input/source.mp4`; fake download that throws if called; handler succeeds using existing source.
- Missing upload file → rejects `/upload_not_found/`.
`steps-transcribe.test.ts`:
- Job in `transcribing` with a source asset; fake transcribe writes `transcript.json` and returns `{transcript, transcriptPath}`; after handler: state `planning`, transcript asset exists.
- Existing valid transcript.json is reused (fake transcribe throws if called); state `planning`.
- Empty words → rejects `/no speech/i`.
Construct `StepContext` with temp DATA_DIR, real DB, `job` from DB, `signal: new AbortController().signal`, `log: () => {}`.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/steps-ingest.test.ts test/steps-transcribe.test.ts` → FAIL.

- [ ] **Step 3: Implement steps**

Implement per interfaces. Use `path.join(ctx.dataDir, 'jobs', ctx.job.id, 'input')`, `mkdirSync`, `listAssets`, `addAsset`, `addJobEvent`, `transitionJob`, and `updateJob` (for token usage). For transcript reuse, read + parse with `transcriptSchema`. In `steps/types.ts` define `StepDeps`; `steps/index.ts` exports `createSteps(deps)` combining ingest/transcribe now and plan/render/metadata in later tasks (keep a placeholder that throws for unimplemented states until wired; Task 12/13 update it). Task 13 adds `renderVideo` to `StepDeps` and wires the render handler.

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/steps-ingest.test.ts test/steps-transcribe.test.ts && pnpm --filter @video-workflow/worker typecheck` → PASS.
```bash
git add apps/worker/src/steps apps/worker/test/steps-ingest.test.ts apps/worker/test/steps-transcribe.test.ts
git commit -m "feat(worker): add ingest and transcribe steps with restart-safe reuse"
```

---

### Task 11: DeepSeek client and prompt builders

**Files:**
- Create: `packages/core/src/prompts/plan.ts`, `packages/core/src/prompts/metadata.ts`, `packages/core/src/prompts/index.ts`
- Create: `apps/worker/src/llm/deepseek.ts`
- Test: `packages/core/test/prompts.test.ts`, `apps/worker/test/deepseek.test.ts`

**Interfaces:**
- Consumes: domain types from Task 4.
- Produces:
  - `buildCandidateSegmentsPrompt(ctx: { format: JobFormat; targetDurationSec: number; sourceDurationSec: number; windowStartSec: number; windowEndSec: number; lines: TranscriptLine[]; feedback?: string; previousSegments?: EditSegment[]; regenerate?: boolean }): { system: string; user: string }`
  - `buildPlanHeaderPrompt(ctx: { format: JobFormat; selectedText: string; feedback?: string }): { system: string; user: string }`
  - `buildMetadataPrompt(ctx: { platform: 'youtube' | 'instagram'; format: JobFormat; planTitle: string; selectedText: string; feedback?: string; previous?: unknown }): { system: string; user: string }`
  - `DeepSeekCompletion { data: unknown; usage: { promptTokens: number; completionTokens: number } }`
  - `DeepSeekClient` class: `constructor(opts: { apiKey: string; baseUrl?: string; model?: string; fetchImpl?: typeof fetch; maxRetries?: number })`; `completeJson<T>(args: { task: string; system: string; user: string; schema: ZodType<T>; temperature?: number }): Promise<{ data: T; usage: { promptTokens: number; completionTokens: number } }>`
  - Errors: `DeepSeekError` (HTTP/transport) and `DeepSeekValidationError` (JSON/schema after retries). Client sends `POST {baseUrl}/chat/completions` with `{ model, messages: [{role:'system',content:system},{role:'user',content:user}], temperature: args.temperature ?? 0.4, response_format: { type: 'json_object' } }` and `Authorization: Bearer <key>`. On parse/schema failure retry up to `maxRetries` (default 2) by appending the assistant's raw reply + a user repair instruction; on HTTP 429/5xx retry with short backoff (e.g., 1 s, 2 s); 4xx (except 429) fail immediately. Never log the key.

- [ ] **Step 1: Write failing tests**

`packages/core/test/prompts.test.ts`: candidate prompt contains the window timestamps, transcript line text, target duration and format; feedback text appears when provided; header prompt includes selected text; metadata prompts include platform name and selected text. (Keep assertions on key substrings; do not test prose.)

`apps/worker/test/deepseek.test.ts`:
```ts
it('parses JSON and retries a schema-invalid reply', async () => {
  const calls: any[] = [];
  const fetchImpl = async (_url: string, init: any) => {
    calls.push(JSON.parse(init.body));
    const content = calls.length === 1 ? '{"wrong":1}' : '{"title":"ok","segments":[]}';
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 });
  };
  const client = new DeepSeekClient({ apiKey: 'k', fetchImpl: fetchImpl as any });
  const out = await client.completeJson({ task: 't', system: 's', user: 'u', schema: z.object({ title: z.string(), segments: z.array(z.string()) }) });
  expect(out.data.title).toBe('ok');
  expect(calls).toHaveLength(2);
  expect(calls[0].response_format).toEqual({ type: 'json_object' });
});
it('throws DeepSeekValidationError after exhausting retries', async () => { /* always invalid */ });
it('does not log the API key', async () => { /* spy console.error; expect no 'k-secret' */ });
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/core exec vitest run test/prompts.test.ts && pnpm --filter @video-workflow/worker exec vitest run test/deepseek.test.ts` → FAIL.

- [ ] **Step 3: Implement prompts and client**

Prompts: instruct the model to return JSON only matching the schema. Candidate prompt must ask for up to 6 self-contained segments inside the given window, each with start/end/reason/score (0-100), respecting the window and target duration and format (short: strongest complete moments; long: keep/trim coherent sections); include feedback and previously used segments when present, and "make a meaningfully different take" when `regenerate`. Header prompt asks for `{ title, hookText }` (title ≤100 chars) for the selected content. Metadata prompts specify platform constraints (YouTube title ≤100, description ≤5000, tags; Instagram caption ≤2200, hashtags) and include feedback/previous metadata when present. Encode exact schema field names so zod validation passes; mention English/Hindi support only as content language if given (no extra field required).

Client: implement retry loop; validate JSON parse + schema; usage from `usage.prompt_tokens`/`completion_tokens`; handle non-2xx; ensure error messages don't include the key or raw auth headers. `fetch` timeout via AbortSignal? Optional; skip.

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/core exec vitest run test/prompts.test.ts && pnpm --filter @video-workflow/worker exec vitest run test/deepseek.test.ts && pnpm -r --if-present typecheck` → PASS.
```bash
git add packages/core/src/prompts packages/core/test/prompts.test.ts apps/worker/src/llm apps/worker/test/deepseek.test.ts
git commit -m "feat: add DeepSeek JSON client and prompt builders"
```

---

### Task 12: Plan and metadata steps (worker)

**Files:**
- Create: `apps/worker/src/steps/plan.ts`, `steps/metadata.ts`; modify `steps/index.ts`
- Test: `apps/worker/test/steps-plan.test.ts`, `apps/worker/test/steps-metadata.test.ts`

**Interfaces:**
- Consumes: Task 4 helpers, Task 8 runner, Task 11 prompts/client, core repos (`getLatestFeedback`, `addUsage`, `addVersion`, `getLatestVersion`, `listAssets`, etc.).
- Produces:
  - `createPlanStep(deps: StepDeps): StepHandler` (handles `planning`)
  - `createMetadataStep(deps: StepDeps): StepHandler` (handles `generating_metadata`)
  - `createSteps(deps)` returns handlers for `ingesting`, `transcribing`, `planning`, `rendering` (Task 13 adds render), `generating_metadata`.

- Plan step behavior:
  1. Load transcript JSON from latest `transcript` asset; `loadConfig`-style values `maxTranscriptChars` (default 30000) not needed as env; use constant 30000 and overlap 20.
  2. `lines = transcriptToLines(transcript)`; `windows = splitTranscriptWindows(lines, 30000, 20)`.
  3. Feedback: `const fb = getLatestFeedback(db, job.id, 'video')`; previous plan = `getLatestVersion(db, job.id, 'plan')?.payload`; pass `feedback: fb?.text ?? undefined`, `regenerate: fb?.action === 'regenerate'`, and `previousSegments` from the previous plan (if it parses as an `EditPlan`).
  4. For each window: call `llm.completeJson({ task: 'plan_candidates', ...buildCandidateSegmentsPrompt({...}), schema: candidateSegmentsSchema, temperature: 0.2 })`; collect segments; record usage (`addUsage`, units = prompt+completion tokens; update job.tokenUsage by sum via `updateJob`).
  5. `selected = selectCandidateSegments(collected, sourceDurationSec, effectiveTarget)` where `sourceDurationSec` from source asset meta (`durationSec`), effectiveTarget = `Math.min(job.targetDurationSec, sourceDurationSec)`. Throw if empty (`NoUsableSegmentsError`).
  6. Header: `selectedText = transcriptTextForSegments(transcript.words, selected)`; call `llm.completeJson({ task: 'plan_header', ...buildPlanHeaderPrompt({format, selectedText, feedback}), schema: planHeaderSchema, temperature: 0.5 })`; fallback title if header fails validation (LLM client already retries; on failure let step fail). Merge header + selected; `normalizeEditPlan({...header, segments: selected}, sourceDurationSec, effectiveTarget)`; add version kind `plan` (createdBy `generated`, payload plan, feedback if any); add event `plan_ready`; transition `planning → rendering`.
- Metadata step behavior:
  1. Load latest plan (title, segments) and transcript; compute `selectedText = transcriptTextForSegments(transcript.words, plan.segments)`; targets = `format === 'short' ? ['youtube','instagram'] : ['youtube']`.
  2. Feedback latest target metadata; previous metadata per target from `getLatestVersion(db, job.id, 'metadata', target)`.
  3. For each target call `llm.completeJson({ task: 'metadata_' + target, ...buildMetadataPrompt({...}), schema: metadataSchemaFor? But need a single platform schema: youtubeMetadataSchema or instagramMetadataSchema, temperature: 0.6 })`; validate/parse (client validates schema); record usage; `addVersion({ jobId, kind: 'metadata', target, payload: metadata, createdBy: 'generated', feedback: fb?.text })`.
  4. Add event `metadata_ready`; transition `generating_metadata → awaiting_metadata_review`.
- On any failure, step throws → runner marks failed with errorState.

- [ ] **Step 1: Write failing tests**

`apps/worker/test/steps-plan.test.ts`:
- Setup temp DB, job in `planning` with input source asset meta `{durationSec: 60,...}` and transcript asset file (e.g., 12 words 0-30s). Fake `llm.completeJson` branches on `args.task`: `plan_candidates` → `{ data: { segments: [{start:0,end:10,reason:'hook',score:90},{start:5,end:9,reason:'overlap',score:80}] }, usage:{promptTokens:10,completionTokens:5} }`; `plan_header` → `{ data: { title: 'My title', hookText: 'hook' }, usage:{...} }`. Run handler; expect state `rendering`, latest plan version has segments trimmed/normalized, title set, `usage` rows exist.
- Feedback test: add feedback (`request_video_changes`-style row via `addFeedback` with target video action revise text `'make it faster'`), fake LLM records args; expect candidate prompt user includes `'make it faster'`.
- Multi-window: transcript lines long enough (pass a stub transcript with many words/time) to yield 2 windows; fake LLM returns candidates per call; expect `plan_candidates` called twice and selection merged.
`steps-metadata.test.ts`:
- Short job in `generating_metadata` with plan + transcript assets; fake LLM returns YouTube/Instagram objects based on task; expect state `awaiting_metadata_review`, metadata versions for both targets with correct payloads, usage rows.
- Long job: only youtube version; expect `metadata_instagram` not called.
- Invalid metadata from LLM: fake LLM returns malformed data that client would normally reject; since fake bypasses client, step relies on schema validation? To keep safety, step should validate returned data with schema (client already does for real calls). Add validation in step or rely on client; test through a fake that throws `DeepSeekValidationError` and expect handler rejects. Keep one test.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/steps-plan.test.ts test/steps-metadata.test.ts` → FAIL.

- [ ] **Step 3: Implement steps and update `steps/index.ts`**

Use helpers above; ensure `StepDeps` includes `llm`, `probeMedia`, `downloadUrl`, `transcribeAudio`; `renderVideo` optional until Task 13. Add `step/types.ts` exports. Handle `getLatestVersion(...).payload` typed as unknown via zod parse of previous plan (optional). Log events. `steps/index.ts`:
```ts
export function createSteps(deps: StepDeps): Partial<Record<JobState, StepHandler>> {
  return {
    ingesting: createIngestStep(deps),
    transcribing: createTranscribeStep(deps),
    planning: createPlanStep(deps),
    generating_metadata: createMetadataStep(deps),
    // rendering added in Task 13
  };
}
```

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/steps-plan.test.ts test/steps-metadata.test.ts && pnpm --filter @video-workflow/worker typecheck` → PASS.
```bash
git add apps/worker/src/steps apps/worker/test/steps-plan.test.ts apps/worker/test/steps-metadata.test.ts
git commit -m "feat(worker): add DeepSeek plan and metadata steps"
```

---

### Task 13: Captions, ffmpeg renderer and render step

**Files:**
- Create: `apps/worker/src/media/captions.ts`, `apps/worker/src/media/render.ts`, `apps/worker/src/steps/render.ts`; modify `steps/index.ts`, `steps/types.ts`
- Test: `apps/worker/test/captions.test.ts`, `apps/worker/test/render.test.ts`, `apps/worker/test/steps-render.test.ts`

**Interfaces:**
- Consumes: core `mapWordsToSegments`, `EditSegment`, `Word`; worker `runCommand`, `probeMedia`, `StepContext`.
- Produces:
  - `buildCaptionCues(words: Word[], opts?: { maxWords?: number; maxChars?: number; maxDurationSec?: number }): CaptionCue[]` with defaults `{ maxWords: 5, maxChars: 36, maxDurationSec: 4 }`; `CaptionCue { startSec; endSec; text }`
  - `buildAss(cues: CaptionCue[], opts?: { font?: string; fontSize?: number; playResX?: number; playResY?: number; marginV?: number }): string`; `formatAssTime(sec: number): string`; `escapeAssText(text: string): string`
  - `RenderRequest { sourcePath: string; segments: EditSegment[]; words: Word[]; format: 'short' | 'long'; aspectStrategy: 'crop' | 'blur_pad'; resolution?: '1080p' | '720p'; outputPath: string; workDir: string; signal?: AbortSignal }`
  - `renderVideo(req: RenderRequest, deps?: { runCommandImpl?: typeof runCommand; probeMediaImpl?: typeof probeMedia }): Promise<{ outputPath: string; durationSec: number; captionsPath: string }>`
  - `createRenderStep(deps: StepDeps): StepHandler` (handles `rendering`)

- Render pipeline:
  1. `mkdirSync(workDir)`; compute target dimensions from format+resolution (short 1080×1920 / 720×1280; long 1920×1080 / 1280×720).
  2. For each segment (index i): run ffmpeg to cut+normalize to `seg-<i>.mp4`: input `-ss <start> -t <duration> -i <source>`; video filter per format/aspect (short crop: `scale=W:H:force_original_aspect_ratio=increase,crop=W:H`; short blur_pad: split/blur background + scaled foreground overlay; long: `scale=W:H:force_original_aspect_ratio=decrease,pad=W:H:(ow-iw)/2:(oh-ih)/2:color=black`; append `fps=30,format=yuv420p`); audio filter `aresample=48000,aformat=channel_layouts=stereo`; encode `-c:v libx264 -preset veryfast -crf 21 -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart -y`.
  3. Concat via list file `file 'seg-0.mp4'` etc.; run `ffmpeg -f concat -safe 0 -i concat.txt -c copy joined.mp4`.
  4. Build mapped words with `mapWordsToSegments`; cues; ASS; write `captions.ass`; final ffmpeg `-i joined.mp4 -vf ass=<captionsPath> -af loudnorm=I=-14:TP=-1.5:LRA=11 -c:v libx264 -preset veryfast -crf 21 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart -y <outputPath>`. Escape the ASS path for the filter argument.
  5. Probe output (injected) and return duration; ensure output file exists.
- Caption ASS: style header with `PlayResX/Y`, font `Noto Sans`, white primary, black outline, bottom-centre; text escaping replaces `{`/`}`/`\` and newlines; `Dialogue: 0,<start>,<end>,Default,,0,0,0,,<text>`. `formatAssTime` → `H:MM:SS.cc` (centiseconds).
- Render step: load source asset + transcript + latest plan; extract words from transcript; output path `DATA_DIR/jobs/<id>/render/video-v<nextNumber>.mp4`; next number = latest video version number + 1 (or max+1); call `deps.renderVideo`; probe; add asset kind `render` path with meta `{durationSec, version}`; add version kind `video` payload `{assetId, durationSec, format, resolution}`; update job `currentVideoVersion`; add event `video_rendered`/`video_ready`; transition `rendering → awaiting_video_review`.

- [ ] **Step 1: Write failing tests**

`captions.test.ts`: cue splitting respects maxWords and punctuation/gaps; times from words; `formatAssTime(1.23) === '0:00:01.23'`; `buildAss` output contains `PlayResX`, `Dialogue:`, escaped braces/backslash/newline.
`render.test.ts` (ffmpeg-gated with `describe.skipIf(!hasFfmpegWithAss())`): generate a 6 s 1280×720 test source (`testsrc2` + `sine`), call `renderVideo` with segments `[{start:0,end:2},{start:3,end:4.5}]`, short format, crop, `resolution: '720p'`; expect output exists, `probeMedia` says video+audio, width 720, height 1280, duration ≈ 3.5 s (±0.6), captionsPath exists. Also a pure unit test for the video filter for long/short and `escapeFilterPath` if extracted.
`steps-render.test.ts`: job in `rendering` with source/transcript/plan assets; fake `deps.renderVideo` writes output file and returns duration; fake probe; after handler: state `awaiting_video_review`, video version number 1 with assetId, asset kind `render`, `currentVideoVersion` 1. Second invocation (simulating version 2 after feedback) creates version 2.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/captions.test.ts test/render.test.ts test/steps-render.test.ts` → FAIL.

- [ ] **Step 3: Implement captions, renderer, render step, wire `steps/index.ts`**

Implement per interfaces. Use `runCommand` with `signal`. The ffmpeg `ass` filter path must be passed as `ass=${escapeFilterPath(path)}` where `escapeFilterPath` escapes `\`, `:`, `'` and wraps in single quotes if needed; test with a path containing no special chars. For blur_pad use `filter_complex` with `[0:v]split=2[bg][fg];...` and map `[v]` + `0:a`. For crop/long use `-vf`. Reuse `seg-*.mp4` intermediate names; clean `workDir` before rendering? Create per-version workDir `render/work-v<N>` to avoid stale files. Then wire `createRenderStep` into `createSteps` and add `renderVideo` to `StepDeps` (required). Update Task 10/12 tests' fake deps if they construct `StepDeps` - add a fake `renderVideo` field.

- [ ] **Step 4: Run tests, typecheck, commit**

Run: `pnpm --filter @video-workflow/worker exec vitest run test/captions.test.ts test/render.test.ts test/steps-render.test.ts && pnpm --filter @video-workflow/worker typecheck` → PASS. If ffmpeg isn't available locally, `render.test.ts` skips; run it in the worker Docker image on the server.
```bash
git add apps/worker/src/media apps/worker/src/steps apps/worker/test/captions.test.ts apps/worker/test/render.test.ts apps/worker/test/steps-render.test.ts
git commit -m "feat(worker): add ASS captions, ffmpeg renderer and render step"
```

---

### Task 14: Web API for job detail, actions and ranged media streaming

**Files:**
- Create: `apps/web/src/app/api/jobs/[id]/route.ts`, `apps/web/src/app/api/jobs/[id]/actions/route.ts`, `apps/web/src/app/api/jobs/[id]/media/[assetId]/route.ts`
- Create: `apps/web/src/lib/http.ts` (JSON helpers + cookie parsing if not already in auth)
- Test: `apps/web/test/jobDetail.test.ts`, `apps/web/test/actionsRoute.test.ts`, `apps/web/test/media.test.ts`

**Interfaces:**
- Consumes: Task 3 repos, Task 6 `performJobAction`, Task 5 `getOwnerFromRequest`, Task 7 `getDb`.
- Produces:
  - `GET /api/jobs/[id]` (auth): `{ job, events, feedback, assets, versions }` where each video version includes `mediaUrl: '/api/jobs/<jobId>/media/<assetId>'` and each metadata version has payload; 404 `{ error: 'not_found' }`; 401.
  - `POST /api/jobs/[id]/actions` (auth): body zod `{ action: 'approve_video' | 'request_video_changes' | 'regenerate_video' | 'approve_metadata' | 'request_metadata_changes' | 'regenerate_metadata' | 'save_metadata' | 'complete' | 'cancel' | 'retry', feedback?: string, platform?: 'youtube' | 'instagram', metadata?: unknown }`; maps to `performJobAction`; responses 200 `{ job }`, 400 `{ error }`, 404, 409 `{ error: 'invalid_state', message }`, 401.
  - `GET /api/jobs/[id]/media/[assetId]` (auth): only assets of that job; supports `Range: bytes=start-end` → 206 with `Content-Range`, `Accept-Ranges: bytes`, `Content-Length`, `Content-Type: video/mp4` (or `application/octet-stream` for others); full request → 200; invalid range → 416; `?download=1` adds `Content-Disposition: attachment; filename="video.mp4"`; 404 if asset/job missing or mismatch; 401.
  - Next.js dynamic route handlers signature uses `{ params }: { params: Promise<{ id: string }> }` (current Next.js); tests call with `{ params: Promise.resolve({ id: jobId }) }`.

- [ ] **Step 1: Write failing tests**

`actionsRoute.test.ts`: set temp DATA_DIR/env; create job through repos and transition to `awaiting_video_review`; POST approve_video → 200, DB `generating_metadata`; second POST → 409; invalid feedback (empty) → 400; unauth → 401; save_metadata with valid YouTube payload in `awaiting_metadata_review` → 200 and an `owner_edit` metadata version; invalid metadata → 400.
`media.test.ts`: create temp job + asset file with bytes; cookie auth; GET full → 200 + bytes; GET with `Range: bytes=2-5` → 206 + `content-range: bytes 2-5/10` + body `'cdef'`; wrong asset/job → 404; no auth → 401; `download=1` includes attachment header.
`jobDetail.test.ts`: GET returns versions with mediaUrl for a video version and metadata payload; 404 unknown; 401 unauth.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @video-workflow/web exec vitest run test/jobDetail.test.ts test/actionsRoute.test.ts test/media.test.ts` → FAIL.

- [ ] **Step 3: Implement routes**

Use `export const runtime = 'nodejs'`; `auth` check at top; parse JSON body (catch → 400); validate with zod; call core; map errors (`not_found` → 404, `invalid_state` → 409, `invalid_input` → 400); for job detail use repos and parse `versions[i].payload` for video assets to attach mediaUrl. Media route: read file stats, parse Range header (`/^bytes=(\d*)-(\d*)$/`), clamp; support open-ended and suffix ranges; stream via `Readable.toWeb(createReadStream(path, {start,end}))`; return `new Response(stream, {status, headers})`. Ensure any absolute path from DB is checked to be inside `dataDir` (defense in depth).

- [ ] **Step 4: Run tests and build, commit**

Run: `pnpm --filter @video-workflow/web exec vitest run test/jobDetail.test.ts test/actionsRoute.test.ts test/media.test.ts && pnpm --filter @video-workflow/web build` → PASS.
```bash
git add apps/web/src/app/api/jobs apps/web/src/lib apps/web/test/jobDetail.test.ts apps/web/test/actionsRoute.test.ts apps/web/test/media.test.ts
git commit -m "feat(web): add job detail, action and ranged media API routes"
```
(If files were already added in earlier commits, `git add` them again - fine.)

---

### Task 15: Job page UI (video review, metadata, publish/download)

**Files:**
- Create: `apps/web/src/app/(app)/jobs/[id]/page.tsx`
- Create: `apps/web/src/components/JobPageClient.tsx`, `apps/web/src/components/VideoReview.tsx`, `apps/web/src/components/MetadataPanel.tsx`, `apps/web/src/components/PublishPanel.tsx`, `apps/web/src/components/ActivityFeed.tsx`, `apps/web/src/components/StatusBadge.tsx`
- Test: manual verification + `pnpm --filter @video-workflow/web build`/typecheck; optionally a pure helper test `apps/web/test/jobUi.test.ts` if you extract stage/version helpers.

**Interfaces:**
- Consumes: Task 14 APIs; `JobState` etc. types from `@video-workflow/core/domain` only.
- Produces: `/jobs/[id]` page for a logged-in owner. `JobPageClient` fetches `GET /api/jobs/<id>` on mount and every 2 s (stop at completed/cancelled; also stop on unmount); on 401 redirect to `/login`.

- [ ] **Step 1: Define the UI behavior (failing check: build/page manual test)**

Required behavior:
- Header: job id short, mode (Link/Uploaded video), format label (`Short 9:16` / `Long 16:9`), status badge, error banner (message + Retry button when `failed`; Cancel button in non-terminal states). 
- Stage bar: `Video → Title & description → Publish` (marked done/active/waiting from state). While processing (`queued/ingesting/transcribing/planning/rendering/generating_metadata`) show a spinner/status text and poll.
- Video panel (when any video version exists): `<video controls src={latestVideo.mediaUrl}>`; version tabs descending (v2, v1); feedback textarea; buttons `Approve` (approve_video), `Request changes` (request_video_changes with text), `Regenerate` (regenerate_video); disable while an action is in flight; show API errors.
- Metadata panel (when state `awaiting_metadata_review` and metadata versions exist): editable fields for YouTube (title, description, comma-separated tags) and Instagram when present (caption, hashtags separated by spaces/commas); buttons `Save edits` (save_metadata per platform), `Approve` (approve_metadata), `Regenerate` (regenerate_metadata), `Request changes` (request_metadata_changes with feedback); render current values from latest metadata versions.
- Publish panel (state `awaiting_upload_approval`): download link for the latest video (`/api/jobs/<id>/media/<assetId>?download=1`), `Copy metadata` button (clipboard summary text), `Mark complete` button (complete action); note that auto-upload comes in M3.
- Activity feed: job events newest first (time, type, message); feedback history maybe merged.
- Completed state: success message + download link; Cancelled/failed states: clear message.
- Responsive layout; Tailwind classes; no heavy UI library required.

- [ ] **Step 2: Run build/typecheck (verifies component types)**

Run: `pnpm --filter @video-workflow/web build` → PASS. (The build is the failing check until the page/components exist.)

- [ ] **Step 3: Implement page and components**

`jobs/[id]/page.tsx`: protected via `(app)` layout; `export const dynamic = 'force-dynamic'`; read `id` from `params` (await params) and render `<JobPageClient jobId={id} />`. Client components per behavior; use a small `postAction(actionBody)` helper calling the actions route and refetching; handle errors; `router.push('/login')` on 401. Use Tailwind for layout; keep UI readable on mobile.

- [ ] **Step 4: Manual verification + commit**

Manual: with local env and DB seeded (or after a job exists), log in, open `/jobs/<id>`, confirm polling updates, panels appear by state, actions hit the API. With no `DEEPSEEK_API_KEY`, a URL job should end in `failed` with a visible error and working Retry; with a key it proceeds through review gates. Run `pnpm --filter @video-workflow/web typecheck && pnpm --filter @video-workflow/web build` → PASS.
```bash
git add "apps/web/src/app/(app)/jobs/[id]" apps/web/src/components apps/web/test
git commit -m "feat(web): add job review page with video, metadata and publish panels"
```

---

### Task 16: Docker deployment, environment example, README and end-to-end verification

**Files:**
- Create: `apps/web/Dockerfile`, `apps/worker/Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.env.example`, `README.md`
- Modify: `apps/web/next.config.ts` if standalone tracing needs `outputFileTracingRoot`
- Test/verification: local `pnpm typecheck && pnpm test && pnpm build`; server `docker compose config`, build, up, `curl` login; end-to-end manual with a real DeepSeek key if available.

**Interfaces:**
- Consumes: all prior tasks.
- Produces: working Docker Compose deployment with `web` on host port 3100 and `worker` sharing `/data`; documented env vars and setup.

- [ ] **Step 1: Write the Dockerfiles and Compose file**

`apps/web/Dockerfile` (context = repo root): Node 22-bookworm-slim builder with `corepack enable`; copy workspace manifests, `pnpm install --frozen-lockfile`, copy `packages/core` + `apps/web`, `pnpm --filter @video-workflow/web build`; runner image copies Next standalone output + static/public, sets `NODE_ENV=production PORT=3100 HOSTNAME=0.0.0.0`, exposes 3100, runs `node apps/web/server.js` (verify the standalone path; if the monorepo places `server.js` elsewhere, adjust and note it).
`apps/worker/Dockerfile`: Node 22-bookworm-slim; apt-get install `ffmpeg python3 python3-venv python3-pip ca-certificates fonts-noto-core fonts-noto-devanagari`; create `/opt/venv` and `pip install --no-cache-dir faster-whisper yt-dlp`; `ENV PATH="/opt/venv/bin:$PATH" WHISPER_PYTHON=/opt/venv/bin/python YTDLP_PATH=/opt/venv/bin/yt-dlp`; install workspace deps and copy `packages/core`, `apps/worker`; `CMD ["pnpm", "--filter", "@video-workflow/worker", "start"]`. Ensure `apps/worker/tools/transcribe.py` is copied and the default script path in `whisper.ts` resolves inside the container.
`docker-compose.yml`:
```yaml
services:
  web:
    build: { context: ., dockerfile: apps/web/Dockerfile }
    env_file: .env
    environment:
      DATA_DIR: /data
      PORT: "3100"
    ports: ["3100:3100"]
    volumes: ["${HOST_DATA_DIR:-/mnt/nas/video-workflow}:/data"]
    restart: unless-stopped
  worker:
    build: { context: ., dockerfile: apps/worker/Dockerfile }
    env_file: .env
    environment:
      DATA_DIR: /data
      WHISPER_PYTHON: /opt/venv/bin/python
      YTDLP_PATH: /opt/venv/bin/yt-dlp
    volumes: ["${HOST_DATA_DIR:-/mnt/nas/video-workflow}:/data"]
    restart: unless-stopped
```
Add `.dockerignore` (node_modules, .next, data, .env, .git). Do not bake `.env`/secrets into images.

- [ ] **Step 2: `.env.example` and README**

`.env.example` (values for the home server; comments for local dev):
```
APP_BASE_URL=http://192.168.29.101:3100
APP_PASSWORD_HASH=
SESSION_SECRET=replace-with-at-least-32-random-characters
COOKIE_SECURE=false
PORT=3100
MAX_UPLOAD_MB=2048
HOST_DATA_DIR=/mnt/nas/video-workflow
# DATA_DIR defaults to <repo>/data locally; Compose sets /data
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat
WHISPER_MODEL=small
WORKER_POLL_MS=2000
```
README sections: what this is; current scope (M0-M1) and what is not built yet; prerequisites (Mac: Node 22+, pnpm, ffmpeg; server: Docker+Compose); setup (`corepack enable pnpm`, `cp .env.example .env`, generate `APP_PASSWORD_HASH` via `pnpm hash-password '...'`, fill `SESSION_SECRET` / `DEEPSEEK_API_KEY`); local dev (`pnpm dev:web`, `pnpm dev:worker`, web at `http://localhost:3100`); tests (`pnpm test`, `pnpm typecheck`, `pnpm build`); deployment on `192.168.29.101` (SSH, `.env` not committed, `docker compose up -d --build`, `curl -I http://192.168.29.101:3100/login`); data layout (`/mnt/nas/video-workflow` → `/data`, `jobs/<id>/...`); how jobs flow through states; updating yt-dlp; troubleshooting (models download on first transcription into `/data/models/whisper`; ffmpeg/Whisper failures; no DeepSeek key → failed job with Retry). Do not include the server password in the repo.

- [ ] **Step 3: Local verification**

```bash
pnpm typecheck
pnpm test
pnpm build
```
Expected: all pass. On the Mac without Docker, `docker compose config` can't run; that's fine.

- [ ] **Step 4: Deploy and verify on the server (when credentials/keys are available)**

SSH to `anshul@192.168.29.101` (credentials provided out-of-band; never committed). Place the repo (rsync/scp or git clone), create `.env` with a generated password hash and `DEEPSEEK_API_KEY`, then:
```bash
docker compose config
docker compose up -d --build
docker compose ps
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3100/login
```
Expected: login page 200; both services running/restarting cleanly. Create a real job via the UI: upload or URL → watch states → review video → approve → check metadata panel → download. If `DEEPSEEK_API_KEY` is not yet provided, report the deployment as running but note E2E is blocked on the key; do not fabricate success. Run the ffmpeg-dependent worker tests inside the worker image (`docker compose run --rm worker pnpm --filter @video-workflow/worker test` or exec after up).

- [ ] **Step 5: Commit**

```bash
git add apps/web/Dockerfile apps/worker/Dockerfile .dockerignore docker-compose.yml .env.example README.md apps/web/next.config.ts
git commit -m "chore: add Docker deployment, env example and setup docs"
```

