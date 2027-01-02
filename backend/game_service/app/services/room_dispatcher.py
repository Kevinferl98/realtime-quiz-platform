import asyncio
from collections import deque
from typing import Awaitable, Callable
from my_observability import get_logger

logger = get_logger(__name__)

MessageHandler = Callable[[str, dict], Awaitable[None]]

class RoomDispatcher:
    """Handles the messages of each room in order, and different rooms concurrently.

    A room has a queue and a worker only while it has messages to handle, so a slow
    client delays its own room but never the others.
    """
    def __init__(self, handler: MessageHandler) -> None:
        self._handler = handler
        self._queues: dict[str, deque[dict]] = {}
        self._workers: dict[str, asyncio.Task] = {}

    async def dispatch(self, room_id: str, message: dict) -> None:
        """Queues a message for its room. Never suspends, so it can't hold up the caller."""
        queue = self._queues.get(room_id)
        if queue is not None:
            queue.append(message)
            return

        queue = self._queues[room_id] = deque([message])
        self._workers[room_id] = asyncio.create_task(self._drain(room_id, queue))

    async def stop(self) -> None:
        """Cancels every worker, dropping the messages not handled yet."""
        workers = list(self._workers.values())
        for worker in workers:
            worker.cancel()
        await asyncio.gather(*workers, return_exceptions=True)

        # A worker cancelled before its first step never runs its own cleanup.
        self._queues.clear()
        self._workers.clear()

    async def _drain(self, room_id: str, queue: deque[dict]) -> None:
        try:
            while queue:
                message = queue.popleft()
                try:
                    await self._handler(room_id, message)
                except Exception as e:
                    logger.exception("Error processing room message", room_id=room_id, exception=e)
        finally:
            # There must be no await between finding the queue empty and dropping it:
            # a message queued in between would never be handled.
            self._queues.pop(room_id, None)
            self._workers.pop(room_id, None)
