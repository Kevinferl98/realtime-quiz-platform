import { forwardRef } from "react";
import { Check } from "lucide-react";
import { ANSWER_LETTERS } from "../../lib/visual";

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
    const complete = text.trim() !== "" && options.every((o) => o.trim() !== "");
    const questionId = `question-${index}`;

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
                    value={text}
                    onChange={(e) => onTextChange(e.target.value)}
                />
                <span
                    className={`q-editor__status${complete ? " is-complete" : ""}`}
                    title={complete ? "Complete" : "Fill in the question and all options"}
                >
                    <Check size={14} strokeWidth={3} />
                </span>
            </div>

            <div className="q-editor__options">
                {options.map((opt, idx) => {
                    const isCorrect = correctIndex === idx;
                    return (
                        <div key={idx} className={`q-option q-option--${idx % 4}${isCorrect ? " is-correct" : ""}`}>
                            <span className="q-option__letter" aria-hidden="true">{ANSWER_LETTERS[idx]}</span>
                            <input
                                className="q-option__input"
                                type="text"
                                value={opt}
                                placeholder={`Answer ${ANSWER_LETTERS[idx]}`}
                                aria-label={`Answer ${ANSWER_LETTERS[idx]}`}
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
        </fieldset>
    );
});
