import { QuizFormQuestion } from "../types/quiz";

/** Mirrors the limits in backend/quiz_service/app/schemas/quiz.py: change both together. */
export const QUIZ_LIMITS = {
    titleLength: 200,
    questions: 100,
    questionLength: 500,
    optionLength: 200,
} as const;

/**
 * Indexes of the options that repeat another one. Like the backend, it ignores
 * surrounding spaces but not case. Blank options are just not filled in yet.
 */
export function findDuplicateOptions(options: string[]): number[] {
    const trimmed = options.map((opt) => opt.trim());
    return trimmed.flatMap((opt, i) =>
        opt && trimmed.some((other, j) => j !== i && other === opt) ? [i] : []
    );
}

/** The first problem that prevents saving the quiz, as a message for the user, or null. */
export function getQuizError(
    title: string,
    questions: Pick<QuizFormQuestion, "text" | "options">[]
): string | null {
    if (!title.trim()) return "Add a title";
    if (title.trim().length > QUIZ_LIMITS.titleLength) {
        return `Keep the title within ${QUIZ_LIMITS.titleLength} characters`;
    }
    if (questions.length === 0) return "Add at least one question";
    if (questions.length > QUIZ_LIMITS.questions) return `Use at most ${QUIZ_LIMITS.questions} questions`;

    for (const [i, { text, options }] of questions.entries()) {
        const label = `Question ${i + 1}`;

        if (!text.trim() || options.some((opt) => !opt.trim())) {
            return `${label}: fill in the question and every answer`;
        }
        if (text.trim().length > QUIZ_LIMITS.questionLength) {
            return `${label}: keep the text within ${QUIZ_LIMITS.questionLength} characters`;
        }
        if (options.some((opt) => opt.trim().length > QUIZ_LIMITS.optionLength)) {
            return `${label}: keep every answer within ${QUIZ_LIMITS.optionLength} characters`;
        }
        if (findDuplicateOptions(options).length > 0) {
            return `${label}: answers must be different`;
        }
    }

    return null;
}
