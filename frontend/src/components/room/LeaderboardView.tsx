import { Crown } from "lucide-react";
import { LeaderboardEntry } from "../../types/room";
import { Avatar } from "../ui/Avatar";

interface LeaderboardViewProps {
    leaderboard: LeaderboardEntry[];
    isFinal: boolean;
}

const PODIUM_ORDER = [1, 0, 2]; // 2nd, 1st, 3rd

export function LeaderboardView({ leaderboard, isFinal }: LeaderboardViewProps) {
    if (leaderboard.length === 0) return null;

    return (
        <div className="leaderboard">
            <div className="leaderboard__head">
                <span className="room-pill">{isFinal ? "Game over" : "After this round"}</span>
                <h1>{isFinal ? "Final results" : "Leaderboard"}</h1>
                {!isFinal && <p className="room-hint">Next question coming up…</p>}
            </div>

            <ol className="podium">
                {PODIUM_ORDER.map((rank) => {
                    const entry = leaderboard[rank];
                    if (!entry) return null;
                    return (
                        <li key={rank} className={`podium__spot podium__spot--${rank + 1}`}>
                            <div className="podium__avatar">
                                {rank === 0 && <Crown className="podium__crown" size={28} fill="currentColor" />}
                                <Avatar name={entry.name} size={rank === 0 ? 72 : 58} />
                            </div>
                            <span className="podium__name" title={entry.name}>{entry.name}</span>
                            <span className="podium__score">{entry.score.toLocaleString()} pts</span>
                            <div className="podium__pillar">
                                <span>{rank + 1}</span>
                            </div>
                        </li>
                    );
                })}
            </ol>

            {leaderboard.length > 3 && (
                <ol className="ranking" start={4}>
                    {leaderboard.slice(3).map((entry, i) => (
                        <li key={`${entry.name}-${i}`} className="ranking__row" style={{ animationDelay: `${300 + i * 50}ms` }}>
                            <span className="ranking__pos">{i + 4}</span>
                            <Avatar name={entry.name} size={32} />
                            <span className="ranking__name">{entry.name}</span>
                            <span className="ranking__score">{entry.score.toLocaleString()} pts</span>
                        </li>
                    ))}
                </ol>
            )}
        </div>
    );
}
