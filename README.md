# NoteArena

Live multiplayer quiz platform that generates MCQs from your own study material (`PDF`, `DOCX`, `TXT`, `CSV`, `XLSX`), with every question citing its source file and page.

---

## Architecture

```mermaid
flowchart LR
  Web["apps/web (Next.js App Router · Vercel)"]
  API["apps/api (Express + tRPC + Socket.io · Render)"]
  Ingest["apps/ingest (FastAPI + LangChain · Render)"]
  PG[("PostgreSQL + pgvector")]
  Redis[("Redis (State, Rate Limit, Adapter)")]
  Inngest["Inngest (Background Jobs)"]
  Gemini["Google Gemini API"]

  Web -- "tRPC / REST / SSE" --> API
  Web <-- "Socket.io (JWT or Guest)" --> API
  API -- "Drizzle ORM" --> PG
  API <-- "Room State & Adapter" --> Redis
  API -- "Events" --> Inngest
  Inngest -- "ingest-document / generate-quiz" --> API
  API -- "POST /ingest" --> Ingest
  Ingest -- "Stage Callbacks" --> API
  Ingest -- "Embeddings" --> Gemini
  API -- "MCQ JSON Schema + Embeddings" --> Gemini
```

---

## Monorepo Layout

- `apps/web`: Next.js (App Router), TypeScript, Tailwind CSS (`http://localhost:3000`)
- `apps/api`: Node.js, Express, TypeScript, tRPC, Socket.io, Drizzle ORM (`http://localhost:4000`)
- `apps/ingest`: Python 3.11, FastAPI, LangChain, PyMuPDF, managed with `uv` (`http://localhost:8000`)
- `packages/shared`: Shared Zod schemas, TypeScript types, nickname sanitizer, and Socket.io event constants

---

## Local Setup

### Prerequisites

- Node.js 22+ & `pnpm` 12+
- Python 3.11 & `uv`
- Docker (for local PostgreSQL with `pgvector` and Redis)

### Steps

1. Copy environment variables and fill in secrets (`GEMINI_API_KEY`, `JWT_SECRET`, optional Google OAuth credentials):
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
   cd apps/ingest && uv sync --link-mode=copy && cd ../..
   ```
4. Build `@notearena/shared`, run Drizzle migrations, and seed the sample quiz set:
   ```bash
   pnpm --filter @notearena/shared build
   pnpm db:migrate
   pnpm db:seed
   ```
5. Start all services:
   ```bash
   pnpm dev
   ```

---

## Deployment

- **Web (`apps/web` → Vercel)**: Configured via [apps/web/vercel.json](apps/web/vercel.json). Set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SOCKET_URL` to your deployed `apps/api` URL.
- **API & Ingest (`apps/api`, `apps/ingest` → Render)**: Configured via [render.yaml](render.yaml) using [apps/api/Dockerfile](apps/api/Dockerfile) and [apps/ingest/Dockerfile](apps/ingest/Dockerfile), provisioned with managed PostgreSQL and managed Redis. Run `pnpm db:migrate` against the managed Postgres database after first deploy.

---

## Environment Variables

| Variable | Service | Description |
| --- | --- | --- |
| `DATABASE_URL` | `api`, `ingest` | PostgreSQL connection string (`pgvector` enabled) |
| `REDIS_URL` | `api` | Redis connection string (room state, rate limits, Socket.io adapter) |
| `API_PORT` / `API_PUBLIC_URL` | `api` | API listen port (`4000`) and public callback URL |
| `WEB_ORIGIN` | `api` | Allowed CORS origin for `apps/web` |
| `INGEST_URL` / `INGEST_PORT` | `api`, `ingest` | URL/port of `apps/ingest` (`8000`) |
| `INGEST_CALLBACK_SECRET` | `api`, `ingest` | Shared secret header `X-Ingest-Secret` for progress callbacks |
| `MAX_UPLOAD_MB` | `api`, `ingest` | Max upload size in MB (default `20`) |
| `JWT_SECRET` | `api` | Secret for signing `httpOnly` JWT session cookies |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | `api` | Google OAuth2 credentials |
| `GEMINI_API_KEY` | `api`, `ingest` | Google Gemini API key |
| `GEMINI_GENERATION_MODEL` | `api`, `ingest` | Gemini model for MCQ generation (e.g. `gemini-2.5-flash`) |
| `GEMINI_EMBEDDING_MODEL` | `api`, `ingest` | Gemini embedding model (e.g. `text-embedding-004`) |
| `INNGEST_EVENT_KEY` / `INNGEST_SIGNING_KEY` | `api` | Inngest keys for background jobs |
| `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_SOCKET_URL` | `web` | Public URLs of `apps/api` |

