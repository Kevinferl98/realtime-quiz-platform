/* Domain models */

export type Role = "host" | "player";

export type RoomViewState = 
    | "LOADING"
    | "ENTER_NAME"
    | "WAITING"
    | "QUESTION"
    | "LEADERBOARD"
    | "FINISHED";

export interface Question {
    id: string;
    question_text: string;
    options: string[];
    duration?: number;
}

export interface LeaderboardEntry {
    name: string;
    score: number;
}

/* API Responses */

export interface CreateRoomResponse {
    room_id: string;
}

export interface WSTicketResponse {
    ticket: string;
    expires_in: number;
}