import { ReactNode } from "react";
import { ArrowUpRight, FolderOpen, MonitorPlay, PenLine, Sparkles } from "lucide-react";

interface MainActionsProps {
    authenticated: boolean;
    onCreateQuiz: () => void;
    onCreateRoom: () => void;
    onMyQuizzes: () => void;
    onGenerateAI: () => void;
}

interface ActionProps {
    tone: "violet" | "pink" | "blue" | "green";
    icon: ReactNode;
    title: string;
    description: string;
    onClick: () => void;
}

function ActionCard({ tone, icon, title, description, onClick }: ActionProps) {
    return (
        <button type="button" className={`action-card action-card--${tone}`} onClick={onClick}>
            <span className="action-card__icon">{icon}</span>
            <span className="action-card__text">
                <span className="action-card__title">{title}</span>
                <span className="action-card__desc">{description}</span>
            </span>
            <ArrowUpRight className="action-card__arrow" size={18} />
        </button>
    );
}

export function MainActions({ authenticated, onCreateQuiz, onCreateRoom, onMyQuizzes, onGenerateAI }: MainActionsProps) {
    return (
        <div className="actions-grid">
            <ActionCard
                tone="violet"
                icon={<PenLine size={22} />}
                title="Create a quiz"
                description="Write your own questions"
                onClick={onCreateQuiz}
            />
            <ActionCard
                tone="pink"
                icon={<Sparkles size={22} />}
                title="Generate with AI"
                description="A full quiz in seconds"
                onClick={onGenerateAI}
            />
            <ActionCard
                tone="blue"
                icon={<MonitorPlay size={22} />}
                title="Host a live game"
                description="Play together in real time"
                onClick={onCreateRoom}
            />
            {authenticated && (
                <ActionCard
                    tone="green"
                    icon={<FolderOpen size={22} />}
                    title="My quizzes"
                    description="Manage your creations"
                    onClick={onMyQuizzes}
                />
            )}
        </div>
    );
}
