import { describe, expect, it } from "vitest";
import { findDuplicateOptions, getQuizError, QUIZ_LIMITS } from "./quizValidation";

const question = { text: "Capital of Italy?", options: ["Paris", "Rome", "Madrid", "Berlin"] };

describe("findDuplicateOptions", () => {
    it.each([
        ["distinct options", ["A", "B", "C"], []],
        ["every copy of a repeated option", ["A", "B", "A", "A"], [0, 2, 3]],
        ["separate groups of copies", ["A", "B", "B", "A"], [0, 1, 2, 3]],
        ["options differing only in spaces", ["A", " A ", "B"], [0, 1]],
        ["options differing only in case", ["CO", "Co"], []],
        ["blank options", ["", " ", "A"], []],
    ])("handles %s", (_label, options, expected) => {
        expect(findDuplicateOptions(options)).toEqual(expected);
    });
});

describe("getQuizError", () => {
    it("accepts a complete quiz", () => {
        expect(getQuizError("Capitals", [question])).toBeNull();
    });

    it("accepts values at the limits", () => {
        const longest = {
            text: "x".repeat(QUIZ_LIMITS.questionLength),
            options: ["a", "b"].map((c) => c.repeat(QUIZ_LIMITS.optionLength)),
        };
        const questions = Array.from({ length: QUIZ_LIMITS.questions }, () => longest);

        expect(getQuizError("x".repeat(QUIZ_LIMITS.titleLength), questions)).toBeNull();
    });

    it.each([
        ["a blank title", " ", [question], /add a title/i],
        ["a long title", "x".repeat(QUIZ_LIMITS.titleLength + 1), [question], /title within/i],
        ["no questions", "Capitals", [], /at least one question/i],
        ["too many questions", "Capitals", Array(QUIZ_LIMITS.questions + 1).fill(question), /at most/i],
        ["a blank question", "Capitals", [{ ...question, text: " " }], /question 1: fill in/i],
        ["a blank answer", "Capitals", [{ ...question, options: ["Rome", ""] }], /question 1: fill in/i],
        ["a long question", "Capitals", [{ ...question, text: "x".repeat(QUIZ_LIMITS.questionLength + 1) }], /text within/i],
        ["a long answer", "Capitals", [{ ...question, options: ["Rome", "x".repeat(QUIZ_LIMITS.optionLength + 1)] }], /answer within/i],
        ["duplicate answers", "Capitals", [question, { ...question, options: ["Rome", "Rome"] }], /question 2: answers must be different/i],
    ])("reports %s", (_label, title, questions, expected) => {
        expect(getQuizError(title, questions)).toMatch(expected);
    });
});
