class DomainError(Exception):
    """Base class for domain errors"""
    def __init__(self, status_code: int, title: str, detail:str):
        super().__init__(detail)
        self.status_code = status_code
        self.title = title
        self.detail = detail

class QuizNotFoundError(DomainError):
    def __init__(self, detail: str = "The requested quiz does not exist."):
        super().__init__(
            status_code=404,
            title="Quiz not found",
            detail=detail
        )

class QuizEmptyError(DomainError):
    def __init__(self, detail: str = "The requested quiz has no questions."):
        super().__init__(
            status_code=500,
            title="Quiz empty",
            detail=detail
        )

class CreateRoomError(DomainError):
    def __init__(self, detail: str = "Unable to create a room."):
        super().__init__(
            status_code=500,
            title="Room creation error",
            detail=detail
        )

class EngineLeaseLostError(Exception):
    """Raised when a fenced engine write fails because another replica owns the room's engine."""
    def __init__(self, room_id: str):
        super().__init__(f"Engine lease lost for room {room_id}")
        self.room_id = room_id

class RoomExpiredError(Exception):
    """Raised when a write targets a room whose keys no longer exist in Redis."""
    def __init__(self, room_id: str):
        super().__init__(f"Room {room_id} no longer exists")
        self.room_id = room_id
