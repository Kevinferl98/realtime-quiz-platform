import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import HomePage from "./pages/HomePage";
import CreateQuiz from "./pages/CreateQuiz";
import SoloQuizPage from "./pages/SoloQuizPage";
import MyQuizzesPage from "./pages/MyQuizzesPage";
import CreateGameRoom from "./pages/CreateGameRoom";
import RoomPage from "./pages/RoomPage";
import GenerateAI from "./pages/GenerateAI";
import { RequireAuth } from "./auth/RequireAuth";

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/solo-quiz/:id" element={<SoloQuizPage />} />
        <Route path="/create" element={<RequireAuth><CreateQuiz /></RequireAuth>} />
        <Route path="/my-quizzes" element={<RequireAuth><MyQuizzesPage /></RequireAuth>} />
        <Route path="/create-room" element={<RequireAuth><CreateGameRoom /></RequireAuth>} />
        <Route path="/room/:room_id" element={<RoomPage />} />
        <Route path="/generate-ai" element={<RequireAuth><GenerateAI /></RequireAuth>} />
      </Routes>
    </Router>
  );
}