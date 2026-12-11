import { ReactNode, useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "./Button";
import { ErrorAlert } from "./Feedback";

interface ConfirmDialogProps {
    open: boolean;
    title: string;
    description: ReactNode;
    confirmLabel: string;
    cancelLabel?: string;
    loading?: boolean;
    error?: string | null;
    onConfirm: () => void;
    onCancel: () => void;
}

/**
 * Modal confirmation built on the native <dialog>: it traps focus, closes on
 * Escape and restores focus to the trigger when it closes.
 */
export function ConfirmDialog({
    open,
    title,
    description,
    confirmLabel,
    cancelLabel = "Cancel",
    loading = false,
    error,
    onConfirm,
    onCancel,
}: ConfirmDialogProps) {
    const ref = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal?.();
        if (!open && dialog.open) dialog.close?.();
    }, [open]);

    return (
        <dialog
            ref={ref}
            className="dialog"
            aria-labelledby="dialog-title"
            aria-describedby="dialog-description"
            onCancel={(e) => {
                // Escape key: keep the dialog open while the action is running.
                e.preventDefault();
                if (!loading) onCancel();
            }}
            onClick={(e) => {
                // A click on the backdrop lands on the <dialog> element itself.
                if (e.target === e.currentTarget && !loading) onCancel();
            }}
        >
            {open && (
                <div className="dialog__panel">
                    <div className="dialog__icon" aria-hidden="true">
                        <AlertTriangle size={22} />
                    </div>
                    <h2 id="dialog-title" className="dialog__title">{title}</h2>
                    <div id="dialog-description" className="dialog__text">{description}</div>

                    {error && <div className="dialog__error"><ErrorAlert>{error}</ErrorAlert></div>}

                    <div className="dialog__actions">
                        <Button variant="secondary" onClick={onCancel} disabled={loading} autoFocus>
                            {cancelLabel}
                        </Button>
                        <Button variant="danger" onClick={onConfirm} loading={loading}>
                            {confirmLabel}
                        </Button>
                    </div>
                </div>
            )}
        </dialog>
    );
}
