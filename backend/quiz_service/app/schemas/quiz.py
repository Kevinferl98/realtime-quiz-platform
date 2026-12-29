from pydantic import BaseModel, Field, StringConstraints, model_validator
from typing import Annotated, List, Optional, Dict, Self

# Mirrored by QUIZ_LIMITS in frontend/src/lib/quizValidation.ts: change both together.
MAX_TITLE_LENGTH = 200
MAX_DESCRIPTION_LENGTH = 1000
MAX_QUESTIONS = 100
MAX_QUESTION_ID_LENGTH = 64
MAX_QUESTION_LENGTH = 500
MIN_OPTIONS = 2
MAX_OPTIONS = 6
MAX_OPTION_LENGTH = 200

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TITLE_LENGTH)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_DESCRIPTION_LENGTH)]
QuestionId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUESTION_ID_LENGTH)]
QuestionText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUESTION_LENGTH)]
Option = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_OPTION_LENGTH)]

class Question(BaseModel):
    id: QuestionId
    question_text: QuestionText
    options: List[Option] = Field(min_length=MIN_OPTIONS, max_length=MAX_OPTIONS)
    correct_option: Option

    @model_validator(mode="after")
    def check_options(self) -> Self:
        # Answers are matched by exact text, so options differing only in case are distinct.
        if len(set(self.options)) != len(self.options):
            raise ValueError("options must be unique")
        if self.correct_option not in self.options:
            raise ValueError("correct_option must be one of the options")
        return self

class Quiz(BaseModel):
    quizId: str
    owner_id: str
    title: str
    description: str | None = None
    questions: List[Question]
    is_public: bool = True

class QuizCreateRequest(BaseModel):
    title: Title
    description: Optional[Description] = None
    questions: List[Question] = Field(min_length=1, max_length=MAX_QUESTIONS)
    is_public: bool = True

    @model_validator(mode="after")
    def check_question_ids(self) -> Self:
        ids = [question.id for question in self.questions]
        if len(set(ids)) != len(ids):
            raise ValueError("question ids must be unique")
        return self

class QuizCreateResponse(BaseModel):
    success: bool
    quizId: str

class QuizDeleteResponse(BaseModel):
    success: bool

class AnswerSubmission(BaseModel):
    answers: Dict[str, str]

class QuestionOut(BaseModel):
    id: str
    question_text: str
    options: List[str]

class QuizOut(BaseModel):
    quizId: str
    title: str

class QuizzesResponse(BaseModel):
    quizzes: List[QuizOut]

class QuizzesResponsePaginated(BaseModel):
    quizzes: List[QuizOut]
    total: int
    page: int
    pages: int

class AnswerRequest(BaseModel):
    question_id: str
    answer: str

class AnswerResponse(BaseModel):
    correct: bool

class QuizDetailResponse(BaseModel):
    quizId: str
    title: str
    description: str | None = None
    questions: List[QuestionOut]