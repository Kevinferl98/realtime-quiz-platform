import { AlertCircle, RotateCcw, Sparkles, Wand2 } from "lucide-react";
import { useGenerateAI } from "../hooks/useGenerateAI";
import { AppShell } from "../components/ui/AppShell";
import { PageHeader } from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import { ErrorAlert } from "../components/ui/Feedback";
import { AIConfigForm } from "../components/generateAI/AIConfigForm";
import { QuestionEditor } from "../components/editor/QuestionEditor";
import { ActionBar } from "../components/editor/ActionBar";
import { QUIZ_LIMITS } from "../lib/quizValidation";

function GeneratingState() {
  return (
    <div className="ai-loading card animate-in" role="status" aria-live="polite">
      <div className="ai-loading__orb">
        <Wand2 size={30} />
      </div>
      <h3>Crafting your quiz…</h3>
      <p>The AI is writing balanced questions and checking the answers. This usually takes a few seconds.</p>
      <div className="ai-loading__lines" aria-hidden="true">
        <span className="skeleton" />
        <span className="skeleton" />
        <span className="skeleton" />
      </div>
    </div>
  );
}

export default function GenerateAI() {
  const { state, actions } = useGenerateAI();
  const preview = state.previewQuiz;

  return (
    <AppShell narrow>
      <PageHeader
        title={<>Generate with <span className="text-gradient text-gradient--ai">AI</span></>}
        subtitle={
          preview
            ? "Here's your draft. Tweak anything you like before saving it."
            : "Describe a topic and get a ready-to-play quiz in seconds."
        }
        onBack={actions.goHome}
        backLabel="Home"
      />

      {state.error && !state.loading && (
        <div className="editor__alert"><ErrorAlert>{state.error}</ErrorAlert></div>
      )}

      {state.loading && <GeneratingState />}

      {!state.loading && !preview && (
        <AIConfigForm
          topic={state.topic}
          numQuestions={state.numQuestions}
          difficulty={state.difficulty}
          language={state.language}
          onTopicChange={actions.setTopic}
          onNumQuestionsChange={actions.setNumQuestions}
          onDifficultyChange={actions.setDifficulty}
          onLanguageChange={actions.setLanguage}
          onSubmit={actions.generate}
          onCancel={actions.goHome}
        />
      )}

      {!state.loading && preview && (
        <>
          <div className="editor">
            <div className="card card--padded field">
              <div className="field__label-row">
                <label className="field__label" htmlFor="ai-title">Quiz title</label>
                <span className="badge badge--primary"><Sparkles size={12} /> AI draft</span>
              </div>
              <input
                id="ai-title"
                className="input input--lg"
                type="text"
                maxLength={QUIZ_LIMITS.titleLength}
                value={preview.title}
                onChange={(e) => actions.updateTitle(e.target.value)}
              />
            </div>

            <div className="section-title editor__section-title">
              <h2>Questions <span className="badge">{preview.questions.length}</span></h2>
            </div>

            {preview.questions.map((q, i) => (
              <QuestionEditor
                key={i}
                index={i}
                text={q.question_text}
                options={q.options}
                correctIndex={q.correct_answer_index}
                onTextChange={(v) => actions.updateQuestionText(i, v)}
                onOptionChange={(o, v) => actions.updateOption(i, o, v)}
                onCorrectChange={(o) => actions.setCorrectOption(i, o)}
              />
            ))}
          </div>

          <ActionBar
            status={
              state.isPreviewValid
                ? <span className="status-ok"><Sparkles size={16} /> Review, then save</span>
                : <span className="status-pending"><AlertCircle size={16} /> {state.previewError}</span>
            }
          >
            <Button variant="ghost" onClick={actions.cancelPreview}>
              <RotateCcw size={16} /> Start over
            </Button>
            <Button variant="primary" onClick={actions.saveQuiz} disabled={!state.isPreviewValid}>
              Save quiz
            </Button>
          </ActionBar>
        </>
      )}
    </AppShell>
  );
}
