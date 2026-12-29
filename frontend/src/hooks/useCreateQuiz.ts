import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { QuizFormQuestion } from "../types/quiz";
import { getQuizError } from "../lib/quizValidation";
import { useCreateQuizMutation } from "./queries/useQuizQueries";

export function useCreateQuiz() {
    const navigate = useNavigate();

    const [title, setTitle] = useState<string>("");
    const [questions, setQuestions] = useState<QuizFormQuestion[]>([]);

    const createQuizMutation = useCreateQuizMutation();

    // What still has to be fixed before the quiz can be published, if anything.
    const quizError = getQuizError(title, questions);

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
            if (quizError) {
                alert(quizError);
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

    return {
        state: {
            title,
            questions,
            quizError,
            isValid: quizError === null
        },
        actions
    };
}
