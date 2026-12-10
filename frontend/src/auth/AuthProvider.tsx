import { useEffect, useState } from "react";
import keycloak from "./keycloak";
import { AuthContext } from "./AuthContext";

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [authenticated, setAuthenticated] = useState(false);

    useEffect(() => {
        keycloak.init({
            onLoad: "check-sso",
            pkceMethod: "S256",
            checkLoginIframe: false,
            redirectUri: "http://localhost/"
        })
        .then((auth) => {
            setAuthenticated(auth);
        })
        .catch((err) => {
            console.error("Keycloak init error:", err);
        });
    }, []);

    return (
        <AuthContext.Provider value={{ keycloak, authenticated }}>
            {children}
        </AuthContext.Provider>
    );
}