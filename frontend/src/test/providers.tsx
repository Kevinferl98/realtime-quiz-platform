import { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import keycloak from "../auth/keycloak";
import { AuthContext } from "../auth/AuthContext";

interface WrapperOptions {
    /** Current URL, e.g. "/room/42". */
    url?: string;
    /** Route pattern the hook is rendered under, so useParams works. */
    path?: string;
    authenticated?: boolean;
    /** Whether Keycloak has already answered. */
    initialized?: boolean;
    /** Whether Keycloak failed to answer. */
    initFailed?: boolean;
}

/** Wrapper for renderHook: fresh QueryClient, auth context and router. */
export function createWrapper(options: WrapperOptions = {}) {
    const { url = "/", path = "/" } = options;
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    return function Wrapper({ children }: { children: ReactNode }) {
        // Read on every render, so a test can change the auth state and rerender.
        const { authenticated = false, initialized = true, initFailed = false } = options;
        return (
            <QueryClientProvider client={queryClient}>
                <AuthContext.Provider value={{ keycloak, initialized, authenticated, initFailed }}>
                    <MemoryRouter initialEntries={[url]}>
                        <Routes>
                            <Route path={path} element={children} />
                        </Routes>
                    </MemoryRouter>
                </AuthContext.Provider>
            </QueryClientProvider>
        );
    };
}

type MutableKeycloak = {
    authenticated: boolean;
    token?: string;
    tokenParsed?: Record<string, unknown>;
};

/** Configures the mocked keycloak instance from src/test/setup.ts. */
export function setKeycloak(state: MutableKeycloak): void {
    Object.assign(keycloak, { authenticated: false, token: undefined, tokenParsed: undefined }, state);
}
