import asyncio
import random
import uuid
from contextlib import suppress
from typing import Dict
from my_observability import get_logger
from app.core.config import config
from app.exception import EngineLeaseLostError, RoomExpiredError
from app.models.multiplayer import ClaimResult
from app.services.quiz_engine import QuizEngine
from app.services.redis.redis_client import RedisClient
from app.schemas.websocket_messages import RoomCancelledMessage

logger = get_logger(__name__)

ROOM_EXPIRED_MESSAGE = RoomCancelledMessage(
    code="ROOM_EXPIRED",
    message="This room has expired.",
)


class EngineSupervisor:
    """Runs the quiz engines owned by this replica and keeps their Redis leases alive.

    An engine only runs while its lease is held: a heartbeat renews it, and the
    engine is cancelled as soon as a renewal shows that another replica owns it.
    A watchdog on every replica claims the rooms whose lease expired (their owner
    crashed or was stopped) and resumes their engine.
    """
    def __init__(self, redis_client: RedisClient, events_map: Dict[str, asyncio.Event]) -> None:
        self._redis = redis_client
        self._events_map = events_map
        self._tasks: Dict[str, asyncio.Task] = {}
        self._tokens: Dict[str, str] = {}
        self._watchdog_task: asyncio.Task | None = None

    async def start(self) -> None:
        """Starts watching for orphaned games to take over."""
        self._watchdog_task = asyncio.create_task(self._watchdog())

    @staticmethod
    def new_token() -> str:
        """Lease token that identifies this replica and this particular engine run."""
        return f"{config.INSTANCE_ID}:{uuid.uuid4().hex}"

    def is_running(self, room_id: str) -> bool:
        return room_id in self._tasks

    def launch(self, room_id: str, token: str, resumed: bool = False) -> None:
        """Starts the engine of a room whose lease is held with the given token."""
        if room_id in self._tasks:
            logger.warning("Engine already running on this replica", room_id=room_id)
            return

        self._tokens[room_id] = token
        self._tasks[room_id] = asyncio.create_task(self._run(room_id, token, resumed))

    async def stop(self) -> None:
        """Stops every local engine and releases its lease so another replica takes over."""
        if self._watchdog_task:
            self._watchdog_task.cancel()
            with suppress(asyncio.CancelledError):
                await self._watchdog_task
            self._watchdog_task = None

        # Snapshot the tokens first: finished engines drop their own bookkeeping.
        rooms = [(room_id, task, self._tokens.get(room_id)) for room_id, task in self._tasks.items()]
        for _, task, _ in rooms:
            task.cancel()
        for _, task, _ in rooms:
            with suppress(asyncio.CancelledError):
                await task

        for room_id, _, token in rooms:
            if token:
                with suppress(Exception):
                    await self._redis.release_engine(room_id, token)

        self._tasks.clear()
        self._tokens.clear()

    async def take_over_orphaned_rooms(self) -> None:
        """Claims every started room whose engine lease expired and resumes its game.

        Also tells the players when their game cannot go on, including when the
        room itself disappeared from Redis.
        """
        for room_id in await self._redis.get_active_rooms():
            if self.is_running(room_id):
                continue

            token = self.new_token()
            result = await self._redis.claim_engine(room_id, token)

            if result == ClaimResult.CLAIMED:
                logger.info("engine_takeover", room_id=room_id, instance=config.INSTANCE_ID)
                self.launch(room_id, token, resumed=True)
            elif result == ClaimResult.ABORTED_EXPIRED:
                logger.error("Game aborted, its room no longer exists", room_id=room_id)
                await self._redis.publish_room_message(room_id, ROOM_EXPIRED_MESSAGE.model_dump())
            elif result in (ClaimResult.ABORTED_FAILURES, ClaimResult.ABORTED_STALE):
                logger.error("Game aborted, its engine cannot be resumed", room_id=room_id, reason=result.name)
                await self._redis.publish_room_message(
                    room_id,
                    RoomCancelledMessage(
                        code="GAME_ABORTED",
                        message="The game was interrupted by a server error.",
                    ).model_dump(),
                )

    async def _watchdog(self) -> None:
        while True:
            # Jitter keeps replicas from claiming in lockstep.
            await asyncio.sleep(config.FAILOVER_POLL_INTERVAL * random.uniform(0.75, 1.25))
            try:
                await self.take_over_orphaned_rooms()
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.warning("Failover check failed", error=str(e))

    async def _run(self, room_id: str, token: str, resumed: bool) -> None:
        engine_task = asyncio.current_task()
        heartbeat = asyncio.create_task(self._heartbeat(room_id, token, engine_task))
        failed = False
        expired = False
        try:
            await QuizEngine(room_id, self._redis, self._events_map, token, resumed=resumed).run()
        except EngineLeaseLostError:
            logger.warning("Engine lease lost, another replica owns the room", room_id=room_id)
        except RoomExpiredError:
            expired = True
            logger.warning("Room expired while its engine was running", room_id=room_id)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            failed = True
            logger.exception("Quiz engine crashed", room_id=room_id, exception=e)
        finally:
            heartbeat.cancel()
            with suppress(asyncio.CancelledError):
                await heartbeat

            if self._tasks.get(room_id) is engine_task:
                self._tasks.pop(room_id, None)
                self._tokens.pop(room_id, None)

            if failed or expired:
                # Hand the game over. The watchdogs resume it, or tell the players it is
                # over if the room is gone or its engine failed too many times.
                with suppress(Exception):
                    await self._redis.release_engine(room_id, token, failed=failed)

    async def _heartbeat(self, room_id: str, token: str, engine_task: asyncio.Task) -> None:
        while True:
            await asyncio.sleep(config.ENGINE_RENEW_INTERVAL)
            try:
                renewed = await self._redis.renew_engine(room_id, token)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                # Redis hiccup: keep trying, fencing protects the game if the lease expires meanwhile.
                logger.warning("Engine lease renewal failed", room_id=room_id, error=str(e))
                continue

            if not renewed:
                logger.warning("Engine lease taken over, stopping local engine", room_id=room_id)
                engine_task.cancel()
                return
