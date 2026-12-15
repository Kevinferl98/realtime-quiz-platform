from typing import Optional
from app.schemas.auth import AccessTokenPayload

class RoomSession:
    def __init__(
        self,
        player_id: str,
        role: str,
        username: Optional[str] = None,
        user_payload: Optional[AccessTokenPayload] = None,
        joined: bool = False,
        connection_id: str = "",
    ):
        self.player_id = player_id
        # Identifies this socket: a newer connection of the same player replaces it.
        self.connection_id = connection_id
        self.username = username
        self.role = role
        self.user_payload = user_payload
        # True once the player has been added to the Redis roster.
        self.joined = joined

    @property
    def is_host(self) -> bool:
        return self.role == "host"
    
    @property
    def is_authenticated(self) -> bool:
        return self.user_payload is not None
    
    @property
    def is_guest(self) -> bool:
        return not self.is_authenticated
    
    def set_username(self, username: str) -> None:
        self.username = username

    def adopt_player(self, player_id: str, username: str) -> None:
        """Takes over the identity of a player who reconnects with a resume token."""
        self.player_id = player_id
        self.username = username

    def mark_joined(self) -> None:
        self.joined = True
