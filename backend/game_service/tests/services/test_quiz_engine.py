import asyncio
import pytest
from unittest.mock import AsyncMock, create_autospec, patch
from app.exception import EngineLeaseLostError, RoomExpiredError
from app.models.multiplayer import LeaderboardEntry, RoomState
from app.services import quiz_engine as quiz_engine_module
from app.services.quiz_engine import (
    QuizEngine,
    EMPTY_ROOM_GRACE,
    QUESTION_DURATION,
    ANSWER_REVEAL_DURATION,
    LEADERBOARD_DURATION,
)
from app.services.redis.redis_client import RedisClient
from app.schemas.multiplayer import EnginePhase, Question, RoomAnswer, RoomStatus
from app.schemas.websocket_messages import ErrorMessage

ROOM = "room_123"
TOKEN = "replica:1"
NOW = 1000.0


class FakeGame:
    """In-memory stand-in for the room state the Lua scripts keep in Redis."""
    def __init__(self, redis: AsyncMock):
        self.state = RoomState(status="STARTED", phase=None, current_question_index=0, phase_deadline=None)
        self.scores: dict[str, int] = {}
        redis.get_room_state.side_effect = self.get_room_state
        redis.advance_phase.side_effect = self.advance_phase
        redis.apply_scores.side_effect = self.apply_scores
        redis.finish_room.side_effect = self.finish_room

    async def get_room_state(self, room_id):
        return RoomState(**{slot: getattr(self.state, slot) for slot in RoomState.__slots__})

    async def advance_phase(self, room_id, token, phase, index, duration):
        self.state.phase = phase
        self.state.current_question_index = index
        self.state.phase_deadline = NOW + duration
        return self.state.phase_deadline

    async def apply_scores(self, room_id, token, index, points, reveal_duration):
        for player_id, value in points.items():
            self.scores[player_id] = self.scores.get(player_id, 0) + value
        self.state.phase = EnginePhase.REVEAL
        self.state.phase_deadline = NOW + reveal_duration
        return self.state.phase_deadline

    async def finish_room(self, room_id, token, status):
        self.state.status = status
        self.state.phase = EnginePhase.DONE


@pytest.fixture
def mock_redis():
    redis = create_autospec(RedisClient, instance=True)
    redis.get_server_time.return_value = NOW
    redis.get_question_start_timestamp.return_value = NOW
    redis.get_answers.return_value = {}
    redis.get_leaderboard.return_value = []
    redis.count_online.return_value = 2
    redis.all_online_answered.return_value = False
    return redis


@pytest.fixture
def game(mock_redis):
    return FakeGame(mock_redis)


@pytest.fixture
def questions(mock_redis):
    items = [
        Question(id="q1", question_text="Question 1", options=["A", "B", "C", "D"], correct_option="A"),
        Question(id="q2", question_text="Question 2", options=["A", "B", "C", "D"], correct_option="B"),
    ]
    mock_redis.get_questions.return_value = items
    return items


@pytest.fixture
def events_map():
    return {}


def make_engine(mock_redis, events_map, resumed=False):
    return QuizEngine(ROOM, mock_redis, events_map, TOKEN, resumed=resumed)


def published_types(mock_redis):
    return [c.args[1]["type"] for c in mock_redis.publish_room_message.await_args_list]


async def no_wait(awaitable, timeout):
    """Stands in for asyncio.wait_for: the timeout expires at once."""
    awaitable.close()
    raise asyncio.TimeoutError


@pytest.fixture(autouse=True)
def instant_time():
    """Deadlines are honored through sleeps and timeouts: make them instant."""
    with patch.object(quiz_engine_module.asyncio, "sleep", new_callable=AsyncMock) as sleep, \
         patch.object(quiz_engine_module.asyncio, "wait_for", side_effect=no_wait):
        yield sleep


@pytest.mark.parametrize("no_questions", [None, []])
async def test_run_ends_in_error_when_room_has_no_questions(mock_redis, game, events_map, no_questions):
    mock_redis.get_questions.return_value = no_questions

    await make_engine(mock_redis, events_map).run()

    mock_redis.finish_room.assert_awaited_once_with(ROOM, TOKEN, RoomStatus.ERROR)
    mock_redis.publish_room_message.assert_awaited_once_with(
        ROOM,
        ErrorMessage(
            code="ROOM_NO_QUESTIONS",
            message="The room cannot start because it has no questions.",
        ).model_dump(),
    )


