import { Play, SearchX } from "lucide-react";
import { Quiz } from "../../types/quiz";
import { Button } from "../ui/Button";
import { EmptyState, ErrorAlert } from "../ui/Feedback";
import { QuizCard, QuizGridSkeleton } from "../ui/QuizCard";

interface QuizListProps {
    quizzes: Quiz[];
    loading: boolean;
    error: string | null;
    onPlay: (quizId: string) => void;
}

export function QuizList({ quizzes, loading, error, onPlay }: QuizListProps) {
    if (loading) return <QuizGridSkeleton />;
    if (error) return <ErrorAlert>{error}</ErrorAlert>;

    if (quizzes.length === 0) {
        return (
            <EmptyState
                icon={<SearchX size={26} />}
                title="No quizzes yet"
                description="Be the first one: create a quiz and it will show up here for everyone to play."
            />
        );
    }

    return (
        <div className="quiz-grid">
            {quizzes.map((quiz, i) => (
                <QuizCard
                    key={quiz.quizId}
                    id={quiz.quizId}
                    title={quiz.title}
                    index={i}
                    meta={<span className="badge">Solo</span>}
                    actions={
                        <Button size="sm" onClick={() => onPlay(quiz.quizId)}>
                            <Play size={14} fill="currentColor" /> Play
                        </Button>
                    }
                />
            ))}
        </div>
    );
}
