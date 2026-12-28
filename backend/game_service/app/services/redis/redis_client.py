import redis.asyncio as redis
import hashlib
import json
from pathlib import Path
from app.schemas.multiplayer import Room, RoomAnswer, Question, RoomStatus, EnginePhase
from app.models.multiplayer import Player, LeaderboardEntry, SaveAnswerResult, ClaimResult, RoomState
from app.exception import EngineLeaseLostError, RoomExpiredError
from app.core.config import config
from my_observability import get_logger
from app.services.redis.keys import RedisKeys
from app.schemas.auth import WSTicket

logger = get_logger(__name__)

SCRIPTS_DIR = Path(__file__).parent / "scripts"

INTERNAL_PLAYER_ID = "__room_meta__"
DEFAULT_LEADERBOARD_LIMIT = 5
TICKET_TTL_SECONDS = 10

class RedisClient:
    def __init__(self):
        self.redis = redis.Redis.from_url(config.REDIS_URL, decode_responses=True)
        self._create_room_script = self._load_script("create_room.lua")
        self._start_quiz_script = self._load_script("start_quiz.lua")
        self._add_player_script = self._load_script("add_player.lua")
        self._cancel_room_script = self._load_script("cancel_room.lua")
        self._save_answer_script = self._load_script("save_answer.lua")
        self._close_and_get_answers_script = self._load_script("close_and_get_answers.lua")
        self._claim_engine_script = self._load_script("claim_engine.lua")
        self._renew_engine_script = self._load_script("renew_engine.lua")
        self._release_engine_script = self._load_script("release_engine.lua")
        self._advance_phase_script = self._load_script("advance_phase.lua")
        self._apply_scores_script = self._load_script("apply_scores.lua")
        self._finish_room_script = self._load_script("finish_room.lua")
        self._set_presence_script = self._load_script("set_presence.lua")
        self._remove_presence_script = self._load_script("remove_presence.lua")
        self._save_resume_token_script = self._load_script("save_resume_token.lua")
        self._refresh_room_ttl_script = self._load_script("refresh_room_ttl.lua")

    async def close(self) -> None:
        """Close the Redis client and its owned connection pool."""
        await self.redis.aclose()

    def _load_script(self, filename: str):
        script_path = SCRIPTS_DIR / filename
        script_content = script_path.read_text(encoding="utf-8")
        return self.redis.register_script(script_content)

    async def _get_redis_timestamp(self) -> float:
        seconds, microseconds = await self.redis.time()
        return seconds + (microseconds / 1_000_000)

    async def get_server_time(self) -> float:
        """Current Redis server time, the clock shared by every replica for phase deadlines."""
        return await self._get_redis_timestamp()

    async def create_room(
            self,
            room_id: str,
            owner_id: str,
            quiz_id: str,
            questions: list[Question],
            ttl_seconds: int = config.ROOM_TTL_SECONDS
    ) -> bool:
        result = await self._create_room_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.questions(room_id),
                RedisKeys.players(room_id),
                RedisKeys.scores(room_id)
            ],
            args=[
                room_id,
                owner_id,
                quiz_id,
                json.dumps([
                    question.model_dump(mode="json")
                    for question in questions
                ]),
                ttl_seconds
            ]
        )

        return bool(result)

    async def refresh_room_ttl(self, room_id: str) -> bool:
        """Restarts the expiry of every key of the room. Returns False if the room no longer exists."""
        result = await self._refresh_room_ttl_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.questions(room_id),
                RedisKeys.players(room_id),
                RedisKeys.scores(room_id),
                RedisKeys.online(room_id),
                RedisKeys.resume_tokens(room_id),
            ],
            args=[config.ROOM_TTL_SECONDS],
        )
        return bool(result)

    async def get_room(self, room_id: str) -> Room | None:
        data = await self.redis.hgetall(RedisKeys.room(room_id))
        return Room.model_validate(data) if data else None

    async def get_question_start_timestamp(self, room_id: str) -> float | None:
        val = await self.redis.hget(RedisKeys.room(room_id), "question_start_timestamp")
        return float(val) if val else None

    async def try_start_room(self, room_id: str, token: str) -> bool:
        """Atomically starts the room and gives its engine lease to the token's owner.

        Raises RoomExpiredError if the room no longer exists.
        """
        result = await self._start_quiz_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.engine(room_id),
                RedisKeys.active_rooms(),
            ],
            args=[token, config.ENGINE_LEASE_MS, room_id],
        )
        self._ensure_room_exists(room_id, result)
        return bool(result)

    async def cancel_room_if_not_started(self, room_id: str, owner_id: str) -> bool:
        result = await self._cancel_room_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.questions(room_id),
                RedisKeys.players(room_id),
                RedisKeys.scores(room_id),
            ],
            args=[owner_id],
        )
        return bool(result)
    
    async def get_questions(self, room_id: str) -> list[Question] | None:
        data = await self.redis.get(RedisKeys.questions(room_id))
        if not data:
            return None

        raw_questions = json.loads(data)
        return [Question.model_validate(question) for question in raw_questions]

    async def add_player_if_not_exists(
            self,
            room_id: str,
            player: Player,
    ) -> bool:
        """Adds a player to the roster. Raises RoomExpiredError if the room no longer exists."""
        players_key = RedisKeys.players(room_id)
        scores_key = RedisKeys.scores(room_id)

        result = await self._add_player_script(
            keys=[players_key, scores_key, RedisKeys.room(room_id)],
            args=[player.player_id, player.name]
        )

        self._ensure_room_exists(room_id, result)
        return result == 1

    async def remove_player(self, room_id: str, player_id: str) -> None:
        players_key = RedisKeys.players(room_id)
        scores_key = RedisKeys.scores(room_id)

        async with self.redis.pipeline(transaction=True) as pipe:
            pipe.hdel(players_key, player_id)
            pipe.zrem(scores_key, player_id)
            await pipe.execute()

    async def get_players(self, room_id: str) -> list[Player]:
        players = await self.redis.hgetall(RedisKeys.players(room_id))

        return [
            Player(player_id=player_id, name=name)
            for player_id, name in players.items()
            if player_id != INTERNAL_PLAYER_ID
        ]

    async def save_answer(
            self,
            room_id: str,
            question_index: int,
            player_id: str,
            answer: str
    ) -> SaveAnswerResult:
        answers_key = RedisKeys.answers(room_id, question_index)
        current_timestamp = await self._get_redis_timestamp()
        room_answer = RoomAnswer(answer=answer, timestamp=current_timestamp)

        result = await self._save_answer_script(
            keys=[RedisKeys.room(room_id), answers_key, RedisKeys.players(room_id)],
            args=[player_id, room_answer.model_dump_json(), str(question_index)]
        )

        return SaveAnswerResult(int(result))

    async def get_answers(self, room_id: str, question_index: int) -> dict[str, RoomAnswer]:
        raw_list = await self._close_and_get_answers_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.answers(room_id, question_index)
            ]
        )

        if not raw_list:
            return {}

        return {
            raw_list[i]: RoomAnswer.model_validate_json(raw_list[i + 1])
            for i in range(0, len(raw_list), 2)
        }

    async def get_leaderboard(
            self,
            room_id: str,
            limit: int = DEFAULT_LEADERBOARD_LIMIT
    ) -> list[LeaderboardEntry]:
        entries = await self.redis.zrevrange(
            RedisKeys.scores(room_id),
            0,
            limit,
            withscores=True
        )

        entries = [
            (player_id, score)
            for player_id, score in entries
            if player_id != INTERNAL_PLAYER_ID
        ][:limit]

        if not entries:
            return []

        async with self.redis.pipeline(transaction=False) as pipe:
            for player_id, _score in entries:
                pipe.hget(RedisKeys.players(room_id), player_id)

            names = await pipe.execute()

        return [
            LeaderboardEntry(
                player_id=player_id,
                name=name,
                score=int(score)
            )
            for (player_id, score), name in zip(entries, names)
            if name is not None
        ]
    
    async def get_room_state(self, room_id: str) -> RoomState | None:
        data = await self.redis.hgetall(RedisKeys.room(room_id))
        if not data:
            return None

        deadline = data.get("phase_deadline")
        return RoomState(
            status=data.get("status", ""),
            phase=data.get("phase") or None,
            current_question_index=int(data.get("current_question_index", 0)),
            phase_deadline=float(deadline) if deadline else None,
        )

    async def get_active_rooms(self) -> set[str]:
        return await self.redis.smembers(RedisKeys.active_rooms())

    async def claim_engine(self, room_id: str, token: str) -> ClaimResult:
        result = await self._claim_engine_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.engine(room_id),
                RedisKeys.active_rooms(),
            ],
            args=[
                token,
                config.ENGINE_LEASE_MS,
                room_id,
                config.MAX_ENGINE_FAILURES,
                config.STALE_ROOM_GRACE,
            ],
        )
        return ClaimResult(int(result))

    async def renew_engine(self, room_id: str, token: str) -> bool:
        result = await self._renew_engine_script(
            keys=[RedisKeys.engine(room_id)],
            args=[token, config.ENGINE_LEASE_MS],
        )
        return bool(result)

    async def release_engine(self, room_id: str, token: str, failed: bool = False) -> bool:
        result = await self._release_engine_script(
            keys=[RedisKeys.engine(room_id), RedisKeys.room(room_id)],
            args=[token, "1" if failed else "0"],
        )
        return bool(result)

    async def advance_phase(
            self,
            room_id: str,
            token: str,
            phase: EnginePhase,
            index: int,
            duration: float,
    ) -> float:
        """Fenced phase transition. Returns the phase deadline in Redis server time."""
        result = await self._advance_phase_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.engine(room_id),
                RedisKeys.answers(room_id, index - 1),
            ],
            args=[token, phase.value, index, duration],
        )
        return self._fenced_deadline(room_id, result)

    async def apply_scores(
            self,
            room_id: str,
            token: str,
            question_index: int,
            points: dict[str, int],
            reveal_duration: float,
    ) -> float:
        """Fenced, idempotent scoring of a question. Returns the reveal deadline."""
        args: list[object] = [token, question_index, reveal_duration]
        for player_id, player_points in points.items():
            args.extend([player_id, player_points])

        result = await self._apply_scores_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.engine(room_id),
                RedisKeys.scores(room_id),
            ],
            args=args,
        )
        return self._fenced_deadline(room_id, result)

    async def finish_room(self, room_id: str, token: str, status: RoomStatus) -> None:
        result = await self._finish_room_script(
            keys=[
                RedisKeys.room(room_id),
                RedisKeys.engine(room_id),
                RedisKeys.active_rooms(),
            ],
            args=[token, status.value, room_id],
        )
        if int(result) == -1:
            raise EngineLeaseLostError(room_id)

    @staticmethod
    def _ensure_room_exists(room_id: str, result: object) -> None:
        """Scripts that write to a room return -1 when it no longer exists."""
        if isinstance(result, int) and result == -1:
            raise RoomExpiredError(room_id)

    @staticmethod
    def _fenced_deadline(room_id: str, result: object) -> float:
        if isinstance(result, int):
            if result == -1:
                raise EngineLeaseLostError(room_id)
            if result == -2:
                raise RoomExpiredError(room_id)
        return float(result)

    async def is_player(self, room_id: str, player_id: str) -> bool:
        if player_id == INTERNAL_PLAYER_ID:
            return False
        return bool(await self.redis.hexists(RedisKeys.players(room_id), player_id))

    async def get_player_name(self, room_id: str, player_id: str) -> str | None:
        if player_id == INTERNAL_PLAYER_ID:
            return None
        return await self.redis.hget(RedisKeys.players(room_id), player_id)

    async def set_presence(self, room_id: str, player_id: str, connection_id: str) -> str | None:
        """Makes connection_id the player's current connection. Returns the one it replaced.

        Raises RoomExpiredError if the room no longer exists.
        """
        previous = await self._set_presence_script(
            keys=[RedisKeys.online(room_id), RedisKeys.room(room_id)],
            args=[player_id, connection_id],
        )
        self._ensure_room_exists(room_id, previous)
        return previous or None

    async def remove_presence(self, room_id: str, player_id: str, connection_id: str) -> bool:
        """Marks the player offline if connection_id is still their current connection."""
        result = await self._remove_presence_script(
            keys=[RedisKeys.online(room_id)],
            args=[player_id, connection_id],
        )
        return bool(result)

    async def all_online_answered(self, room_id: str, question_index: int) -> bool:
        """True when every connected player has answered (and at least one is connected).

        Compares sets rather than counts: a player who answered and then went offline
        must not stand in for a connected player who has not answered yet.
        """
        async with self.redis.pipeline(transaction=True) as pipe:
            pipe.hkeys(RedisKeys.online(room_id))
            pipe.hkeys(RedisKeys.answers(room_id, question_index))
            online, answered = await pipe.execute()

        return bool(online) and set(online) <= set(answered)

    async def count_online(self, room_id: str) -> int:
        return await self.redis.hlen(RedisKeys.online(room_id))

    async def get_online_players(self, room_id: str) -> list[Player]:
        online = set(await self.redis.hkeys(RedisKeys.online(room_id)))
        return [
            player for player in await self.get_players(room_id)
            if player.player_id in online
        ]

    async def save_resume_token(self, room_id: str, token: str, player_id: str) -> None:
        """Stores a guest's resume token (hashed) so they can reclaim their player after a disconnect.

        Raises RoomExpiredError if the room no longer exists.
        """
        result = await self._save_resume_token_script(
            keys=[RedisKeys.resume_tokens(room_id), RedisKeys.room(room_id)],
            args=[self._hash_token(token), player_id],
        )
        self._ensure_room_exists(room_id, result)

    async def resolve_resume_token(self, room_id: str, token: str) -> str | None:
        return await self.redis.hget(RedisKeys.resume_tokens(room_id), self._hash_token(token))

    async def get_player_answer(self, room_id: str, question_index: int, player_id: str) -> str | None:
        raw = await self.redis.hget(RedisKeys.answers(room_id, question_index), player_id)
        return RoomAnswer.model_validate_json(raw).answer if raw else None

    @staticmethod
    def _hash_token(token: str) -> str:
        return hashlib.sha256(token.encode()).hexdigest()

    async def publish_room_message(
            self,
            room_id: str,
            message: dict[str, object],
    ) -> None:
        try:
            await self.redis.publish(
                RedisKeys.room_channel(room_id),
                json.dumps(message)
            )
        except Exception as e:
            logger.exception(f"Error publishing to room {room_id}: {e}")
            raise

    async def subscribe_rooms(self, handler) -> None:
        pubsub = self.redis.pubsub()
        try:
            await pubsub.psubscribe(RedisKeys.room_channels_pattern())

            async for message in pubsub.listen():
                if message["type"] == "pmessage":
                    channel = message["channel"]
                    room_id = channel.split("_")[1]

                    try:
                        data = json.loads(message["data"])
                        await handler(room_id, data)
                    except Exception as e:
                        logger.warning(f"Error processing pubsub message: {e}")
        finally:
            await pubsub.aclose()

    async def save_ticket(self, ticket_id: str, ticket: WSTicket) -> None:
        await self.redis.setex(
            RedisKeys.ticket(ticket_id),
            TICKET_TTL_SECONDS,
            ticket.model_dump_json()
        )

    async def retrieve_and_delete_ticket(self, ticket_id: str) -> WSTicket | None:
        raw = await self.redis.getdel(RedisKeys.ticket(ticket_id))
        if not raw:
            return None

        return WSTicket.model_validate_json(raw)
