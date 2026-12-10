import { AnswerButton, AnswerState } from "../play/AnswerButton";

interface Question {
  question_text: string;
  options: string[];
}

interface Props {
  question: Question;
  index: number;
  total: number;
  selectedOption: string | null;
  showResult: boolean;
  isCorrect: boolean | null;
  onSelect: (option: string) => void;
}

function answerState(option: string, selected: string | null, showResult: boolean, isCorrect: boolean | null): AnswerState {
  if (showResult) {
    if (option !== selected) return "dimmed";
    return isCorrect ? "correct" : "wrong";
  }
  return option === selected ? "selected" : "idle";
}

export function QuestionCard({ question, index, total, selectedOption, showResult, isCorrect, onSelect }: Props) {
  return (
    <div className="question" key={index}>
      <span className="question__counter">Question {index + 1} of {total}</span>
      <h2 className="question__text">{question.question_text}</h2>

      <div className="answers">
        {question.options.map((option, idx) => (
          <AnswerButton
            key={idx}
            index={idx}
            label={option}
            state={answerState(option, selectedOption, showResult, isCorrect)}
            disabled={showResult}
            onClick={() => onSelect(option)}
          />
        ))}
      </div>
    </div>
  );
}
