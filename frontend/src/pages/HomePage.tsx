import { useHomePage } from "../hooks/useHomePage";
import { AppShell } from "../components/ui/AppShell";
import { Pagination } from "../components/ui/Pagination";
import { JoinRoom } from "../components/home/JoinRoom";
import { MainActions } from "../components/home/MainActions";
import { QuizList } from "../components/home/QuizList";

export default function HomePage() {
  const { state, actions } = useHomePage();

  return (
    <AppShell>
      <section className="hero">
        <div className="hero__copy animate-in">
          <span className="badge badge--primary">Real-time multiplayer quizzes</span>
          <h1 className="hero__title">
            Create, challenge <br />and <span className="text-gradient">win together.</span>
          </h1>
          <p className="hero__lead">
            {state.authenticated && state.username
              ? <>Welcome back, <strong>{state.username}</strong>. Ready for another round?</>
              : "Build a quiz in minutes, or let AI do it for you, then host a live game and watch the leaderboard move."}
          </p>
          {state.initialized && !state.authenticated && (
            <div className="hero__cta">
              <button type="button" className="btn btn--primary btn--lg" onClick={actions.login}>
                Get started, it's free
              </button>
            </div>
          )}
        </div>

        <div className="hero__join animate-in" style={{ animationDelay: "80ms" }}>
          <JoinRoom
            roomCode={state.roomCode}
            onChange={actions.setRoomCode}
            onJoin={actions.joinRoom}
          />
        </div>
      </section>

      <section className="home-section animate-in" style={{ animationDelay: "140ms" }}>
        <MainActions
          authenticated={state.authenticated}
          onCreateQuiz={actions.createQuiz}
          onCreateRoom={actions.createRoom}
          onMyQuizzes={actions.goToMyQuizzes}
          onGenerateAI={actions.generateAI}
        />
      </section>

      <section className="home-section" aria-labelledby="explore-title">
        <div className="section-title">
          <div>
            <h2 id="explore-title">Explore quizzes</h2>
            <p>Practice solo on quizzes made by the community.</p>
          </div>
        </div>

        <QuizList
          quizzes={state.quizzes}
          loading={state.loading}
          error={state.error}
          onPlay={actions.playSolo}
        />

        <Pagination page={state.page} pages={state.pages} onChange={actions.setPage} />
      </section>
    </AppShell>
  );
}
