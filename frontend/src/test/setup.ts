import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { FakeWebSocket } from "./FakeWebSocket";

// The real keycloak-js instance talks to a Keycloak server; tests use a
// plain object they can reconfigure (see resetKeycloak).
vi.mock("../auth/keycloak", () => ({
    default: {
        authenticated: false,
        token: undefined,
        tokenParsed: undefined,
        updateToken: vi.fn(),
        login: vi.fn(),
        logout: vi.fn(),
        init: vi.fn(),
    },
}));

beforeEach(() => {
    FakeWebSocket.instances = [];
    sessionStorage.clear();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("alert", vi.fn());
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});
