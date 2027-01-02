import asyncio
from contextlib import suppress
from dataclasses import dataclass
from typing import Dict, Optional
from fastapi import WebSocket
from pydantic import ValidationError
from app.exception import RoomExpiredError
from app.services.redis.redis_client import RedisClient
from app.services.connection_manager import ConnectionManager, SOCKET_SEND_TIMEOUT_SECONDS
from app.services.engine_supervisor import EngineSupervisor, ROOM_EXPIRED_MESSAGE
from app.services.room_dispatcher import RoomDispatcher
from my_observability import get_logger
from app.schemas.multiplayer import RoomStatus
from app.schemas.websocket_messages import (
    PlayerLeftMessage,
    RoomCancelledMessage,
    AnswerSubmittedMessage,
    SessionReplacedMessage,
    ErrorMessage,
)

logger = get_logger(__name__)

@dataclass(slots=True)
class SocketSession:
    """Who a local WebSocket belongs to."""
    room_id: str
    player_id: str
    connection_id: str

class RoomManager:
    """Coordinates real-time quiz rooms by binding networking, distributed state, and game loops."""
    def __init__(self, redis_client: RedisClient, connection_manager: ConnectionManager) -> None:
        self._redis = redis_client
        self._connection_manager = connection_manager

        self._sockets: Dict[WebSocket, SocketSession] = {}
        self._answer_events: Dict[str, asyncio.Event] = {}
        self._engines = EngineSupervisor(redis_client, self._answer_events)
        self._dispatcher = RoomDispatcher(self._handle_inbound_pubsub_msg)

        self._subscribe_task: Optional[asyncio.Task] = None

    async def start(self) -> None:
        """Starts the Redis Pub/Sub listener and the engine failover watchdog."""
        self._subscribe_task = asyncio.create_task(self._listen_redis_pubsub())
        await self._engines.start()
        logger.info("RoomManager Core Engine started, listening to Pub/Sub")

    async def stop(self) -> None:
        """Stops the Pub/Sub listener and hands the local engines over to other replicas."""

        if self._subscribe_task:
            self._subscribe_task.cancel()
            with suppress(asyncio.CancelledError):
                await self._subscribe_task
        await self._dispatcher.stop()

        # Release engine leases without ending the games: another replica resumes them.
        await self._engines.stop()

        logger.info("RoomManager terminated successfully")

    async def connect(self, room_id: str, websocket: WebSocket) -> None:
        """Delegates incoming physical WebSocket routing to the ConnectionManager mapping."""
        await self._connection_manager.add_connection(room_id, websocket)
        logger.debug("WebSocket source successfully registered", room_id=room_id)

    async def disconnect(
        self,
        room_id: str,
        websocket: WebSocket,
        is_host: bool = False,
        server_restart: bool = False,
    ) -> None:
        """Handles connection teardown.

        In the lobby a leaving player is removed from the room (and a leaving host
        cancels it). Once the game started, players only go offline: they keep their
        place and score so that they can reconnect, e.g. after the replica holding
        their socket crashed.

        A socket closed because this replica is shutting down (server_restart) is
        handled like a crash: the player stays online and in the room, since they
        are about to reconnect to another replica.
        """
        session = self._sockets.pop(websocket, None)
        await self._connection_manager.remove_connection(room_id, websocket)

        if not session or server_restart:
            return

        # False if the player never joined, or a newer connection already replaced this one.
        was_current = await self._redis.remove_presence(room_id, session.player_id, session.connection_id)
        if not was_current:
            return

        room = await self._redis.get_room(room_id)
        if room and room.status == RoomStatus.CREATED:
            if is_host and await self._redis.cancel_room_if_not_started(room_id, session.player_id):
                await self._redis.publish_room_message(
                    room_id,
                    RoomCancelledMessage(
                        code="HOST_DISCONNECTED",
                        message="The host left before the quiz started.",
                    ).model_dump(),
                )
                return
            await self._redis.remove_player(room_id, session.player_id)

        players = await self._redis.get_online_players(room_id)
        await self._redis.publish_room_message(
            room_id,
            PlayerLeftMessage(players=[p.name for p in players if p.name]).model_dump(),
        )
        logger.debug("WebSocket source disconnected and deallocated", room_id=room_id)

    async def register_player_ws(
        self,
        websocket: WebSocket,
        room_id: str,
        player_id: str,
        connection_id: str,
    ) -> None:
        """Maps a local WebSocket to the player (and connection) it belongs to."""
        self._sockets[websocket] = SocketSession(room_id, player_id, connection_id)

    async def start_quiz(self, room_id: str) -> None:
        """Atomically starts the room, taking its engine lease, and runs the game loop."""
        token = self._engines.new_token()
        try:
            started = await self._redis.try_start_room(room_id, token)
        except RoomExpiredError:
            logger.warning("Cannot start an expired room", room_id=room_id)
            await self._redis.publish_room_message(room_id, ROOM_EXPIRED_MESSAGE.model_dump())
            return

        if not started:
            logger.warning("Room already started", room_id=room_id)
            return

        self._engines.launch(room_id, token)

    async def _listen_redis_pubsub(self) -> None:
        """Mounts the primary cross-instance message router subscription broker.

        One subscription serves every room, so it only queues the messages: waiting for
        one to be handled would delay all the other rooms.
        """
        await self._redis.subscribe_rooms(self._dispatcher.dispatch)

    async def _handle_inbound_pubsub_msg(self, room_id: str, message: dict) -> None:
        """Processes cross-process notifications and dispatches payloads to local WebSockets."""
        if message.get("type") == "answer_submitted":
            try:
                parsed_msg = AnswerSubmittedMessage.model_validate(message)
                q_idx = parsed_msg.current_question_index
                event_key = f"{room_id}:{q_idx}"

                # Unblocks the sleeping local QuizEngine instantly if everyone answered early.
                event = self._answer_events.get(event_key)
                if event and await self._redis.all_online_answered(room_id, q_idx):
                    event.set()
            except ValidationError as e:
                logger.warning(f"Invalid answer_submitted payload in room {room_id}: {e}")
            return

        if message.get("type") == "session_replaced":
            await self._close_replaced_sockets(room_id, message)
            return

        # Execute local broadcast outside global orchestration locks.
        stale_sockets = await self._connection_manager.broadcast_to_room(room_id, message)

        for ws in stale_sockets:
            await self.disconnect(room_id, ws)

    async def _close_replaced_sockets(self, room_id: str, message: dict) -> None:
        """Closes the local sockets of a player who connected again from somewhere else."""
        try:
            replaced = SessionReplacedMessage.model_validate(message)
        except ValidationError as e:
            logger.warning(f"Invalid session_replaced payload in room {room_id}: {e}")
            return

        stale = [
            websocket for websocket, session in self._sockets.items()
            if session.room_id == room_id
            and session.player_id == replaced.player_id
            and session.connection_id != replaced.connection_id
        ]
        await asyncio.gather(*(self._close_replaced_socket(room_id, ws) for ws in stale))

    @staticmethod
    async def _close_replaced_socket(room_id: str, websocket: WebSocket) -> None:
        """Tells a replaced client why it is being closed, without waiting for a slow one."""
        try:
            async with asyncio.timeout(SOCKET_SEND_TIMEOUT_SECONDS):
                await websocket.send_json(
                    ErrorMessage(
                        code="SESSION_REPLACED",
                        message="You connected to this room from another tab or device",
                    ).model_dump()
                )
                await websocket.close()
        except TimeoutError:
            logger.warning("Closing a replaced WebSocket timed out", room_id=room_id)
        except Exception as e:
            logger.debug("Replaced WebSocket was already closed", room_id=room_id, error=str(e))
