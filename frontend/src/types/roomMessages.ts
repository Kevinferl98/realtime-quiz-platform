import { LeaderboardEntry, Question, Role } from "./room";

/* Client -> Server */

export interface JoinMessage {
    type: "join";
    name: string;
}

export interface StartMessage {
    type: "start";
}

export interface AnswerMessage {
    type: "answer";
    answer: string;
}

/** Sent by a guest after reconnecting, to take back the player they were. */
export interface ResumeMessage {
    type: "resume";
    token: string;
}

export type ClientMessage = 
    | JoinMessage
    | StartMessage
    | AnswerMessage
    | ResumeMessage;

/* Server -> Client */

export interface RoleMessage {
    type: "role";
    role: Role;
    player_id: string;
}

export interface PlayerJoinedMessage {
    type: "player_joined";
    players: string[];
}

export interface PlayerLeftMessage {
    type: "player_left";
    players: string[];
}

export interface RoomCancelledMessage {
    type: "room_cancelled";
    code: string;
    message: string;
}

export interface QuestionMessage {
    type: "question";
    question: Question;
    index: number;
    duration?: number;
    /** Lower than duration when the question is replayed after a server failover. */
    remaining_seconds?: number;
}

/** Gives a guest the token that lets them resume their session after a disconnect. */
export interface SessionMessage {
    type: "session";
    resume_token: string;
}

export type GamePhase = "QUESTION_OPEN" | "REVEAL" | "LEADERBOARD";

/** Snapshot of the game sent to a player who reconnects. */
export interface GameStateMessage {
    type: "game_state";
    /** null while the room is still in the lobby. */
    phase: GamePhase | null;
    index: number;
    total: number;
    question: Question | null;
    duration: number;
    remaining_seconds: number;
    your_answer: string | null;
    correct_answer: string | null;
    leaderboard: LeaderboardEntry[];
    players: string[];
}

export interface TimerMessage {
    type: "timer";
    seconds: number;
}

export interface AnswerResultMessage {
    type: "answer_result";
    correct_answer: string;
}

export interface LeaderboardMessage {
    type: "leaderboard";
    leaderboard: LeaderboardEntry[];
    final: boolean;
}

export interface ErrorMessage {
    type: "error";
    code: string;
    message: string;
}

export type ServerMessage =
    | RoleMessage
    | PlayerJoinedMessage
    | PlayerLeftMessage
    | RoomCancelledMessage
    | QuestionMessage
    | TimerMessage
    | AnswerResultMessage
    | LeaderboardMessage
    | SessionMessage
    | GameStateMessage
    | ErrorMessage;