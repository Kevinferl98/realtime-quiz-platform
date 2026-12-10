import { CSSProperties } from "react";
import { avatarColor, initials } from "../../lib/visual";

interface AvatarProps {
    name: string;
    size?: number;
}

export function Avatar({ name, size = 32 }: AvatarProps) {
    return (
        <span
            className="avatar"
            style={{ "--size": `${size}px`, background: avatarColor(name) } as CSSProperties}
            aria-hidden="true"
        >
            {initials(name)}
        </span>
    );
}
