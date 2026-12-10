import { beforeEach, describe, expect, it, vi } from "vitest";
import keycloak from "../auth/keycloak";
import { apiClient } from "./apiClient";
import { ApiError } from "./apiError";
import { setKeycloak } from "../test/providers";

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(body: unknown, init: ResponseInit = {}) {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
        ...init,
    });
}

function lastRequest() {
    const [url, init] = fetchMock.mock.lastCall!;
    return { url, init: init!, headers: init!.headers as Headers };
}

beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    setKeycloak({ authenticated: false });
});

describe("apiClient", () => {
    it("prefixes the API base and normalises the leading slash", async () => {
        fetchMock.mockImplementation(async () => jsonResponse({}));

        await apiClient("quizzes/1");
        expect(lastRequest().url).toBe("/api/quizzes/1");

        await apiClient("/quizzes/2");
        expect(lastRequest().url).toBe("/api/quizzes/2");
    });

    it("returns the parsed JSON body", async () => {
        fetchMock.mockResolvedValue(jsonResponse({ quizId: "q1" }));

        await expect(apiClient("/quizzes/q1")).resolves.toEqual({ quizId: "q1" });
    });

    it("returns text when the response is not JSON", async () => {
        fetchMock.mockResolvedValue(new Response("pong", { headers: { "Content-Type": "text/plain" } }));

        await expect(apiClient("/ping")).resolves.toBe("pong");
    });

    it("passes method and body through and sets the JSON content type", async () => {
        fetchMock.mockResolvedValue(jsonResponse({}));

        await apiClient("/quizzes/", { method: "POST", body: '{"a":1}', headers: { "X-Trace": "t" } });

        const { init, headers } = lastRequest();
        expect(init.method).toBe("POST");
        expect(init.body).toBe('{"a":1}');
        expect(headers.get("Content-Type")).toBe("application/json");
        expect(headers.get("X-Trace")).toBe("t");
    });

    it("sends no Authorization header on public requests", async () => {
        setKeycloak({ authenticated: true, token: "secret" });
        fetchMock.mockResolvedValue(jsonResponse({}));

        await apiClient("/quizzes/public");

        expect(lastRequest().headers.has("Authorization")).toBe(false);
        expect(keycloak.updateToken).not.toHaveBeenCalled();
    });

    it("refreshes the token and sends it as a bearer token when auth is required", async () => {
        setKeycloak({ authenticated: true, token: "fresh-token" });
        fetchMock.mockResolvedValue(jsonResponse({}));

        await apiClient("/quizzes/mine", { requireAuth: true });

        expect(keycloak.updateToken).toHaveBeenCalledWith(30);
        expect(lastRequest().headers.get("Authorization")).toBe("Bearer fresh-token");
    });

    it("rejects with a 401 ApiError, without calling fetch, when auth is required but the user is anonymous", async () => {
        const error = await apiClient<never>("/quizzes/mine", { requireAuth: true }).catch((e: unknown) => e as ApiError);

        expect(error).toBeInstanceOf(ApiError);
        expect(error.status).toBe(401);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects with an ApiError carrying status and body on non-2xx responses", async () => {
        fetchMock.mockResolvedValue(
            jsonResponse({ detail: "Quiz not found" }, { status: 404, statusText: "Not Found" })
        );

        const error = await apiClient<never>("/quizzes/missing").catch((e: unknown) => e as ApiError);

        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject({ status: 404, message: "Not Found", data: { detail: "Quiz not found" } });
    });
});
