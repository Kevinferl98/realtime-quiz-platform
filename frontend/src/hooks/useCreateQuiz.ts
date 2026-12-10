import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { QuizFormQuestion } from "../types/quiz";
import { useCreateQuizMutation } from "./queries/useQuizQueries";

export function useCreateQuiz() {
    const navigate = useNavigate();

    const [title, setTitle] = useState<string>("");
    const [questions, setQuestions] = useState<QuizFormQuestion[]>([]);

    const createQuizMutation = useCreateQuizMutation();

    const updateQuestion = (index: number, update: (question: QuizFormQuestion) => QuizFormQuestion) => {
        setQuestions((prev) => prev.map((q, i) => (i === index ? update(q) : q)));
    };

    const actions = {
        setTitle,

        addQuestion: () => {
            setQuestions((prev) => [
                ...prev,
                { text: "", options: ["", "", "", ""], correctIndex: 0},
            ]);
        },

        updateQuestionText: (index: number, value: string) => {
            updateQuestion(index, (q) => ({ ...q, text: value }));
        },

        updateOption: (qIndex: number, optIndex: number, value: string) => {
            updateQuestion(qIndex, (q) => ({
                ...q,
                options: q.options.map((opt, i) => (i === optIndex ? value : opt))
            }));
        },

        setCorrectOption: (qIndex: number, idx: number) => {
            updateQuestion(qIndex, (q) => ({ ...q, correctIndex: idx }));
        },

        goHome: () => navigate("/"),

        submit: () => {
            if (!isValidQuiz(title, questions)) {
                alert("Plaese fill in the quiz title and all question fields.");
                return;
            }

            const formattedQuestions = questions.map((q, i) => ({
                id: `q${i + 1}`,
                question_text: q.text,
                options: q.options,
                correct_option: q.options[q.correctIndex]
            }));

            createQuizMutation.mutate(
                {
                    title,
                    questions: formattedQuestions
                },
                {
                    onSuccess: (data) => {
                        console.log("Quiz created with ID:", data.quizId);
                        navigate("/");
                    }
                }
            );
        }
    };

    const isValid = isValidQuiz(title, questions);

    return {
        state: {
            title,
            questions,
            isValid
        },
        actions
    };
}

function isValidQuiz(title: string, questions: QuizFormQuestion[]): boolean {
    if (!title.trim()) return false;
    if (questions.length === 0) return false;

    for (const q of questions) {
        if (!q.text.trim()) return false;
        if (q.options.some((opt) => !opt.trim())) return false;
    }

    return true;
}