async def test_complete_game(mock_redis, game, questions, events_map):
    await make_engine(mock_redis, events_map).run()

    assert published_types(mock_redis) == [
        "question", "answer_result", "leaderboard",
        "question", "answer_result", "leaderboard",
    ]
    assert game.state.status == RoomStatus.FINISHED

    first_question = mock_redis.publish_room_message.await_args_list[0].args[1]
    assert first_question["index"] == 0
    assert first_question["duration"] == QUESTION_DURATION
    assert first_question["remaining_seconds"] == QUESTION_DURATION

    leaderboards = [
        c.args[1] for c in mock_redis.publish_room_message.await_args_list
        if c.args[1]["type"] == "leaderboard"
    ]
    assert [lb["final"] for lb in leaderboards] == [False, True]

    phases = [c.args[2] for c in mock_redis.advance_phase.await_args_list]
    assert phases == [EnginePhase.QUESTION_OPEN, EnginePhase.LEADERBOARD, EnginePhase.QUESTION_OPEN]


async def test_scores_with_linear_decay(mock_redis, game, questions, events_map):
    mock_redis.get_answers.return_value = {
        "p1": RoomAnswer(answer="A", timestamp=NOW),
        "p2": RoomAnswer(answer="A", timestamp=NOW + 14),
        "p3": RoomAnswer(answer="B", timestamp=NOW + 1),
    }
    game.state.phase = EnginePhase.QUESTION_OPEN
    game.state.phase_deadline = NOW

    engine = make_engine(mock_redis, events_map)
    await engine._step(questions)

    mock_redis.apply_scores.assert_awaited_once_with(
        ROOM, TOKEN, 0, {"p1": 1000, "p2": 200}, ANSWER_REVEAL_DURATION
    )


async def test_resume_mid_question_waits_only_for_the_remaining_time(
        mock_redis, game, questions, events_map
):
    game.state.phase = EnginePhase.QUESTION_OPEN
    game.state.phase_deadline = NOW + 6
    engine = make_engine(mock_redis, events_map, resumed=True)

    with patch.object(quiz_engine_module.asyncio, "wait_for", new_callable=AsyncMock) as wait_for:
        wait_for.side_effect = no_wait
        await engine._republish_current_phase(await game.get_room_state(ROOM), questions)
        await engine._step(questions)

    assert wait_for.await_args.kwargs["timeout"] == 6
    replayed = mock_redis.publish_room_message.await_args_list[0].args[1]
    assert replayed["type"] == "question"
    assert replayed["remaining_seconds"] == 6
    assert game.state.phase == EnginePhase.REVEAL


async def test_resume_republishes_reveal_and_leaderboard(mock_redis, game, questions, events_map):
    engine = make_engine(mock_redis, events_map, resumed=True)

    game.state.phase = EnginePhase.REVEAL
    await engine._republish_current_phase(await game.get_room_state(ROOM), questions)

    game.state.phase = EnginePhase.LEADERBOARD
    game.state.phase_deadline = NOW + 3
    await engine._republish_current_phase(await game.get_room_state(ROOM), questions)

    messages = [c.args[1] for c in mock_redis.publish_room_message.await_args_list]
    assert messages[0] == {"type": "answer_result", "correct_answer": "A"}
    assert messages[1]["type"] == "leaderboard"
    assert messages[1]["show_for"] == 3


async def test_resume_continues_until_the_end(mock_redis, game, questions, events_map, instant_time):
    game.state.phase = EnginePhase.LEADERBOARD
    game.state.phase_deadline = NOW + 2

    await make_engine(mock_redis, events_map, resumed=True).run()

    instant_time.assert_any_await(2)
    assert published_types(mock_redis) == [
        "leaderboard",
        "question", "answer_result", "leaderboard",
    ]
    assert game.state.status == RoomStatus.FINISHED


async def test_resume_of_a_finished_room_does_nothing(mock_redis, game, questions, events_map):
    game.state.status = RoomStatus.FINISHED
    game.state.phase = EnginePhase.DONE

    await make_engine(mock_redis, events_map, resumed=True).run()

    mock_redis.publish_room_message.assert_not_awaited()
    mock_redis.advance_phase.assert_not_awaited()


