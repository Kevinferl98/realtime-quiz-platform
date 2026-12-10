/* Deterministic visuals derived from a string (quiz id, player name). */

const COVER_GRADIENTS = [
    "linear-gradient(135deg, #6c4cf5 0%, #a855f7 100%)",
    "linear-gradient(135deg, #f43f5e 0%, #fb923c 100%)",
    "linear-gradient(135deg, #0ea5e9 0%, #6366f1 100%)",
    "linear-gradient(135deg, #10b981 0%, #06b6d4 100%)",
    "linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)",
    "linear-gradient(135deg, #ec4899 0%, #8b5cf6 100%)",
    "linear-gradient(135deg, #14b8a6 0%, #84cc16 100%)",
    "linear-gradient(135deg, #3b82f6 0%, #22d3ee 100%)",
];

const AVATAR_COLORS = [
    "#6c4cf5", "#ec4899", "#f43f5e", "#f97316", "#f59e0b",
    "#10b981", "#14b8a6", "#0ea5e9", "#3b82f6", "#8b5cf6",
];

/** FNV-1a with a final avalanche step, so similar strings still spread out. */
export function hashString(value: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85ebca6b);
    hash ^= hash >>> 13;
    return hash >>> 0;
}

export function coverGradient(seed: string): string {
    return COVER_GRADIENTS[hashString(seed) % COVER_GRADIENTS.length];
}

export function avatarColor(name: string): string {
    return AVATAR_COLORS[hashString(name) % AVATAR_COLORS.length];
}

export function initials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2);
    return parts[0][0] + parts[1][0];
}

export const ANSWER_LETTERS = ["A", "B", "C", "D", "E", "F"];
