import pytest
from app.exception import DatabaseError, QuizNotFoundError, QuizPermissionError
from app.schemas import quiz as limits

def make_question(**overrides):
    return {"id": "q1", "question_text": "Text", "options": ["A", "B"], "correct_option": "A", **overrides}

def make_quiz(**overrides):
    return {"title": "New Quiz", "questions": [make_question()], **overrides}

def test_list_public_quizzes(client, mock_service):
    mock_service.list_public_quizzes.return_value = ([{"quizId": "1", "title": "Quiz 1"}], 1)

    response = client.get("/quizzes/public")

    assert response.status_code == 200
    assert response.json() == {"page": 1, "pages": 1, "total": 1, "quizzes": [{"quizId": "1", "title": "Quiz 1"}]}
    mock_service.list_public_quizzes.assert_called_once()

def test_list_public_quizzes_error_500(client, mock_service):
    mock_service.list_public_quizzes.side_effect = DatabaseError()
    
    response = client.get("/quizzes/public")
    
    assert response.status_code == 500
    assert response.json()["detail"] == "A database error occurred."

def test_list_my_quizzes_success(client, mock_service):
    mock_service.list_personal_quizzes.return_value = [{"quizId": "2", "title": "My Quiz"}]

    response = client.get("/quizzes/mine")

    assert response.status_code == 200
    mock_service.list_personal_quizzes.assert_called_once_with("user_123")

def test_list_my_quizzes_db_error(client, mock_service):
    mock_service.list_personal_quizzes.side_effect = DatabaseError()

    response = client.get("/quizzes/mine")

    assert response.status_code == 500
    assert response.json()["detail"] == "A database error occurred."

def test_get_quiz_by_id_success(client, mock_service):
    mock_service.get_quiz_by_id.return_value = {
        "quizId": "abc-123",
        "title": "Test Quiz",
        "owner_id": "user_123",
        "questions": []
    }

    response = client.get("/quizzes/abc-123")

    assert response.status_code == 200
    assert response.json()["quizId"] == "abc-123"

def test_get_quiz_by_id_not_found(client, mock_service):
    mock_service.get_quiz_by_id.side_effect = QuizNotFoundError()
    
    response = client.get("/quizzes/missing")

    assert response.status_code == 404

def test_create_quiz_success(client, mock_service):
    mock_service.create_quiz.return_value = "new-uuid"
    quiz_data = {
        "title": "New Quiz",
        "questions": [{"id": "q1", "question_text": "Text", "options": ["A", "B"], "correct_option": "A"}]
    }

    response = client.post("/quizzes/", json=quiz_data)

    assert response.status_code == 201
    assert response.json()["quizId"] == "new-uuid"
    args, kwargs = mock_service.create_quiz.call_args
    assert kwargs["owner_id"] == "user_123"
    assert kwargs["quiz_data"].title == "New Quiz"

def test_create_quiz_db_error(client, mock_service):
    mock_service.create_quiz.side_effect = DatabaseError()

    response = client.post(
        "/quizzes/",
        json=make_quiz(),
        headers={"Authorization": "Bearer valid_token"}
    )

    assert response.status_code == 500

