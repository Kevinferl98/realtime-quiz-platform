import secrets
import uuid
from contextlib import suppress
from fastapi import WebSocket, WebSocketDisconnect
from pydantic import ValidationError, TypeAdapter, BaseModel
from app.exception import RoomExpiredError
from app.models.multiplayer import Player, SaveAnswerResult
from app.domain.room_session import RoomSession
from my_observability import get_logger
from app.services.redis.redis_client import RedisClient
from app.services.room_manager import RoomManager
from app.schemas.multiplayer import Room, RoomStatus, EnginePhase
from app.schemas.websocket_messages import (
    ClientMessage,
    JoinAction,
    StartAction,
    AnswerAction,
    ResumeAction,
    ErrorMessage,
    RoleMessage,
    PlayerJoinedMessage,
    AnswerSubmittedMessage,
    SessionMessage,
    SessionReplacedMessage,
    GameStateMessage,
    LeaderboardEntry,
)
from app.services.quiz_engine import QUESTION_DURATION, ANSWER_REVEAL_DURATION, LEADERBOARD_DURATION
from app.schemas.auth import WSTicket, AccessTokenPayload

logger = get_logger(__name__)

client_message_adapter = TypeAdapter(ClientMessage)

SERVICE_RESTART_CLOSE_CODE = 1012

