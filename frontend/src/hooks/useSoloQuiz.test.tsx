import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSoloQuiz } from "./useSoloQuiz";
import { quizService } from "../services/quizService";
import { createWrapper } from "../test/providers";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react-router-dom")>()),
    useNavigate: () => navigate,
}));
vi.mock("../services/quizService");

const quiz = {
    quizId: "quiz-1",
    title: "Maths",
    questions: [
        { id: "q1", question_text: "2+2?", options: ["3", "4"] },
        { id: "q2", question_text: "3+3?", options: ["6", "7"] },
    ],
};
const correctAnswers: Record<string, string> = { q1: "4", q2: "6" };

async function renderSoloQuiz() {
    const hook = renderHook(() => useSoloQuiz(), {
        wrapper: createWrapper({ url: "/solo-quiz/quiz-1", path: "/solo-quiz/:id" }),
    });
    await waitFor(() => expect(hook.result.current.state.loading).toBe(false));
    return hook;
}

type Hook = Awaited<ReturnType<typeof renderSoloQuiz>>;

async function answer({ result }: Hook, option: string) {
    act(() => void result.current.actions.selectOption(option));
    await waitFor(() => expect(result.current.state.showResult).toBe(true));
}

beforeEach(() => {
    vi.mocked(quizService.getQuiz).mockResolvedValue(quiz);
    vi.mocked(quizService.checkAnswer).mockImplementation(async (_quizId, { question_id, answer }) => ({
        correct: correctAnswers[question_id] === answer,
    }));
});

describe("useSoloQuiz", () => {
    it("loads the quiz from the URL id and starts at the first question", async () => {
        const { result } = await renderSoloQuiz();

        expect(quizService.getQuiz).toHaveBeenCalledWith("quiz-1");
        expect(result.current.state.currentQuestion?.id).toBe("q1");
        expect(result.current.state.score).toBe(0);
    });

    it("exposes a load error", async () => {
        vi.mocked(quizService.getQuiz).mockRejectedValue(new Error("Quiz not found"));
        const { result } = await renderSoloQuiz();

        expect(result.current.state.error).toBe("Quiz not found");
    });

    it("checks the answer with the server and scores a correct one", async () => {
        const hook = await renderSoloQuiz();

        await answer(hook, "4");

        expect(quizService.checkAnswer).toHaveBeenCalledWith("quiz-1", { question_id: "q1", answer: "4" });
        expect(hook.result.current.state.isCorrect).toBe(true);
        expect(hook.result.current.state.score).toBe(1);
    });

    it("does not score a wrong answer", async () => {
        const hook = await renderSoloQuiz();

        await answer(hook, "3");

        expect(hook.result.current.state.isCorrect).toBe(false);
        expect(hook.result.current.state.score).toBe(0);
    });

    it("ignores further clicks once the result is shown", async () => {
        const hook = await renderSoloQuiz();
        await answer(hook, "3");

        act(() => void hook.result.current.actions.selectOption("4"));

        expect(quizService.checkAnswer).toHaveBeenCalledOnce();
        expect(hook.result.current.state.score).toBe(0);
    });

    it("advances to the next question and resets the answer state", async () => {
        const hook = await renderSoloQuiz();
        await answer(hook, "4");

        act(() => hook.result.current.actions.next());

        expect(hook.result.current.state.currentQuestion?.id).toBe("q2");
        expect(hook.result.current.state.selectedOption).toBeNull();
        expect(hook.result.current.state.showResult).toBe(false);
    });

    it("finishes with the final score after the last question", async () => {
        const hook = await renderSoloQuiz();
        await answer(hook, "4");
        act(() => hook.result.current.actions.next());
        await answer(hook, "6");

        act(() => hook.result.current.actions.next());

        expect(hook.result.current.state.finished).toBe(true);
        expect(hook.result.current.state.score).toBe(2);
        expect(navigate).not.toHaveBeenCalled();
    });

    it("restarts from the first question with a clean score", async () => {
        const hook = await renderSoloQuiz();
        await answer(hook, "4");
        act(() => hook.result.current.actions.next());
        await answer(hook, "6");
        act(() => hook.result.current.actions.next());

        act(() => hook.result.current.actions.restart());

        expect(hook.result.current.state.finished).toBe(false);
        expect(hook.result.current.state.score).toBe(0);
        expect(hook.result.current.state.currentQuestion?.id).toBe("q1");
    });
});
