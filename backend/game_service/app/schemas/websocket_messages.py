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

ClientMessage = Annotated[
    Union[JoinAction, StartAction, AnswerAction],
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