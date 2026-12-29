import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RECONNECT_DELAYS_MS, resumeTokenKey, useRoomLogic } from "./useRoomLogic";
import { gameService } from "../services/gameService";
import { FakeWebSocket } from "../test/FakeWebSocket";
import { createWrapper, setKeycloak } from "../test/providers";
import { ServerMessage } from "../types/roomMessages";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react-router-dom")>()),
    useNavigate: () => navigate,
}));
vi.mock("../services/gameService");

const question = { id: "q1", question_text: "2+2?", options: ["3", "4", "5", "6"] };
const leaderboard = [{ name: "Anna", score: 900 }];

function renderRoom({ authenticated = false, initialized = true, strict = false } = {}) {
    return renderHook(() => useRoomLogic(), {
        wrapper: createWrapper({ url: "/room/42", path: "/room/:room_id", authenticated, initialized }),
        reactStrictMode: strict,
    });
}

type Room = ReturnType<typeof renderRoom>;

/** Renders the room as a guest, submits a name and opens the socket. */
function joinAsGuest(name = "Anna") {
    const room = renderRoom();
    act(() => room.result.current.actions.setNameInput(name));
    act(() => room.result.current.actions.handleSubmitName());
    const ws = FakeWebSocket.last;
    act(() => ws.open());
    return { ...room, ws };
}

function receive(ws: FakeWebSocket, message: ServerMessage) {
    act(() => ws.receive(message));
}

function view(room: Room) {
    return room.result.current.state.viewState;
}

beforeEach(() => {
    setKeycloak({ authenticated: false });
});

describe("before Keycloak has answered", () => {
    it("neither asks for a name nor lets anyone join as a guest", () => {
        const room = renderRoom({ initialized: false });
        expect(view(room)).toBe("LOADING");

        act(() => room.result.current.actions.setNameInput("Anna"));
        act(() => room.result.current.actions.handleSubmitName());

        expect(view(room)).toBe("LOADING");
        expect(FakeWebSocket.instances).toHaveLength(0);
    });
});

describe("guest joining", () => {
    it("asks for a name and opens no socket until one is submitted", () => {
        const room = renderRoom();

        expect(view(room)).toBe("ENTER_NAME");
        expect(FakeWebSocket.instances).toHaveLength(0);
    });

    it("ignores a blank name", () => {
        const room = renderRoom();
        act(() => room.result.current.actions.setNameInput("   "));
        act(() => room.result.current.actions.handleSubmitName());

        expect(FakeWebSocket.instances).toHaveLength(0);
        expect(view(room)).toBe("ENTER_NAME");
    });

    it("connects without a ticket and joins with the trimmed name once a player role arrives", () => {
        const { ws, ...room } = joinAsGuest("  Anna  ");

        expect(ws.url).toMatch(/\/rooms\/42$/);
        expect(view(room)).toBe("WAITING");

        receive(ws, { type: "role", role: "player", player_id: "guest-1" });

        expect(ws.sent).toEqual([{ type: "join", name: "Anna" }]);
    });

    it("does not open a second socket when the name is submitted twice", () => {
        const { result } = joinAsGuest();

        act(() => result.current.actions.handleSubmitName());

        expect(FakeWebSocket.instances).toHaveLength(1);
    });

    it("stays a guest when Keycloak answers only after the join", () => {
        vi.mocked(gameService.getWSTicket).mockResolvedValue({ ticket: "tkt", expires_in: 10 });
        const auth = { url: "/room/42", path: "/room/:room_id", authenticated: false };
        const room = renderHook(() => useRoomLogic(), { wrapper: createWrapper(auth) });
        act(() => room.result.current.actions.setNameInput("Anna"));
        act(() => room.result.current.actions.handleSubmitName());
        const ws = FakeWebSocket.last;
        act(() => ws.open());

        setKeycloak({ authenticated: true, token: "jwt", tokenParsed: { sub: "user-1", preferred_username: "kevin" } });
        auth.authenticated = true;
        room.rerender();
        receive(ws, { type: "role", role: "player", player_id: "guest-1" });

        expect(gameService.getWSTicket).not.toHaveBeenCalled();
        expect(FakeWebSocket.instances).toHaveLength(1);
        expect(ws.readyState).toBe(FakeWebSocket.OPEN);
        expect(ws.sent).toEqual([{ type: "join", name: "Anna" }]);
    });
});

