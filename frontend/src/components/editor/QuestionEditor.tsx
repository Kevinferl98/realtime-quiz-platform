import { forwardRef } from "react";
import { AlertCircle, Check } from "lucide-react";
import { ANSWER_LETTERS } from "../../lib/visual";
import { findDuplicateOptions, QUIZ_LIMITS } from "../../lib/quizValidation";

interface QuestionEditorProps {
    index: number;
    text: string;
    options: string[];
    correctIndex: number;
    onTextChange: (value: string) => void;
    onOptionChange: (optIndex: number, value: string) => void;
    onCorrectChange: (optIndex: number) => void;
}

export const QuestionEditor = forwardRef<HTMLInputElement, QuestionEditorProps>(function QuestionEditor(
    { index, text, options, correctIndex, onTextChange, onOptionChange, onCorrectChange },
    ref
) {
    const duplicates = findDuplicateOptions(options);
    const hasDuplicates = duplicates.length > 0;
    const complete = text.trim() !== "" && options.every((o) => o.trim() !== "") && !hasDuplicates;
    const questionId = `question-${index}`;
    const errorId = `${questionId}-error`;

    return (
        <fieldset className="q-editor card animate-in">
            <legend className="sr-only">Question {index + 1}</legend>
            <div className="q-editor__head">
                <span className="q-editor__number">Q{index + 1}</span>
                <label htmlFor={questionId} className="sr-only">Question text</label>
                <input
                    ref={ref}
                    id={questionId}
                    className="q-editor__question"
                    type="text"
                    placeholder="Type your question…"
                    maxLength={QUIZ_LIMITS.questionLength}
                    value={text}
                    onChange={(e) => onTextChange(e.target.value)}
                />
                <span
                    className={`q-editor__status${complete ? " is-complete" : ""}`}
                    title={complete ? "Complete" : "Fill in the question and use different options"}
                >
                    <Check size={14} strokeWidth={3} />
                </span>
            </div>

            <div className="q-editor__options">
                {options.map((opt, idx) => {
                    const isCorrect = correctIndex === idx;
                    const isDuplicate = duplicates.includes(idx);
                    return (
                        <div
                            key={idx}
                            className={`q-option q-option--${idx % 4}${isCorrect ? " is-correct" : ""}${isDuplicate ? " is-duplicate" : ""}`}
                        >
                            <span className="q-option__letter" aria-hidden="true">{ANSWER_LETTERS[idx]}</span>
                            <input
                                className="q-option__input"
                                type="text"
                                value={opt}
                                placeholder={`Answer ${ANSWER_LETTERS[idx]}`}
                                maxLength={QUIZ_LIMITS.optionLength}
                                aria-label={`Answer ${ANSWER_LETTERS[idx]}`}
                                aria-invalid={isDuplicate}
                                aria-describedby={isDuplicate ? errorId : undefined}
                                onChange={(e) => onOptionChange(idx, e.target.value)}
                            />
                            <label className="q-option__correct" title="Mark as correct answer">
                                <input
                                    type="radio"
                                    name={`correct-${index}`}
                                    checked={isCorrect}
                                    onChange={() => onCorrectChange(idx)}
                                    aria-label={`Answer ${ANSWER_LETTERS[idx]} is correct`}
                                />
                                <Check size={14} strokeWidth={3} aria-hidden="true" />
                                <span className="q-option__correct-text">{isCorrect ? "Correct" : "Mark correct"}</span>
                            </label>
                        </div>
                    );
                })}
            </div>

            {hasDuplicates && (
                <p id={errorId} className="q-editor__error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" />
                    Answers {duplicates.map((idx) => ANSWER_LETTERS[idx]).join(", ")} must be different
                </p>
            )}
        </fieldset>
    );
});
