# game-service

game-service runs as several replicas behind Traefik. Any replica can hold any player's socket, and any replica can die mid-game. The rules below keep games correct under those conditions.

## State
- Redis is the single source of truth. In-process state (`ConnectionManager`, local events, engine tasks) is only a per-replica cache: never base a decision on it that another replica could contradict.
- Take key names from `app/services/redis/keys.py`; don't build them inline.
- A mutation that touches several keys or depends on a condition goes in a Lua script in `app/services/redis/scripts/`, loaded by `RedisClient`. Test scripts against fakeredis with Lua support in `tests/services/test_redis_scripts.py`, not with mocks.
- Room keys expire together. `refresh_room_ttl.lua` restarts their TTL (`ROOM_TTL_SECONDS`) when a player joins or comes back and at every engine step, so add any new room key to it.
- A script that writes a room key must first check that `room:{id}` exists, or it would recreate an expired room without a TTL. A missing room surfaces as `RoomExpiredError`, never as a lost lease.
- Deadlines use Redis server time (`TIME` inside the scripts), not the replica's clock.

## Broadcasting
- Publish room-wide events to the Redis channel `room_{id}`. Every replica's `RoomManager` pattern-subscribes to `room_*` and forwards messages to its own sockets. Never write a room event to a socket directly, because the room's players are spread across replicas.
- One subscription serves every room, so the listener only queues messages in `RoomDispatcher`, which handles each room's messages in order and different rooms concurrently. Never await a socket or Redis in the listener itself: it would delay every room on the replica.
- `answer_submitted` and `session_replaced` are replica-to-replica messages: handle them, never forward them to clients.

## Game engine
- One replica runs a room's `QuizEngine`, and it holds the lease `room:{id}:engine`. `start_quiz.lua` grants the lease. Each replica's watchdog claims rooms in `rooms:active` whose lease expired (`claim_engine.lua`) and resumes them with `resumed=True`.
- Every engine transition is fenced by the lease token. A new transition must go through a Lua script that checks the token, and the engine must stop on `EngineLeaseLostError` without touching the room.
- The engine is a state machine over the phase stored in Redis (`QUESTION_OPEN` → `REVEAL` → `LEADERBOARD`). A resumed engine must be able to pick up any phase: it replays that phase's message and waits only for the time left.
- Keep scoring idempotent (`last_scored_index`), since a transition can run twice after a failover.
- Early cutoff compares the set of online players with the set of players who answered (`all_online_answered`), never counts.
- On shutdown a replica releases its leases; it doesn't end the games.
- Settings live in `app/core/config.py` (`ENGINE_*`, `MAX_ENGINE_FAILURES`, `FAILOVER_POLL_INTERVAL`, `STALE_ROOM_GRACE`).

## Connections
- Browsers can't send headers on a WS upgrade, so authenticated users get a single-use ticket from `POST /game/rooms/{room_id}/ws-ticket` and connect with `?ticket=...`. Without a ticket a client is an anonymous guest and must send `join` with a name. The host is the player whose `player_id` matches the room's `owner_id`.
- Presence (`room:{id}:online`) maps `player_id → connection_id`, and the newest connection wins (`set_presence.lua`). Removing presence checks the connection id (`remove_presence.lua`), so a stale socket closing can't log out a newer session.
- In the lobby a disconnect removes the player, and the host leaving cancels the room. Once the game started, a disconnect removes only presence: players keep their place and score and can come back (authenticated users with a fresh ticket, guests with their resume token), and they get a `game_state` snapshot.
- A socket closed because its replica is shutting down keeps its presence, because the client will reconnect to another replica.
- Liveness comes from uvicorn's WS ping settings in the Dockerfile `CMD`, not from application-level heartbeats.
