import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyButtonProps {
    value: string;
    label: string;
    className?: string;
}

export function CopyButton({ value, label, className = "" }: CopyButtonProps) {
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!copied) return;
        const t = setTimeout(() => setCopied(false), 1800);
        return () => clearTimeout(t);
    }, [copied]);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
        } catch {
            /* Clipboard can be unavailable on insecure origins; nothing to do. */
        }
    };

    return (
        <button type="button" className={`copy-btn ${className}`} onClick={copy} aria-live="polite">
            {copied ? <Check size={16} /> : <Copy size={16} />}
            <span>{copied ? "Copied!" : label}</span>
        </button>
    );
}
