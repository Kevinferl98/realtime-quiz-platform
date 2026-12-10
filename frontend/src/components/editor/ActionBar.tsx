import { ReactNode } from "react";

interface ActionBarProps {
    status: ReactNode;
    children: ReactNode;
}

/** Sticky footer with the primary actions of a form page. */
export function ActionBar({ status, children }: ActionBarProps) {
    return (
        <div className="action-bar">
            <div className="action-bar__inner">
                <div className="action-bar__status">{status}</div>
                <div className="action-bar__buttons">{children}</div>
            </div>
        </div>
    );
}
