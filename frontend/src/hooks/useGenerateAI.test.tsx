import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGenerateAI } from "./useGenerateAI";
import { aiService } from "../services/aiService";
import { quizService } from "../services/quizService";
import { createWrapper } from "../test/providers";
import { GenerateQuizResponse } from "../types/ai";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react-router-dom")>()),
    useNavigate: () => navigate,
}));
vi.mock("../services/aiService");
vi.mock("../services/quizService");

function generated(): GenerateQuizResponse {
    return {
        title: "Space",
        description: "Planets",
        questions: [
            { question_text: "Largest planet?", options: ["Mars", "Jupiter", "Venus", "Earth"], correct_answer_index: 1 },
        ],
    };
}

function renderGenerateAI() {
    return renderHook(() => useGenerateAI(), { wrapper: createWrapper() });
}

async function renderWithPreview() {
    const hook = renderGenerateAI();
    act(() => hook.result.current.actions.setTopic("space"));
    act(() => void hook.result.current.actions.generate());
    await waitFor(() => expect(hook.result.current.state.previewQuiz).not.toBeNull());
    return hook;
}

beforeEach(() => {
    vi.mocked(aiService.generateQuiz).mockImplementation(async () => generated());
    vi.mocked(quizService.createQuiz).mockResolvedValue({ quizId: "new-id" });
});

describe("useGenerateAI generate", () => {
    it("requires a topic", () => {
        const { result } = renderGenerateAI();
        act(() => result.current.actions.setTopic("   "));

        act(() => void result.current.actions.generate());

        expect(result.current.state.error).toMatch(/topic/i);
        expect(aiService.generateQuiz).not.toHaveBeenCalled();
    });

    it("sends the form values and shows the generated quiz as a preview", async () => {
        const { result } = await renderWithPreview();

        expect(aiService.generateQuiz).toHaveBeenCalledWith({
            topic: "space",
            num_questions: 5,
            difficulty: "medium",
            language: "English",
        });
        expect(result.current.state.previewQuiz).toEqual(generated());
        expect(result.current.state.isPreviewValid).toBe(true);
    });

    it("exposes the provider error message", async () => {
        vi.mocked(aiService.generateQuiz).mockRejectedValue(new Error("AI provider timed out"));
        const { result } = renderGenerateAI();
        act(() => result.current.actions.setTopic("space"));

        act(() => void result.current.actions.generate());

        await waitFor(() => expect(result.current.state.error).toBe("AI provider timed out"));
        expect(result.current.state.previewQuiz).toBeNull();
    });
});

describe("useGenerateAI save", () => {
    it("saves the edited preview, mapping the chosen index to the option text", async () => {
        const { result } = await renderWithPreview();

        act(() => {
            result.current.actions.updateTitle("Solar system");
            result.current.actions.setCorrectOption(0, 2);
        });
        act(() => void result.current.actions.saveQuiz());

        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
        expect(quizService.createQuiz).toHaveBeenCalledWith({
            title: "Solar system",
            questions: [
                {
                    id: "q1",
                    question_text: "Largest planet?",
                    options: ["Mars", "Jupiter", "Venus", "Earth"],
                    correct_option: "Venus",
                },
            ],
        });
    });

    it.each([
        ["a blank title", (a: ReturnType<typeof useGenerateAI>["actions"]) => a.updateTitle(" ")],
        ["a blank option", (a: ReturnType<typeof useGenerateAI>["actions"]) => a.updateOption(0, 0, "")],
        ["a blank question", (a: ReturnType<typeof useGenerateAI>["actions"]) => a.updateQuestionText(0, "")],
        ["duplicate options", (a: ReturnType<typeof useGenerateAI>["actions"]) => a.updateOption(0, 0, "Jupiter")],
    ])("refuses to save with %s", async (_label, breakIt) => {
        const { result } = await renderWithPreview();

        act(() => breakIt(result.current.actions));
        expect(result.current.state.isPreviewValid).toBe(false);
        act(() => void result.current.actions.saveQuiz());

        expect(window.alert).toHaveBeenCalled();
        expect(quizService.createQuiz).not.toHaveBeenCalled();
    });

    it("refuses to save a generated quiz without questions", async () => {
        vi.mocked(aiService.generateQuiz).mockResolvedValue({ ...generated(), questions: [] });
        const { result } = await renderWithPreview();

        act(() => void result.current.actions.saveQuiz());

        expect(result.current.state.isPreviewValid).toBe(false);
        expect(quizService.createQuiz).not.toHaveBeenCalled();
    });

    it("discards the preview on cancel", async () => {
        const { result } = await renderWithPreview();

        act(() => result.current.actions.cancelPreview());

        expect(result.current.state.previewQuiz).toBeNull();
    });
});