---

## Scoring Formula

Server-authoritative scoring in `apps/api/src/game/scoring.ts`:

- **Wrong or post-deadline answers**: `0` points.
- **Correct answers**:
  $$\text{base} = \text{round}\!\left(500 + 500 \times \frac{\text{durationMs} - \text{responseMs}}{\text{durationMs}}\right)$$
  (scales linearly from `1000` points at `0 ms` down to `500` points at the deadline).
- **Consecutive streak bonus**:
  $$\text{streakMultiplier} = \min(0.5,\; 0.1 \times \text{priorStreak})$$
  (`+10%` per consecutive correct answer, capped at `+50%`).
- **Total awarded**: $\text{round}(\text{base} \times (1 + \text{streakMultiplier}))$.

---

## Benchmarks & Evaluation

### 50-Player Socket.io Load Test

Executed via `pnpm --filter @notearena/api exec tsx scripts/load-test.ts` (50 concurrent `socket.io-client` players submitting answers simultaneously against `GameEngine` with `InMemoryRoomStore` on localhost):

- **Players connected & acked**: `50 / 50`
- **Answer-ack latency**: `min = 21.31 ms`, `p50 = 21.39 ms`, `p95 = 21.47 ms`, `max = 21.49 ms`

### Question-Quality Evaluation (3 Sample Documents)

Executed via `pnpm --filter @notearena/api exec tsx scripts/eval-quality.ts` across 3 sample documents (`Cell_Biology_101.pdf`, `Classical_Mechanics.docx`, `Periodic_Trends.csv`, 9 chunks total):

- **Observed run (`mode: offline_validator_check`, `GEMINI_API_KEY` unset)**: `9 / 9` (`100%`) passed `validateCandidateQuestion` (`source_quote` fuzzy match, 4 unique non-banned options, valid `correct_index`).
- To run live Gemini generation quality evaluation, set `GEMINI_API_KEY` in `.env` and re-run `pnpm --filter @notearena/api exec tsx scripts/eval-quality.ts`.

---

## Known Limitations

- **Scanned PDFs (OCR)**: Blank/scanned PDF pages (< 20 extracted characters) are detected and flagged with `needs_ocr: true` instead of being silently dropped, but OCR text extraction is not yet integrated.
- **DOCX Page Numbers**: `.docx` files do not have reliable fixed page numbers; citations use heading-based `section` metadata with `page_number = 1`.
- **Windows Application Control**: On Windows environments with AppLocker/Smart App Control blocking unsigned `node_modules/.bin/turbo.exe` or `.venv/Scripts/uvicorn.exe`, `package.json` runs `pnpm -r --parallel dev` and `uv run python -m uvicorn ...` directly.
- **Production Deployment Verification**: Dockerfiles, `render.yaml`, and `vercel.json` are provided, though live Vercel/Render deployments require provisioning your own accounts and setting secrets in those dashboards.

---

## Verification Checklist

- [x] `pnpm -r typecheck` passes across all packages.
- [x] `pnpm --filter @notearena/api test` passes all unit & Socket.io integration tests.
- [x] `cd apps/ingest && uv run python -m pytest -v` passes all ingestion tests.
- [x] `pnpm --filter @notearena/web build` succeeds for all Next.js routes.
- [x] `scripts/load-test.ts` (50 players) and `scripts/eval-quality.ts` (3 docs) executed cleanly.
