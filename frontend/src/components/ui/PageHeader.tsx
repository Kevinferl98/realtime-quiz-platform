import { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

interface PageHeaderProps {
    title: ReactNode;
    subtitle?: ReactNode;
    backLabel?: string;
    onBack?: () => void;
    actions?: ReactNode;
}

export function PageHeader({ title, subtitle, backLabel, onBack, actions }: PageHeaderProps) {
    return (
        <header className="page-header animate-in">
            <div>
                {onBack && (
                    <button type="button" className="page-header__eyebrow" onClick={onBack}>
                        <ArrowLeft size={15} /> {backLabel ?? "Back"}
                    </button>
                )}
                <h1 className="page-header__title">{title}</h1>
                {subtitle && <p className="page-header__subtitle">{subtitle}</p>}
            </div>
            {actions}
        </header>
    );
}
