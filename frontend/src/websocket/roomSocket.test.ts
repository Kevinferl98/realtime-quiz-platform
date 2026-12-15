import { describe, expect, it, vi } from "vitest";
import { RoomSocket } from "./roomSocket";
import { FakeWebSocket } from "../test/FakeWebSocket";
import { ServerMessage } from "../types/roomMessages";

function connectedRoomSocket(handlers: Parameters<RoomSocket["connect"]>[0] = {}) {
    const room = new RoomSocket("42", "tkt");
    room.connect(handlers);
    const ws = FakeWebSocket.last;
    ws.open();
    return { room, ws };
}

describe("RoomSocket URL", () => {
    it("appends the ticket as an encoded query parameter", () => {
        new RoomSocket("42", "a+b/c=").connect({});
        expect(FakeWebSocket.last.url).toMatch(/\/rooms\/42\?ticket=a%2Bb%2Fc%3D$/);
    });

    it("connects without a query string for guests", () => {
        new RoomSocket("42").connect({});
        expect(FakeWebSocket.last.url).toMatch(/\/rooms\/42$/);
    });

    it("encodes the room id", () => {
        new RoomSocket("a/b").connect({});
        expect(FakeWebSocket.last.url).toMatch(/\/rooms\/a%2Fb$/);
    });
});

describe("RoomSocket message dispatch", () => {
    const question = { id: "q1", question_text: "2+2?", options: ["3", "4"] };
    const leaderboard = [{ name: "Anna", score: 900 }];

    it.each<[ServerMessage, string, unknown[]]>([
        [{ type: "role", role: "host", player_id: "p1" }, "onRole", ["host", "p1"]],
        [{ type: "player_joined", players: ["Anna"] }, "onPlayersChanged", [["Anna"]]],
        [{ type: "player_left", players: [] }, "onPlayersChanged", [[]]],
        [{ type: "room_cancelled", code: "HOST_LEFT", message: "bye" }, "onRoomCancelled", ["HOST_LEFT", "bye"]],
        [{ type: "question", question, index: 0 }, "onQuestion", [question, { index: 0, duration: undefined, remainingSeconds: undefined }]],
        [
            { type: "question", question, index: 2, duration: 15, remaining_seconds: 6.5 },
            "onQuestion",
            [question, { index: 2, duration: 15, remainingSeconds: 6.5 }],
        ],
        [{ type: "session", resume_token: "secret" }, "onSession", ["secret"]],
        [{ type: "timer", seconds: 7 }, "onTimer", [7]],
        [{ type: "answer_result", correct_answer: "4" }, "onAnswerResult", ["4"]],
        [{ type: "leaderboard", leaderboard, final: true }, "onLeaderboard", [leaderboard, true]],
        [{ type: "error", code: "FORBIDDEN", message: "no" }, "onError", ["FORBIDDEN", "no"]],
    ])("routes %o to %s", (message, handlerName, args) => {
        const handler = vi.fn();
        const { ws } = connectedRoomSocket({ [handlerName]: handler });

        ws.receive(message);

        expect(handler).toHaveBeenCalledExactlyOnceWith(...args);
    });

    it("passes the whole game_state snapshot to onGameState", () => {
        const onGameState = vi.fn();
        const { ws } = connectedRoomSocket({ onGameState });
        const state: ServerMessage = {
            type: "game_state",
            phase: "REVEAL",
            index: 1,
            total: 3,
            question,
            duration: 4,
            remaining_seconds: 2,
            your_answer: "4",
            correct_answer: "4",
            leaderboard: [],
            players: ["Anna"],
        };

        ws.receive(state);

        expect(onGameState).toHaveBeenCalledExactlyOnceWith(state);
    });

    it("ignores unknown message types without throwing", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const { ws } = connectedRoomSocket({});

        expect(() => ws.receive({ type: "answer_submitted" })).not.toThrow();
        expect(warn).toHaveBeenCalled();
    });

    it("reports transport errors through onConnectionError", () => {
        const onConnectionError = vi.fn();
        const { ws } = connectedRoomSocket({ onConnectionError });

        ws.fail();

        expect(onConnectionError).toHaveBeenCalledWith(expect.any(Error));
    });
});

describe("RoomSocket client actions", () => {
    it("serialises join, start and answer", () => {
        const { room, ws } = connectedRoomSocket();

        room.join("Anna");
        room.start();
        room.answer("4");
        room.resume("secret");

        expect(ws.sent).toEqual([
            { type: "join", name: "Anna" },
            { type: "start" },
            { type: "answer", answer: "4" },
            { type: "resume", token: "secret" },
        ]);
    });

    it("drops messages sent before the socket is open", () => {
        const room = new RoomSocket("42");
        room.connect({});

        room.answer("4");
        FakeWebSocket.last.open();

        expect(FakeWebSocket.last.sent).toEqual([]);
    });

    it("drops messages sent after disconnect", () => {
        const { room, ws } = connectedRoomSocket();

        room.disconnect();
        room.answer("4");

        expect(ws.readyState).toBe(FakeWebSocket.CLOSED);
        expect(ws.sent).toEqual([]);
    });

    it("does not open a second socket while one is connecting or open", () => {
        const room = new RoomSocket("42");
        room.connect({});
        room.connect({});
        FakeWebSocket.last.open();
        room.connect({});

        expect(FakeWebSocket.instances).toHaveLength(1);
    });

    it("forwards open and close events", () => {
        const onOpen = vi.fn();
        const onClose = vi.fn();
        const room = new RoomSocket("42");
        room.onOpen(onOpen);
        room.onClose(onClose);
        room.connect({});

        FakeWebSocket.last.open();
        FakeWebSocket.last.serverClose();

        expect(onOpen).toHaveBeenCalledOnce();
        expect(onClose).toHaveBeenCalledOnce();
    });
});
