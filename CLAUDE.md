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
- **Room state** lives in Redis under keys from `services/redis/keys.py`: `room:{id}` (hash with status, phase, phase deadline, question index), `:questions`, `:players`, `:scores`, `:answers:{idx}`, plus `:engine` (engine lease), `:online` (presence, `player_id → connection_id`), `:resume` (hashed guest resume tokens), and the global set `rooms:active` (started rooms). Mutations that must be atomic are Lua scripts in `services/redis/scripts/`, loaded by `RedisClient`. They are tested against fakeredis with Lua support in `tests/services/test_redis_scripts.py`, not with mocks.
- **Broadcasting**: nothing writes to sockets directly for room-wide events. Everything is published to the Redis channel `room_{id}`. Each replica's `RoomManager` pattern-subscribes to `room_*` and forwards messages to the sockets it holds locally (`ConnectionManager`). `answer_submitted` and `session_replaced` are replica-to-replica messages that are handled, never forwarded to clients.
- **Game loop**: `RoomManager.start_quiz` runs `start_quiz.lua`, which starts the room and gives the engine lease to the winning replica. `EngineSupervisor` then runs `QuizEngine.run()`, a state machine over the phase persisted in Redis (`QUESTION_OPEN` → `REVEAL` → `LEADERBOARD`). Each step waits until the stored deadline (Redis server time) and makes a transition through a Lua script (`advance_phase`, `apply_scores`, `finish_room`). Scoring decays with response time and is idempotent (`last_scored_index`). `save_answer.lua` rejects answers past the deadline.
- **Engine failover**: the replica running a room's engine holds a lease (`room:{id}:engine`, value = owner token, 5 s TTL) and renews it with a heartbeat. Every engine transition is fenced by that token, so a replica that lost the lease gets `EngineLeaseLostError` and stops without touching the room. Every replica runs a watchdog that claims rooms in `rooms:active` whose lease expired (`claim_engine.lua`) and resumes their engine (`resumed=True`). A resumed engine replays the message of the current phase and waits only for the time left. On shutdown a replica releases its leases instead of ending the games. After `MAX_ENGINE_FAILURES` engine errors, or when the phase deadline is long gone, the game is set to `ERROR` and players get `room_cancelled` with code `GAME_ABORTED`. Settings are in `app/core/config.py` (`ENGINE_*`, `FAILOVER_POLL_INTERVAL`, `STALE_ROOM_GRACE`).
- **Early cutoff**: when any replica saves an answer it publishes `answer_submitted`. The replica running the engine receives it, checks that every online player has answered (`all_online_answered`, a set comparison rather than counts), and sets the local `asyncio.Event` keyed `"{room_id}:{question_index}"` to wake the engine early. The engine runs the same check as soon as a question starts or resumes.
- **WebSocket auth**: browsers can't send headers on a WS upgrade, so authenticated users first `POST /game/rooms/{room_id}/ws-ticket` and get a single-use ticket (10s TTL, retrieved-and-deleted atomically from Redis). They then connect to `/ws/rooms/{room_id}?ticket=...`. Connecting without a ticket makes you an anonymous guest who must send a `join` action with a name before being added to the roster. The host is whoever's `player_id` matches the room's `owner_id`.
- **Presence and reconnection**: each socket has a `connection_id`, and the newest connection of a player wins (`set_presence.lua`): older sockets get `SESSION_REPLACED` and are closed. In the lobby a disconnect removes the player, and a disconnecting host cancels the room. Once the game started, a disconnect only removes presence, so the player keeps their place and score. A socket closed with code 1012 (uvicorn shutting down) keeps presence too, since the player is about to reconnect to another replica. Late joins are still rejected, but players of the game can come back: authenticated users with a fresh ticket, guests with the resume token they got in a `session` message when they joined, sent in a `resume` action. A returning player receives a `game_state` snapshot. The engine cancels a started game nobody has been connected to for `EMPTY_ROOM_GRACE` seconds.
- Message schemas for both directions are Pydantic models in `schemas/websocket_messages.py` (client actions form a discriminated union parsed with `TypeAdapter`). The matching frontend types are in `frontend/src/types/roomMessages.ts`, so keep the two in sync.
- Liveness relies on uvicorn's `--ws-ping-interval/--ws-ping-timeout` (see the Dockerfile `CMD`), not on application-level heartbeats. Traefik takes a dead replica out of rotation through a health check on `GET /health`.

### AI service
`QuizGeneratorService` builds messages from YAML prompt templates (`app/prompts/registry/*.yaml` via `PromptManager`) and calls Ollama with `format=QuizGenerateResponse.model_json_schema()` for structured output, then validates it with Pydantic. Ollama errors map to 502/504 `AIProviderError`.

### Frontend
Data fetching goes through TanStack Query (`hooks/queries/`, keys in `queries/queryKeys.ts`) on top of `services/*Service.ts` and `api/apiClient.ts`. Auth uses `keycloak-js` (`auth/`). Room real-time logic is in `hooks/useRoomLogic.ts` + `websocket/`. After an unexpected close the hook reconnects with backoff (`RECONNECT_DELAYS_MS`). A guest resumes with the token kept in `sessionStorage` (`resumeTokenKey`), and the screen is restored from the `game_state` snapshot. Runtime URLs come from `src/config.ts` (`VITE_*` env vars, defaulting to same-origin `/api` and `/ws`).
