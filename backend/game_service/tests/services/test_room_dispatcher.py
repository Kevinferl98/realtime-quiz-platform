import asyncio
import pytest
from app.services.room_dispatcher import RoomDispatcher

class RecordingHandler:
    """Records the messages it handled; messages listed in `gates` wait for their event first."""
    def __init__(self):
        self.handled: list[tuple[str, int]] = []
        self.gates: dict[int, asyncio.Event] = {}
        self.failing: set[int] = set()

    async def __call__(self, room_id: str, message: dict) -> None:
        n = message["n"]
        if n in self.gates:
            await self.gates[n].wait()
        if n in self.failing:
            raise RuntimeError("handler failed")
        self.handled.append((room_id, n))

@pytest.fixture
def handler():
    return RecordingHandler()

@pytest.fixture
async def dispatcher(handler):
    dispatcher = RoomDispatcher(handler)
    yield dispatcher
    await dispatcher.stop()

async def wait_for_room(dispatcher: RoomDispatcher, room_id: str) -> None:
    """Waits until the room has no more messages to handle."""
    await asyncio.wait_for(dispatcher._workers[room_id], timeout=1)

@pytest.mark.asyncio
async def test_blocked_room_does_not_delay_other_rooms(dispatcher, handler):
    handler.gates[1] = asyncio.Event()

    await dispatcher.dispatch("a", {"n": 1})
    await dispatcher.dispatch("b", {"n": 2})
    await wait_for_room(dispatcher, "b")

    assert handler.handled == [("b", 2)]

    handler.gates[1].set()
    await wait_for_room(dispatcher, "a")
    assert handler.handled == [("b", 2), ("a", 1)]

@pytest.mark.asyncio
async def test_messages_of_a_room_are_handled_in_order(dispatcher, handler):
    handler.gates[1] = asyncio.Event()

    await dispatcher.dispatch("a", {"n": 1})
    await asyncio.sleep(0)  # The worker is now busy with the first message.
    await dispatcher.dispatch("a", {"n": 2})
    await dispatcher.dispatch("a", {"n": 3})
    assert handler.handled == []

    handler.gates[1].set()
    await wait_for_room(dispatcher, "a")

    assert handler.handled == [("a", 1), ("a", 2), ("a", 3)]

@pytest.mark.asyncio
async def test_failing_message_does_not_stop_the_next_ones(dispatcher, handler):
    handler.failing.add(1)

    await dispatcher.dispatch("a", {"n": 1})
    await dispatcher.dispatch("a", {"n": 2})
    await wait_for_room(dispatcher, "a")

    assert handler.handled == [("a", 2)]

@pytest.mark.asyncio
async def test_idle_room_keeps_no_state_and_can_start_again(dispatcher, handler):
    await dispatcher.dispatch("a", {"n": 1})
    await wait_for_room(dispatcher, "a")

    assert dispatcher._queues == {}
    assert dispatcher._workers == {}

    await dispatcher.dispatch("a", {"n": 2})
    await wait_for_room(dispatcher, "a")

    assert handler.handled == [("a", 1), ("a", 2)]

@pytest.mark.asyncio
async def test_stop_cancels_blocked_and_not_yet_started_workers(dispatcher, handler):
    handler.gates[1] = asyncio.Event()
    await dispatcher.dispatch("blocked", {"n": 1})
    await asyncio.sleep(0)
    await dispatcher.dispatch("not_started", {"n": 2})
    workers = list(dispatcher._workers.values())

    await asyncio.wait_for(dispatcher.stop(), timeout=1)

    assert len(workers) == 2
    assert all(worker.cancelled() for worker in workers)
    assert handler.handled == []
    assert dispatcher._queues == {}
    assert dispatcher._workers == {}
