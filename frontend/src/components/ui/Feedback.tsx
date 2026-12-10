import { ReactNode } from "react";
import { AlertCircle } from "lucide-react";

export function Spinner({ large = false, label = "Loading" }: { large?: boolean; label?: string }) {
    return <span className={`spinner${large ? " spinner--lg" : ""}`} role="status" aria-label={label} />;
}

export function LoadingBlock({ message }: { message: string }) {
    return (
        <div className="loading-block">
            <Spinner large label={message} />
            <p>{message}</p>
        </div>
    );
}

export function ErrorAlert({ children }: { children: ReactNode }) {
    return (
        <div className="alert" role="alert">
            <AlertCircle size={18} />
            <div>{children}</div>
        </div>
    );
}

interface EmptyStateProps {
    icon: ReactNode;
    title: string;
    description?: string;
    action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
    return (
        <div className="empty-state animate-in">
            <div className="empty-state__icon">{icon}</div>
            <h3>{title}</h3>
            {description && <p>{description}</p>}
            {action}
        </div>
    );
}