@pytest.mark.parametrize("payload", [
    pytest.param(make_quiz(title=""), id="empty title"),
    pytest.param(make_quiz(title="   "), id="blank title"),
    pytest.param(make_quiz(title="x" * (limits.MAX_TITLE_LENGTH + 1)), id="title too long"),
    pytest.param(make_quiz(description="x" * (limits.MAX_DESCRIPTION_LENGTH + 1)), id="description too long"),
    pytest.param(make_quiz(questions=[]), id="no questions"),
    pytest.param(
        make_quiz(questions=[make_question(id=f"q{i}") for i in range(limits.MAX_QUESTIONS + 1)]),
        id="too many questions"
    ),
    pytest.param(make_quiz(questions=[make_question(), make_question()]), id="duplicate question ids"),
    pytest.param(make_quiz(questions=[make_question(), make_question(id=" q1 ")]), id="question ids differing in spaces"),
    pytest.param(make_quiz(questions=[make_question(id="")]), id="empty question id"),
    pytest.param(
        make_quiz(questions=[make_question(id="x" * (limits.MAX_QUESTION_ID_LENGTH + 1))]),
        id="question id too long"
    ),
    pytest.param(make_quiz(questions=[make_question(question_text=" ")]), id="blank question text"),
    pytest.param(
        make_quiz(questions=[make_question(question_text="x" * (limits.MAX_QUESTION_LENGTH + 1))]),
        id="question text too long"
    ),
    pytest.param(make_quiz(questions=[make_question(options=[])]), id="no options"),
    pytest.param(make_quiz(questions=[make_question(options=["A"])]), id="single option"),
    pytest.param(make_quiz(questions=[make_question(options=list("ABCDEFG"))]), id="too many options"),
    pytest.param(make_quiz(questions=[make_question(options=["A", " "])]), id="blank option"),
    pytest.param(
        make_quiz(questions=[make_question(options=["A", "x" * (limits.MAX_OPTION_LENGTH + 1)])]),
        id="option too long"
    ),
    pytest.param(make_quiz(questions=[make_question(options=["A", "B", "A"])]), id="duplicate options"),
    pytest.param(make_quiz(questions=[make_question(options=["A", " A "])]), id="options differing in spaces"),
    pytest.param(make_quiz(questions=[make_question(correct_option="Z")]), id="correct option not listed"),
    pytest.param(make_quiz(questions=[make_question(correct_option="a")]), id="correct option in another case"),
])
def test_create_quiz_rejects_invalid_payload(client, mock_service, payload):
    response = client.post("/quizzes/", json=payload)

    assert response.status_code == 422
    mock_service.create_quiz.assert_not_called()

def test_create_quiz_accepts_values_at_the_limits(client, mock_service):
    mock_service.create_quiz.return_value = "new-uuid"
    options = [letter * limits.MAX_OPTION_LENGTH for letter in "ABCDEF"]
    questions = [
        make_question(
            id=str(i).zfill(limits.MAX_QUESTION_ID_LENGTH),
            question_text="x" * limits.MAX_QUESTION_LENGTH,
            options=options,
            correct_option=options[-1]
        )
        for i in range(limits.MAX_QUESTIONS)
    ]

    response = client.post("/quizzes/", json=make_quiz(
        title="x" * limits.MAX_TITLE_LENGTH,
        description="x" * limits.MAX_DESCRIPTION_LENGTH,
        questions=questions
    ))

    assert response.status_code == 201

def test_create_quiz_accepts_options_differing_only_in_case(client, mock_service):
    mock_service.create_quiz.return_value = "new-uuid"

    response = client.post("/quizzes/", json=make_quiz(
        questions=[make_question(options=["CO", "Co"], correct_option="Co")]
    ))

    assert response.status_code == 201

def test_create_quiz_strips_surrounding_whitespace(client, mock_service):
    mock_service.create_quiz.return_value = "new-uuid"

    response = client.post("/quizzes/", json=make_quiz(
        title="  New Quiz ",
        questions=[make_question(question_text=" Text ", options=[" A", "B "], correct_option="A ")]
    ))

    assert response.status_code == 201
    quiz = mock_service.create_quiz.call_args.kwargs["quiz_data"]
    assert quiz.title == "New Quiz"
    assert quiz.questions[0].model_dump() == make_question()

def test_delete_quiz_success(client, mock_service):
    mock_service.get_quiz_by_id.return_value = {
        "quizId": "abc-123",
        "title": "Test Quiz",
        "owner_id": "user_123",
        "questions": []
    }
    response = client.delete("/quizzes/abc-123")

    assert response.status_code == 200
    assert response.json()["success"] is True


@pytest.mark.parametrize("exception, expected_status", [
    (QuizNotFoundError(), 404),
    (QuizPermissionError(), 403),
    (DatabaseError(), 500),
])
def test_delete_quiz_scenarios(client, mock_service, exception, expected_status):
    mock_service.delete_quiz.side_effect = exception

    response = client.delete("/quizzes/123")

    assert response.status_code == expected_status

def test_check_answer_correct(client, mock_service):
    mock_service.check_answer.return_value = True
    payload = {"question_id": "q1", "answer": "A"}

    response = client.post("/quizzes/123/answer", json=payload)

    assert response.status_code == 200
    assert response.json()["correct"] is True
    mock_service.check_answer.assert_called_once_with("123", "q1", "A")