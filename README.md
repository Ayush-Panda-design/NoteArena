# NoteArena

Live multiplayer quiz platform that generates MCQs from your own study material (`PDF`, `DOCX`, `TXT`, `CSV`), with every question citing its source file and page.

## Monorepo Structure

- `apps/web`: Next.js (App Router), TypeScript, Tailwind CSS (`http://localhost:3000`)
- `apps/api`: Node.js, Express, TypeScript, tRPC, Socket.io, Drizzle ORM (`http://localhost:4000`)
- `apps/ingest`: Python 3.11, FastAPI, LangChain, managed with `uv` (`http://localhost:8000`)
- `packages/shared`: Shared Zod schemas, TypeScript types, and Socket.io event constants

---

## Phase 1: Scaffold & Data Model

### Prerequisites

- Node.js 22+ & `pnpm` 12+
- Python 3.11 & `uv`
- Docker Desktop (for local PostgreSQL with `pgvector` and Redis)

### Setup

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL (`pgvector/pgvector:pg16`) and Redis (`redis:7-alpine`):
   ```bash
   docker compose up -d
   ```
3. Install Node.js workspace dependencies and Python ingest dependencies:
   ```bash
   pnpm install
   cd apps/ingest && uv sync && cd ../..
   ```
4. Build shared package, run Drizzle migrations, and seed sample data:
   ```bash
   pnpm --filter @notearena/shared build
   pnpm db:migrate
   pnpm db:seed
   ```
5. Start all three apps via Turborepo:
   ```bash
   pnpm dev
   ```

### Manual Test Checklist (Phase 1)

- [ ] `docker compose up -d` starts `notearena-postgres` and `notearena-redis` with healthy status.
- [ ] `pnpm db:migrate` enables `vector` extension and applies all 8 tables (`users`, `documents`, `chunks`, `quiz_sets`, `questions`, `games`, `game_players`, `game_answers`), including the HNSW index on `chunks.embedding`, unique index on `games.room_code`, and foreign key indexes.
- [ ] `pnpm db:seed` inserts the sample `Cell Biology Basics (Sample)` quiz set and 3 cited questions.
- [ ] `pnpm dev` starts `apps/web`, `apps/api`, and `apps/ingest` without errors.
- [ ] `GET http://localhost:4000/health` returns HTTP `200` with `{"status":"ok","service":"api",...}`.
- [ ] `GET http://localhost:8000/health` returns HTTP `200` with `{"status":"ok","service":"ingest",...}`.
- [ ] `http://localhost:3000` renders the NoteArena Phase 1 landing page.
- [ ] `pnpm typecheck` passes across all workspace packages.

---

## Phase 2: `apps/ingest` Document Ingestion Service

### Features Implemented

- `POST /ingest` accepting multipart `file`, `document_id` (UUID), optional `callback_url` / `callback_secret`, and `persist` flag.
- Rejects unsupported file extensions (`415`) and files exceeding `MAX_UPLOAD_MB` (`413`).
- Format-specific LangChain loaders:
  - **PDF (PyMuPDF)**: 1 `Document` per page with `{source, page, total_pages}`, repeated header/footer & page-number stripping, hyphenated line break repair, and `needs_ocr` flagging for scanned/empty pages.
  - **DOCX**: Heading-based `section` citations (`citation_unit: "section"`).
  - **CSV / XLSX**: Row-group aware chunks (rows are never split) with `sheet`, `row_start`, and `row_end` metadata.
  - **TXT**: Plain text loader with prose cleaning.
- Page-boundary-preserving `RecursiveCharacterTextSplitter` (~800 chars, 100 overlap) for prose.
- Batched Gemini embeddings (`GEMINI_EMBEDDING_MODEL`) with exponential backoff retry.
- Progress callbacks (`parsing` → `chunking` → `embedding` → `ready` / `failed`).

### Manual Test Checklist (Phase 2)

- [ ] `cd apps/ingest && uv run python -m pytest -v` passes all unit & integration tests.
- [ ] Uploading a 20-page PDF to `POST /ingest` returns chunks with exact `page_number` (1–20), no cross-page leakage, and 768-dim `embedding` vectors (with `GEMINI_API_KEY` set).
- [ ] Uploading a PDF containing a blank/scanned page marks that page in `needs_ocr_pages` and `metadata.needs_ocr = true`.
- [ ] Uploading a `.docx` file produces chunks with heading-based `section` metadata.
- [ ] Uploading an unsupported file (e.g. `.exe`) returns HTTP `415`; uploading a file over `MAX_UPLOAD_MB` returns HTTP `413`.

