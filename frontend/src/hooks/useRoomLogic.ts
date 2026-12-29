import { useEffect, useRef, useState, useContext, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { AuthContext } from "../auth/AuthContext";
import { RoomSocket } from "../websocket/roomSocket";
import { Role, Question, LeaderboardEntry, RoomViewState } from "../types/room";
import { GameStateMessage } from "../types/roomMessages";
import { useGetWSTicketMutation } from "./queries/useGameQueries";

const DEFAULT_QUESTION_DURATION = 15;

/** Delays between reconnection attempts after the connection drops unexpectedly. */
export const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 4000, 4000, 4000, 4000];

/** Errors after which reconnecting makes no sense. */
const FATAL_ERRORS = [
    "ROOM_NOT_FOUND",
    "ROOM_ALREADY_STARTED",
    "PLAYER_ALREADY_CONNECTED",
    "SESSION_REPLACED",
    "ROOM_NO_QUESTIONS",
];

export const resumeTokenKey = (roomId: string) => `quiz:resume:${roomId}`;

export function useRoomLogic() {
    const { room_id } = useParams();
    const navigate = useNavigate();
    const { keycloak, initialized, authenticated: keycloakAuthenticated } = useContext(AuthContext);

    // Keycloak may answer after its timeout, when the user has already joined as a guest:
    // switching identity then would drop them from the game, so a guest stays one.
    const [joinedAsGuest, setJoinedAsGuest] = useState(false);
    const authenticated = keycloakAuthenticated && !joinedAsGuest;
    const tokenParsed = joinedAsGuest ? undefined : keycloak.tokenParsed;

    const roomSocketRef = useRef<RoomSocket | null>(null);

    const [role, setRole] = useState<Role>("player");
    const [players, setPlayers] = useState<string[]>([]);
    const [question, setQuestion] = useState<Question | null>(null);
    const [timer, setTimer] = useState<number>(0);
    const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

    const [connected, setConnected] = useState(false);
    const [reconnecting, setReconnecting] = useState(false);
    const connectionGenerationRef = useRef(0);
    const connectingRef = useRef(false);

    // Reconnection bookkeeping: the server may drop the socket when the replica holding it dies.
    const usernameRef = useRef<string | undefined>(undefined);
    const reconnectAttemptRef = useRef(0);
    const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const sessionEstablishedRef = useRef(false);
    const sessionOverRef = useRef(false);
    const questionIndexRef = useRef<number | null>(null);

    const [nameInput, setNameInput] = useState("");
    const [nameSubmitted, setNameSubmitted] = useState(false);

    const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
    const [correctAnswer, setCorrectAnswer] = useState<string | null>(null);

    const [isFinalLeaderboard, setIsFinalLeaderboard] = useState(false);
    const [totalTime, setTotalTime] = useState<number>(DEFAULT_QUESTION_DURATION);

    const [redirect, setRedirect] = useState<string | null>(null);

    const { mutateAsync: getWSTicket } = useGetWSTicketMutation();
    const playerId = tokenParsed?.sub as string | undefined;
    const authenticatedUsername = tokenParsed?.preferred_username as string | undefined;

    const getViewState = (): RoomViewState => {
        // Until then we cannot tell a guest from a logged-in player.
        if (!initialized) return "LOADING";

        if (!authenticated && !nameSubmitted) return "ENTER_NAME";

        if (question) return "QUESTION";

        if (leaderboard.length > 0) {
            return isFinalLeaderboard ? "FINISHED" : "LEADERBOARD";
        }

        return "WAITING";
    };

    const clearReconnectTimer = useCallback(() => {
        if (reconnectTimerRef.current) {
            clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
        }
    }, []);

    const forgetResumeToken = useCallback(() => {
        if (room_id) sessionStorage.removeItem(resumeTokenKey(room_id));
    }, [room_id]);

    const disconnect = useCallback(() => {
        connectionGenerationRef.current += 1;
        connectingRef.current = false;
        clearReconnectTimer();
        setReconnecting(false);
        roomSocketRef.current?.disconnect();
        roomSocketRef.current = null;
        setConnected(false);
    }, [clearReconnectTimer]);

    /** The session is over for good (game finished, cancelled, replaced): never reconnect. */
    const endSession = useCallback(() => {
        sessionOverRef.current = true;
        forgetResumeToken();
    }, [forgetResumeToken]);

    const showQuestion = useCallback((
        next: Question,
        index: number,
        remainingSeconds: number,
        duration: number,
    ) => {
        const sameQuestion = questionIndexRef.current === index;
        questionIndexRef.current = index;

        setQuestion(next);
        setLeaderboard([]);
        setTimer(Math.max(1, Math.ceil(remainingSeconds)));
        setTotalTime(duration);

        // A question replayed after a server failover must not wipe the answer already given.
        if (!sameQuestion) {
            setSelectedAnswer(null);
            setCorrectAnswer(null);
        }
    }, []);

    const restoreGameState = useCallback((state: GameStateMessage) => {
        setPlayers(state.players);

        if (state.phase === "LEADERBOARD") {
            questionIndexRef.current = state.index;
            setQuestion(null);
            setLeaderboard(state.leaderboard);
            setIsFinalLeaderboard(false);
            return;
        }

        if (!state.question || !state.phase) {
            return;
        }

        questionIndexRef.current = state.index;
        setQuestion(state.question);
        setLeaderboard([]);
        setTotalTime(state.duration);
        setSelectedAnswer(state.your_answer);
        setCorrectAnswer(state.correct_answer);
        setTimer(
            state.phase === "QUESTION_OPEN"
                ? Math.max(1, Math.ceil(state.remaining_seconds))
                : 0
        );
    }, []);

    const connectRoomRef = useRef<(username?: string) => Promise<void>>(async () => {});

    const scheduleReconnect = useCallback(() => {
        clearReconnectTimer();
        const attempt = reconnectAttemptRef.current;

        if (attempt >= RECONNECT_DELAYS_MS.length) {
            setReconnecting(false);
            alert("Connection to the game lost.");
            setRedirect("/");
            return;
        }

        reconnectAttemptRef.current = attempt + 1;
        setReconnecting(true);

        const generation = connectionGenerationRef.current;
        reconnectTimerRef.current = setTimeout(() => {
            reconnectTimerRef.current = null;
            if (generation !== connectionGenerationRef.current) return;
            connectRoomRef.current(usernameRef.current).catch((err) => {
                console.error("Error reconnecting to room:", err);
            });
        }, RECONNECT_DELAYS_MS[attempt]);
    }, [clearReconnectTimer]);

    const connectRoom = useCallback(async (username?: string) => {
        if (!room_id || connectingRef.current || roomSocketRef.current) {
            return;
        }

        usernameRef.current = username;
        const generation = connectionGenerationRef.current;
        connectingRef.current = true;
        let ticket: string | undefined = undefined;

        if (authenticated) {
            try {
                const response = await getWSTicket(room_id);
                ticket = response.ticket;
            } catch (err) {
                console.error("Failed to acquire WebSocket access ticket:", err);
                connectingRef.current = false;
                if (generation === connectionGenerationRef.current) {
                    if (sessionEstablishedRef.current) {
                        scheduleReconnect();
                    } else {
                        setRedirect("/");
                    }
                }
                return;
            }
        }

        if (generation !== connectionGenerationRef.current) {
            connectingRef.current = false;
            return;
        }

        const socket = new RoomSocket(room_id, ticket);
        roomSocketRef.current = socket;
        connectingRef.current = false;
        socket.onOpen(() => {
            if (roomSocketRef.current !== socket) return;
            setConnected(true);
        });

        socket.onClose(() => {
            // Closes we asked for (leaving, unmount) detach the socket first.
            if (roomSocketRef.current !== socket) return;
            roomSocketRef.current = null;
            setConnected(false);

            if (sessionEstablishedRef.current && !sessionOverRef.current) {
                scheduleReconnect();
            }
        });

        socket.connect({
            onRole: (role) => {
                setRole(role);
                sessionEstablishedRef.current = true;
                reconnectAttemptRef.current = 0;
                setReconnecting(false);

                if (role === "host") {
                    return;
                }

                const resumeToken = sessionStorage.getItem(resumeTokenKey(room_id));
                if (!authenticated && resumeToken) {
                    socket.resume(resumeToken);
                    return;
                }

                const finalUsername = usernameRef.current || authenticatedUsername;
                if (finalUsername) {
                    socket.join(finalUsername);
                }
            },

            onSession: (resumeToken) => {
                sessionStorage.setItem(resumeTokenKey(room_id), resumeToken);
            },

            onGameState: restoreGameState,

            onPlayersChanged: (players) => {
                setPlayers(players);
            },

            onRoomCancelled: (_code, message) => {
                endSession();
                alert(message);
                disconnect();
                setRedirect("/");
            },

            onQuestion: (question, { index, duration, remainingSeconds }) => {
                const total = duration ?? question.duration ?? DEFAULT_QUESTION_DURATION;
                showQuestion(question, index, remainingSeconds ?? total, total);
            },

            onTimer: (seconds) => {
                setTimer(seconds);
            },

            onAnswerResult: (answer) => {
                setCorrectAnswer(answer);
            },

            onLeaderboard: (leaderboard, final) => {
                setQuestion(null);
                setLeaderboard(leaderboard);
                setIsFinalLeaderboard(final);
                if (final) {
                    endSession();
                }
            },

            onError: (code, message) => {
                if (code === "RESUME_FAILED") {
                    // The stored session is gone (e.g. we left the lobby): join afresh if we can.
                    forgetResumeToken();
                    const finalUsername = usernameRef.current;
                    if (finalUsername) {
                        socket.join(finalUsername);
                        return;
                    }
                }

                alert(message);

                if (
                    code === "ANSWER_ALREADY_SUBMITTED" ||
                    code === "FORBIDDEN" ||
                    code === "NOT_JOINED"
                ) {
                    setSelectedAnswer(null);
                }

                if (FATAL_ERRORS.includes(code) || code === "RESUME_FAILED") {
                    endSession();
                    setRedirect("/");
                }
            },

            onConnectionError: (error) => {
                if (roomSocketRef.current !== socket) return;
                console.error("WebSocket connection error:", error);
                setConnected(false);
                // While reconnecting, failed attempts are expected: the banner already says so.
                if (!reconnectAttemptRef.current) {
                    alert(error.message);
                }
            }
        });
    }, [
        room_id,
        authenticated,
        authenticatedUsername,
        getWSTicket,
        disconnect,
        endSession,
        forgetResumeToken,
        restoreGameState,
        scheduleReconnect,
        showQuestion,
    ]);

    // scheduleReconnect is created before connectRoom, so it reaches it through a ref.
    useEffect(() => {
        connectRoomRef.current = connectRoom;
    }, [connectRoom]);

    // Timer countdown
    useEffect(() => {
        if (!question) {
            return;
        }

        const interval = setInterval(() => {
            setTimer((t) => {
                if (t <= 1 || correctAnswer) {
                    clearInterval(interval);
                    return t;
                }
                return t - 1;
            });
        }, 1000);

        return () => clearInterval(interval);
    }, [question, correctAnswer]);

    // Auth auto join
    useEffect(() => {
        if (!room_id) {
            return;
        }

        if (authenticated) {
            if (!playerId) {
                setRedirect("/");
                return;
            }


            connectRoom(authenticatedUsername).catch((err) => {
                console.error("Error connecting to room:", err);
            });
            setNameSubmitted(true);
        }

        return () => {
            disconnect();
        }
    }, [authenticated, room_id, playerId, authenticatedUsername, connectRoom, disconnect]);

    // Redirect
    useEffect(() => {
        if (redirect) navigate(redirect);
    }, [redirect, navigate]);

    const handleSubmitName = () => {
        if (!initialized || !nameInput.trim() || connectingRef.current || roomSocketRef.current) {
            return;
        }

        connectRoom(nameInput.trim()).catch((err) => {
            console.error("Error connecting guest to room:", err);
        });
        setJoinedAsGuest(true);
        setNameSubmitted(true);
    };

    const handleStart = () => {
        if (!connected) return;
        roomSocketRef.current?.start();
    };

    const handleAnswer = (answer: string) => {
        if (!connected || selectedAnswer) {
            return;
        }

        setSelectedAnswer(answer);
        roomSocketRef.current?.answer(answer);
    };

    const disconnectAndGoHome = () => {
        endSession();
        disconnect();
        navigate("/");
    };

    return {
        state: {
            room_id,
            role,
            players,
            question,
            timer,
            leaderboard,
            nameInput,
            nameSubmitted,
            selectedAnswer,
            correctAnswer,
            isFinalLeaderboard,
            totalTime,
            authenticated,
            reconnecting,
            viewState: getViewState()
        },
        actions: {
            setNameInput,
            handleSubmitName,
            handleStart,
            handleAnswer,
            disconnectAndGoHome
        }
    };
}
