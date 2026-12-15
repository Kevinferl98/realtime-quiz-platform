class RedisKeys:
    PREFIX = "room"
    CHANNEL_PREFIX = "room_"

    @staticmethod
    def room(room_id: str) -> str:
        return f"{RedisKeys.PREFIX}:{room_id}"

    @staticmethod
    def questions(room_id: str) -> str:
        return f"{RedisKeys.room(room_id)}:questions"

    @staticmethod
    def players(room_id: str) -> str:
        return f"{RedisKeys.room(room_id)}:players"

    @staticmethod
    def scores(room_id: str) -> str:
        return f"{RedisKeys.room(room_id)}:scores"

    @staticmethod
    def answers(room_id: str, question_index: int) -> str:
        return f"{RedisKeys.room(room_id)}:answers:{question_index}"

    @staticmethod
    def engine(room_id: str) -> str:
        """Lease held by the replica running the room's quiz engine (value = owner token)."""
        return f"{RedisKeys.room(room_id)}:engine"

    @staticmethod
    def online(room_id: str) -> str:
        """Hash of connected players: player_id -> id of their current connection."""
        return f"{RedisKeys.room(room_id)}:online"

    @staticmethod
    def resume_tokens(room_id: str) -> str:
        """Hash of guest resume tokens: sha256(token) -> player_id."""
        return f"{RedisKeys.room(room_id)}:resume"

    @staticmethod
    def active_rooms() -> str:
        """Set of started rooms whose engine must be kept alive by some replica."""
        return "rooms:active"

    @staticmethod
    def room_channel(room_id: str) -> str:
        return f"{RedisKeys.CHANNEL_PREFIX}{room_id}"

    @staticmethod
    def room_channels_pattern() -> str:
        return f"{RedisKeys.CHANNEL_PREFIX}*"

    @staticmethod
    def ticket(ticket_id: str) -> str:
        return f"ws_ticket:{ticket_id}"