---

## Phase 3: Upload Flow & AI Quiz Generation (`apps/api`)

### Features Implemented

- **Document Upload & Lifecycle**:
  - `POST /api/documents/upload`: validates extension/size, stages file on disk, inserts `documents` row (`pending`), and dispatches Inngest `document/uploaded`.
  - `POST /api/ingest-callback` & `GET /api/documents/:id/progress`: receives stage progress from `apps/ingest` and streams SSE updates (`parsing` → `chunking` → `embedding` → `ready` / `failed`) to clients.
  - tRPC `documents.list` and `documents.delete`.
- **Inngest Workflows** (`/api/inngest`):
  - `ingest-document`: streams staged file to `apps/ingest` with retries and updates document status.
  - `generate-quiz`: selects source chunks (via `pgvector` cosine similarity when a topic is given, or even page spread + farthest-first embedding diversity otherwise), generates MCQs via Gemini JSON schema, validates `source_quote` fuzzy match + unique options + `correct_index` range + banned phrases (max 2 retries), deduplicates near-identical questions by embedding cosine similarity, and saves `questions` with `source_document_id` and `source_page`.
- **Quiz Review & Rate Limiting**:
  - tRPC `quiz.generate` (Redis rate-limited per user), `quiz.list`, `quiz.getById`, `quiz.updateQuestion`, and `quiz.deleteQuestion`.

### Manual Test Checklist (Phase 3)

- [ ] `pnpm --filter @notearena/api test` passes all unit tests.
- [ ] `pnpm typecheck` passes across all workspace packages.
- [ ] Upload a PDF via `POST /api/documents/upload` and observe SSE events on `GET /api/documents/:id/progress` transition through `parsing` → `chunking` → `embedding` → `ready`.
- [ ] Call `quiz.generate` with 10 questions on the ingested document; verify `quiz.getById` returns 10 questions whose `sourceQuote` appears in the cited `sourcePage`.
- [ ] Edit and delete a question via `quiz.updateQuestion` and `quiz.deleteQuestion`.
- [ ] Trigger `quiz.generate` more than `GENERATION_RATE_LIMIT_MAX` times within 60s and verify Redis returns `TOO_MANY_REQUESTS`.

---

## Phase 4: Authentication

### Features Implemented

- **Auth API (`/api/auth/*`)**:
  - `POST /api/auth/signup` & `POST /api/auth/login` with `bcryptjs` password hashing, `jsonwebtoken` signed tokens stored in `httpOnly` `notearena_token` cookies (`secure` in production), and Redis IP rate limiting.
  - `POST /api/auth/logout` & `GET /api/auth/me`.
  - `GET /api/auth/google` & `GET /api/auth/google/callback` for Google OAuth2 with CSRF `state` cookie verification.
- **Route & Socket Protection**:
  - Express `requireAuth` middleware protects `POST /api/documents/upload` and `GET /api/documents/:id/progress`.
  - tRPC `protectedProcedure` enforces authenticated sessions on `documents.*` and `quiz.*` endpoints.
  - Socket.io handshake authentication accepts JWT-authenticated users (`isGuest: false`) or guest players with a `nickname` (`isGuest: true`), and blocks guests from host-only events.
- **Web Auth UI (`apps/web`)**:
  - `/login`, `/signup`, `/dashboard`, and server-side `getServerUser` / `requireServerAuth` helpers.

### Manual Test Checklist (Phase 4)

- [ ] `pnpm db:migrate` applies the `users.password_hash` and `users.google_id` migration cleanly.
- [ ] `pnpm --filter @notearena/api test` passes all auth and quiz-logic unit tests.
- [ ] Visiting `http://localhost:3000/dashboard` while logged out redirects to `/login`.
- [ ] Signing up on `/signup` sets an `httpOnly` `notearena_token` cookie and redirects to `/dashboard`.
- [ ] Unauthenticated `POST /api/documents/upload` and `quiz.generate` requests return `401` / `UNAUTHORIZED`.
- [ ] Socket.io connection with `{ auth: { nickname: "Guest1" } }` succeeds as guest; connection with neither JWT nor nickname is rejected.
- [ ] Exceeding `AUTH_RATE_LIMIT_MAX` requests to `/api/auth/login` returns HTTP `429`.

