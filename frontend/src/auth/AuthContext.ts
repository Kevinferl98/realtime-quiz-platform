import { createContext } from "react";
import keycloak from "./keycloak";

export interface AuthContextType {
    keycloak: typeof keycloak;
    /** False until Keycloak has answered: `authenticated` means nothing before that. */
    initialized: boolean;
    authenticated: boolean;
    /** Keycloak failed or did not answer in time, so we don't know whether the user is logged in. */
    initFailed: boolean;
}

export const AuthContext = createContext<AuthContextType>({
    keycloak,
    initialized: false,
    authenticated: false,
    initFailed: false
});