async def test_question_closes_at_once_when_everyone_already_answered(
        mock_redis, game, questions, events_map
):
    mock_redis.all_online_answered.return_value = True
    engine = make_engine(mock_redis, events_map)

    with patch.object(quiz_engine_module.asyncio, "wait_for", new_callable=AsyncMock) as wait_for:
        await engine._wait_for_answers_or_deadline(0, NOW + 10)

    wait_for.assert_not_awaited()
    assert f"{ROOM}:0" not in events_map


async def test_wait_for_answers_exits_on_event_signal(mock_redis, events_map):
    engine = make_engine(mock_redis, events_map)
    event_key = f"{ROOM}:5"
    events_map.setdefault(event_key, asyncio.Event()).set()

    with patch.object(quiz_engine_module.asyncio, "wait_for", new=asyncio.wait_for):
        await engine._wait_for_answers_or_deadline(5, NOW + 10)

    assert event_key not in events_map


async def test_wait_returns_immediately_when_the_deadline_passed(mock_redis, events_map):
    engine = make_engine(mock_redis, events_map)

    with patch.object(quiz_engine_module.asyncio, "wait_for", new_callable=AsyncMock) as wait_for:
        await engine._wait_for_answers_or_deadline(0, NOW - 1)

    wait_for.assert_not_awaited()


async def test_lost_lease_stops_the_engine_without_touching_the_status(
        mock_redis, game, questions, events_map
):
    mock_redis.advance_phase.side_effect = EngineLeaseLostError(ROOM)

    with pytest.raises(EngineLeaseLostError):
        await make_engine(mock_redis, events_map).run()

    mock_redis.finish_room.assert_not_awaited()
    mock_redis.publish_room_message.assert_not_awaited()


async def test_leaderboard_lists_top_players(mock_redis, events_map):
    mock_redis.get_leaderboard.return_value = [LeaderboardEntry(player_id="p1", name="John", score=900)]

    await make_engine(mock_redis, events_map)._publish_leaderboard(final=False, show_for=LEADERBOARD_DURATION)

    mock_redis.publish_room_message.assert_awaited_once_with(
        ROOM,
        {
            "type": "leaderboard",
            "final": False,
            "leaderboard": [{"name": "John", "score": 900}],
            "show_for": LEADERBOARD_DURATION,
        },
    )


async def test_game_is_cancelled_once_nobody_is_connected_for_the_grace_period(
        mock_redis, game, questions, events_map
):
    mock_redis.count_online.return_value = 0
    engine = make_engine(mock_redis, events_map)
    loop_time = [100.0]

    with patch.object(asyncio.get_running_loop(), "time", side_effect=lambda: loop_time[0]):
        assert await engine._step(questions) is True
        loop_time[0] += EMPTY_ROOM_GRACE
        assert await engine._step(questions) is False

    assert game.state.status == RoomStatus.CANCELLED


async def test_reconnecting_players_reset_the_empty_room_timer(mock_redis, game, questions, events_map):
    engine = make_engine(mock_redis, events_map)
    loop_time = [100.0]

    with patch.object(asyncio.get_running_loop(), "time", side_effect=lambda: loop_time[0]):
        mock_redis.count_online.return_value = 0
        await engine._step(questions)
        mock_redis.count_online.return_value = 1
        await engine._step(questions)
        loop_time[0] += EMPTY_ROOM_GRACE
        mock_redis.count_online.return_value = 0
        assert await engine._step(questions) is True

    assert game.state.status == RoomStatus.STARTED


async def test_every_step_of_a_running_game_restarts_the_room_ttl(mock_redis, game, questions, events_map):
    engine = make_engine(mock_redis, events_map)

    steps = 0
    while await engine._step(questions):
        steps += 1

    # The last call finds the game finished and must not extend it.
    assert game.state.status == RoomStatus.FINISHED
    assert mock_redis.refresh_room_ttl.await_count == steps


async def test_engine_stops_when_the_room_disappears(mock_redis, game, questions, events_map):
    mock_redis.get_room_state.side_effect = None
    mock_redis.get_room_state.return_value = None

    with pytest.raises(RoomExpiredError):
        await make_engine(mock_redis, events_map).run()

    mock_redis.advance_phase.assert_not_awaited()
    mock_redis.publish_room_message.assert_not_awaited()
