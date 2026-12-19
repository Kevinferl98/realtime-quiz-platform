"""Runs the Lua scripts against an in-memory Redis (fakeredis + lupa) to check their real behavior."""
import pytest
import fakeredis
from app.exception import EngineLeaseLostError
from app.models.multiplayer import ClaimResult, SaveAnswerResult
from app.schemas.multiplayer import EnginePhase, Question, RoomStatus
from app.services.redis import redis_client as redis_client_module
from app.services.redis.redis_client import RedisClient
from app.services.redis.keys import RedisKeys

ROOM = "r1"
TOKEN = "replica-a:1"
OTHER = "replica-b:1"


@pytest.fixture
async def client(monkeypatch):
    fake = fakeredis.FakeAsyncRedis(decode_responses=True)
    monkeypatch.setattr(
        redis_client_module.redis.Redis,
        "from_url",
        lambda *args, **kwargs: fake,
    )
    instance = RedisClient()
    await instance.create_room(
        ROOM,
        owner_id="owner",
        quiz_id="quiz",
        questions=[Question(id="q1", question_text="?", options=["A", "B"], correct_option="A")],
    )
    yield instance
    await fake.aclose()


async def start(client: RedisClient, token: str = TOKEN) -> None:
    """Puts the room in the state the start script leaves it in, holding the lease."""
    await client.redis.hset(RedisKeys.room(ROOM), "status", "STARTED")
    await client.redis.set(RedisKeys.engine(ROOM), token, px=5000)
    await client.redis.sadd(RedisKeys.active_rooms(), ROOM)


async def test_create_room_initializes_engine_fields(client):
    room = await client.redis.hgetall(RedisKeys.room(ROOM))

    assert room["last_scored_index"] == "-1"
    assert room["engine_failures"] == "0"


async def test_claim_engine_takes_over_an_expired_lease(client):
    await start(client)
    await client.redis.delete(RedisKeys.engine(ROOM))

    assert await client.claim_engine(ROOM, OTHER) == ClaimResult.CLAIMED
    assert await client.redis.get(RedisKeys.engine(ROOM)) == OTHER
    assert await client.redis.pttl(RedisKeys.engine(ROOM)) > 0


async def test_claim_engine_leaves_a_live_lease_alone(client):
    await start(client)

    assert await client.claim_engine(ROOM, OTHER) == ClaimResult.NOT_CLAIMED
    assert await client.redis.get(RedisKeys.engine(ROOM)) == TOKEN


async def test_claim_engine_forgets_rooms_that_are_no_longer_started(client):
    await client.redis.sadd(RedisKeys.active_rooms(), ROOM)

    assert await client.claim_engine(ROOM, OTHER) == ClaimResult.NOT_CLAIMED
    assert await client.get_active_rooms() == set()


async def test_claim_engine_aborts_after_too_many_failures(client):
    await start(client)
    for _ in range(redis_client_module.config.MAX_ENGINE_FAILURES):
        await client.redis.set(RedisKeys.engine(ROOM), TOKEN)
        assert await client.release_engine(ROOM, TOKEN, failed=True)

    assert await client.claim_engine(ROOM, OTHER) == ClaimResult.ABORTED_FAILURES

    state = await client.get_room_state(ROOM)
    assert state.status == RoomStatus.ERROR
    assert state.phase == EnginePhase.DONE
    assert await client.get_active_rooms() == set()


async def test_claim_engine_aborts_a_stale_game(client):
    await start(client)
    await client.redis.delete(RedisKeys.engine(ROOM))
    now = await client.get_server_time()
    await client.redis.hset(RedisKeys.room(ROOM), "phase_deadline", now - 3600)

    assert await client.claim_engine(ROOM, OTHER) == ClaimResult.ABORTED_STALE
    assert (await client.get_room_state(ROOM)).status == RoomStatus.ERROR


async def test_renew_and_release_only_work_for_the_owner(client):
    await start(client)

    assert await client.renew_engine(ROOM, OTHER) is False
    assert await client.release_engine(ROOM, OTHER) is False
    assert await client.renew_engine(ROOM, TOKEN) is True
    assert await client.release_engine(ROOM, TOKEN) is True
    assert await client.redis.exists(RedisKeys.engine(ROOM)) == 0
    assert (await client.redis.hget(RedisKeys.room(ROOM), "engine_failures")) == "0"


async def test_advance_phase_opens_a_question_with_a_deadline(client):
    await start(client)
    await client.redis.hset(RedisKeys.answers(ROOM, 0), "p1", "{}")
    now = await client.get_server_time()

    deadline = await client.advance_phase(ROOM, TOKEN, EnginePhase.QUESTION_OPEN, 1, 15)

    assert deadline == pytest.approx(now + 15, abs=1)
    room = await client.redis.hgetall(RedisKeys.room(ROOM))
    assert room["phase"] == "QUESTION_OPEN"
    assert room["current_question_index"] == "1"
    assert room["question_state"] == "OPEN"
    assert float(room["question_start_timestamp"]) == pytest.approx(now, abs=1)
    assert await client.redis.exists(RedisKeys.answers(ROOM, 0)) == 0


async def test_advance_phase_is_fenced(client):
    await start(client)

    with pytest.raises(EngineLeaseLostError):
        await client.advance_phase(ROOM, OTHER, EnginePhase.QUESTION_OPEN, 0, 15)

    assert await client.redis.hget(RedisKeys.room(ROOM), "phase") is None


