import { Radio, SearchX } from "lucide-react";
import { useCreateGameRoom } from "../hooks/useCreateGameRoom";
import { AppShell } from "../components/ui/AppShell";
import { PageHeader } from "../components/ui/PageHeader";
import { Pagination } from "../components/ui/Pagination";
import { Button } from "../components/ui/Button";
import { EmptyState, ErrorAlert } from "../components/ui/Feedback";
import { QuizCard, QuizGridSkeleton } from "../components/ui/QuizCard";

export default function CreateGameRoom() {
    const { state, actions } = useCreateGameRoom();

    const renderList = () => {
        if (state.loading) return <QuizGridSkeleton />;
        if (state.error) return <ErrorAlert>{state.error}</ErrorAlert>;

        if (state.quizzes.length === 0) {
            return (
                <EmptyState
                    icon={<SearchX size={26} />}
                    title="No quizzes available"
                    description="Create a quiz first, then come back here to host a live game."
                />
            );
        }

        return (
            <div className="quiz-grid">
                {state.quizzes.map((quiz, i) => {
                    const opening = state.creatingRoomId === quiz.quizId;
                    return (
                        <QuizCard
                            key={quiz.quizId}
                            id={quiz.quizId}
                            title={quiz.title}
                            index={i}
                            meta={<span className="badge">Multiplayer</span>}
                            actions={
                                <Button
                                    size="sm"
                                    variant="gradient"
                                    loading={opening}
                                    disabled={!!state.creatingRoomId && !opening}
                                    onClick={() => actions.createRoom(quiz.quizId)}
                                >
                                    {!opening && <Radio size={14} />}
                                    {opening ? "Opening…" : "Host"}
                                </Button>
                            }
                        />
                    );
                })}
            </div>
        );
    };

    return (
        <AppShell>
            <PageHeader
                title={<>Host a <span className="text-gradient">live game</span></>}
                subtitle="Pick a quiz, open a room and share the code. Everyone answers at the same time and the fastest correct answers score the most."
                onBack={actions.goHome}
                backLabel="Home"
            />
            {renderList()}
            <Pagination page={state.page} pages={state.pages} onChange={actions.setPage} />
        </AppShell>
    );
}
