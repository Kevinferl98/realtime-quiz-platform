import { StrictMode, useContext } from "react";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import keycloak from "./keycloak";
import { AuthContext } from "./AuthContext";
import { AuthProvider } from "./AuthProvider";

function AuthState() {
    const { initialized, authenticated, initFailed } = useContext(AuthContext);
    return <p>{`initialized=${initialized} authenticated=${authenticated} failed=${initFailed}`}</p>;
}

function renderProvider(strict = false) {
    const tree = <AuthProvider><AuthState /></AuthProvider>;
    return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

/** Leaves keycloak.init pending until the test settles it. */
function pendingInit() {
    let resolve!: (authenticated: boolean) => void;
    let reject!: (error: Error) => void;
    vi.mocked(keycloak.init).mockReturnValueOnce(
        new Promise<boolean>((res, rej) => {
            resolve = res;
            reject = rej;
        })
    );
    return { resolve, reject };
}

function expectState(initialized: boolean, authenticated: boolean, failed = false) {
    expect(screen.getByText(`initialized=${initialized} authenticated=${authenticated} failed=${failed}`)).toBeInTheDocument();
}

beforeEach(() => {
    vi.mocked(keycloak.init).mockReset();
    window.history.replaceState(null, "", "/");
});

describe("AuthProvider", () => {
    it.each([true, false])("is not initialized until Keycloak answers authenticated=%s", async (authenticated) => {
        const init = pendingInit();
        renderProvider();
        expectState(false, false);

        await act(async () => init.resolve(authenticated));

        expectState(true, authenticated);
    });

    it("reports a failed initialization", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const init = pendingInit();
        renderProvider();

        await act(async () => init.reject(new Error("unreachable")));

        expectState(true, false, true);
    });

    it("stops waiting after 10 seconds but still applies a late answer", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "error").mockImplementation(() => {});
        const init = pendingInit();
        renderProvider();

        act(() => vi.advanceTimersByTime(9_999));
        expectState(false, false);
        act(() => vi.advanceTimersByTime(1));
        expectState(true, false, true);

        await act(async () => init.resolve(true));
        expectState(true, true);
    });

    it("initializes Keycloak only once under StrictMode double effects", async () => {
        const init = pendingInit();
        // The real instance rejects any further call.
        vi.mocked(keycloak.init).mockRejectedValue(new Error("can only be initialized once"));
        renderProvider(true);
        await act(async () => {});
        expectState(false, false);

        await act(async () => init.resolve(true));

        expectState(true, true);
        expect(keycloak.init).toHaveBeenCalledTimes(1);
    });

    it("checks the session silently, without a fixed page to come back to", () => {
        pendingInit();
        renderProvider();

        const options = vi.mocked(keycloak.init).mock.calls[0][0];
        expect(options).toMatchObject({
            onLoad: "check-sso",
            silentCheckSsoRedirectUri: `${window.location.origin}/silent-check-sso.html`,
        });
        expect(options).not.toHaveProperty("redirectUri");
    });

    it.each(["#state=abc&code=xyz", "#state=abc&error=access_denied"])(
        "does not depend on iframes when coming back from a login with %s",
        (hash) => {
            window.history.replaceState(null, "", `/my-quizzes${hash}`);
            pendingInit();
            renderProvider();

            const options = vi.mocked(keycloak.init).mock.calls[0][0];
            expect(options).not.toHaveProperty("silentCheckSsoRedirectUri");
        }
    );
});
