import asyncio
import pytest
from unittest.mock import AsyncMock, MagicMock, create_autospec, patch
from fastapi import WebSocket
from app.services import room_manager as room_manager_module
from app.services.connection_manager import ConnectionManager
from app.services.redis.redis_client import RedisClient
from app.services.room_manager import RoomManager
from app.models.multiplayer import Player
from app.schemas.multiplayer import Room, RoomStatus

@pytest.fixture
def mock_redis():
    client = create_autospec(RedisClient, instance=True)
    client.try_start_room.return_value = True
    client.get_online_players.return_value=[Player(player_id="1", name="Player1"), Player(player_id="2", name="Player2")]
    client.remove_presence.return_value = True
    client.get_room.return_value = make_room(RoomStatus.CREATED)
    return client

def make_room(status: RoomStatus) -> Room:
    return Room(
        room_id="room_1",
        owner_id="owner-123",
        quiz_id="quiz-1",
        current_question_index=0,
        status=status,
    )

@pytest.fixture
def mock_websocket():
    return MagicMock(spec=WebSocket)

@pytest.fixture
def mock_connection_manager():
    manager = MagicMock(spec=ConnectionManager)
    manager.add_connection = AsyncMock()
    manager.remove_connection = AsyncMock(return_value=1)
    manager.broadcast_to_room = AsyncMock(return_value=[])
    return manager

@pytest.fixture
async def room_manager(mock_redis, mock_connection_manager):
    manager = RoomManager(redis_client=mock_redis, connection_manager=mock_connection_manager)
    yield manager
    await manager.stop()

@pytest.mark.asyncio
async def test_start_successfully(room_manager):
    await room_manager.start()

    assert room_manager._subscribe_task is not None
    assert isinstance(room_manager._subscribe_task, asyncio.Task)

@pytest.mark.asyncio
async def test_stop_cancels_subscribe_and_hands_engines_over(room_manager):
    await room_manager.start()
    room_manager._engines.stop = AsyncMock()

    await room_manager.stop()

    assert room_manager._subscribe_task.cancelled() is True
    room_manager._engines.stop.assert_awaited_once()

def subscribe_with(*outcomes):
    """Fakes subscribe_rooms: each outcome is raised (or returned) in turn, then it stays subscribed."""
    pending = list(outcomes)
    subscribed = asyncio.Event()

    async def subscribe_rooms(handler):
        if pending:
            outcome = pending.pop(0)
            if isinstance(outcome, Exception):
                raise outcome
            return
        subscribed.set()
        await asyncio.Event().wait()

    return subscribe_rooms, subscribed

@pytest.mark.asyncio
async def test_listener_subscribes_again_after_failures(room_manager, mock_redis):
    mock_redis.subscribe_rooms.side_effect, subscribed = subscribe_with(
        ConnectionError("dropped"), ConnectionError("still down")
    )

    with (
        patch.object(room_manager_module.config, "PUBSUB_RETRY_INTERVAL", 0.001),
        patch.object(room_manager_module, "logger") as logger,
    ):
        await room_manager.start()
        await asyncio.wait_for(subscribed.wait(), timeout=1)

    assert mock_redis.subscribe_rooms.await_count == 3
    assert not room_manager._subscribe_task.done()
    assert [c.kwargs["error"] for c in logger.warning.call_args_list] == ["dropped", "still down"]

@pytest.mark.asyncio
async def test_listener_subscribes_again_when_subscription_ends(room_manager, mock_redis):
    mock_redis.subscribe_rooms.side_effect, subscribed = subscribe_with(None)

    with (
        patch.object(room_manager_module.config, "PUBSUB_RETRY_INTERVAL", 0.001),
        patch.object(room_manager_module, "logger") as logger,
    ):
        await room_manager.start()
        await asyncio.wait_for(subscribed.wait(), timeout=1)

    assert mock_redis.subscribe_rooms.await_count == 2
    logger.warning.assert_called_once()

@pytest.mark.asyncio
async def test_stop_does_not_wait_for_the_next_retry(room_manager, mock_redis):
    mock_redis.subscribe_rooms.side_effect = ConnectionError("down")
    room_manager._engines.stop = AsyncMock()

    with patch.object(room_manager_module.config, "PUBSUB_RETRY_INTERVAL", 60):
        await room_manager.start()
        await asyncio.sleep(0.01)
        await asyncio.wait_for(room_manager.stop(), timeout=1)

    mock_redis.subscribe_rooms.assert_awaited_once()
    room_manager._engines.stop.assert_awaited_once()

