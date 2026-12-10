import "../../styles/home/AuthBar.css"

interface AuthBarProps {
    authenticated: boolean;
    username?: string;
    onLogin: () => void;
    onLogout: () => void;
}

export function AuthBar({ authenticated, username, onLogin, onLogout }: AuthBarProps) {
    return (
        <div className="mq-auth-bar">
            {!authenticated ? (
                <button className="mq-btn-outline" onClick={onLogin}>Login</button>
            ) : (
                <div className="mq-user-pill">
                    <span className="mq-username">Hi, <strong>{username}</strong></span>
                    <button className="mq-btn-danger-sm" onClick={onLogout}>Logout</button>
                </div>
            )}
        </div>
    );
}