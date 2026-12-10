import { ReactNode } from "react";
import { BookOpen, Brain, Globe, Lightbulb, Puzzle, Rocket, Star, Trophy } from "lucide-react";
import { coverGradient, hashString } from "../../lib/visual";

const COVER_ICONS = [Brain, Lightbulb, Puzzle, Rocket, Globe, Trophy, Star, BookOpen];

interface QuizCardProps {
    id: string;
    title: string;
    meta?: ReactNode;
    actions: ReactNode;
    index?: number;
}

export function QuizCard({ id, title, meta, actions, index = 0 }: QuizCardProps) {
    const Icon = COVER_ICONS[hashString(id + title) % COVER_ICONS.length];

    return (
        <article className="quiz-card" style={{ animationDelay: `${Math.min(index, 10) * 40}ms` }}>
            <div className="quiz-card__cover" style={{ background: coverGradient(id) }}>
                <Icon size={40} strokeWidth={1.75} />
            </div>
            <div className="quiz-card__body">
                <h3 className="quiz-card__title" title={title}>{title}</h3>
                <div className="quiz-card__footer">
                    <div>{meta}</div>
                    {actions}
                </div>
            </div>
        </article>
    );
}

export function QuizGridSkeleton({ count = 6 }: { count?: number }) {
    return (
        <div className="quiz-grid" aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className="skeleton quiz-card--skeleton" />
            ))}
        </div>
    );
}
