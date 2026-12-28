import pytest
from fastapi import WebSocketDisconnect
from unittest.mock import AsyncMock, MagicMock, create_autospec
from app.exception import RoomExpiredError
from app.services.redis.redis_client import RedisClient
from app.services.room_manager import RoomManager
from app.services.room_ws_service import RoomWebSocketService
from app.domain.room_session import RoomSession
from app.schemas.multiplayer import Room, RoomStatus, EnginePhase, Question
from app.models.multiplayer import Player, SaveAnswerResult, RoomState, LeaderboardEntry
from app.schemas.websocket_messages import JoinAction, AnswerAction, ResumeAction
from app.schemas.auth import WSTicket, AccessTokenPayload

@pytest.fixture
def mock_manager() -> RoomManager:
    return create_autospec(RoomManager, instance=True)

@pytest.fixture
def mock_redis() -> RedisClient:
    redis = create_autospec(RedisClient, instance=True)
    redis.get_room.return_value = Room(
        room_id="1",
        owner_id="host-id",
        quiz_id="1",
        current_question_index=0,
        status=RoomStatus.CREATED
    )
    redis.get_players.return_value=[Player(player_id="p1", name="John")]
    redis.get_online_players.return_value=[Player(player_id="p1", name="John")]
    redis.set_presence.return_value = None
    return redis

def started_room() -> Room:
    return Room(
        room_id="1",
        owner_id="host-id",
        quiz_id="1",
        current_question_index=1,
        status=RoomStatus.STARTED
    )

def sent_types(websocket) -> list[str]:
    return [c.args[0]["type"] for c in websocket.send_json.call_args_list]

@pytest.fixture
def mock_websocket() -> MagicMock:
    ws = MagicMock()
    ws.accept = AsyncMock()
    ws.send_json = AsyncMock()
    ws.close = AsyncMock()
    ws.query_params = {}
    return ws

@pytest.fixture
def service(mock_manager: RoomManager, mock_redis: RedisClient) -> RoomWebSocketService:
    return RoomWebSocketService(mock_manager, mock_redis)

@pytest.mark.asyncio
async def test_initialize_session_as_host(service, mock_websocket):
    mock_websocket.query_params = {}

    session = await service._initialize_session(mock_websocket, "room1", None, "host-id", "John")

    assert isinstance(session, RoomSession)
    assert session.is_host is True
    mock_websocket.send_json.assert_called()

@pytest.mark.asyncio
async def test_handle_join_guest(service, mock_websocket):
    session = RoomSession(
        player_id="p1",
        role="player",
        username=None,
        user_payload=None
    )

    action = JoinAction(type="join", name="John")

    await service._handle_join("room1", session, action, mock_websocket)

    assert session.username == "John"
    service.redis.add_player_if_not_exists.assert_called_once()

@pytest.mark.asyncio
async def test_start_as_host(service, mock_websocket):
    session = RoomSession(
        player_id="host-id",
        role="host"
    )

    await service._handle_start(mock_websocket, "room1", session)

    service.manager.start_quiz.assert_called_once_with("room1")

@pytest.mark.asyncio
async def test_start_as_player_fails(service, mock_websocket):
    session = RoomSession(
        player_id="p1",
        role="player"
    )

    await service._handle_start(mock_websocket, "room1", session)

    mock_websocket.send_json.assert_called_with({
        "type": "error",
        "code": "FORBIDDEN",
        "message": "Only host can start the quiz"
    })

