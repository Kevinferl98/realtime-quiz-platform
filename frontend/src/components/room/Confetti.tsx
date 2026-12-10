import { CSSProperties, useMemo } from "react";

const COLORS = ["#f43f5e", "#3b82f6", "#f59e0b", "#10b981", "#a855f7", "#ec4899"];

/** Lightweight CSS confetti; hidden when the user prefers reduced motion. */
export function Confetti({ pieces = 80 }: { pieces?: number }) {
    const items = useMemo(
        () =>
            Array.from({ length: pieces }, (_, i) => ({
                left: (i * 97) % 100,
                delay: ((i * 37) % 30) / 10,
                duration: 3 + ((i * 53) % 25) / 10,
                rotate: (i * 71) % 360,
                color: COLORS[i % COLORS.length],
                size: 6 + ((i * 13) % 6),
            })),
        [pieces]
    );

    return (
        <div className="confetti" aria-hidden="true">
            {items.map((p, i) => (
                <span
                    key={i}
                    style={{
                        left: `${p.left}%`,
                        background: p.color,
                        width: p.size,
                        height: p.size * 0.45,
                        animationDelay: `${p.delay}s`,
                        animationDuration: `${p.duration}s`,
                        "--r": `${p.rotate}deg`,
                    } as CSSProperties}
                />
            ))}
        </div>
    );
}
