<div align="center">

# Real-Time Quiz Platform

**Create quizzes, generate them with AI, and play them live with friends.**<br/>
A distributed, horizontally scalable multiplayer quiz platform built with FastAPI, WebSockets, Redis, gRPC and React.

![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-005571?style=for-the-badge&logo=fastapi)
![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?style=for-the-badge&logo=redis&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![gRPC](https://img.shields.io/badge/gRPC-244c5a?style=for-the-badge&logo=grpc&logoColor=white)
![Keycloak](https://img.shields.io/badge/Keycloak-4D4D4D?style=for-the-badge&logo=keycloak&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)
![Ollama](https://img.shields.io/badge/Ollama-000000?style=for-the-badge&logo=ollama&logoColor=white)

[![Game Service CI](https://github.com/Kevinferl98/realtime-quiz-platform/actions/workflows/game-service-ci.yml/badge.svg)](https://github.com/Kevinferl98/realtime-quiz-platform/actions/workflows/game-service-ci.yml)
[![Quiz Service CI](https://github.com/Kevinferl98/realtime-quiz-platform/actions/workflows/quiz-service-ci.yml/badge.svg)](https://github.com/Kevinferl98/realtime-quiz-platform/actions/workflows/quiz-service-ci.yml)
[![AI Service CI](https://github.com/Kevinferl98/realtime-quiz-platform/actions/workflows/ai-service-ci.yml/badge.svg)](https://github.com/Kevinferl98/realtime-quiz-platform/actions/workflows/ai-service-ci.yml)
[![Frontend CI](https://github.com/Kevinferl98/realtime-quiz-platform/actions/workflows/frontend-ci.yml/badge.svg)](https://github.com/Kevinferl98/realtime-quiz-platform/actions/workflows/frontend-ci.yml)

<img src="docs/screenshots/home.png" alt="QuizPlatform home page" width="100%"/>

</div>

## Highlights

- **Live multiplayer rooms**: the host opens a room, shares a 5-letter code, and everyone answers the same question at the same time over WebSockets. Faster correct answers score more points.
- **Built to scale out**: the game service runs **multiple replicas** behind Traefik. Redis is the single source of truth, so a player can be connected to any replica and still see the same game.
- **AI quiz generation**: describe a topic and a local LLM (Ollama) returns a ready-to-play quiz, validated against a strict JSON schema.
- **Quiz editor and solo mode**: write your own quizzes, or practice any public quiz on your own.
- **Hybrid auth**: registered users log in with Keycloak; guests can join a room with just a nickname.
- **Observable by default**: OpenTelemetry traces and structured logs from every service, correlated in Grafana.

## Architecture

<p align="center">
  <img src="docs/Architecture.svg" alt="Architecture diagram" width="85%"/>
</p>

| Component | Role | Tech |
|---|---|---|
| **API Gateway** | Single entry point: path-based routing, load balancing across replicas, WebSocket upgrades | Traefik |
| **Quiz Service** | Quiz CRUD over REST, plus a gRPC server used by the game service | FastAPI, MongoDB, gRPC |
| **Game Service** | Rooms, WebSocket connections and the real-time game loop | FastAPI, WebSockets, Redis |
| **AI Service** | Generates structured quizzes from a prompt | FastAPI, Ollama |
| **Identity Provider** | Users, login and sign-up, JWT issuing | Keycloak, PostgreSQL |
| **Frontend** | Single-page app served by nginx | React 19, TypeScript, Vite, TanStack Query |
| **Observability** | Traces, logs and dashboards | OpenTelemetry, Tempo, Loki, Alloy, Grafana |

Every backend service validates Keycloak JWTs on its own, so no service has to trust the gateway blindly.

## How a live game works

1. **Room state lives in Redis**, not in memory. Mutations that must be atomic (create room, add player, start, save answer, close answers) are **Lua scripts**, so concurrent replicas never race each other.
2. **Nobody writes to sockets directly** for room-wide events. Everything is published to a Redis channel `room_{id}`, and each replica forwards it to the sockets it holds.
3. **Exactly one replica runs the game loop.** Starting a game is a Lua compare-and-set; the winner runs the question → reveal → leaderboard cycle as an asyncio task.
4. **Early cutoff**: when the last player answers, the engine is woken up immediately instead of waiting for the full timer.
5. **Fair scoring**: points decay with response time, measured with Redis server timestamps so clock skew between replicas doesn't matter.
6. **WebSocket auth with tickets**: browsers can't send headers on a WebSocket upgrade, so logged-in users first get a single-use, 10-second ticket over REST and pass it in the connection URL.

## Technical decisions

**Redis as the single source of truth.** Keeping game state out of process memory is what makes it possible to run several game service replicas. Any replica can serve any player, and adding capacity is just a matter of adding replicas.

**gRPC between game and quiz services.** Internal calls use gRPC with a Protobuf contract: less overhead than JSON over HTTP and a strictly typed interface between services.

**Traefik with Docker labels.** Routing is declared next to each service in `docker-compose.yml`. Traefik discovers services and their replicas automatically and handles WebSocket upgrades natively.

**Protocol-level heartbeats.** Dead connections are detected with Uvicorn's WebSocket ping/pong instead of application-level heartbeats, so silent disconnects don't leak resources.

**Structured LLM output.** The AI service passes the Pydantic response schema to Ollama as the output format, then validates the result again. Provider errors are mapped to clean `502`/`504` responses.

**Shared observability library.** Logging and tracing setup lives in a separate, versioned package ([fastapi-observability-lib](https://github.com/Kevinferl98/fastapi-observability-lib)) reused by all services. Logs are structured JSON with `trace_id` / `span_id`, so a log line links straight to its trace in Grafana.

**CI per service.** Each service has its own GitHub Actions workflow, triggered only by changes to its path: Ruff and pytest (80% coverage gate) for the backend, ESLint, type check, Vitest and build for the frontend.

## Tech stack

| Area | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, TanStack Query, keycloak-js, Vitest, Testing Library |
| Backend | Python, FastAPI, Pydantic, WebSockets, gRPC / Protobuf |
| Data | MongoDB (quizzes), Redis (game state, Pub/Sub), PostgreSQL (Keycloak) |
| AI | Ollama with YAML prompt templates and structured output |
| Infrastructure | Docker Compose, Traefik, Keycloak |
| Observability | OpenTelemetry, Grafana Tempo, Grafana Loki, Grafana Alloy, Grafana |
| CI | GitHub Actions, Ruff, pytest, ESLint |

## Getting started

### Prerequisites

- Docker and Docker Compose
- [Ollama](https://ollama.com/), only if you want AI quiz generation

### Run it

```bash
git clone https://github.com/Kevinferl98/realtime-quiz-platform.git
cd realtime-quiz-platform
cp .env.example .env
docker compose up -d
```

Optional, for AI generation: start Ollama on the host and pull the model set in `OLLAMA_MODEL_NAME` (default `llama3.1:8b`).

```bash
ollama pull llama3.1:8b
```

### Endpoints

| URL | What |
|---|---|
| http://localhost | The web app |
| http://localhost:3000 | Grafana (traces and logs) |
| http://localhost:8085 | Traefik dashboard |

Create an account from the login page to write quizzes and host games. Guests can join a game with a room code, no account needed.

## Demo

<p align="center">
  <img src="docs/game-room.gif" alt="A live game with several players" width="100%"/>
</p>