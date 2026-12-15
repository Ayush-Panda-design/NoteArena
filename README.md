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