describe("authenticated joining", () => {
    beforeEach(() => {
        setKeycloak({
            authenticated: true,
            token: "jwt",
            tokenParsed: { sub: "user-1", preferred_username: "kevin" },
        });
    });

    it("fetches a ticket, connects with it and joins with the Keycloak username", async () => {
        vi.mocked(gameService.getWSTicket).mockResolvedValue({ ticket: "tkt", expires_in: 10 });
        const room = renderRoom({ authenticated: true });

        await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
        const ws = FakeWebSocket.last;
        expect(gameService.getWSTicket).toHaveBeenCalledWith("42");
        expect(ws.url).toMatch(/\?ticket=tkt$/);
        expect(view(room)).toBe("WAITING");

        act(() => ws.open());
        receive(ws, { type: "role", role: "player", player_id: "user-1" });

        expect(ws.sent).toEqual([{ type: "join", name: "kevin" }]);
    });

    it("redirects home without connecting when the ticket request fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(gameService.getWSTicket).mockRejectedValue(new Error("403"));
        renderRoom({ authenticated: true });

        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
        expect(FakeWebSocket.instances).toHaveLength(0);
    });

    it("redirects home when the token has no subject", async () => {
        setKeycloak({ authenticated: true, tokenParsed: {} });
        renderRoom({ authenticated: true });

        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
        expect(gameService.getWSTicket).not.toHaveBeenCalled();
    });

    it("opens no socket if the page is left while the ticket is still pending", async () => {
        let resolveTicket!: (value: { ticket: string; expires_in: number }) => void;
        vi.mocked(gameService.getWSTicket).mockReturnValue(new Promise((r) => (resolveTicket = r)));
        const room = renderRoom({ authenticated: true });

        room.unmount();
        await act(async () => resolveTicket({ ticket: "tkt", expires_in: 10 }));

        expect(FakeWebSocket.instances).toHaveLength(0);
    });

    it("ends up with exactly one socket under StrictMode double effects", async () => {
        vi.mocked(gameService.getWSTicket).mockResolvedValue({ ticket: "tkt", expires_in: 10 });
        renderRoom({ authenticated: true, strict: true });

        await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
        await act(async () => {});

        expect(FakeWebSocket.instances).toHaveLength(1);
        expect(FakeWebSocket.last.readyState).not.toBe(FakeWebSocket.CLOSED);
    });
});

describe("host", () => {
    it("does not join as a player and can start the game once connected", () => {
        const { ws, result } = joinAsGuest();

        receive(ws, { type: "role", role: "host", player_id: "owner" });
        expect(result.current.state.role).toBe("host");
        expect(ws.sentOfType("join")).toEqual([]);

        act(() => result.current.actions.handleStart());
        expect(ws.sent).toEqual([{ type: "start" }]);
    });

    it("cannot start before the socket is open", () => {
        const room = renderRoom();
        act(() => room.result.current.actions.setNameInput("Anna"));
        act(() => room.result.current.actions.handleSubmitName());

        act(() => room.result.current.actions.handleStart());

        expect(FakeWebSocket.last.sent).toEqual([]);
    });
});

describe("game flow", () => {
    it("moves through waiting, question, leaderboard and finished", () => {
        const { ws, ...room } = joinAsGuest();

        receive(ws, { type: "player_joined", players: ["Anna", "Bob"] });
        expect(view(room)).toBe("WAITING");
        expect(room.result.current.state.players).toEqual(["Anna", "Bob"]);

        receive(ws, { type: "question", question, index: 0 });
        expect(view(room)).toBe("QUESTION");
        expect(room.result.current.state.question).toEqual(question);
        expect(room.result.current.state.timer).toBe(15);

        receive(ws, { type: "answer_result", correct_answer: "4" });
        expect(room.result.current.state.correctAnswer).toBe("4");

        receive(ws, { type: "leaderboard", leaderboard, final: false });
        expect(view(room)).toBe("LEADERBOARD");
        expect(room.result.current.state.question).toBeNull();

        receive(ws, { type: "question", question: { ...question, id: "q2" }, index: 1 });
        expect(view(room)).toBe("QUESTION");
        expect(room.result.current.state.correctAnswer).toBeNull();

        receive(ws, { type: "leaderboard", leaderboard, final: true });
        expect(view(room)).toBe("FINISHED");
    });

    it("sends only the first answer to a question", () => {
        const { ws, result } = joinAsGuest();
        receive(ws, { type: "question", question, index: 0 });

        act(() => result.current.actions.handleAnswer("4"));
        act(() => result.current.actions.handleAnswer("3"));

        expect(result.current.state.selectedAnswer).toBe("4");
        expect(ws.sentOfType("answer")).toEqual([{ type: "answer", answer: "4" }]);
    });

    it("allows answering again on the next question", () => {
        const { ws, result } = joinAsGuest();
        receive(ws, { type: "question", question, index: 0 });
        act(() => result.current.actions.handleAnswer("4"));

        receive(ws, { type: "question", question: { ...question, id: "q2" }, index: 1 });
        expect(result.current.state.selectedAnswer).toBeNull();
        act(() => result.current.actions.handleAnswer("5"));

        expect(ws.sentOfType("answer")).toEqual([
            { type: "answer", answer: "4" },
            { type: "answer", answer: "5" },
        ]);
    });

    it("does not send answers after the server closes the connection", () => {
        const { ws, result } = joinAsGuest();
        receive(ws, { type: "question", question, index: 0 });

        act(() => ws.serverClose());
        act(() => result.current.actions.handleAnswer("4"));

        expect(result.current.state.selectedAnswer).toBeNull();
        expect(ws.sent).toEqual([]);
    });
});

