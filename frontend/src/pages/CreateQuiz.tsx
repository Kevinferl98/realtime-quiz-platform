import { useEffect, useRef } from "react";
import { AlertCircle, CheckCircle2, ListPlus, Plus } from "lucide-react";
import { useCreateQuiz } from "../hooks/useCreateQuiz";
import { AppShell } from "../components/ui/AppShell";
import { PageHeader } from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/Feedback";
import { QuestionEditor } from "../components/editor/QuestionEditor";
import { ActionBar } from "../components/editor/ActionBar";

export default function CreateQuiz() {
  const { state, actions } = useCreateQuiz();
  const lastQuestionRef = useRef<HTMLInputElement>(null);
  const previousCount = useRef(state.questions.length);

  // Bring a freshly added question into view and focus it.
  useEffect(() => {
    if (state.questions.length > previousCount.current) {
      lastQuestionRef.current?.focus({ preventScroll: true });
      lastQuestionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    previousCount.current = state.questions.length;
  }, [state.questions.length]);

  const count = state.questions.length;
  const status = state.isValid ? (
    <span className="status-ok"><CheckCircle2 size={16} /> {count} {count === 1 ? "question" : "questions"} ready</span>
  ) : (
    <span className="status-pending">
      <AlertCircle size={16} />
      {!state.title.trim() ? "Add a title" : count === 0 ? "Add at least one question" : "Fill in every question and answer"}
    </span>
  );

  return (
    <AppShell narrow>
      <PageHeader
        title="Create a quiz"
        subtitle="Write your questions, mark the right answers, and share it with the world."
        onBack={actions.goHome}
        backLabel="Home"
      />

      <div className="editor">
        <div className="card card--padded field">
          <label className="field__label" htmlFor="quiz-title">Quiz title</label>
          <input
            id="quiz-title"
            className="input input--lg"
            type="text"
            placeholder="e.g. General Knowledge 2026"
            value={state.title}
            onChange={(e) => actions.setTitle(e.target.value)}
            autoFocus
          />
        </div>

        <div className="section-title editor__section-title">
          <h2>Questions {count > 0 && <span className="badge">{count}</span>}</h2>
        </div>

        {count === 0 ? (
          <EmptyState
            icon={<ListPlus size={26} />}
            title="No questions yet"
            description="Each question has four answers. Mark the correct one with the check on the right."
            action={<Button onClick={actions.addQuestion}><Plus size={16} /> Add first question</Button>}
          />
        ) : (
          <>
            {state.questions.map((q, i) => (
              <QuestionEditor
                key={i}
                ref={i === count - 1 ? lastQuestionRef : undefined}
                index={i}
                text={q.text}
                options={q.options}
                correctIndex={q.correctIndex}
                onTextChange={(v) => actions.updateQuestionText(i, v)}
                onOptionChange={(o, v) => actions.updateOption(i, o, v)}
                onCorrectChange={(o) => actions.setCorrectOption(i, o)}
              />
            ))}
            <button type="button" className="add-question" onClick={actions.addQuestion}>
              <Plus size={18} /> Add question
            </button>
          </>
        )}
      </div>

      <ActionBar status={status}>
        <Button variant="ghost" onClick={actions.goHome}>Cancel</Button>
        <Button variant="primary" onClick={actions.submit} disabled={!state.isValid}>
          Publish quiz
        </Button>
      </ActionBar>
    </AppShell>
  );
}