@pytest.mark.asyncio
async def test_handle_answer(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = Room(
        room_id="1",
        owner_id="host-id",
        quiz_id="1",
        current_question_index=2,
        status=RoomStatus.STARTED
    )

    session = RoomSession(
        player_id="p1",
        role="player",
        joined=True
    )
    action = AnswerAction(type="answer", answer="A")

    await service._handle_answer(mock_websocket, "room1", session, action)

    mock_redis.save_answer.assert_called_once_with(
        "room1",
        2,
        "p1",
        "A"
    )

@pytest.mark.asyncio
async def test_room_not_found(service, mock_websocket, mock_redis):
    mock_redis.get_room.return_value = None

    with pytest.raises(Exception):
        await service._initialize_session(mock_websocket, "room1", None, "host-id", "John")

    mock_websocket.close.assert_called_once()

@pytest.mark.asyncio
async def test_room_already_started_rejects_users_who_were_not_playing(service, mock_websocket, mock_redis):
    mock_redis.get_room.return_value = started_room()
    mock_redis.is_player.return_value = False

    with pytest.raises(Exception, match="Room already started"):
        await service._initialize_session(
            mock_websocket, "room1", AccessTokenPayload(sub="late-user"), "late-user", "Late"
        )

    mock_websocket.close.assert_called_once()

@pytest.mark.asyncio
async def test_finished_room_is_rejected(service, mock_websocket, mock_redis):
    room = started_room()
    room.status = RoomStatus.FINISHED
    mock_redis.get_room.return_value = room

    with pytest.raises(Exception, match="Room already started"):
        await service._initialize_session(mock_websocket, "room1", None, "guest-id", None)

    mock_websocket.close.assert_called_once()

@pytest.mark.asyncio
async def test_handle_answer_when_already_submitted_sends_error_message(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = Room(
        room_id="room1",
        owner_id="host-id",
        quiz_id="1",
        current_question_index=0,
        status=RoomStatus.STARTED
    )
    mock_redis.save_answer.return_value = SaveAnswerResult.ALREADY_SUBMITTED

    session = RoomSession(
        player_id="p1",
        role="player",
        joined=True
    )
    action = AnswerAction(type="answer", answer="A")

    await service._handle_answer(mock_websocket, "room1", session, action)

    mock_redis.save_answer.assert_called_once_with(
        "room1",
        0,
        "p1",
        "A"
    )

    mock_websocket.send_json.assert_called_once_with({
        "type": "error",
        "code": "ANSWER_ALREADY_SUBMITTED",
        "message": "You have already submitted an answer for this question"
    })

    mock_redis.publish_room_message.assert_not_called()

@pytest.mark.asyncio
async def test_handle_answer_when_question_closed_sends_error_message(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = Room(
        room_id="room1",
        owner_id="host-id",
        quiz_id="1",
        current_question_index=0,
        status=RoomStatus.STARTED
    )
    mock_redis.save_answer.return_value = SaveAnswerResult.QUESTION_CLOSED

    session = RoomSession(
        player_id="p1",
        role="player",
        joined=True
    )
    action = AnswerAction(type="answer", answer="A")

    await service._handle_answer(mock_websocket, "room1", session, action)

    mock_redis.save_answer.assert_called_once_with(
        "room1",
        0,
        "p1",
        "A"
    )

    mock_websocket.send_json.assert_called_once_with({
        "type": "error",
        "code": "QUESTION_CLOSED",
        "message": "The answers time has expired"
    })

    mock_redis.publish_room_message.assert_not_called()

@pytest.mark.asyncio
async def test_reconnecting_to_the_lobby_replaces_the_older_connection(service, mock_websocket, mock_redis):
    mock_redis.add_player_if_not_exists.return_value = False
    mock_redis.set_presence.return_value = "old-conn"

    session = await service._initialize_session(
        mock_websocket, "room1", AccessTokenPayload(sub="user-1"), "user-1", "John", "new-conn"
    )

    assert session.joined is True
    mock_redis.set_presence.assert_awaited_once_with("room1", "user-1", "new-conn")
    mock_redis.refresh_room_ttl.assert_awaited_once_with("room1")
    mock_redis.publish_room_message.assert_any_await(
        "room1",
        {"type": "session_replaced", "player_id": "user-1", "connection_id": "new-conn"},
    )
    mock_websocket.close.assert_not_called()

@pytest.mark.asyncio
async def test_first_connection_does_not_replace_anything(service, mock_websocket, mock_redis):
    await service._initialize_session(mock_websocket, "room1", None, "host-id", "John", "conn-1")

    published = [c.args[1]["type"] for c in mock_redis.publish_room_message.await_args_list]
    assert "session_replaced" not in published

@pytest.mark.asyncio
async def test_handle_connection_registers_the_socket_before_the_session(service, mock_websocket, mock_redis):
    mock_redis.retrieve_and_delete_ticket.return_value = WSTicket(
        player_id="user-1",
        username="User",
        user_payload=AccessTokenPayload(sub="user-1"),
        room_id="room1",
    )
    mock_websocket.iter_json = MagicMock(return_value=_empty_stream())

    await service.handle_connection(mock_websocket, "room1", "ticket-value")

    room_id_arg, player_id_arg, connection_id = service.manager.register_player_ws.await_args.args[1:]
    assert (room_id_arg, player_id_arg) == ("room1", "user-1")
    mock_redis.set_presence.assert_awaited_once_with("room1", "user-1", connection_id)
    service.manager.disconnect.assert_awaited_once_with(
        "room1", mock_websocket, is_host=False, server_restart=False
    )

@pytest.mark.parametrize("code, server_restart", [(1012, True), (1001, False)])
@pytest.mark.asyncio
async def test_handle_connection_flags_closes_caused_by_a_server_restart(
        service, mock_websocket, mock_redis, code, server_restart
):
    mock_redis.retrieve_and_delete_ticket.return_value = WSTicket(
        player_id="user-1",
        username="User",
        user_payload=AccessTokenPayload(sub="user-1"),
        room_id="room1",
    )
    mock_websocket.iter_json = MagicMock(side_effect=WebSocketDisconnect(code=code))

    await service.handle_connection(mock_websocket, "room1", "ticket-value")

    service.manager.disconnect.assert_awaited_once_with(
        "room1", mock_websocket, is_host=False, server_restart=server_restart
    )

@pytest.mark.asyncio
async def test_handle_connection_when_the_room_expires_while_joining(service, mock_websocket, mock_redis):
    mock_redis.retrieve_and_delete_ticket.return_value = WSTicket(
        player_id="user-1",
        username="User",
        user_payload=AccessTokenPayload(sub="user-1"),
        room_id="room1",
    )
    mock_redis.add_player_if_not_exists.side_effect = RoomExpiredError("room1")

    await service.handle_connection(mock_websocket, "room1", "ticket-value")

    mock_websocket.send_json.assert_awaited_with(
        {"type": "error", "code": "ROOM_NOT_FOUND", "message": "Room not found"}
    )
    mock_websocket.close.assert_awaited_once()
    service.manager.disconnect.assert_awaited_once()

async def _empty_stream():
    return
    yield

@pytest.mark.asyncio
async def test_handle_connection_when_ticket_invalid_or_expired__rejects_and_closes_socket(
    service, mock_websocket, mock_redis
):
    invalid_ticket = "invalid-or-expired-ticket"
    mock_redis.retrieve_and_delete_ticket.return_value = None

    await service.handle_connection(mock_websocket, "room1", invalid_ticket)

    mock_redis.retrieve_and_delete_ticket.assert_awaited_once_with(invalid_ticket)
    mock_websocket.close.assert_awaited_once()
    mock_websocket.accept.assert_not_called()

@pytest.mark.asyncio
async def test_handle_connection_rejects_ticket_for_another_room(
    service, mock_websocket, mock_redis
):
    mock_redis.retrieve_and_delete_ticket.return_value = WSTicket(
        player_id="user-1",
        username="User",
        user_payload=AccessTokenPayload(sub="user-1"),
        room_id="other-room",
    )

    await service.handle_connection(mock_websocket, "room1", "ticket-value")

    mock_redis.retrieve_and_delete_ticket.assert_awaited_once_with("ticket-value")
    mock_websocket.accept.assert_not_called()
    mock_websocket.close.assert_awaited_once()
    service.manager.connect.assert_not_awaited()
    service.manager.disconnect.assert_not_awaited()

@pytest.mark.asyncio
async def test_initialize_session_marks_host_as_joined(service, mock_websocket):
    session = await service._initialize_session(mock_websocket, "room1", None, "host-id", "John")

    assert session.joined is True

@pytest.mark.asyncio
async def test_initialize_session_does_not_mark_guest_as_joined(service, mock_redis, mock_websocket):
    session = await service._initialize_session(mock_websocket, "room1", None, "guest-id", None)

    assert session.joined is False
    mock_redis.add_player_if_not_exists.assert_not_called()

@pytest.mark.asyncio
async def test_handle_join_guest_marks_session_as_joined(service, mock_websocket):
    session = RoomSession(player_id="p1", role="player")

    await service._handle_join("room1", session, JoinAction(type="join", name="John"), mock_websocket)

    assert session.joined is True

@pytest.mark.asyncio
async def test_handle_join_twice_is_ignored(service, mock_redis, mock_websocket):
    session = RoomSession(player_id="p1", role="player")
    action = JoinAction(type="join", name="John")

    await service._handle_join("room1", session, action, mock_websocket)
    await service._handle_join("room1", session, action, mock_websocket)

    mock_redis.add_player_if_not_exists.assert_called_once()
    mock_websocket.close.assert_not_called()

@pytest.mark.asyncio
async def test_handle_join_after_start_is_rejected(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = Room(
        room_id="1",
        owner_id="host-id",
        quiz_id="1",
        current_question_index=0,
        status=RoomStatus.STARTED
    )
    session = RoomSession(player_id="p1", role="player")

    await service._handle_join("room1", session, JoinAction(type="join", name="John"), mock_websocket)

    assert session.joined is False
    assert session.username is None
    mock_redis.add_player_if_not_exists.assert_not_called()
    mock_websocket.send_json.assert_called_once_with({
        "type": "error",
        "code": "ROOM_ALREADY_STARTED",
        "message": "Room already started"
    })

@pytest.mark.asyncio
async def test_handle_join_in_a_missing_room_is_rejected(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = None
    session = RoomSession(player_id="p1", role="player")

    await service._handle_join("room1", session, JoinAction(type="join", name="John"), mock_websocket)

    assert session.joined is False
    mock_redis.add_player_if_not_exists.assert_not_called()
    mock_websocket.send_json.assert_called_once_with(
        {"type": "error", "code": "ROOM_NOT_FOUND", "message": "Room not found"}
    )

@pytest.mark.asyncio
async def test_handle_answer_from_guest_not_joined_is_rejected(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = Room(
        room_id="1",
        owner_id="host-id",
        quiz_id="1",
        current_question_index=0,
        status=RoomStatus.STARTED
    )
    session = RoomSession(player_id="p1", role="player")

    await service._handle_answer(mock_websocket, "room1", session, AnswerAction(type="answer", answer="A"))

    mock_redis.save_answer.assert_not_called()
    mock_redis.publish_room_message.assert_not_called()
    mock_websocket.send_json.assert_called_once_with({
        "type": "error",
        "code": "NOT_JOINED",
        "message": "You must join the room before answering"
    })

@pytest.mark.asyncio
async def test_handle_answer_when_player_not_in_roster_is_rejected(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = Room(
        room_id="1",
        owner_id="host-id",
        quiz_id="1",
        current_question_index=0,
        status=RoomStatus.STARTED
    )
    mock_redis.save_answer.return_value = SaveAnswerResult.NOT_IN_ROOM
    session = RoomSession(player_id="p1", role="player", joined=True)

    await service._handle_answer(mock_websocket, "room1", session, AnswerAction(type="answer", answer="A"))

    mock_redis.publish_room_message.assert_not_called()
    mock_websocket.send_json.assert_called_once_with({
        "type": "error",
        "code": "NOT_JOINED",
        "message": "You must join the room before answering"
    })


@pytest.mark.asyncio
async def test_handle_join_gives_the_guest_a_resume_token(service, mock_redis, mock_websocket):
    session = RoomSession(player_id="guest-1", role="player", connection_id="conn-1")

    await service._handle_join("room1", session, JoinAction(type="join", name="Guest"), mock_websocket)

    token = mock_redis.save_resume_token.await_args.args[1]
    assert len(token) >= 32
    mock_redis.save_resume_token.assert_awaited_once_with("room1", token, "guest-1")
    mock_websocket.send_json.assert_any_call({"type": "session", "resume_token": token})

@pytest.mark.asyncio
async def test_authenticated_player_resumes_a_started_game(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = started_room()
    mock_redis.is_player.return_value = True
    mock_redis.get_room_state.return_value = RoomState(
        status="STARTED", phase=EnginePhase.QUESTION_OPEN, current_question_index=1, phase_deadline=1010.0
    )
    mock_redis.get_questions.return_value = [
        Question(id="q1", question_text="Q1", options=["A", "B"], correct_option="A"),
        Question(id="q2", question_text="Q2", options=["A", "B"], correct_option="B"),
    ]
    mock_redis.get_server_time.return_value = 1004.0
    mock_redis.get_player_answer.return_value = "A"

    session = await service._initialize_session(
        mock_websocket, "room1", AccessTokenPayload(sub="user-1"), "user-1", "John", "conn-2"
    )

    assert session.joined is True
    assert sent_types(mock_websocket) == ["role", "game_state"]
    state = mock_websocket.send_json.call_args_list[1].args[0]
    assert state["phase"] == "QUESTION_OPEN"
    assert state["index"] == 1
    assert state["total"] == 2
    assert state["question"]["id"] == "q2"
    assert state["remaining_seconds"] == 6
    assert state["your_answer"] == "A"
    assert state["correct_answer"] is None
    assert state["players"] == ["John"]
    mock_redis.set_presence.assert_awaited_once_with("room1", "user-1", "conn-2")
    mock_redis.add_player_if_not_exists.assert_not_called()
    mock_redis.get_player_answer.assert_awaited_once_with("room1", 1, "user-1")

@pytest.mark.asyncio
async def test_game_state_during_leaderboard_reveals_answer_and_scores(service, mock_redis):
    mock_redis.get_room_state.return_value = RoomState(
        status="STARTED", phase=EnginePhase.LEADERBOARD, current_question_index=0, phase_deadline=1003.0
    )
    mock_redis.get_questions.return_value = [
        Question(id="q1", question_text="Q1", options=["A", "B"], correct_option="A"),
    ]
    mock_redis.get_server_time.return_value = 1000.0
    mock_redis.get_player_answer.return_value = None
    mock_redis.get_leaderboard.return_value = [LeaderboardEntry(player_id="p1", name="John", score=800)]

    state = await service._build_game_state("room1", "p1")

    assert state.correct_answer == "A"
    assert state.remaining_seconds == 3
    assert state.duration == 8
    assert [entry.model_dump() for entry in state.leaderboard] == [{"name": "John", "score": 800}]

@pytest.mark.asyncio
async def test_game_state_in_the_lobby_has_no_phase(service, mock_redis):
    mock_redis.get_room_state.return_value = RoomState(
        status="CREATED", phase=None, current_question_index=0, phase_deadline=None
    )
    mock_redis.get_questions.return_value = []

    state = await service._build_game_state("room1", "p1")

    assert state.phase is None
    assert state.question is None
    assert state.remaining_seconds == 0
    mock_redis.get_player_answer.assert_not_called()

@pytest.mark.asyncio
async def test_guest_connecting_to_a_started_game_waits_for_a_resume(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = started_room()

    session = await service._initialize_session(mock_websocket, "room1", None, "guest-new", None, "conn-1")

    assert session.joined is False
    assert sent_types(mock_websocket) == ["role"]
    mock_websocket.close.assert_not_called()

@pytest.mark.asyncio
async def test_guest_resumes_with_a_valid_token(service, mock_redis, mock_websocket):
    mock_redis.get_room.return_value = started_room()
    mock_redis.resolve_resume_token.return_value = "guest-old"
    mock_redis.get_player_name.return_value = "Guest"
    mock_redis.get_room_state.return_value = None
    mock_redis.get_questions.return_value = []
    session = RoomSession(player_id="guest-new", role="player", connection_id="conn-1")

    await service._handle_resume(mock_websocket, "room1", session, ResumeAction(type="resume", token="secret"))

    assert session.player_id == "guest-old"
    assert session.username == "Guest"
    assert session.joined is True
    mock_redis.resolve_resume_token.assert_awaited_once_with("room1", "secret")
    service.manager.register_player_ws.assert_awaited_once_with(mock_websocket, "room1", "guest-old", "conn-1")
    mock_redis.set_presence.assert_awaited_once_with("room1", "guest-old", "conn-1")
    assert sent_types(mock_websocket) == ["game_state"]

@pytest.mark.parametrize("player_id, name", [(None, None), ("guest-old", None)])
@pytest.mark.asyncio
async def test_guest_resume_with_an_unknown_token_fails(service, mock_redis, mock_websocket, player_id, name):
    mock_redis.get_room.return_value = started_room()
    mock_redis.resolve_resume_token.return_value = player_id
    mock_redis.get_player_name.return_value = name
    session = RoomSession(player_id="guest-new", role="player", connection_id="conn-1")

    await service._handle_resume(mock_websocket, "room1", session, ResumeAction(type="resume", token="bad"))

    assert session.joined is False
    assert session.player_id == "guest-new"
    mock_websocket.send_json.assert_called_once_with({
        "type": "error",
        "code": "RESUME_FAILED",
        "message": "Unable to resume your game session",
    })
    mock_redis.set_presence.assert_not_called()

@pytest.mark.asyncio
async def test_resume_is_ignored_once_joined(service, mock_redis, mock_websocket):
    session = RoomSession(player_id="p1", role="player", joined=True)

    await service._handle_resume(mock_websocket, "room1", session, ResumeAction(type="resume", token="x"))

    mock_redis.resolve_resume_token.assert_not_called()

@pytest.mark.asyncio
async def test_event_loop_routes_resume_actions(service, mock_websocket):
    async def stream():
        yield {"type": "resume", "token": "secret"}

    mock_websocket.iter_json = MagicMock(return_value=stream())
    service._handle_resume = AsyncMock()
    session = RoomSession(player_id="guest", role="player")

    await service._event_loop(mock_websocket, "room1", session)

    service._handle_resume.assert_awaited_once()
    assert service._handle_resume.await_args.args[3] == ResumeAction(type="resume", token="secret")
