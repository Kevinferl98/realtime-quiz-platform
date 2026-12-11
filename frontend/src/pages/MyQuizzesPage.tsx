import { useNavigate } from "react-router-dom";
import { FilePlus2, Play, Plus, Trash2 } from "lucide-react";
import { useMyQuizzes } from "../hooks/useMyQuizzes";
import { AppShell } from "../components/ui/AppShell";
import { PageHeader } from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import { EmptyState, ErrorAlert } from "../components/ui/Feedback";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { QuizCard, QuizGridSkeleton } from "../components/ui/QuizCard";

export default function MyQuizzesPage() {
    const { state, actions } = useMyQuizzes();
    const navigate = useNavigate();
    const count = state.myQuizzes.length;

    const renderList = () => {
        if (state.loading && count === 0) return <QuizGridSkeleton count={3} />;
        if (state.error) return <ErrorAlert>{state.error}</ErrorAlert>;

        if (count === 0) {
            return (
                <EmptyState
                    icon={<FilePlus2 size={26} />}
                    title="You haven't created any quizzes yet"
                    description="Write your first quiz by hand or let AI generate one from any topic."
                    action={
                        <Button onClick={() => navigate("/create")}>
                            <Plus size={16} /> Create your first quiz
                        </Button>
                    }
                />
            );
        }

        return (
            <div className="quiz-grid">
                {state.myQuizzes.map((quiz, i) => (
                    <QuizCard
                        key={quiz.quizId}
                        id={quiz.quizId}
                        title={quiz.title}
                        index={i}
                        meta={
                            <Button
                                variant="danger-ghost"
                                size="sm"
                                icon
                                onClick={() => actions.requestDelete(quiz)}
                                aria-label={`Delete ${quiz.title}`}
                                title="Delete quiz"
                            >
                                <Trash2 size={16} />
                            </Button>
                        }
                        actions={
                            <Button size="sm" onClick={() => actions.playSolo(quiz.quizId)}>
                                <Play size={14} fill="currentColor" /> Play
                            </Button>
                        }
                    />
                ))}
            </div>
        );
    };

    return (
        <AppShell>
            <PageHeader
                title="My quizzes"
                subtitle={
                    count > 0
                        ? `You've created ${count} ${count === 1 ? "quiz" : "quizzes"}. Play them solo or host a live game.`
                        : "Manage and test your creations."
                }
                onBack={actions.goHome}
                backLabel="Home"
                actions={
                    count > 0 && (
                        <Button variant="primary" onClick={() => navigate("/create")}>
                            <Plus size={16} /> New quiz
                        </Button>
                    )
                }
            />
            {renderList()}

            <ConfirmDialog
                open={state.quizToDelete !== null}
                title="Delete this quiz?"
                description={
                    <>
                        <strong>{state.quizToDelete?.title}</strong> will be permanently deleted. This can't be undone.
                    </>
                }
                confirmLabel="Delete quiz"
                loading={state.deleting}
                error={state.deleteError}
                onConfirm={actions.confirmDelete}
                onCancel={actions.cancelDelete}
            />
        </AppShell>
    );
}
