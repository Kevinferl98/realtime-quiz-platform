import { ReactNode, useContext } from "react";
import { Link, NavLink } from "react-router-dom";
import { LogIn, LogOut, Zap } from "lucide-react";
import { AuthContext } from "../../auth/AuthContext";
import { Avatar } from "./Avatar";
import { Button } from "./Button";

export function Brand() {
    return (
        <Link to="/" className="brand" aria-label="QuizPlatform home">
            <span className="brand__mark"><Zap size={18} strokeWidth={2.5} fill="currentColor" /></span>
            <span className="brand__name">Quiz<span>Platform</span></span>
        </Link>
    );
}

export function AppHeader() {
    const { keycloak, initialized, authenticated } = useContext(AuthContext);
    const username = keycloak.tokenParsed?.preferred_username as string | undefined;

    const navClass = ({ isActive }: { isActive: boolean }) => `app-nav__link${isActive ? " active" : ""}`;

    return (
        <header className="app-header">
            <div className="container app-header__inner">
                <Brand />

                <nav className="app-nav" aria-label="Main">
                    <NavLink to="/" end className={navClass}>Explore</NavLink>
                    {authenticated && (
                        <>
                            <NavLink to="/my-quizzes" className={navClass}>My quizzes</NavLink>
                            <NavLink to="/create-room" className={navClass}>Host a game</NavLink>
                        </>
                    )}
                </nav>

                {authenticated ? (
                    <div className="user-chip">
                        <Avatar name={username ?? "?"} size={30} />
                        <span className="user-chip__name">{username}</span>
                        <Button
                            variant="ghost"
                            size="sm"
                            icon
                            onClick={() => keycloak.logout({ redirectUri: window.location.origin })}
                            aria-label="Log out"
                            title="Log out"
                        >
                            <LogOut size={16} />
                        </Button>
                    </div>
                ) : initialized && (
                    <Button variant="primary" size="sm" onClick={() => keycloak.login()}>
                        <LogIn size={16} /> Log in
                    </Button>
                )}
            </div>
        </header>
    );
}

export function AppShell({ children, narrow = false }: { children: ReactNode; narrow?: boolean }) {
    return (
        <>
            <AppHeader />
            <main className={`container page${narrow ? " container--narrow" : ""}`}>
                {children}
            </main>
        </>
    );
}
