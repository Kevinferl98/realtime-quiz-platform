import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCreateQuiz } from "./useCreateQuiz";
import { quizService } from "../services/quizService";
import { createWrapper } from "../test/providers";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react-router-dom")>()),
    useNavigate: () => navigate,
}));
vi.mock("../services/quizService");

function renderCreateQuiz() {
    return renderHook(() => useCreateQuiz(), { wrapper: createWrapper() });
}

/** Fills title and one complete question whose correct answer is "Rome". */
function fillValidQuiz(result: ReturnType<typeof renderCreateQuiz>["result"]) {
    act(() => {
        result.current.actions.setTitle("Capitals");
        result.current.actions.addQuestion();
    });
    act(() => {
        result.current.actions.updateQuestionText(0, "Capital of Italy?");
        ["Paris", "Rome", "Madrid", "Berlin"].forEach((opt, i) => result.current.actions.updateOption(0, i, opt));
        result.current.actions.setCorrectOption(0, 1);
    });
}

beforeEach(() => {
    vi.mocked(quizService.createQuiz).mockResolvedValue({ quizId: "new-id" });
});

describe("useCreateQuiz validation", () => {
    it("is invalid without questions", () => {
        const { result } = renderCreateQuiz();
        act(() => result.current.actions.setTitle("Capitals"));

        expect(result.current.state.isValid).toBe(false);
    });

    it("is valid once title, question text and every option are filled", () => {
        const { result } = renderCreateQuiz();
        fillValidQuiz(result);

        expect(result.current.state.isValid).toBe(true);
    });

    it.each([
        ["a blank title", (r: ReturnType<typeof renderCreateQuiz>["result"]) => r.current.actions.setTitle("   ")],
        ["a blank question", (r: ReturnType<typeof renderCreateQuiz>["result"]) => r.current.actions.updateQuestionText(0, " ")],
        ["a blank option", (r: ReturnType<typeof renderCreateQuiz>["result"]) => r.current.actions.updateOption(0, 3, "")],
        ["duplicate options", (r: ReturnType<typeof renderCreateQuiz>["result"]) => r.current.actions.updateOption(0, 3, "Rome ")],
    ])("is invalid with %s", (_label, breakIt) => {
        const { result } = renderCreateQuiz();
        fillValidQuiz(result);

        act(() => breakIt(result));

        expect(result.current.state.isValid).toBe(false);
    });
});

describe("useCreateQuiz submit", () => {
    it("does not call the API for an invalid quiz", () => {
        const { result } = renderCreateQuiz();

        act(() => result.current.actions.submit());

        expect(window.alert).toHaveBeenCalled();
        expect(quizService.createQuiz).not.toHaveBeenCalled();
    });

    it("explains why a quiz with duplicate options is not sent", () => {
        const { result } = renderCreateQuiz();
        fillValidQuiz(result);
        act(() => result.current.actions.updateOption(0, 3, "Rome"));

        act(() => result.current.actions.submit());

        expect(window.alert).toHaveBeenCalledWith(result.current.state.quizError);
        expect(result.current.state.quizError).toMatch(/question 1: answers must be different/i);
        expect(quizService.createQuiz).not.toHaveBeenCalled();
    });

    it("sends the correct option text, not its index, and goes home", async () => {
        const { result } = renderCreateQuiz();
        fillValidQuiz(result);

        act(() => result.current.actions.submit());

        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
        expect(quizService.createQuiz).toHaveBeenCalledWith({
            title: "Capitals",
            questions: [
                {
                    id: "q1",
                    question_text: "Capital of Italy?",
                    options: ["Paris", "Rome", "Madrid", "Berlin"],
                    correct_option: "Rome",
                },
            ],
        });
    });

    it("stays on the page when the API fails", async () => {
        vi.mocked(quizService.createQuiz).mockRejectedValue(new Error("boom"));
        const { result } = renderCreateQuiz();
        fillValidQuiz(result);

        act(() => result.current.actions.submit());

        await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Error creating quiz: boom"));
        expect(navigate).not.toHaveBeenCalled();
    });
});
