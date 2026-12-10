import { Play, Users } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { CopyButton } from "./CopyButton";

interface WaitingRoomProps {
    roomId?: string;
    players: string[];
    role: "host" | "player";
    onStart: () => void;
}

export function WaitingRoom({ roomId, players, role, onStart }: WaitingRoomProps) {
    const isHost = role === "host";
    const inviteLink = typeof window !== "undefined" ? window.location.href : "";

    return (
        <div className="waiting">
            <section className="waiting__code room-card">
                <span className="waiting__eyebrow">{isHost ? "Invite players with this code" : "Room code"}</span>
                <div className="waiting__code-value" aria-label={`Room code ${roomId}`}>
                    {(roomId ?? "").split("").map((c, i) => <span key={i}>{c}</span>)}
                </div>
                <div className="waiting__share">
                    <CopyButton value={roomId ?? ""} label="Copy code" />
                    <CopyButton value={inviteLink} label="Copy invite link" />
                </div>
            </section>

            <section className="waiting__players" aria-labelledby="players-title">
                <div className="waiting__players-head">
                    <h2 id="players-title"><Users size={20} /> Players</h2>
                    <span className="room-pill">{players.length} joined</span>
                </div>

                {players.length === 0 ? (
                    <div className="waiting__empty">
                        <div className="dots" aria-hidden="true"><span /><span /><span /></div>
                        <p>Waiting for the first player to join…</p>
                    </div>
                ) : (
                    <ul className="player-grid">
                        {players.map((p, i) => (
                            <li key={`${p}-${i}`} className="player-chip">
                                <Avatar name={p} size={36} />
                                <span>{p}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <section className="waiting__footer">
                {isHost ? (
                    <>
                        <Button variant="gradient" size="lg" onClick={onStart} disabled={players.length === 0} className="waiting__start">
                            <Play size={18} fill="currentColor" /> Start game
                        </Button>
                        <p className="room-hint">
                            {players.length === 0 ? "You need at least one player to start." : "Start whenever everyone is in. You'll play along too."}
                        </p>
                    </>
                ) : (
                    <div className="waiting__player-msg">
                        <div className="dots" aria-hidden="true"><span /><span /><span /></div>
                        <p>You're in! Waiting for the host to start the game…</p>
                    </div>
                )}
            </section>
        </div>
    );
}
