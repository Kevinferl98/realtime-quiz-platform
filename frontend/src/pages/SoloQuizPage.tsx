import { useEffect } from "react";
import { FileQuestion } from "lucide-react";
import { useSoloQuiz } from "../hooks/useSoloQuiz";
import { PlayHeader } from "../components/play/PlayHeader";
import { QuestionCard } from "../components/soloQuiz/QuestionCard";
import { ResultSection } from "../components/soloQuiz/ResultSection";
import { FinalResults } from "../components/soloQuiz/FinalResults";
import { AppHeader } from "../components/ui/AppShell";
import { Button } from "../components/ui/Button";
import { EmptyState, LoadingBlock } from "../components/ui/Feedback";

export default function SoloQuizPage() {
    const { state, actions } = useSoloQuiz();
    const { quiz, currentQuestion, showResult, selectedOption } = state;

    // Keyboard: 1-4 / A-D pick an answer.
    useEffect(() => {
        if (!currentQuestion || showResult || state.finished) return;

        const onKey = (e: KeyboardEvent) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            const key = e.key.toLowerCase();
            let idx = "1234".indexOf(key);
            if (idx < 0) idx = "abcd".indexOf(key);
            if (idx >= 0 && idx < currentQuestion.options.length) {
                actions.selectOption(currentQuestion.options[idx]);
            }
        };

        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [currentQuestion, showResult, state.finished, actions]);

    if (state.loading) {
        return (
            <>
                <AppHeader />
                <div className="center-screen"><LoadingBlock message="Loading quiz…" /></div>
            </>
        );
    }

    if (state.error || !quiz) {
        return (
            <>
                <AppHeader />
                <div className="center-screen">
                    <EmptyState
                        icon={<FileQuestion size={26} />}
                        title="We couldn't load this quiz"
                        description={state.error || "It may have been deleted or the link is wrong."}
                        action={<Button onClick={actions.goHome}>Back to home</Button>}
                    />
                </div>
            </>
        );
    }

    const total = quiz.questions.length;
    const answered = state.currentIndex + (showResult ? 1 : 0);
    const progress = state.finished ? 100 : (answered / total) * 100;

    return (
        <div className="play-layout">
            <PlayHeader
                title={<span className="play-header__quiz">{quiz.title}</span>}
                onExit={actions.goHome}
                exitLabel="Quit quiz"
                right={
                    <span className="score-pill" aria-label={`Score ${state.score} of ${total}`}>
                        <strong>{state.score}</strong> / {total}
                    </span>
                }
            />
            <div className="play-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
                <div className="play-progress__fill" style={{ width: `${progress}%` }} />
            </div>

            <main className="play-main">
                {state.finished ? (
                    <FinalResults
                        title={quiz.title}
                        score={state.score}
                        total={total}
                        onRestart={actions.restart}
                        onHome={actions.goHome}
                    />
                ) : (
                    currentQuestion && (
                        <QuestionCard
                            question={currentQuestion}
                            index={state.currentIndex}
                            total={total}
                            selectedOption={selectedOption}
                            showResult={showResult}
                            isCorrect={state.isCorrect}
                            onSelect={actions.selectOption}
                        />
                    )
                )}
            </main>

            {showResult && !state.finished && (
                <ResultSection
                    isCorrect={state.isCorrect}
                    isLast={state.currentIndex === total - 1}
                    onNext={actions.next}
                />
            )}
        </div>
    );
}
