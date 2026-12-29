import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QuestionEditor } from "./QuestionEditor";

function renderEditor(options: string[]) {
    render(
        <QuestionEditor
            index={0}
            text="Capital of Italy?"
            options={options}
            correctIndex={1}
            onTextChange={vi.fn()}
            onOptionChange={vi.fn()}
            onCorrectChange={vi.fn()}
        />
    );
}

const answer = (letter: string) => screen.getByRole("textbox", { name: `Answer ${letter}` });

describe("QuestionEditor", () => {
    it("shows a complete question without errors", () => {
        renderEditor(["Paris", "Rome", "Madrid", "Berlin"]);

        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(answer("A")).toBeValid();
        expect(screen.getByTitle("Complete")).toBeInTheDocument();
    });

    it("marks only the duplicate answers and explains the problem", () => {
        renderEditor(["Paris", "Rome", "Madrid", "Rome "]);

        expect(screen.getByRole("alert")).toHaveTextContent("Answers B, D must be different");
        expect(answer("B")).toBeInvalid();
        expect(answer("D")).toBeInvalid();
        expect(answer("D")).toHaveAccessibleDescription("Answers B, D must be different");
        expect(answer("A")).toBeValid();
        expect(screen.queryByTitle("Complete")).not.toBeInTheDocument();
    });

    it("does not treat answers still to be filled as duplicates", () => {
        renderEditor(["", "", "", ""]);

        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(screen.queryByTitle("Complete")).not.toBeInTheDocument();
    });
});
