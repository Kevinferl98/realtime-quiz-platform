import { Check, X } from "lucide-react";
import { ANSWER_LETTERS } from "../../lib/visual";

export type AnswerState = "idle" | "selected" | "correct" | "wrong" | "dimmed";

interface AnswerButtonProps {
    index: number;
    label: string;
    state: AnswerState;
    disabled: boolean;
    onClick: () => void;
}

export function AnswerButton({ index, label, state, disabled, onClick }: AnswerButtonProps) {
    return (
        <button
            type="button"
            className={`answer answer--${index % 4} is-${state}`}
            onClick={onClick}
            disabled={disabled}
            aria-pressed={state === "selected" || undefined}
            style={{ animationDelay: `${index * 50}ms` }}
        >
            <span className="answer__letter" aria-hidden="true">{ANSWER_LETTERS[index]}</span>
            <span className="answer__label">{label}</span>
            {state === "correct" && <Check className="answer__mark" size={22} strokeWidth={3} aria-label="Correct answer" />}
            {state === "wrong" && <X className="answer__mark" size={22} strokeWidth={3} aria-label="Wrong answer" />}
        </button>
    );
}
