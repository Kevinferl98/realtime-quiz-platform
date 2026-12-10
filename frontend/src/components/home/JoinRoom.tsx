import { FormEvent } from "react";
import { ArrowRight, Hash } from "lucide-react";
import { Button } from "../ui/Button";

interface JoinRoomProps {
    roomCode: string;
    onChange: (value: string) => void;
    onJoin: () => void;
}

export function JoinRoom({ roomCode, onChange, onJoin }: JoinRoomProps) {
    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        onJoin();
    };

    return (
        <form className="join-card card" onSubmit={handleSubmit}>
            <div className="join-card__head">
                <span className="badge badge--success"><span className="live-dot" /> Live game</span>
                <h2>Got a room code?</h2>
                <p>Jump straight into a game your friends are hosting.</p>
            </div>
            <label htmlFor="room-code" className="sr-only">Room code</label>
            <div className="join-card__input">
                <Hash size={20} aria-hidden="true" />
                <input
                    id="room-code"
                    className="input input--lg input--code"
                    type="text"
                    placeholder="Enter room code"
                    autoComplete="off"
                    spellCheck={false}
                    value={roomCode}
                    onChange={(e) => onChange(e.target.value.trim().toUpperCase())}
                />
            </div>
            <Button type="submit" variant="gradient" size="lg" block disabled={!roomCode.trim()}>
                Join game <ArrowRight size={18} />
            </Button>
        </form>
    );
}
