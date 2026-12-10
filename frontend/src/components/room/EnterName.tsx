import { FormEvent } from "react";
import { ArrowRight, UserRound } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";

interface EnterNameProps {
    roomId?: string;
    name: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
}

export function EnterName({ roomId, name, onChange, onSubmit }: EnterNameProps) {
    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        onSubmit();
    };

    return (
        <form className="room-card enter-name" onSubmit={handleSubmit}>
            <div className="enter-name__avatar">
                {name.trim() ? <Avatar name={name} size={72} /> : <span className="enter-name__placeholder"><UserRound size={32} /></span>}
            </div>
            <h1>Pick a nickname</h1>
            <p>You're joining room <strong className="room-code-inline">{roomId}</strong>. This is how other players will see you.</p>
            <label htmlFor="nickname" className="sr-only">Nickname</label>
            <input
                id="nickname"
                className="room-input"
                type="text"
                placeholder="Your nickname"
                maxLength={24}
                autoComplete="nickname"
                autoFocus
                value={name}
                onChange={(e) => onChange(e.target.value)}
            />
            <Button type="submit" variant="gradient" size="lg" block disabled={!name.trim()}>
                Join game <ArrowRight size={18} />
            </Button>
        </form>
    );
}
