import { Home, WifiOff } from "lucide-react";
import { useRoomLogic } from "../hooks/useRoomLogic";
import { PlayHeader } from "../components/play/PlayHeader";
import { EnterName } from "../components/room/EnterName";
import { WaitingRoom } from "../components/room/WaitingRoom";
import { QuestionBox } from "../components/room/QuestionBox";
import { LeaderboardView } from "../components/room/LeaderboardView";
import { Confetti } from "../components/room/Confetti";
import { Button } from "../components/ui/Button";
import { LoadingBlock } from "../components/ui/Feedback";

export default function RoomPage() {
    const { state, actions } = useRoomLogic();
    const {
        room_id, role, players, question, timer, leaderboard,
        nameInput, selectedAnswer,
        correctAnswer, totalTime, viewState, reconnecting
    } = state;

    const renderContent = () => {
        switch (viewState) {
            case "LOADING":
                return <LoadingBlock message="Loading…" />;

            case "ENTER_NAME":
                return (
                    <EnterName
                        roomId={room_id}
                        name={nameInput}
                        onChange={actions.setNameInput}
                        onSubmit={actions.handleSubmitName}
                    />
                );

            case "WAITING":
                return (
                    <WaitingRoom
                        roomId={room_id}
                        players={players}
                        role={role}
                        onStart={actions.handleStart}
                    />
                );

            case "QUESTION":
                return question && (
                    <QuestionBox
                        question={question}
                        timer={timer}
                        totalTime={totalTime}
                        selectedAnswer={selectedAnswer}
                        correctAnswer={correctAnswer}
                        onAnswer={actions.handleAnswer}
                    />
                );

            case "LEADERBOARD":
                return <LeaderboardView leaderboard={leaderboard} isFinal={false} />;

            case "FINISHED":
                return (
                    <>
                        <Confetti />
                        <LeaderboardView leaderboard={leaderboard} isFinal={true} />
                        <div className="room-finish-actions">
                            <Button variant="gradient" size="lg" onClick={actions.disconnectAndGoHome}>
                                <Home size={18} /> Back to home
                            </Button>
                        </div>
                    </>
                );

            default:
                return null;
        }
    };

    return (
        <div className="room">
            <PlayHeader
                title={<span className="play-header__brand">Live game</span>}
                onExit={actions.disconnectAndGoHome}
                exitLabel="Leave game"
                right={
                    room_id && (
                        <span className="room-pill room-pill--code">
                            <span>Room</span> <strong>{room_id}</strong>
                        </span>
                    )
                }
            />
            {reconnecting && (
                <div className="room-reconnecting" role="status">
                    <WifiOff size={16} /> Connection lost, reconnecting…
                </div>
            )}
            <main className="room__main">
                {renderContent()}
            </main>
        </div>
    );
}
