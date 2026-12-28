import asyncio
from typing import Dict
from app.exception import RoomExpiredError
from app.services.redis.redis_client import RedisClient
from my_observability import get_logger
from app.models.multiplayer import RoomState
from app.schemas.multiplayer import Question, RoomStatus, EnginePhase
from app.schemas.websocket_messages import (
    QuestionMessage,
    AnswerResultMessage,
    LeaderboardEntry,
    LeaderboardMessage,
    ErrorMessage,
)

logger = get_logger(__name__)

QUESTION_DURATION = 15
LEADERBOARD_DURATION = 8
ANSWER_REVEAL_DURATION = 4

# A game nobody is connected to anymore is cancelled after this many seconds.
EMPTY_ROOM_GRACE = 30

MAX_POINTS = 1000
MIN_POINTS = 200


class QuizEngine:
    """Drives a quiz room through its phases as a state machine persisted in Redis.

    Every transition is a fenced write that only the holder of the room's engine
    lease can perform, and every wait targets a deadline stored in Redis server
    time. A replica that takes over the lease therefore resumes the game exactly
    where the previous owner left it, waiting only for the remaining time.
    """
    def __init__(
        self,
        room_id: str,
        redis_client: RedisClient,
        events_map: Dict[str, asyncio.Event],
        token: str,
        resumed: bool = False,
    ):
        self.room_id = room_id
        self._redis = redis_client
        self._events_map = events_map
        self._token = token
        self._resumed = resumed
        self._empty_since: float | None = None

    async def run(self) -> None:
        """Runs (or resumes) the game until it ends.

        Raises EngineLeaseLostError if fenced out, RoomExpiredError if the room disappears.
        """
        logger.info("Quiz engine started", room_id=self.room_id, resumed=self._resumed)

        questions = await self._redis.get_questions(self.room_id)
        if not questions:
            logger.warning("No questions found for room", room_id=self.room_id)
            await self._redis.finish_room(self.room_id, self._token, RoomStatus.ERROR)
            await self._publish(
                ErrorMessage(
                    code="ROOM_NO_QUESTIONS",
                    message="The room cannot start because it has no questions.",
                )
            )
            return

        if self._resumed:
            state = await self._redis.get_room_state(self.room_id)
            if state:
                await self._republish_current_phase(state, questions)

        while await self._step(questions):
            pass

        logger.info("Quiz engine stopped", room_id=self.room_id)

    async def _step(self, questions: list[Question]) -> bool:
        """Performs the next transition of the game. Returns False once the game is over."""
        state = await self._redis.get_room_state(self.room_id)
        if state is None:
            raise RoomExpiredError(self.room_id)
        if state.status != RoomStatus.STARTED:
            return False

        # A game in progress never expires, however long the lobby lasted.
        await self._redis.refresh_room_ttl(self.room_id)

        if await self._room_abandoned():
            logger.info("Cancelling quiz, no player is connected anymore", room_id=self.room_id)
            await self._redis.finish_room(self.room_id, self._token, RoomStatus.CANCELLED)
            return False

        index = state.current_question_index
        is_last = index >= len(questions) - 1

        match state.phase:
            case None:
                await self._open_question(questions, 0)
            case EnginePhase.QUESTION_OPEN:
                await self._wait_for_answers_or_deadline(index, state.phase_deadline)
                await self._close_question(questions[index], index)
            case EnginePhase.REVEAL:
                await self._sleep_until(state.phase_deadline)
                await self._show_leaderboard(index, final=is_last)
            case EnginePhase.LEADERBOARD:
                await self._sleep_until(state.phase_deadline)
                await self._open_question(questions, index + 1)
            case _:
                return False

        return True

    async def _open_question(self, questions: list[Question], index: int) -> None:
        deadline = await self._redis.advance_phase(
            self.room_id, self._token, EnginePhase.QUESTION_OPEN, index, QUESTION_DURATION
        )
        await self._publish_question(questions[index], index, deadline)

    async def _close_question(self, question: Question, index: int) -> None:
        """Scores the answers of a question and reveals the correct option."""
        answers = await self._redis.get_answers(self.room_id, index)
        start_time = await self._redis.get_question_start_timestamp(self.room_id) or 0.0

        points = {
            player_id: self._points_for(data.timestamp - start_time)
            for player_id, data in answers.items()
            if data.answer == question.correct_option
        }

        await self._redis.apply_scores(
            self.room_id, self._token, index, points, ANSWER_REVEAL_DURATION
        )
        await self._publish(AnswerResultMessage(correct_answer=question.correct_option))

    async def _show_leaderboard(self, index: int, final: bool) -> None:
        if final:
            # Publish first: if we crash in between, the new owner replays the final leaderboard.
            await self._publish_leaderboard(final=True, show_for=LEADERBOARD_DURATION)
            await self._redis.finish_room(self.room_id, self._token, RoomStatus.FINISHED)
            return

        await self._redis.advance_phase(
            self.room_id, self._token, EnginePhase.LEADERBOARD, index, LEADERBOARD_DURATION
        )
        await self._publish_leaderboard(final=False, show_for=LEADERBOARD_DURATION)

    async def _republish_current_phase(self, state: RoomState, questions: list[Question]) -> None:
        """Replays the message of the current phase after a takeover.

        The previous owner may have crashed between persisting a transition and
        publishing it, so clients would otherwise never hear about it. Replaying
        is harmless for clients that did receive it.
        """
        index = state.current_question_index
        if state.status != RoomStatus.STARTED or index >= len(questions):
            return

        match state.phase:
            case EnginePhase.QUESTION_OPEN:
                await self._publish_question(questions[index], index, state.phase_deadline)
            case EnginePhase.REVEAL:
                await self._publish(AnswerResultMessage(correct_answer=questions[index].correct_option))
            case EnginePhase.LEADERBOARD:
                remaining = await self._remaining(state.phase_deadline)
                await self._publish_leaderboard(final=False, show_for=round(remaining))

    async def _wait_for_answers_or_deadline(self, index: int, deadline: float | None) -> None:
        """Waits until every player has answered (early cutoff) or the question deadline passes."""
        event_key = f"{self.room_id}:{index}"
        event = self._events_map.setdefault(event_key, asyncio.Event())

        try:
            # Answers may all have arrived already, e.g. while the engine was failing over.
            if await self._everyone_answered(index):
                return

            remaining = await self._remaining(deadline)
            if remaining <= 0:
                return

            try:
                await asyncio.wait_for(event.wait(), timeout=remaining)
            except asyncio.TimeoutError:
                pass
        finally:
            self._events_map.pop(event_key, None)

    async def _room_abandoned(self) -> bool:
        """True once no player has been connected for EMPTY_ROOM_GRACE seconds.

        Checked by the engine itself because players may be connected to any replica.
        The grace period leaves time to reconnect after a replica crash.
        """
        if await self._redis.count_online(self.room_id) > 0:
            self._empty_since = None
            return False

        now = asyncio.get_running_loop().time()
        if self._empty_since is None:
            self._empty_since = now
        return now - self._empty_since >= EMPTY_ROOM_GRACE

    async def _everyone_answered(self, index: int) -> bool:
        return await self._redis.all_online_answered(self.room_id, index)

    async def _sleep_until(self, deadline: float | None) -> None:
        remaining = await self._remaining(deadline)
        if remaining > 0:
            await asyncio.sleep(remaining)

    async def _remaining(self, deadline: float | None) -> float:
        if deadline is None:
            return 0.0
        return max(0.0, deadline - await self._redis.get_server_time())

    @staticmethod
    def _points_for(response_time: float) -> int:
        """Linear point scaling: faster answers earn closer to MAX_POINTS."""
        time_ratio = min(max(0.0, response_time) / QUESTION_DURATION, 1.0)
        return max(int(MAX_POINTS * (1.0 - time_ratio)), MIN_POINTS)

    async def _publish_question(self, question: Question, index: int, deadline: float | None) -> None:
        remaining = await self._remaining(deadline)
        await self._publish(
            QuestionMessage(
                question=question,
                index=index,
                duration=QUESTION_DURATION,
                remaining_seconds=round(remaining, 3),
            )
        )

    async def _publish_leaderboard(self, final: bool, show_for: int) -> None:
        """Fetches current scores and publishes the top 5 players to the room channel."""
        raw_leaderboard = await self._redis.get_leaderboard(self.room_id, 5)

        await self._publish(
            LeaderboardMessage(
                final=final,
                leaderboard=[
                    LeaderboardEntry(name=player.name, score=player.score)
                    for player in raw_leaderboard
                ],
                show_for=show_for,
            )
        )

    async def _publish(self, message) -> None:
        await self._redis.publish_room_message(self.room_id, message.model_dump())
