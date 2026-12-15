import asyncio
import pytest
from unittest.mock import create_autospec, patch
from app.exception import EngineLeaseLostError
from app.schemas.multiplayer import RoomStatus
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


async def test_cancel_ends_the_game_as_cancelled(supervisor, engine_run, mock_redis):
    engine_run.side_effect = block_forever
    supervisor.launch(ROOM, TOKEN)
    await asyncio.sleep(0)

    await supervisor.cancel(ROOM)

    mock_redis.finish_room.assert_awaited_once_with(ROOM, TOKEN, RoomStatus.CANCELLED)
    assert not supervisor.is_running(ROOM)


async def test_cancel_of_an_unknown_room_does_nothing(supervisor, mock_redis):
    await supervisor.cancel("missing")

    mock_redis.finish_room.assert_not_awaited()
