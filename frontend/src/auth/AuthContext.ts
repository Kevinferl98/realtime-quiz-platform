import { createContext } from "react";
import keycloak from "./keycloak";

export interface AuthContextType {
    keycloak: typeof keycloak;
    authenticated: boolean;
}

export const AuthContext = createContext<AuthContextType>({
    keycloak,
    authenticated: false
});
