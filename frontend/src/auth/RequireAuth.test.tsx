import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import keycloak from "./keycloak";
import { RequireAuth } from "./RequireAuth";
import { createWrapper } from "../test/providers";

function renderProtected(auth: { initialized: boolean; authenticated: boolean; initFailed?: boolean }) {
    return render(<RequireAuth><p>secret page</p></RequireAuth>, { wrapper: createWrapper(auth) });
}

beforeEach(() => {
    vi.mocked(keycloak.login).mockReset();
});

describe("RequireAuth", () => {
    it("waits for Keycloak without showing the page or logging in", () => {
        renderProtected({ initialized: false, authenticated: false });

        expect(screen.getByRole("status")).toBeInTheDocument();
        expect(screen.queryByText("secret page")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Log in" })).not.toBeInTheDocument();
        expect(keycloak.login).not.toHaveBeenCalled();
    });

    it("sends logged-out users to the login", () => {
        renderProtected({ initialized: true, authenticated: false });

        expect(keycloak.login).toHaveBeenCalledTimes(1);
        expect(screen.queryByText("secret page")).not.toBeInTheDocument();
    });

    it("lets the user retry instead of redirecting when Keycloak failed", () => {
        renderProtected({ initialized: true, authenticated: false, initFailed: true });

        expect(keycloak.login).not.toHaveBeenCalled();
        expect(screen.queryByText("secret page")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        expect(keycloak.login).toHaveBeenCalledTimes(1);
    });

    it("shows the page to logged-in users", () => {
        renderProtected({ initialized: true, authenticated: true });

        expect(screen.getByText("secret page")).toBeInTheDocument();
        expect(keycloak.login).not.toHaveBeenCalled();
    });
});
