import { ReactNode, useContext, useEffect } from "react";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "../components/ui/AppShell";
import { Button } from "../components/ui/Button";
import { EmptyState, LoadingBlock } from "../components/ui/Feedback";
import { AuthContext } from "./AuthContext";

/** Renders a page only for logged-in users; the others are sent to the login and back. */
export function RequireAuth({ children }: { children: ReactNode }) {
    const { keycloak, initialized, authenticated, initFailed } = useContext(AuthContext);

    // After a failure the user decides when to retry: a login that keeps failing would redirect forever.
    const loggedOut = initialized && !authenticated && !initFailed;

    useEffect(() => {
        if (loggedOut) {
            keycloak.login();
        }
    }, [loggedOut, keycloak]);

    if (authenticated) return children;

    return (
        <AppShell>
            {initFailed ? (
                <EmptyState
                    icon={<ShieldAlert size={26} />}
                    title="We couldn't check your login"
                    description="The login service didn't answer as expected."
                    action={<Button onClick={() => keycloak.login()}>Try again</Button>}
                />
            ) : (
                <LoadingBlock message={loggedOut ? "Redirecting to login…" : "Loading…"} />
            )}
        </AppShell>
    );
}
