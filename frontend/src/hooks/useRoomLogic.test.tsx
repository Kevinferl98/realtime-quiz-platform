import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRoomLogic } from "./useRoomLogic";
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

function renderRoom({ authenticated = false, strict = false } = {}) {
    return renderHook(() => useRoomLogic(), {
        wrapper: createWrapper({ url: "/room/42", path: "/room/:room_id", authenticated }),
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
    it.each(["ROOM_NOT_FOUND", "ROOM_ALREADY_STARTED", "PLAYER_ALREADY_CONNECTED", "ROOM_NO_QUESTIONS"])(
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
