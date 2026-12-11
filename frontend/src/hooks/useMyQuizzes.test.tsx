import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMyQuizzes } from "./useMyQuizzes";
import { quizService } from "../services/quizService";
import { createWrapper } from "../test/providers";
import { ApiError } from "../api/apiError";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react-router-dom")>()),
    useNavigate: () => navigate,
}));
vi.mock("../services/quizService");

const quiz = { quizId: "quiz-1", title: "Maths" };

async function renderMyQuizzes() {
    const hook = renderHook(() => useMyQuizzes(), {
        wrapper: createWrapper({ url: "/my-quizzes", path: "/my-quizzes", authenticated: true }),
    });
    await waitFor(() => expect(hook.result.current.state.loading).toBe(false));
    return hook;
}

beforeEach(() => {
    vi.mocked(quizService.getMyQuizzes).mockResolvedValue({ quizzes: [quiz] });
    vi.mocked(quizService.deleteQuiz).mockResolvedValue(undefined);
});

describe("useMyQuizzes", () => {
    it("redirects home when not authenticated", () => {
        renderHook(() => useMyQuizzes(), {
            wrapper: createWrapper({ url: "/my-quizzes", path: "/my-quizzes" }),
        });

        expect(navigate).toHaveBeenCalledWith("/");
    });

    it("loads the user's quizzes", async () => {
        const { result } = await renderMyQuizzes();

        expect(result.current.state.myQuizzes).toEqual([quiz]);
    });

    it("asks for confirmation before deleting", async () => {
        const { result } = await renderMyQuizzes();

        act(() => result.current.actions.requestDelete(quiz));

        expect(result.current.state.quizToDelete).toEqual(quiz);
        expect(quizService.deleteQuiz).not.toHaveBeenCalled();
    });

    it("does nothing when the deletion is cancelled", async () => {
        const { result } = await renderMyQuizzes();
        act(() => result.current.actions.requestDelete(quiz));

        act(() => result.current.actions.cancelDelete());

        expect(result.current.state.quizToDelete).toBeNull();
        expect(quizService.deleteQuiz).not.toHaveBeenCalled();
    });

    it("deletes the quiz and closes the confirmation once confirmed", async () => {
        const { result } = await renderMyQuizzes();
        act(() => result.current.actions.requestDelete(quiz));

        act(() => result.current.actions.confirmDelete());

        await waitFor(() => expect(result.current.state.quizToDelete).toBeNull());
        expect(quizService.deleteQuiz).toHaveBeenCalledWith("quiz-1");
        expect(result.current.state.deleteError).toBeNull();
    });

    it("keeps the confirmation open and exposes the error when deletion fails", async () => {
        vi.mocked(quizService.deleteQuiz).mockRejectedValue(new Error("Forbidden"));
        const { result } = await renderMyQuizzes();
        act(() => result.current.actions.requestDelete(quiz));

        act(() => result.current.actions.confirmDelete());

        await waitFor(() => expect(result.current.state.deleteError).toBe("Forbidden"));
        expect(result.current.state.quizToDelete).toEqual(quiz);
        expect(window.alert).not.toHaveBeenCalled();
    });

    it("shows the backend detail instead of the HTTP status text", async () => {
        vi.mocked(quizService.deleteQuiz).mockRejectedValue(
            new ApiError(403, "Forbidden", { detail: "You can only delete your own quizzes" })
        );
        const { result } = await renderMyQuizzes();
        act(() => result.current.actions.requestDelete(quiz));

        act(() => result.current.actions.confirmDelete());

        await waitFor(() =>
            expect(result.current.state.deleteError).toBe("You can only delete your own quizzes")
        );
    });

    it("clears a previous error when the dialog is reopened", async () => {
        vi.mocked(quizService.deleteQuiz).mockRejectedValue(new Error("Forbidden"));
        const { result } = await renderMyQuizzes();
        act(() => result.current.actions.requestDelete(quiz));
        act(() => result.current.actions.confirmDelete());
        await waitFor(() => expect(result.current.state.deleteError).toBe("Forbidden"));

        act(() => result.current.actions.cancelDelete());
        act(() => result.current.actions.requestDelete(quiz));

        expect(result.current.state.deleteError).toBeNull();
    });
});
