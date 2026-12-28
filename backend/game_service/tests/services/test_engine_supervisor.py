import asyncio
import pytest
from unittest.mock import create_autospec, patch
from app.exception import EngineLeaseLostError, RoomExpiredError
from app.models.multiplayer import ClaimResult
from app.services import engine_supervisor as supervisor_module
from app.services.engine_supervisor import EngineSupervisor
from app.services.redis.redis_client import RedisClient

ROOM = "room_1"
TOKEN = "replica:1"


@pytest.fixture
def mock_redis():
    redis = create_autospec(RedisClient, instance=True)
    redis.renew_engine.return_value = True
    return redis


@pytest.fixture
def supervisor(mock_redis):
    return EngineSupervisor(mock_redis, {})


@pytest.fixture
def engine_run():
    """Replaces QuizEngine.run; tests set its behavior through side_effect."""
    with patch.object(supervisor_module.QuizEngine, "run", autospec=True) as run:
        yield run


@pytest.fixture
def fast_heartbeat():
    with patch.object(supervisor_module.config, "ENGINE_RENEW_INTERVAL", 0.001):
        yield


async def block_forever(*args, **kwargs):
    await asyncio.Event().wait()


def test_new_token_is_unique_and_names_the_replica():
    first, second = EngineSupervisor.new_token(), EngineSupervisor.new_token()

    assert first != second
    assert first.startswith(f"{supervisor_module.config.INSTANCE_ID}:")


async def test_launch_runs_the_engine_and_forgets_it_when_done(supervisor, engine_run):
    supervisor.launch(ROOM, TOKEN, resumed=True)
    assert supervisor.is_running(ROOM)

    await supervisor._tasks[ROOM]

    engine = engine_run.await_args.args[0]
    assert engine._token == TOKEN
    assert engine._resumed is True
    assert not supervisor.is_running(ROOM)


async def test_launch_ignores_a_room_already_running(supervisor, engine_run):
    engine_run.side_effect = block_forever
    supervisor.launch(ROOM, TOKEN)
    task = supervisor._tasks[ROOM]

    supervisor.launch(ROOM, "replica:2")

    assert supervisor._tasks[ROOM] is task
    assert supervisor._tokens[ROOM] == TOKEN
    await supervisor.stop()


async def test_engine_crash_releases_the_lease_as_a_failure(supervisor, engine_run, mock_redis):
    engine_run.side_effect = RuntimeError("boom")

    supervisor.launch(ROOM, TOKEN)
    await supervisor._tasks[ROOM]

    mock_redis.release_engine.assert_awaited_once_with(ROOM, TOKEN, failed=True)
    assert not supervisor.is_running(ROOM)


async def test_lost_lease_is_not_a_failure(supervisor, engine_run, mock_redis):
    engine_run.side_effect = EngineLeaseLostError(ROOM)

    supervisor.launch(ROOM, TOKEN)
    await supervisor._tasks[ROOM]

    mock_redis.release_engine.assert_not_awaited()


async def test_expired_room_releases_the_lease_without_counting_a_failure(supervisor, engine_run, mock_redis):
    engine_run.side_effect = RoomExpiredError(ROOM)

    supervisor.launch(ROOM, TOKEN)
    await supervisor._tasks[ROOM]

    mock_redis.release_engine.assert_awaited_once_with(ROOM, TOKEN, failed=False)
    assert not supervisor.is_running(ROOM)


async def test_heartbeat_renews_the_lease(supervisor, engine_run, mock_redis, fast_heartbeat):
    engine_run.side_effect = block_forever
    supervisor.launch(ROOM, TOKEN)

    for _ in range(50):
        await asyncio.sleep(0.002)
        if mock_redis.renew_engine.await_count >= 2:
            break

    mock_redis.renew_engine.assert_awaited_with(ROOM, TOKEN)
    assert supervisor.is_running(ROOM)
    await supervisor.stop()


async def test_heartbeat_survives_redis_errors(supervisor, engine_run, mock_redis, fast_heartbeat):
    engine_run.side_effect = block_forever
    mock_redis.renew_engine.side_effect = [ConnectionError("down"), True, True, True, True]
    supervisor.launch(ROOM, TOKEN)

    for _ in range(50):
        await asyncio.sleep(0.002)
        if mock_redis.renew_engine.await_count >= 3:
            break

    assert supervisor.is_running(ROOM)
    await supervisor.stop()


