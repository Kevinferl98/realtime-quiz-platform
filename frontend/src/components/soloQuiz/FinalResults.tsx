import { Home, RotateCcw, Trophy } from "lucide-react";
import { Button } from "../ui/Button";

interface Props {
  title: string;
  score: number;
  total: number;
  onRestart: () => void;
  onHome: () => void;
}

function verdict(ratio: number): { title: string; text: string } {
  if (ratio === 1) return { title: "Flawless!", text: "A perfect score. Nothing left to prove." };
  if (ratio >= 0.7) return { title: "Great job!", text: "You really know your stuff." };
  if (ratio >= 0.4) return { title: "Not bad!", text: "A solid effort. One more round?" };
  return { title: "Keep practicing", text: "Every expert started somewhere. Give it another go." };
}

export function FinalResults({ title, score, total, onRestart, onHome }: Props) {
  const ratio = total > 0 ? score / total : 0;
  const { title: heading, text } = verdict(ratio);
  const radius = 54;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="final card animate-in">
      <div className="final__ring">
        <svg viewBox="0 0 128 128" width="160" height="160" aria-hidden="true">
          <circle cx="64" cy="64" r={radius} className="final__track" />
          <circle
            cx="64"
            cy="64"
            r={radius}
            className="final__value"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - ratio)}
          />
        </svg>
        <div className="final__score">
          <strong>{score}<span>/{total}</span></strong>
          <small>{Math.round(ratio * 100)}%</small>
        </div>
        {ratio === 1 && <Trophy className="final__trophy" size={28} />}
      </div>
      <h1>{heading}</h1>
      <p>{text}</p>
      <p className="final__quiz">{title}</p>
      <div className="final__actions">
        <Button variant="secondary" size="lg" onClick={onHome}><Home size={18} /> Home</Button>
        <Button variant="primary" size="lg" onClick={onRestart}><RotateCcw size={18} /> Play again</Button>
      </div>
    </div>
  );
}
