import { ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "../ui/Button";

interface Props {
  isCorrect: boolean | null;
  isLast: boolean;
  onNext: () => void;
}

export function ResultSection({ isCorrect, isLast, onNext }: Props) {
  return (
    <div className={`feedback-bar ${isCorrect ? "is-correct" : "is-wrong"}`} role="status" aria-live="polite">
      <div className="feedback-bar__inner">
        <div className="feedback-bar__text">
          {isCorrect ? <CheckCircle2 size={28} /> : <XCircle size={28} />}
          <div>
            <strong>{isCorrect ? "Nice one!" : "Not quite"}</strong>
            <span>{isCorrect ? "That's the right answer." : "Better luck on the next one."}</span>
          </div>
        </div>
        <Button size="lg" className="feedback-bar__btn" onClick={onNext} autoFocus>
          {isLast ? "See results" : "Next question"} <ArrowRight size={18} />
        </Button>
      </div>
    </div>
  );
}