@pytest.mark.asyncio
async def test_stop_hands_engines_over_even_if_listener_crashed(room_manager):
    async def crash():
        raise RuntimeError("listener bug")

    room_manager._listen_redis_pubsub = crash
    room_manager._engines.stop = AsyncMock()
    await room_manager.start()
    await asyncio.sleep(0.01)
    assert room_manager._subscribe_task.done()

    await room_manager.stop()

    room_manager._engines.stop.assert_awaited_once()

@pytest.mark.asyncio
async def test_connect_delegates_to_connection_manager(room_manager, mock_websocket, mock_connection_manager):
    await room_manager.connect("room_1", mock_websocket)

    mock_connection_manager.add_connection.assert_awaited_once_with("room_1", mock_websocket)

@pytest.mark.asyncio
async def test_register_player_ws_maps_socket_to_player(room_manager, mock_websocket):
    await room_manager.register_player_ws(mock_websocket, "room_1", "player_abc", "conn-1")

    session = room_manager._sockets[mock_websocket]
    assert (session.room_id, session.player_id, session.connection_id) == ("room_1", "player_abc", "conn-1")

@pytest.mark.asyncio
async def test_disconnect_in_lobby_removes_player_and_notifies(room_manager, mock_websocket, mock_connection_manager, mock_redis):
    await room_manager.register_player_ws(mock_websocket, "room_1", "player_123", "conn-1")

    await room_manager.disconnect("room_1", mock_websocket)

    assert mock_websocket not in room_manager._sockets
    mock_connection_manager.remove_connection.assert_awaited_once_with("room_1", mock_websocket)
    mock_redis.remove_presence.assert_awaited_once_with("room_1", "player_123", "conn-1")
    mock_redis.remove_player.assert_awaited_once_with("room_1", "player_123")
    mock_redis.publish_room_message.assert_awaited_once_with(
        "room_1",
        {"type": "player_left", "players": ["Player1", "Player2"]},
    )

@pytest.mark.asyncio
async def test_disconnect_owner_before_start_cancels_room_and_notifies(
    room_manager, mock_websocket, mock_connection_manager, mock_redis
):
    mock_redis.cancel_room_if_not_started.return_value = True
    await room_manager.register_player_ws(mock_websocket, "room_1", "owner-123", "conn-1")

    await room_manager.disconnect("room_1", mock_websocket, is_host=True)

    mock_redis.cancel_room_if_not_started.assert_awaited_once_with("room_1", "owner-123")
    mock_redis.publish_room_message.assert_awaited_once_with(
        "room_1",
        {
            "type": "room_cancelled",
            "code": "HOST_DISCONNECTED",
            "message": "The host left before the quiz started.",
        },
    )
    mock_redis.remove_player.assert_not_awaited()

@pytest.mark.asyncio
async def test_disconnect_after_start_keeps_player_and_score_for_a_reconnect(
    room_manager, mock_websocket, mock_redis
):
    mock_redis.get_room.return_value = make_room(RoomStatus.STARTED)
    await room_manager.register_player_ws(mock_websocket, "room_1", "owner-123", "conn-1")

    await room_manager.disconnect("room_1", mock_websocket, is_host=True)

    mock_redis.remove_presence.assert_awaited_once_with("room_1", "owner-123", "conn-1")
    mock_redis.cancel_room_if_not_started.assert_not_awaited()
    mock_redis.remove_player.assert_not_awaited()
    mock_redis.publish_room_message.assert_awaited_once_with(
        "room_1",
        {"type": "player_left", "players": ["Player1", "Player2"]},
    )

@pytest.mark.asyncio
async def test_disconnect_caused_by_a_server_restart_keeps_the_player_online(
    room_manager, mock_websocket, mock_connection_manager, mock_redis
):
    await room_manager.register_player_ws(mock_websocket, "room_1", "owner-123", "conn-1")

    await room_manager.disconnect("room_1", mock_websocket, is_host=True, server_restart=True)

    assert mock_websocket not in room_manager._sockets
    mock_connection_manager.remove_connection.assert_awaited_once_with("room_1", mock_websocket)
    mock_redis.remove_presence.assert_not_awaited()
    mock_redis.cancel_room_if_not_started.assert_not_awaited()
    mock_redis.remove_player.assert_not_awaited()
    mock_redis.publish_room_message.assert_not_awaited()

