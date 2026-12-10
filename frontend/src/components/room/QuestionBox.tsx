import { CheckCircle2, Clock, Hourglass, Lock, XCircle } from "lucide-react";
import { Question } from "../../types/room";
import { AnswerButton, AnswerState } from "../play/AnswerButton";

interface QuestionBoxProps {
    question: Question;
    timer: number;
    totalTime: number;
    selectedAnswer: string | null;
    correctAnswer: string | null;
    onAnswer: (answer: string) => void;
}

function answerState(opt: string, selected: string | null, correct: string | null): AnswerState {
    if (correct) {
        if (opt === correct) return "correct";
        if (opt === selected) return "wrong";
        return "dimmed";
    }
    if (selected) return opt === selected ? "selected" : "dimmed";
    return "idle";
}

function TimerRing({ timer, totalTime, stopped }: { timer: number; totalTime: number; stopped: boolean }) {
    const radius = 26;
    const circumference = 2 * Math.PI * radius;
    const ratio = totalTime > 0 ? Math.max(0, Math.min(1, timer / totalTime)) : 0;
    const urgent = !stopped && timer <= 5;

    return (
        <div className={`timer${urgent ? " is-urgent" : ""}`} role="timer" aria-label={`${timer} seconds left`}>
            <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
                <circle cx="32" cy="32" r={radius} className="timer__track" />
                <circle
                    cx="32"
                    cy="32"
                    r={radius}
                    className="timer__value"
                    strokeDasharray={circumference}
                    strokeDashoffset={circumference * (1 - ratio)}
                    style={{ transition: stopped ? "none" : undefined }}
                />
            </svg>
            <span className="timer__num">{timer}</span>
        </div>
    );
}

function StatusBanner({ selected, correct, timer }: { selected: string | null; correct: string | null; timer: number }) {
    if (correct) {
        if (!selected) return <div className="status-banner is-wrong"><Clock size={20} /> Time's up! No answer this round.</div>;
        return selected === correct ? (
            <div className="status-banner is-correct"><CheckCircle2 size={20} /> Correct! Points incoming.</div>
        ) : (
            <div className="status-banner is-wrong"><XCircle size={20} /> Not this time.</div>
        );
    }
    if (selected) return <div className="status-banner is-info"><Lock size={20} /> Answer locked in. Waiting for the others…</div>;
    if (timer <= 0) return <div className="status-banner is-info"><Hourglass size={20} /> Time's up! Revealing the answer…</div>;
    return null;
}

export function QuestionBox({ question, timer, totalTime, selectedAnswer, correctAnswer, onAnswer }: QuestionBoxProps) {
    const locked = !!selectedAnswer || !!correctAnswer || timer <= 0;

    return (
        <div className="room-question" key={question.id}>
            <div className="room-question__top">
                <TimerRing timer={timer} totalTime={totalTime} stopped={!!correctAnswer} />
            </div>

            <h2 className="room-question__text">{question.question_text}</h2>

            <div className="answers answers--room">
                {question.options.map((opt, i) => (
                    <AnswerButton
                        key={i}
                        index={i}
                        label={opt}
                        state={answerState(opt, selectedAnswer, correctAnswer)}
                        disabled={locked}
                        onClick={() => onAnswer(opt)}
                    />
                ))}
            </div>

            <div className="room-question__status" aria-live="polite">
                <StatusBanner selected={selectedAnswer} correct={correctAnswer} timer={timer} />
            </div>
        </div>
    );
}