describe("countdown", () => {
    it("counts down every second and stops at 1", () => {
        vi.useFakeTimers();
        const { ws, result } = joinAsGuest();
        receive(ws, { type: "question", question, index: 0 });

        act(() => vi.advanceTimersByTime(3000));
        expect(result.current.state.timer).toBe(12);

        act(() => vi.advanceTimersByTime(60_000));
        expect(result.current.state.timer).toBe(1);
    });

    it("freezes once the correct answer is revealed", () => {
        vi.useFakeTimers();
        const { ws, result } = joinAsGuest();
        receive(ws, { type: "question", question, index: 0 });
        act(() => vi.advanceTimersByTime(2000));

        receive(ws, { type: "answer_result", correct_answer: "4" });
        act(() => vi.advanceTimersByTime(5000));

        expect(result.current.state.timer).toBe(13);
    });

    it("uses the question duration when the server provides one", () => {
        const { ws, result } = joinAsGuest();
        receive(ws, { type: "question", question: { ...question, duration: 30 }, index: 0 });

        expect(result.current.state.timer).toBe(30);
        expect(result.current.state.totalTime).toBe(30);
    });
});

describe("server errors and cancellation", () => {
    it.each(["ROOM_NOT_FOUND", "ROOM_ALREADY_STARTED", "PLAYER_ALREADY_CONNECTED", "SESSION_REPLACED", "ROOM_NO_QUESTIONS"])(
        "shows the message and redirects home on %s",
        async (code) => {
            const { ws } = joinAsGuest();

            receive(ws, { type: "error", code, message: "nope" });

            expect(window.alert).toHaveBeenCalledWith("nope");
            await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
        }
    );

    it.each(["ANSWER_ALREADY_SUBMITTED", "FORBIDDEN", "NOT_JOINED"])(
        "clears the selected answer and stays in the room on %s",
        async (code) => {
            const { ws, result } = joinAsGuest();
            receive(ws, { type: "question", question, index: 0 });
            act(() => result.current.actions.handleAnswer("4"));

            receive(ws, { type: "error", code, message: "nope" });

            expect(result.current.state.selectedAnswer).toBeNull();
            expect(navigate).not.toHaveBeenCalled();
        }
    );

    it("closes the socket and redirects home when the room is cancelled", async () => {
        const { ws } = joinAsGuest();

        receive(ws, { type: "room_cancelled", code: "HOST_DISCONNECTED", message: "Host left" });

        expect(window.alert).toHaveBeenCalledWith("Host left");
        expect(ws.readyState).toBe(FakeWebSocket.CLOSED);
        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
    });

    it("alerts on a transport error", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { ws } = joinAsGuest();

        act(() => ws.fail());

        expect(window.alert).toHaveBeenCalledWith("WebSocket connection error");
    });
});

describe("leaving", () => {
    it("closes the socket and navigates home", () => {
        const { ws, result } = joinAsGuest();

        act(() => result.current.actions.disconnectAndGoHome());

        expect(ws.readyState).toBe(FakeWebSocket.CLOSED);
        expect(navigate).toHaveBeenCalledWith("/");
    });

    it("closes the socket on unmount", () => {
        const { ws, unmount } = joinAsGuest();

        unmount();

        expect(ws.readyState).toBe(FakeWebSocket.CLOSED);
    });
});


