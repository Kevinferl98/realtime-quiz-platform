import { useEffect, useRef, useState } from "react";
import keycloak from "./keycloak";
import { AuthContext } from "./AuthContext";

// keycloak-js never gives up on the silent SSO iframe, so a blocked one would leave the app loading forever.
const INIT_TIMEOUT_MS = 10_000;

/** Whether Keycloak has just sent the user back here with the result of a login. */
function isLoginCallback() {
    const params = new URLSearchParams(window.location.hash.slice(1));
    return params.has("state") && (params.has("code") || params.has("error"));
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [auth, setAuth] = useState({ initialized: false, authenticated: false, initFailed: false });

    // Keycloak can only be initialized once, but StrictMode runs the effect twice.
    const initRef = useRef<Promise<boolean> | null>(null);

    useEffect(() => {
        let active = true;

        const settle = (authenticated: boolean, initFailed = false) => {
            if (!active) return;
            clearTimeout(timeout);
            setAuth({ initialized: true, authenticated, initFailed });
        };

        const timeout = setTimeout(() => {
            console.error("Keycloak init timed out");
            settle(false, true);
        }, INIT_TIMEOUT_MS);

        // No redirectUri: logging in must bring the user back to the page they were on.
        initRef.current ??= keycloak.init({
            onLoad: "check-sso",
            // With this option keycloak-js tests its iframes before reading the login result, and a
            // blocked iframe would make it drop that result: coming back from a login must not need them.
            ...(!isLoginCallback() && {
                silentCheckSsoRedirectUri: `${window.location.origin}/silent-check-sso.html`
            }),
            pkceMethod: "S256",
            checkLoginIframe: false
        });

        initRef.current.then((authenticated) => settle(authenticated)).catch((err) => {
            console.error("Keycloak init error:", err);
            settle(false, true);
        });

        return () => {
            active = false;
            clearTimeout(timeout);
        };
    }, []);

    return (
        <AuthContext.Provider value={{ keycloak, ...auth }}>
            {children}
        </AuthContext.Provider>
    );
}
