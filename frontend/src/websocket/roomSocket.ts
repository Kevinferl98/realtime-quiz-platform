import { CONFIG } from "../config";
import { WebSocketClient } from "./websocketClient";
import { GameStateMessage, ServerMessage } from "../types/roomMessages";
import { Question, LeaderboardEntry, Role } from "../types/room";

interface RoomSocketHandlers {
    onRole?: (role: Role, playerId: string) => void;
    onPlayersChanged?: (players: string[]) => void;
    onRoomCancelled?: (code: string, message: string) => void;
    onQuestion?: (question: Question, timing: QuestionTiming) => void;
    onTimer?: (seconds: number) => void;
    onAnswerResult?: (correctAnswer: string) => void;
    onLeaderboard?: (leaderboard: LeaderboardEntry[], final: boolean) => void;
    onSession?: (resumeToken: string) => void;
    onGameState?: (state: GameStateMessage) => void;
    onError?: (code: string, message: string) => void;
    onConnectionError?: (error: Error) => void;
}

export interface QuestionTiming {
    index: number;
    duration?: number;
    remainingSeconds?: number;
}

export class RoomSocket {
    private client: WebSocketClient;

    constructor(roomId: string, ticket?: string) {
        const ticketQuery = ticket ? `?ticket=${encodeURIComponent(ticket)}` : "";
        const url = `${CONFIG.WS_BASE}/rooms/${encodeURIComponent(roomId)}${ticketQuery}`;
        this.client = new WebSocketClient(url);
    }

    connect(handlers: RoomSocketHandlers): void {
        this.client.onMessage(
            (message) => {
                this.handleMessage(message, handlers);
            }
        );
        this.client.onError((error) => handlers.onConnectionError?.(error));

        this.client.connect();
    }

    disconnect(): void {
        this.client.disconnect();
    }

    onOpen(callback: () => void): void {
        this.client.onOpen(callback);
    }

    onClose(callback: () => void): void {
        this.client.onClose(callback);
    }

    join(name: string): void {
        this.client.send({
            type: "join",
            name
        });
    }

    resume(token: string): void {
        this.client.send({
            type: "resume",
            token
        });
    }

    start(): void {
        this.client.send({
            type: "start"
        });
    }

    answer(answer: string) {
        this.client.send({
            type: "answer",
            answer
        });
    }

    private handleMessage(message: ServerMessage, handlers: RoomSocketHandlers): void {
        switch (message.type) {
            case "role":
                handlers.onRole?.(message.role, message.player_id);
                break;
            case "player_joined":
            case "player_left":
                handlers.onPlayersChanged?.(message.players);
                break;
            case "room_cancelled":
                handlers.onRoomCancelled?.(message.code, message.message);
                break;
            case "question":
                handlers.onQuestion?.(message.question, {
                    index: message.index,
                    duration: message.duration,
                    remainingSeconds: message.remaining_seconds,
                });
                break;
            case "timer":
                handlers.onTimer?.(message.seconds);
                break;
            case "answer_result":
                handlers.onAnswerResult?.(message.correct_answer);
                break;
            case "leaderboard":
                handlers.onLeaderboard?.(message.leaderboard, message.final);
                break;
            case "session":
                handlers.onSession?.(message.resume_token);
                break;
            case "game_state":
                handlers.onGameState?.(message);
                break;
            case "error":
                handlers.onError?.(message.code, message.message);
                break;
            default:
                console.warn("Ignoring unknown room WebSocket message", message);
        }
    }
}