describe("questions with server timing", () => {
    it("starts the countdown from the time left, not the full duration", () => {
        const { ws, result } = joinAsGuest();

        receive(ws, { type: "question", question, index: 0, duration: 15, remaining_seconds: 6.2 });

        expect(result.current.state.timer).toBe(7);
        expect(result.current.state.totalTime).toBe(15);
    });

    it("keeps the given answer when the same question is replayed after a failover", () => {
        const { ws, result } = joinAsGuest();
        receive(ws, { type: "question", question, index: 0, duration: 15, remaining_seconds: 15 });
        act(() => result.current.actions.handleAnswer("4"));

        receive(ws, { type: "question", question, index: 0, duration: 15, remaining_seconds: 5 });

        expect(result.current.state.selectedAnswer).toBe("4");
        expect(result.current.state.timer).toBe(5);
    });
});

describe("reconnection", () => {
    const flushTicket = () => act(async () => {});

    /** Guest who joined and got a resume token, in the middle of a question. */
    function guestInGame() {
        const room = joinAsGuest();
        receive(room.ws, { type: "role", role: "player", player_id: "guest-1" });
        receive(room.ws, { type: "session", resume_token: "secret" });
        receive(room.ws, { type: "question", question, index: 0, duration: 15, remaining_seconds: 15 });
        return room;
    }

    it("stores the guest resume token for this room", () => {
        guestInGame();

        expect(sessionStorage.getItem(resumeTokenKey("42"))).toBe("secret");
    });

    it("reconnects after an unexpected close and resumes with the stored token", () => {
        vi.useFakeTimers();
        const { ws, ...room } = guestInGame();

        act(() => ws.serverClose());
        expect(room.result.current.state.reconnecting).toBe(true);
        expect(FakeWebSocket.instances).toHaveLength(1);

        act(() => vi.advanceTimersByTime(RECONNECT_DELAYS_MS[0]));
        const next = FakeWebSocket.last;
        expect(next).not.toBe(ws);
        act(() => next.open());
        receive(next, { type: "role", role: "player", player_id: "guest-2" });

        expect(next.sent).toEqual([{ type: "resume", token: "secret" }]);
        expect(room.result.current.state.reconnecting).toBe(false);
    });

    it("restores the game from the snapshot sent after resuming", () => {
        vi.useFakeTimers();
        const { ws, ...room } = guestInGame();
        act(() => ws.serverClose());
        act(() => vi.advanceTimersByTime(RECONNECT_DELAYS_MS[0]));
        const next = FakeWebSocket.last;
        act(() => next.open());

        receive(next, {
            type: "game_state",
            phase: "REVEAL",
            index: 0,
            total: 2,
            question,
            duration: 4,
            remaining_seconds: 3,
            your_answer: "4",
            correct_answer: "4",
            leaderboard: [],
            players: ["Anna", "Bob"],
        });

        const { state } = room.result.current;
        expect(state.viewState).toBe("QUESTION");
        expect(state.selectedAnswer).toBe("4");
        expect(state.correctAnswer).toBe("4");
        expect(state.players).toEqual(["Anna", "Bob"]);
    });

    it("restores an open question with the time left", () => {
        const { ws, result } = joinAsGuest();

        receive(ws, {
            type: "game_state",
            phase: "QUESTION_OPEN",
            index: 1,
            total: 2,
            question,
            duration: 15,
            remaining_seconds: 8.4,
            your_answer: null,
            correct_answer: null,
            leaderboard: [],
            players: [],
        });

        expect(result.current.state.timer).toBe(9);
        expect(result.current.state.selectedAnswer).toBeNull();
    });

    it("restores the leaderboard", () => {
        const { ws, ...room } = joinAsGuest();

        receive(ws, {
            type: "game_state",
            phase: "LEADERBOARD",
            index: 0,
            total: 2,
            question,
            duration: 8,
            remaining_seconds: 5,
            your_answer: null,
            correct_answer: "4",
            leaderboard,
            players: [],
        });

        expect(view(room)).toBe("LEADERBOARD");
    });

    it("stays in the lobby when the snapshot has no phase", () => {
        const { ws, ...room } = joinAsGuest();

        receive(ws, {
            type: "game_state",
            phase: null,
            index: 0,
            total: 2,
            question: null,
            duration: 15,
            remaining_seconds: 0,
            your_answer: null,
            correct_answer: null,
            leaderboard: [],
            players: ["Anna"],
        });

        expect(view(room)).toBe("WAITING");
        expect(room.result.current.state.players).toEqual(["Anna"]);
    });

    it("joins again with the name when the stored session cannot be resumed", () => {
        sessionStorage.setItem(resumeTokenKey("42"), "stale");
        const { ws } = joinAsGuest("Anna");
        receive(ws, { type: "role", role: "player", player_id: "guest-1" });

        receive(ws, { type: "error", code: "RESUME_FAILED", message: "nope" });

        expect(ws.sent).toEqual([
            { type: "resume", token: "stale" },
            { type: "join", name: "Anna" },
        ]);
        expect(sessionStorage.getItem(resumeTokenKey("42"))).toBeNull();
        expect(window.alert).not.toHaveBeenCalled();
    });

    it("keeps backing off and gives up after the last attempt", async () => {
        vi.useFakeTimers();
        const { ws } = guestInGame();
        act(() => ws.serverClose());

        for (const delay of RECONNECT_DELAYS_MS) {
            act(() => vi.advanceTimersByTime(delay));
            act(() => FakeWebSocket.last.fail());
            act(() => FakeWebSocket.last.serverClose());
        }

        expect(FakeWebSocket.instances).toHaveLength(RECONNECT_DELAYS_MS.length + 1);
        expect(window.alert).toHaveBeenCalledExactlyOnceWith("Connection to the game lost.");
        vi.useRealTimers();
        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
    });

    it("does not reconnect after the final leaderboard", () => {
        vi.useFakeTimers();
        const { ws, ...room } = guestInGame();
        receive(ws, { type: "leaderboard", leaderboard, final: true });

        act(() => ws.serverClose());
        act(() => vi.advanceTimersByTime(10_000));

        expect(FakeWebSocket.instances).toHaveLength(1);
        expect(room.result.current.state.reconnecting).toBe(false);
        expect(sessionStorage.getItem(resumeTokenKey("42"))).toBeNull();
    });

    it("does not reconnect when the socket never got a role", () => {
        vi.useFakeTimers();
        const { ws } = joinAsGuest();

        act(() => ws.serverClose());
        act(() => vi.advanceTimersByTime(10_000));

        expect(FakeWebSocket.instances).toHaveLength(1);
    });

    it("stops reconnecting when the player leaves", () => {
        vi.useFakeTimers();
        const { ws, result } = guestInGame();
        act(() => ws.serverClose());

        act(() => result.current.actions.disconnectAndGoHome());
        act(() => vi.advanceTimersByTime(10_000));

        expect(FakeWebSocket.instances).toHaveLength(1);
        expect(sessionStorage.getItem(resumeTokenKey("42"))).toBeNull();
    });

    describe("authenticated", () => {
        beforeEach(() => {
            setKeycloak({
                authenticated: true,
                token: "jwt",
                tokenParsed: { sub: "user-1", preferred_username: "anna" },
            });
            vi.mocked(gameService.getWSTicket).mockResolvedValue({ ticket: "tkt", expires_in: 10 });
        });

        it("fetches a fresh ticket to reconnect and lets the server resume the session", async () => {
            vi.useFakeTimers();
            renderRoom({ authenticated: true });
            await flushTicket();
            const ws = FakeWebSocket.last;
            act(() => ws.open());
            receive(ws, { type: "role", role: "player", player_id: "user-1" });

            act(() => ws.serverClose());
            act(() => vi.advanceTimersByTime(RECONNECT_DELAYS_MS[0]));
            await flushTicket();

            expect(gameService.getWSTicket).toHaveBeenCalledTimes(2);
            expect(FakeWebSocket.instances).toHaveLength(2);
        });

        it("retries when the ticket request fails during a reconnect", async () => {
            vi.useFakeTimers();
            renderRoom({ authenticated: true });
            await flushTicket();
            const ws = FakeWebSocket.last;
            act(() => ws.open());
            receive(ws, { type: "role", role: "player", player_id: "user-1" });

            vi.mocked(gameService.getWSTicket).mockRejectedValueOnce(new Error("down"));
            vi.spyOn(console, "error").mockImplementation(() => {});
            act(() => ws.serverClose());
            act(() => vi.advanceTimersByTime(RECONNECT_DELAYS_MS[0]));
            await flushTicket();
            act(() => vi.advanceTimersByTime(RECONNECT_DELAYS_MS[1]));
            await flushTicket();

            expect(gameService.getWSTicket).toHaveBeenCalledTimes(3);
            expect(FakeWebSocket.instances).toHaveLength(2);
            expect(navigate).not.toHaveBeenCalled();
        });
    });
});
