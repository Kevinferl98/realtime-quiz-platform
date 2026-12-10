# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Full stack (Traefik on http://localhost, Grafana on :3000, Traefik dashboard on :8085):
```bash
cp .env.example .env
docker compose up -d
```
AI generation also needs Ollama running on the host (`OLLAMA_BASE_URL` defaults to `host.docker.internal:11434`).

Backend services (`backend/{quiz_service,game_service,ai_service}`) are independent Python 3.14 projects, each with its own `requirements.txt`. Run commands from inside the service directory, since imports are rooted at `app.`:
```bash
cd backend/game_service
pip install -r requirements.txt
ruff check .                                   # CI runs: ruff check backend/<service>
APP_ENV=testing python -m pytest tests         # what CI runs
python -m pytest tests/services/test_quiz_engine.py::test_name
```
pytest is configured in each `pyproject.toml` with `asyncio_mode = "auto"` and `--cov-fail-under=80`, so running a single test file will report a coverage failure; add `--no-cov` when running a subset.

Frontend (`frontend/`, React 19 + Vite + TypeScript):
```bash
npm install && npm run dev
npm run lint && npm run typecheck && npm test   # what CI runs, plus npm run build
npx vitest run src/hooks/useRoomLogic.test.tsx  # single file; npm run coverage for a report
```
Tests use Vitest + Testing Library on jsdom and sit next to the code (`*.test.ts(x)`). `src/test/setup.ts` mocks `auth/keycloak` and stubs `WebSocket` with `src/test/FakeWebSocket.ts`, which tests drive from the server side (`open()`, `receive()`, `serverClose()`) and inspect via `sent`. Hook tests render with `createWrapper` from `src/test/providers.tsx` and mock `services/*` and `useNavigate`.

CI (`.github/workflows/`): per-service workflows triggered by path filters all call the reusable `python-service-ci.yml` (ruff lint, then pytest). `frontend-ci.yml` runs lint, type check, tests and build.

## Commit messages

Always write commit messages in English, using the Conventional Commits format: a `type(scope): summary` subject line, a blank line, then a description body.

```
fix(game_service): close Redis resources on shutdown

Explain what changed and why, wrapped at ~72 characters.
Use bullet points for multiple changes if helpful.
```

- `type`: one of `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `ci`, `build`, `style`.
- `scope`: the area touched, e.g. `game_service`, `quiz_service`, `ai_service`, `frontend`, `deps`, `ci`, `observability`, `keycloak`.
- Write the summary in the imperative mood, lowercase, with no trailing period, in 72 characters or fewer.
- Every commit gets a description body, not just a subject line.

## Architecture

Traefik routes by path prefix using Docker labels in `docker-compose.yml` and strips `/api` before forwarding:
- `/api/quizzes` → quiz-service (:8001) — FastAPI + MongoDB, quiz CRUD
- `/api/game`, `/ws` → game-service (:8002, **3 replicas**) — rooms and the real-time game loop
- `/api/v1/ai` → ai-service (:8080) — Ollama-backed quiz generation
- `/identity` → Keycloak (realm `quiz`, imported from `keycloak/quiz-realm.json`)
- `/` → frontend (nginx)

Every service validates Keycloak JWTs itself (`app/core/security.py`, `get_current_user` in `app/dependencies.py`). Logging/tracing come from the external `my_observability` package (git dependency `fastapi-observability-lib`), which provides `get_logger`, `setup_observability`, and `init_telemetry`. Logs are structured key-value (`logger.info("event", room_id=...)`).

All services follow the same layout: `api/routes.py` → `services/` → `repositories/` or clients, with `DomainError` subclasses in `app/exception.py` mapped to responses by `exception_handlers.py`. Config is plain `os.getenv` in `app/core/config.py`.

### gRPC between game and quiz services
quiz-service runs a gRPC server on :50051 alongside FastAPI (started as a task in the lifespan). game-service calls it via `quiz_grpc_client.py` to fetch questions when a room is created. `quiz_service.proto` is **duplicated** in both services' `protos/` directories, and so is the generated code in `app/services/grpc_generated/` (which is checked in and uses relative imports). Any change to the contract must update both copies and regenerate both.

### Game service: multi-replica real-time design
Because game-service runs as several replicas behind a load balancer, **Redis is the single source of truth** and in-process state is only a per-replica cache:
- **Room state** lives in Redis under keys from `services/redis/keys.py` (`room:{id}`, `:questions`, `:players`, `:scores`, `:answers:{idx}`). Mutations that must be atomic (create room, add player, start, save answer, close answers, cancel) are Lua scripts in `services/redis/scripts/`, loaded by `RedisClient`.
- **Broadcasting**: nothing writes to sockets directly for room-wide events. Everything is published to the Redis channel `room_{id}`. Each replica's `RoomManager` pattern-subscribes to `room_*` and forwards messages to the sockets it holds locally (`ConnectionManager`).
- **Game loop**: `RoomManager.start_quiz` runs the `try_start_room` Lua script, so only one replica wins. That replica runs `QuizEngine.run_lifecycle` as an asyncio task: question → wait → reveal → leaderboard. Scoring decays with response time based on Redis server timestamps.
- **Early cutoff**: when any replica saves an answer it publishes `answer_submitted`. The replica running the engine receives it, compares answer count with player count, and sets the local `asyncio.Event` keyed `"{room_id}:{question_index}"` to wake the engine early.
- **WebSocket auth**: browsers can't send headers on a WS upgrade, so authenticated users first `POST /game/rooms/{room_id}/ws-ticket` and get a single-use ticket (10s TTL, retrieved-and-deleted atomically from Redis). They then connect to `/ws/rooms/{room_id}?ticket=...`. Connecting without a ticket makes you an anonymous guest who must send a `join` action with a name before being added to the roster. The host is whoever's `player_id` matches the room's `owner_id`.
- Message schemas for both directions are Pydantic models in `schemas/websocket_messages.py` (client actions form a discriminated union parsed with `TypeAdapter`). The matching frontend types are in `frontend/src/types/roomMessages.ts`, so keep the two in sync.
- Liveness relies on uvicorn's `--ws-ping-interval/--ws-ping-timeout` (see the Dockerfile `CMD`), not on application-level heartbeats.

### AI service
`QuizGeneratorService` builds messages from YAML prompt templates (`app/prompts/registry/*.yaml` via `PromptManager`) and calls Ollama with `format=QuizGenerateResponse.model_json_schema()` for structured output, then validates it with Pydantic. Ollama errors map to 502/504 `AIProviderError`.

### Frontend
Data fetching goes through TanStack Query (`hooks/queries/`, keys in `queries/queryKeys.ts`) on top of `services/*Service.ts` and `api/apiClient.ts`. Auth uses `keycloak-js` (`auth/`). Room real-time logic is in `hooks/useRoomLogic.ts` + `websocket/`. Runtime URLs come from `src/config.ts` (`VITE_*` env vars, defaulting to same-origin `/api` and `/ws`).
