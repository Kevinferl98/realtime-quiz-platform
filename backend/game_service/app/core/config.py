import os
import socket
import uuid

class Config:
    ENV = os.getenv("APP_ENV", "development")
    DEBUG = os.getenv("DEBUG", "False").lower() in ("true", "1", "t") or ENV == "development"
    LOG_LEVEL = os.getenv("LOG_LEVEL", "DEBUG" if DEBUG else "INFO")

    # --- REDIS ---
    REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")

    # --- ROOMS ---
    # Restarts whenever a player joins or comes back, and at every phase of the game.
    ROOM_TTL_SECONDS = int(os.getenv("ROOM_TTL_SECONDS", "3600"))

    # --- QUIZ ENGINE FAILOVER ---
    # Unique per process, so a lease token always tells which replica owns an engine.
    INSTANCE_ID = os.getenv("INSTANCE_ID", f"{socket.gethostname()}:{uuid.uuid4().hex[:8]}")
    ENGINE_LEASE_MS = int(os.getenv("ENGINE_LEASE_MS", "5000"))
    ENGINE_RENEW_INTERVAL = float(os.getenv("ENGINE_RENEW_INTERVAL", "1.5"))
    FAILOVER_POLL_INTERVAL = float(os.getenv("FAILOVER_POLL_INTERVAL", "1.0"))
    MAX_ENGINE_FAILURES = int(os.getenv("MAX_ENGINE_FAILURES", "3"))
    STALE_ROOM_GRACE = float(os.getenv("STALE_ROOM_GRACE", "60"))

    # --- OBSERVABILITY ---
    OTEL_SERVICE_NAME = os.getenv("OTEL_SERVICE_NAME", "game_service")
    OTEL_EXPORTER_OTLP_ENDPOINT = os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://tempo:4317")

    # --- KEYCLOAK ---
    KEYCLOAK_URL = os.getenv("KEYCLOAK_URL")
    KEYCLOAK_REALM = os.getenv("KEYCLOAK_REALM")
    KEYCLOAK_CLIENT_ID = os.getenv("KEYCLOAK_CLIENT_ID")
    KEYCLOAK_ISSUER = os.getenv("KEYCLOAK_ISSUER")

config = Config()