async def test_apply_scores_awards_points_only_once(client):
    await start(client)
    await client.redis.hset(RedisKeys.players(ROOM), "p1", "John")

    await client.apply_scores(ROOM, TOKEN, 0, {"p1": 700}, 4)
    deadline = await client.apply_scores(ROOM, TOKEN, 0, {"p1": 700}, 4)

    assert await client.redis.zscore(RedisKeys.scores(ROOM), "p1") == 700
    assert deadline > await client.get_server_time()
    room = await client.redis.hgetall(RedisKeys.room(ROOM))
    assert room["phase"] == "REVEAL"
    assert room["question_state"] == "CLOSED"
    assert room["last_scored_index"] == "0"


async def test_apply_scores_is_fenced(client):
    await start(client)

    with pytest.raises(EngineLeaseLostError):
        await client.apply_scores(ROOM, OTHER, 0, {"p1": 700}, 4)

    assert await client.redis.zscore(RedisKeys.scores(ROOM), "p1") is None


async def test_finish_room_sets_status_and_drops_the_lease(client):
    await start(client)

    await client.finish_room(ROOM, TOKEN, RoomStatus.FINISHED)

    state = await client.get_room_state(ROOM)
    assert state.status == RoomStatus.FINISHED
    assert state.phase == EnginePhase.DONE
    assert await client.redis.exists(RedisKeys.engine(ROOM)) == 0
    assert await client.get_active_rooms() == set()


async def test_finish_room_is_fenced(client):
    await start(client)

    with pytest.raises(EngineLeaseLostError):
        await client.finish_room(ROOM, OTHER, RoomStatus.FINISHED)

    assert (await client.get_room_state(ROOM)).status == RoomStatus.STARTED


async def test_save_answer_rejects_answers_after_the_deadline(client):
    await start(client)
    await client.redis.hset(RedisKeys.players(ROOM), "p1", "John")
    await client.advance_phase(ROOM, TOKEN, EnginePhase.QUESTION_OPEN, 0, 15)

    assert await client.save_answer(ROOM, 0, "p1", "A") == SaveAnswerResult.SAVED

    await client.redis.hset(RedisKeys.players(ROOM), "p2", "Jane")
    await client.redis.hset(RedisKeys.room(ROOM), "phase_deadline", await client.get_server_time() - 1)

    assert await client.save_answer(ROOM, 0, "p2", "A") == SaveAnswerResult.QUESTION_CLOSED


async def test_get_room_state_of_a_missing_room(client):
    assert await client.get_room_state("missing") is None


async def test_presence_newest_connection_wins(client):
    assert await client.set_presence(ROOM, "p1", "conn-1") is None
    assert await client.set_presence(ROOM, "p1", "conn-2") == "conn-1"
    assert await client.redis.ttl(RedisKeys.online(ROOM)) > 0

    # The replaced socket closing must not take the player offline.
    assert await client.remove_presence(ROOM, "p1", "conn-1") is False
    assert await client.count_online(ROOM) == 1

    assert await client.remove_presence(ROOM, "p1", "conn-2") is True
    assert await client.count_online(ROOM) == 0


async def test_online_players_are_roster_players_with_a_connection(client):
    await client.redis.hset(RedisKeys.players(ROOM), mapping={"p1": "John", "p2": "Jane"})
    await client.set_presence(ROOM, "p2", "conn")

    assert [p.player_id for p in await client.get_online_players(ROOM)] == ["p2"]
    assert await client.is_player(ROOM, "p1") is True
    assert await client.is_player(ROOM, "ghost") is False
    assert await client.is_player(ROOM, "__room_meta__") is False
    assert await client.get_player_name(ROOM, "p1") == "John"
    assert await client.get_player_name(ROOM, "__room_meta__") is None


async def test_resume_tokens_are_stored_hashed(client):
    await client.save_resume_token(ROOM, "secret-token", "guest-1")

    stored = await client.redis.hgetall(RedisKeys.resume_tokens(ROOM))
    assert "secret-token" not in stored
    assert list(stored.values()) == ["guest-1"]
    assert await client.redis.ttl(RedisKeys.resume_tokens(ROOM)) > 0
    assert await client.resolve_resume_token(ROOM, "secret-token") == "guest-1"
    assert await client.resolve_resume_token(ROOM, "wrong") is None


async def test_player_answer_survives_until_the_next_question(client):
    await start(client)
    await client.redis.hset(RedisKeys.players(ROOM), "p1", "John")
    await client.advance_phase(ROOM, TOKEN, EnginePhase.QUESTION_OPEN, 0, 15)
    await client.save_answer(ROOM, 0, "p1", "B")
    await client.get_answers(ROOM, 0)
    await client.apply_scores(ROOM, TOKEN, 0, {}, 4)

    assert await client.get_player_answer(ROOM, 0, "p1") == "B"
    assert await client.get_player_answer(ROOM, 0, "p2") is None

    await client.advance_phase(ROOM, TOKEN, EnginePhase.QUESTION_OPEN, 1, 15)

    assert await client.get_player_answer(ROOM, 0, "p1") is None


async def test_all_online_answered_compares_players_not_counts(client):
    assert await client.all_online_answered(ROOM, 0) is False

    await client.set_presence(ROOM, "p1", "c1")
    await client.set_presence(ROOM, "p2", "c2")
    # p3 answered, then went offline: it must not count for p2.
    await client.redis.hset(RedisKeys.answers(ROOM, 0), mapping={"p1": "{}", "p3": "{}"})

    assert await client.all_online_answered(ROOM, 0) is False

    await client.redis.hset(RedisKeys.answers(ROOM, 0), "p2", "{}")

    assert await client.all_online_answered(ROOM, 0) is True