---

## Phase 5: Socket.io Game Engine (`apps/api`)

### Features Implemented

- **Shared Socket Events & Schemas** (`packages/shared`):
  - `lobby:player_joined`, `lobby:player_left`, `lobby:kicked`, `lobby:countdown`, `game:start`, `question:start`, `answer:submit`, `answer:ack`, `question:reveal`, `leaderboard:update`, `game:paused`, `game:resumed`, `game:end`, `clock:ping`, `clock:pong`.
- **Server-Authoritative Game Engine** (`apps/api/src/game/`):
  - Generates unambiguous 6-character room codes (excludes `0/O/1/I`).
  - Stores room state in Redis (`RedisRoomStore`) with TTL cleanup and uses `@socket.io/redis-adapter`.
  - Enforces unique nicknames per room, host-only `lobby:kick` and `game:start`, synced countdown, and server-owned timers.
  - Never exposes `correctIndex`, `explanation`, or `sourceQuote` before `question:reveal`.
  - Linear time-scaled scoring (`1000` down to `500` base points) + consecutive streak bonus (`+10%` per prior correct answer, capped at `+50%`), rejecting duplicate and post-deadline answers using server receive time.
  - Auto-advances when all connected players have answered, supports mid-game player reconnection, pauses 30s on host disconnect (transferring host or ending cleanly), and persists `game_players`, `game_answers`, and `games.status = 'finished'` to Postgres.
- **tRPC Room Endpoints**: `games.create` (protected) and `games.getReview` (finished games only).

### Manual Test Checklist (Phase 5)

- [ ] `pnpm --filter @notearena/api test` passes all unit and 3-player Socket.io integration tests.
- [ ] `pnpm typecheck` passes across all workspace packages.
- [ ] Host creates a room via `games.create`, 3 players join via `room:join` with unique nicknames, and host starts the game.
- [ ] Verify `question:start` payload contains no `correctIndex` or `explanation`.
- [ ] Verify faster correct answers score more than slower ones, wrong/late/duplicate answers are rejected or score 0, and `game:end` persists results to Postgres.

---

## Phase 6: `apps/web` Game-Show UI

### Features Implemented

- **Landing (`/`)**: Overview, "Host a game", and "Join with code" CTAs.
- **Dashboard (`/dashboard`)**: Multipart document upload with per-file SSE progress (`parsing` → `chunking` → `embedding` → `ready`/`failed`), status badges, document deletion, and quiz set list.
- **Quiz Builder (`/quiz/new` & `/quiz/[id]`)**: Document selector, question count (5–30), difficulty, optional topic, generation polling, and review screen to edit, delete, or regenerate questions with source page badges + "Host Game" launch.
- **Host Lobby & Live View (`/host/[code]`)**: Big 6-character room code, QR code (`qrcode.react`), live player list with kick/start controls, synced countdown, and **live answer distribution bars** during active questions.
- **Player Join & Live Game (`/join` & `/play/[code]`)**: Mobile-first code + nickname entry, server-timestamp-synced `CountdownRing` (with `clock:ping` offset), 4 color-coded accessible answer buttons (with `1–4` keyboard shortcuts), instant "Answer Locked" feedback, reveal with explanation + source citation, animated leaderboard, and visible "Reconnecting..." state.
- **Results & Review (`/results/[code]`)**: Podium for top 3, final standings, and per-question review with `source: file, p.X` citations.

### Manual Test Checklist (Phase 6)

- [ ] `pnpm typecheck` and `pnpm --filter @notearena/web build` succeed with zero errors.
- [ ] Host logs in, uploads a PDF on `/dashboard`, watches SSE progress reach `ready`, generates a quiz on `/quiz/new`, reviews/edits questions on `/quiz/[id]`, and clicks **Host Game**.
- [ ] Two players on mobile/browser open `/join` (or scan the QR code), enter unique nicknames, and appear live in `/host/[code]`.
- [ ] Host clicks **Start Game**; all screens show synced countdowns, host sees live answer distribution bars update as players tap answers, players see "Answer Locked", reveal + leaderboard between rounds, and `/results/[code]` podium + `source: file, p.X` review at the end.