@pytest.mark.asyncio
async def test_disconnect_of_a_replaced_connection_changes_nothing(
    room_manager, mock_websocket, mock_redis
):
    mock_redis.remove_presence.return_value = False
    await room_manager.register_player_ws(mock_websocket, "room_1", "owner-123", "old-conn")

    await room_manager.disconnect("room_1", mock_websocket, is_host=True)

    mock_redis.cancel_room_if_not_started.assert_not_awaited()
    mock_redis.remove_player.assert_not_awaited()
    mock_redis.publish_room_message.assert_not_awaited()

@pytest.mark.asyncio
async def test_disconnect_without_registered_player_does_not_touch_redis_player_state(
    room_manager, mock_websocket, mock_redis
):
    await room_manager.disconnect("room_1", mock_websocket)

    mock_redis.remove_presence.assert_not_awaited()
    mock_redis.remove_player.assert_not_awaited()
    mock_redis.publish_room_message.assert_not_awaited()

@pytest.mark.asyncio
async def test_start_quiz_does_not_start_when_room_cannot_be_transitioned(room_manager):
    room_manager._redis.try_start_room.return_value = False
    room_manager._engines.launch = MagicMock()

    await room_manager.start_quiz("room_2")

    room_manager._engines.launch.assert_not_called()
    room_manager._redis.try_start_room.assert_awaited_once()
    assert room_manager._redis.try_start_room.await_args.args[0] == "room_2"

@pytest.mark.asyncio
async def test_start_quiz_success_launches_engine_with_the_lease_token(room_manager):
    room_manager._engines.launch = MagicMock()

    await room_manager.start_quiz("room_1")

    room_id, token = room_manager._redis.try_start_room.await_args.args
    assert room_id == "room_1"
    room_manager._engines.launch.assert_called_once_with("room_1", token)

@pytest.mark.asyncio
async def test_handle_answer_submitted_unblocks_when_all_players_answered(room_manager):
    room_id = "room_99"
    q_idx = 3
    event_key = f"{room_id}:{q_idx}"
    early_event = asyncio.Event()
    room_manager._answer_events[event_key] = early_event

    room_manager._redis.all_online_answered.return_value = True

    message = {"type": "answer_submitted", "current_question_index": q_idx}

    await room_manager._handle_inbound_pubsub_msg(room_id, message)

    assert early_event.is_set() is True

@pytest.mark.asyncio
async def test_handle_answer_submitted_does_not_unblock_when_answers_missing(room_manager):
    room_id = "room_100"
    q_idx = 1
    event_key = f"{room_id}:{q_idx}"
    early_event = asyncio.Event()
    room_manager._answer_events[event_key] = early_event

    room_manager._redis.all_online_answered.return_value = False

    message = {"type": "answer_submitted", "current_question_index": q_idx}

    await room_manager._handle_inbound_pubsub_msg(room_id, message)

    assert early_event.is_set() is False

@pytest.mark.asyncio
async def test_handle_pubsub_disconnects_stale_sockets(room_manager, mock_websocket):
    room_id = "room_1"
    message = {"type": "chat_message", "content": "Hello"}
    room_manager._connection_manager.broadcast_to_room.return_value = [mock_websocket]
    room_manager.disconnect = AsyncMock()

    await room_manager._handle_inbound_pubsub_msg(room_id, message)

    room_manager.disconnect.assert_awaited_once_with(room_id, mock_websocket)

@pytest.mark.asyncio
async def test_session_replaced_closes_only_the_older_local_sockets(room_manager):
    old_ws, new_ws, other_ws = (MagicMock(spec=WebSocket) for _ in range(3))
    for ws in (old_ws, new_ws, other_ws):
        ws.send_json = AsyncMock()
        ws.close = AsyncMock()
    await room_manager.register_player_ws(old_ws, "room_1", "p1", "old")
    await room_manager.register_player_ws(new_ws, "room_1", "p1", "new")
    await room_manager.register_player_ws(other_ws, "room_1", "p2", "other")

    await room_manager._handle_inbound_pubsub_msg(
        "room_1",
        {"type": "session_replaced", "player_id": "p1", "connection_id": "new"},
    )

    old_ws.send_json.assert_awaited_once_with({
        "type": "error",
        "code": "SESSION_REPLACED",
        "message": "You connected to this room from another tab or device",
    })
    old_ws.close.assert_awaited_once()
    new_ws.close.assert_not_awaited()
    other_ws.close.assert_not_awaited()
    room_manager._connection_manager.broadcast_to_room.assert_not_awaited()

@pytest.mark.asyncio
async def test_invalid_session_replaced_payload_is_ignored(room_manager):
    await room_manager._handle_inbound_pubsub_msg("room_1", {"type": "session_replaced"})

    room_manager._connection_manager.broadcast_to_room.assert_not_awaited()