class RoomWebSocketService:
    """Manages the lifecycle of individual WebSocket connections, parsing inbound user actions."""
    def __init__(self, manager: RoomManager, redis: RedisClient):
        self.manager = manager
        self.redis = redis

    async def handle_connection(self, websocket: WebSocket, room_id: str, ticket: str | None) -> None:
        """Accepts a connection, validates the ticket and starts the event loop."""
        registered = False
        is_host = False
        server_restart = False
        try:
            ticket_data = await self._consume_ticket(ticket, room_id)
            if ticket_data.room_id != room_id:
                raise ValueError("Ticket not valid for this room")

            connection_id = uuid.uuid4().hex

            await websocket.accept()
            await self.manager.connect(room_id, websocket)
            await self.manager.register_player_ws(websocket, room_id, ticket_data.player_id, connection_id)
            registered = True

            session = await self._initialize_session(
                websocket,
                room_id,
                ticket_data.user_payload,
                ticket_data.player_id,
                ticket_data.username,
                connection_id,
            )
            is_host = session.is_host
            await self._event_loop(websocket, room_id, session)
        except ValueError as e:
            logger.warning(f"Rejected WebSocket connection: {e}")
            await websocket.close()
        except RoomExpiredError as e:
            logger.warning(f"Closing WebSocket connection: {e}")
            with suppress(Exception):
                await self._send_room_not_found(websocket)
                await websocket.close()
        except WebSocketDisconnect as e:
            # uvicorn closes sockets with 1012 (service restart) when this replica shuts down.
            server_restart = e.code == SERVICE_RESTART_CLOSE_CODE
            logger.info(f"WebSocket disconnected gracefully or timed out for room {room_id}")
        except Exception as e:
            logger.error(f"WebSocket closed with error in room {room_id}: {e}")
        finally:
            if registered:
                await self.handle_disconnect(
                    websocket,
                    room_id,
                    is_host=is_host,
                    server_restart=server_restart,
                )

    async def _consume_ticket(self, ticket: str | None, room_id: str) -> WSTicket:
        """Atomically retrieves and deletes the ticket from Redis to prevent replay attacks."""
        if not ticket:
            return WSTicket(
                player_id=str(uuid.uuid4()),
                username=None,
                user_payload=None,
                room_id=room_id
            )

        ticket_data = await self.redis.retrieve_and_delete_ticket(ticket)
        if not ticket_data:
            logger.warning(f"Rejecting WS connection: invalid or expired ticket ({ticket})")
            raise ValueError("Invalid or expired ticket")

        return ticket_data

    async def _initialize_session(
            self,
            websocket: WebSocket,
            room_id: str,
            user_payload: AccessTokenPayload | None,
            player_id: str,
            username: str | None,
            connection_id: str = "",
    ) -> RoomSession:
        """Evaluates room state requirements and registers the initial session."""
        room = await self.redis.get_room(room_id)
        if not room:
            await self._send_room_not_found(websocket)
            await websocket.close()
            raise Exception("Room not found")

        session = RoomSession(
            player_id=player_id,
            username=username,
            role=self._resolve_role(player_id, room),
            user_payload=user_payload,
            connection_id=connection_id,
        )

        if room.status == RoomStatus.STARTED:
            # Late joins stay forbidden, but players of this game may come back.
            if session.is_authenticated and await self.redis.is_player(room_id, player_id):
                await self._send_role(websocket, session)
                await self._resume(websocket, room_id, session)
                return session

            if session.is_guest:
                # A guest proves who they were with a resume action.
                await self._send_role(websocket, session)
                return session

        # Prevent late-joins to keep quiz state and scoring synchronization coherent.
        if room.status != RoomStatus.CREATED:
            await self._send_message(
                websocket,
                ErrorMessage(code="ROOM_ALREADY_STARTED", message="Room already started")
            )
            await websocket.close()
            raise Exception("Room already started")

        await self._send_role(websocket, session)

        # Anonymous players are deferred from the Redis roster until they explicitly pick a name.
        if session.is_host or session.is_authenticated:
            await self._add_player(session, room_id)
            session.mark_joined()
        
        await self._broadcast_player_joined(room_id)

        return session

    async def _event_loop(self, websocket: WebSocket, room_id: str, session: RoomSession) -> None:
        """Continuously streams incoming JSON frames and routes them to explicit action handlers."""
        async for data in websocket.iter_json():
            try:
                message: ClientMessage = client_message_adapter.validate_python(data)

                match message:
                    case JoinAction():
                        await self._handle_join(room_id, session, message, websocket)
                    case StartAction():
                        await self._handle_start(websocket, room_id, session)
                    case AnswerAction():
                        await self._handle_answer(websocket, room_id, session, message)
                    case ResumeAction():
                        await self._handle_resume(websocket, room_id, session, message)
            except ValidationError as e:
                logger.warning(f"Invalid WebSocket payload received in room {room_id}: {e}")
                await self._send_message(
                    websocket,
                    ErrorMessage(
                        code="INVALID_PAYLOAD",
                        message="Invalid message schema or payload content"
                    )
                )
    
    async def handle_disconnect(
        self,
        websocket: WebSocket,
        room_id: str,
        is_host: bool = False,
        server_restart: bool = False,
    ) -> None:
        """Cleans up the localized active session inside RoomManager when the socket drops."""
        await self.manager.disconnect(room_id, websocket, is_host=is_host, server_restart=server_restart)

    async def _handle_join(self, room_id: str, session: RoomSession, data: JoinAction, websocket: WebSocket) -> None:
        """Finalizes the profile registration for non-authenticated guest players."""
        if session.is_authenticated or session.joined:
            return

        # Joining is only allowed in the lobby, like connecting (see _initialize_session).
        room = await self.redis.get_room(room_id)
        if not room:
            await self._send_room_not_found(websocket)
            return

        if room.status != RoomStatus.CREATED:
            await self._send_message(
                websocket,
                ErrorMessage(code="ROOM_ALREADY_STARTED", message="Room already started")
            )
            return

        session.set_username(data.name)

        await self._add_player(session, room_id)
        session.mark_joined()

        # Guests have no account to prove who they are when reconnecting: give them a secret.
        resume_token = secrets.token_urlsafe(32)
        await self.redis.save_resume_token(room_id, resume_token, session.player_id)
        await self._send_message(websocket, SessionMessage(resume_token=resume_token))

        await self._broadcast_player_joined(room_id)

    async def _handle_resume(
            self,
            websocket: WebSocket,
            room_id: str,
            session: RoomSession,
            data: ResumeAction,
    ) -> None:
        """Lets a reconnecting guest take back their player, score included."""
        if session.joined or session.is_authenticated:
            return

        room = await self.redis.get_room(room_id)
        player_id = await self.redis.resolve_resume_token(room_id, data.token)
        name = await self.redis.get_player_name(room_id, player_id) if player_id else None

        if not room or room.status not in (RoomStatus.CREATED, RoomStatus.STARTED) or not name:
            await self._send_message(
                websocket,
                ErrorMessage(code="RESUME_FAILED", message="Unable to resume your game session")
            )
            return

        session.adopt_player(player_id, name)
        await self.manager.register_player_ws(websocket, room_id, player_id, session.connection_id)
        await self._resume(websocket, room_id, session)

    async def _resume(self, websocket: WebSocket, room_id: str, session: RoomSession) -> None:
        """Brings a returning player back online and sends them the current state of the game."""
        session.mark_joined()
        await self._go_online(session, room_id)
        await self._send_message(websocket, await self._build_game_state(room_id, session.player_id))
        await self._broadcast_player_joined(room_id)
        logger.info("Player resumed game session", room_id=room_id, player_id=session.player_id)

    async def _build_game_state(self, room_id: str, player_id: str) -> GameStateMessage:
        state = await self.redis.get_room_state(room_id)
        questions = await self.redis.get_questions(room_id) or []
        players = await self.redis.get_online_players(room_id)

        phase = None
        if state and state.status == RoomStatus.STARTED and state.phase in (
            EnginePhase.QUESTION_OPEN, EnginePhase.REVEAL, EnginePhase.LEADERBOARD
        ):
            phase = state.phase

        index = state.current_question_index if state else 0
        question = questions[index] if phase and index < len(questions) else None

        remaining = 0.0
        if phase and state.phase_deadline is not None:
            remaining = max(0.0, state.phase_deadline - await self.redis.get_server_time())

        durations = {
            EnginePhase.QUESTION_OPEN: QUESTION_DURATION,
            EnginePhase.REVEAL: ANSWER_REVEAL_DURATION,
            EnginePhase.LEADERBOARD: LEADERBOARD_DURATION,
        }

        leaderboard = []
        if phase == EnginePhase.LEADERBOARD:
            leaderboard = [
                LeaderboardEntry(name=entry.name, score=entry.score)
                for entry in await self.redis.get_leaderboard(room_id, 5)
            ]

        return GameStateMessage(
            phase=phase,
            index=index,
            total=len(questions),
            question=question,
            duration=durations.get(phase, QUESTION_DURATION),
            remaining_seconds=round(remaining, 3),
            your_answer=await self.redis.get_player_answer(room_id, index, player_id) if question else None,
            correct_answer=question.correct_option if question and phase != EnginePhase.QUESTION_OPEN else None,
            leaderboard=leaderboard,
            players=[p.name for p in players if p.name],
        )

    async def _handle_start(self, websocket: WebSocket, room_id: str, session: RoomSession) -> None:
        """Triggers the quiz state transition if the requesting session is the designated host."""
        if not session.is_host:
            await self._send_message(
                websocket,
                ErrorMessage(code="FORBIDDEN", message="Only host can start the quiz")
            )
            return
        
        await self.manager.start_quiz(room_id)

    async def _handle_answer(self, websocket: WebSocket, room_id: str, session: RoomSession, data: AnswerAction) -> None:
        """Saves a player submission and notifies the cluster for real-time early-cutoff logic."""
        if not session.joined:
            await self._send_not_joined(websocket)
            return

        room_meta = await self.redis.get_room(room_id)
        if not room_meta:
            return

        if room_meta.status != RoomStatus.STARTED:
            await self._send_message(
                websocket,
                ErrorMessage(code="FORBIDDEN", message="The room has not started yet")
            )
            return

        question_index = room_meta.current_question_index

        result = await self.redis.save_answer(
            room_id,
            question_index,
            session.player_id,
            data.answer
        )

        if result == SaveAnswerResult.ROOM_NOT_FOUND:
            return

        # Players missing from the roster must not count towards the early cutoff or scoring.
        if result == SaveAnswerResult.NOT_IN_ROOM:
            await self._send_not_joined(websocket)
            return

        if result == SaveAnswerResult.QUESTION_CLOSED:
            await self._send_message(
                websocket,
                ErrorMessage(
                    code="QUESTION_CLOSED",
                    message="The answers time has expired"
                )
            )
            return

        if result == SaveAnswerResult.ALREADY_SUBMITTED:
            await self._send_message(
                websocket,
                ErrorMessage(
                    code="ANSWER_ALREADY_SUBMITTED",
                    message="You have already submitted an answer for this question"
                )
            )
            return

        # Broadcast via Pub/Sub to allow any horizontal application instance to process the cutoff check.
        msg = AnswerSubmittedMessage(
            current_question_index=question_index
        )
        await self.redis.publish_room_message(room_id, msg.model_dump())
    
    async def _send_role(self, websocket: WebSocket, session: RoomSession) -> None:
        await self._send_message(
            websocket,
            RoleMessage(role=session.role, player_id=session.player_id)
        )

    def _resolve_role(self, player_id: str, room: Room) -> str:
        """Evaluates whether the caller maps directly to the unique creator of the room registry."""
        return "host" if player_id == room.owner_id else "player"
    
    async def _broadcast_player_joined(self, room_id: str) -> None:
        """Queries the complete room roster and distributes it to the cluster broadcast channel."""
        players = await self.redis.get_online_players(room_id)

        msg = PlayerJoinedMessage(
            players=[p.name for p in players if p.name]
        )

        await self.redis.publish_room_message(room_id, msg.model_dump())

    async def _send_room_not_found(self, websocket: WebSocket) -> None:
        await self._send_message(
            websocket,
            ErrorMessage(code="ROOM_NOT_FOUND", message="Room not found")
        )

    async def _send_not_joined(self, websocket: WebSocket) -> None:
        await self._send_message(
            websocket,
            ErrorMessage(code="NOT_JOINED", message="You must join the room before answering")
        )

    async def _send_message(self, websocket: WebSocket, message: BaseModel) -> None:
        """Helper to send a strongly typed Pydantic message model over the socket."""
        await websocket.send_json(message.model_dump())

    async def _add_player(self, session: RoomSession, room_id: str) -> None:
        added = await self.redis.add_player_if_not_exists(
            room_id,
            Player(player_id=session.player_id, name=session.username)
        )

        if not added:
            # Same player connecting again (another tab, or back after a crash): the newest connection wins.
            logger.info("Player reconnected to the lobby", room_id=room_id, player_id=session.player_id)

        await self._go_online(session, room_id)

    async def _go_online(self, session: RoomSession, room_id: str) -> None:
        """Makes this socket the player's current connection and closes any older one."""
        previous = await self.redis.set_presence(room_id, session.player_id, session.connection_id)
        await self.redis.refresh_room_ttl(room_id)
        if previous and previous != session.connection_id:
            await self.redis.publish_room_message(
                room_id,
                SessionReplacedMessage(
                    player_id=session.player_id,
                    connection_id=session.connection_id,
                ).model_dump(),
            )