async def test_heartbeat_stops_the_engine_when_the_lease_is_taken_over(
        supervisor, engine_run, mock_redis, fast_heartbeat
):
    engine_run.side_effect = block_forever
    mock_redis.renew_engine.return_value = False
    supervisor.launch(ROOM, TOKEN)
    task = supervisor._tasks[ROOM]

    with pytest.raises(asyncio.CancelledError):
        await asyncio.wait_for(task, timeout=1)

    assert not supervisor.is_running(ROOM)
    mock_redis.release_engine.assert_not_awaited()


async def test_stop_releases_leases_without_ending_the_games(supervisor, engine_run, mock_redis):
    engine_run.side_effect = block_forever
    supervisor.launch(ROOM, TOKEN)
    supervisor.launch("room_2", "replica:2")
    await asyncio.sleep(0)

    await supervisor.stop()

    mock_redis.release_engine.assert_any_await(ROOM, TOKEN)
    mock_redis.release_engine.assert_any_await("room_2", "replica:2")
    mock_redis.finish_room.assert_not_awaited()
    assert not supervisor.is_running(ROOM)


async def test_takes_over_a_room_whose_lease_expired(supervisor, engine_run, mock_redis):
    engine_run.side_effect = block_forever
    mock_redis.get_active_rooms.return_value = {ROOM}
    mock_redis.claim_engine.return_value = ClaimResult.CLAIMED

    await supervisor.take_over_orphaned_rooms()

    token = mock_redis.claim_engine.await_args.args[1]
    assert supervisor.is_running(ROOM)
    assert supervisor._tokens[ROOM] == token
    await asyncio.sleep(0)
    assert engine_run.await_args.args[0]._resumed is True
    await supervisor.stop()


async def test_does_not_claim_rooms_it_already_runs(supervisor, engine_run, mock_redis):
    engine_run.side_effect = block_forever
    supervisor.launch(ROOM, TOKEN)
    mock_redis.get_active_rooms.return_value = {ROOM}

    await supervisor.take_over_orphaned_rooms()

    mock_redis.claim_engine.assert_not_awaited()
    await supervisor.stop()


async def test_leaves_rooms_with_a_live_owner_alone(supervisor, mock_redis):
    mock_redis.get_active_rooms.return_value = {ROOM}
    mock_redis.claim_engine.return_value = ClaimResult.NOT_CLAIMED

    await supervisor.take_over_orphaned_rooms()

    assert not supervisor.is_running(ROOM)
    mock_redis.publish_room_message.assert_not_awaited()


@pytest.mark.parametrize("result", [ClaimResult.ABORTED_FAILURES, ClaimResult.ABORTED_STALE])
async def test_notifies_players_when_the_game_is_aborted(supervisor, mock_redis, result):
    mock_redis.get_active_rooms.return_value = {ROOM}
    mock_redis.claim_engine.return_value = result

    await supervisor.take_over_orphaned_rooms()

    assert not supervisor.is_running(ROOM)
    mock_redis.publish_room_message.assert_awaited_once_with(
        ROOM,
        {
            "type": "room_cancelled",
            "code": "GAME_ABORTED",
            "message": "The game was interrupted by a server error.",
        },
    )


async def test_notifies_players_when_the_room_expired(supervisor, mock_redis):
    mock_redis.get_active_rooms.return_value = {ROOM}
    mock_redis.claim_engine.return_value = ClaimResult.ABORTED_EXPIRED

    await supervisor.take_over_orphaned_rooms()

    assert not supervisor.is_running(ROOM)
    mock_redis.publish_room_message.assert_awaited_once_with(
        ROOM,
        {"type": "room_cancelled", "code": "ROOM_EXPIRED", "message": "This room has expired."},
    )


async def test_watchdog_polls_until_stopped_and_survives_errors(supervisor, mock_redis):
    mock_redis.get_active_rooms.side_effect = [ConnectionError("down"), set(), set(), set()]

    with patch.object(supervisor_module.config, "FAILOVER_POLL_INTERVAL", 0.001):
        await supervisor.start()
        for _ in range(50):
            await asyncio.sleep(0.002)
            if mock_redis.get_active_rooms.await_count >= 2:
                break
        await supervisor.stop()

    assert mock_redis.get_active_rooms.await_count >= 2
    assert supervisor._watchdog_task is None
