import asyncio
import threading
import pytest
from unittest.mock import AsyncMock, MagicMock
import grpc
from app.exception import DatabaseError, QuizNotFoundError
from app.services.grpc_generated import quiz_service_pb2, quiz_service_pb2_grpc
from app.services.quiz_grpc_server import QuizServiceServicer
from app.services.quiz_service import QuizService

@pytest.mark.asyncio
class TestQuizServiceServicer:

    @pytest.fixture
    def mock_service(self):
        return MagicMock()

    async def test_get_quiz_by_id_success(self, mock_service):
        mock_service.get_quiz_by_id.return_value = {
            "quizId": "quiz-123",
            "title": "Python Basics",
            "questions": [
                {
                    "id": "q1",
                    "question_text": "Text",
                    "options": ["A", "B"],
                    "correct_option": "A"
                }
            ]
        }

        context = AsyncMock(spec=grpc.aio.ServicerContext)
        servicer = QuizServiceServicer(quiz_service=mock_service)
        request = quiz_service_pb2.GetQuizRequest(quizId="quiz-123")

        response = await servicer.GetQuizById(request, context)

        assert response.quizId == "quiz-123"
        assert response.title == "Python Basics"
        assert len(response.questions) == 1
        assert response.questions[0].id == "q1"
        mock_service.get_quiz_by_id.assert_called_once_with("quiz-123")

    async def test_get_quiz_by_id_not_found(self, mock_service):
        mock_service.get_quiz_by_id.side_effect = QuizNotFoundError()

        servicer = QuizServiceServicer(quiz_service=mock_service)
        context = AsyncMock(spec=grpc.aio.ServicerContext)

        context.abort.side_effect = Exception("gRPC Abort")

        request = quiz_service_pb2.GetQuizRequest(quizId="non-existent")

        with pytest.raises(Exception, match="gRPC Abort"):
            await servicer.GetQuizById(request, context)

        context.abort.assert_called_once_with(
            grpc.StatusCode.NOT_FOUND,
            "Quiz not found"
        )

    async def test_get_quiz_by_id_database_error(self, mock_service):
        mock_service.get_quiz_by_id.side_effect = DatabaseError("Error fetching quiz")

        servicer = QuizServiceServicer(quiz_service=mock_service)
        context = AsyncMock(spec=grpc.aio.ServicerContext)
        context.abort.side_effect = Exception("gRPC Abort")

        request = quiz_service_pb2.GetQuizRequest(quizId="quiz-123")

        with pytest.raises(Exception, match="gRPC Abort"):
            await servicer.GetQuizById(request, context)

        context.abort.assert_called_once_with(
            grpc.StatusCode.INTERNAL,
            "Error fetching quiz"
        )

    async def test_get_quiz_by_id_does_not_block_event_loop(self, mock_service):
        release = threading.Event()

        def blocking_get(quiz_id):
            # The event loop can only set the event if this call is not running on it
            assert release.wait(timeout=2), "event loop was blocked"
            return {"quizId": quiz_id, "title": "T", "questions": []}

        mock_service.get_quiz_by_id.side_effect = blocking_get
        servicer = QuizServiceServicer(quiz_service=mock_service)
        context = AsyncMock(spec=grpc.aio.ServicerContext)

        task = asyncio.create_task(
            servicer.GetQuizById(quiz_service_pb2.GetQuizRequest(quizId="q"), context)
        )
        await asyncio.sleep(0)
        release.set()
        response = await asyncio.wait_for(task, timeout=5)

        assert response.quizId == "q"


@pytest.fixture
async def grpc_stub():
    """Real gRPC server wired to the real QuizService with an empty repository."""
    repo = MagicMock()
    repo.find_by_id.return_value = None

    server = grpc.aio.server()
    quiz_service_pb2_grpc.add_QuizServiceServicer_to_server(
        QuizServiceServicer(quiz_service=QuizService(repo)), server
    )
    port = server.add_insecure_port("127.0.0.1:0")
    await server.start()

    channel = grpc.aio.insecure_channel(f"127.0.0.1:{port}")
    try:
        yield quiz_service_pb2_grpc.QuizServiceStub(channel)
    finally:
        await channel.close()
        await server.stop(grace=None)


async def test_get_quiz_by_id_missing_quiz_returns_not_found_over_grpc(grpc_stub):
    with pytest.raises(grpc.aio.AioRpcError) as exc_info:
        await grpc_stub.GetQuizById(
            quiz_service_pb2.GetQuizRequest(quizId="non-existent"),
            timeout=5,
        )

    assert exc_info.value.code() == grpc.StatusCode.NOT_FOUND
    assert exc_info.value.details() == "Quiz not found"
