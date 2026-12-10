import { ReactNode } from "react";
import { X } from "lucide-react";

interface PlayHeaderProps {
    title: ReactNode;
    onExit: () => void;
    exitLabel?: string;
    right?: ReactNode;
}

/** Minimal, distraction-free header used while playing. */
export function PlayHeader({ title, onExit, exitLabel = "Exit", right }: PlayHeaderProps) {
    return (
        <header className="play-header">
            <button type="button" className="play-header__exit" onClick={onExit} aria-label={exitLabel} title={exitLabel}>
                <X size={20} />
            </button>
            <div className="play-header__title">{title}</div>
            <div className="play-header__right">{right}</div>
        </header>
    );
}
