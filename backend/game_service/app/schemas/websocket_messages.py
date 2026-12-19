from pydantic import BaseModel, Field
from typing import Annotated, Literal, Union
from app.schemas.multiplayer import Question

# FE -> BE
class JoinAction(BaseModel):
    type: Literal["join"]
    name: str

class StartAction(BaseModel):
    type: Literal["start"]

class AnswerAction(BaseModel):
    type: Literal["answer"]
    answer: str

class ResumeAction(BaseModel):
    """Sent by a guest after reconnecting, to reclaim the player they were."""
    type: Literal["resume"]
    token: str

ClientMessage = Annotated[
    Union[JoinAction, StartAction, AnswerAction, ResumeAction],
    Field(discriminator="type")
]

# BE -> FE
class RoleMessage(BaseModel):
    type: Literal["role"] = "role"
    role: str
    player_id: str

class PlayerJoinedMessage(BaseModel):
    type: Literal["player_joined"] = "player_joined"
    players: list[str]

class PlayerLeftMessage(BaseModel):
    type: Literal["player_left"] = "player_left"
    players: list[str]

class RoomCancelledMessage(BaseModel):
    type: Literal["room_cancelled"] = "room_cancelled"
    code: str
    message: str

class AnswerSubmittedMessage(BaseModel):
    type: Literal["answer_submitted"] = "answer_submitted"
    current_question_index: int

class SessionReplacedMessage(BaseModel):
    """Internal (replica to replica): a player connected again, close their older sockets."""
    type: Literal["session_replaced"] = "session_replaced"
    player_id: str
    connection_id: str

class SessionMessage(BaseModel):
    """Gives a guest the token that lets them resume their session after a disconnect."""
    type: Literal["session"] = "session"
    resume_token: str

class ErrorMessage(BaseModel):
    type: Literal["error"] = "error"
    code: str
    message: str

class QuestionMessage(BaseModel):
    type: Literal["question"] = "question"
    question: Question
    index: int
    duration: int
    # Time left when the message was sent: lower than duration when replayed after a takeover.
    remaining_seconds: float

class AnswerResultMessage(BaseModel):
    type: Literal["answer_result"] = "answer_result"
    correct_answer: str

class LeaderboardEntry(BaseModel):
    name: str
    score: int

class LeaderboardMessage(BaseModel):
    type: Literal["leaderboard"] = "leaderboard"
    final: bool = False
    leaderboard: list[LeaderboardEntry]
    show_for: int = Field(default=8)

class GameStateMessage(BaseModel):
    """Snapshot of the game sent to a player who reconnects, so they can pick up where it is."""
    type: Literal["game_state"] = "game_state"
    # None while the room is still in the lobby.
    phase: Literal["QUESTION_OPEN", "REVEAL", "LEADERBOARD"] | None
    index: int
    total: int
    question: Question | None = None
    duration: int
    remaining_seconds: float
    your_answer: str | None = None
    correct_answer: str | None = None
    leaderboard: list[LeaderboardEntry] = Field(default_factory=list)
    players: list[str]
