import { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "gradient" | "ai" | "secondary" | "ghost" | "danger" | "danger-ghost";
type Size = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: Variant;
    size?: Size;
    block?: boolean;
    icon?: boolean;
    loading?: boolean;
    children?: ReactNode;
}

export function Button({
    variant = "primary",
    size = "md",
    block = false,
    icon = false,
    loading = false,
    className = "",
    disabled,
    children,
    type = "button",
    ...rest
}: ButtonProps) {
    const classes = [
        "btn",
        `btn--${variant}`,
        size !== "md" && `btn--${size}`,
        block && "btn--block",
        icon && "btn--icon",
        className,
    ].filter(Boolean).join(" ");

    return (
        <button
            type={type}
            className={classes}
            disabled={disabled || loading}
            aria-busy={loading || undefined}
            {...rest}
        >
            {loading && <span className="btn__spinner" aria-hidden="true" />}
            {children}
        </button>
    );
}
