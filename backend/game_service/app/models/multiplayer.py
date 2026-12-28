from dataclasses import dataclass
from enum import IntEnum

@dataclass(slots=True)
class Player:
    player_id: str
    name: str

@dataclass(slots=True)
class LeaderboardEntry:
    player_id: str
    name: str
    score: int

class SaveAnswerResult(IntEnum):
    ROOM_NOT_FOUND = 0
    SAVED = 1
    QUESTION_CLOSED = 2
    ALREADY_SUBMITTED = 3
    NOT_IN_ROOM = 4

class ClaimResult(IntEnum):
    """Outcome of trying to take over the engine of an orphaned room."""
    ABORTED_EXPIRED = -4
    ABORTED_STALE = -3
    ABORTED_FAILURES = -2
    NOT_CLAIMED = 0
    CLAIMED = 1

@dataclass(slots=True)
class RoomState:
    """Game progress as persisted in Redis, used to run or resume the quiz engine."""
    status: str
    phase: str | None
    current_question_index: int
    phase_deadline: float | None
