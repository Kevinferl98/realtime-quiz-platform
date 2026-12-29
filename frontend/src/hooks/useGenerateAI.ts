import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { GenerateQuizQuestionResponse, GenerateQuizResponse } from "../types/ai";
import { useGenerateAIQuiz } from "./queries/useAIQueries";
import { useCreateQuizMutation } from "./queries/useQuizQueries";
import { getQuizError } from "../lib/quizValidation";

export function useGenerateAI() {
    const navigate = useNavigate();

    const [topic, setTopic] = useState<string>("");
    const [numQuestions, setNumQuestions] = useState<number>(5);
    const [difficulty, setDifficulty] = useState<string>("medium");
    const [language, setLanguage] = useState<string>("English");

    const [previewQuiz, setPreviewQuiz] = useState<GenerateQuizResponse | null>(null);
    const [validationError, setValidationError] = useState<string | null>(null);

    const generateMutation = useGenerateAIQuiz();
    const createQuizMutation = useCreateQuizMutation();

    // What still has to be fixed before the preview can be saved, if anything.
    const previewError = previewQuiz && getQuizError(
        previewQuiz.title,
        previewQuiz.questions.map((q) => ({ text: q.question_text, options: q.options }))
    );

    const updatePreviewQuestion = (
        index: number,
        update: (question: GenerateQuizQuestionResponse) => GenerateQuizQuestionResponse
    ) => {
        setPreviewQuiz((prev) => prev && {
            ...prev,
            questions: prev.questions.map((q, i) => (i === index ? update(q) : q))
        });
    };

    const actions = {
        setTopic,
        setNumQuestions,
        setDifficulty,
        setLanguage,

        generate: async() => {
            if (!topic.trim()) {
                setValidationError("Please provide a topic or description for your quiz.");
                return;
            }

            setValidationError(null);

            generateMutation.mutate(
                {
                    topic,
                    num_questions: numQuestions,
                    difficulty,
                    language
                },
                {
                    onSuccess: (data) => {
                        setPreviewQuiz(data);
                    }
                }
            );
        },

        updateTitle: (value: string) => {
            setPreviewQuiz((prev) => prev && { ...prev, title: value });
        },

        updateDescription: (value: string) => {
            setPreviewQuiz((prev) => prev && { ...prev, description: value });
        },

        updateQuestionText: (index: number, value: string) => {
            updatePreviewQuestion(index, (q) => ({ ...q, question_text: value }));
        },

        updateOption: (qIndex: number, optIndex: number, value: string) => {
            updatePreviewQuestion(qIndex, (q) => ({
                ...q,
                options: q.options.map((opt, i) => (i === optIndex ? value : opt))
            }));
        },

        setCorrectOption: (qIndex: number, idx: number) => {
            updatePreviewQuestion(qIndex, (q) => ({ ...q, correct_answer_index: idx }));
        },

        cancelPreview: () => {
            setPreviewQuiz(null);
            generateMutation.reset();
        },

        goHome: () => navigate("/"),

        saveQuiz: async () => {
            if (!previewQuiz) return;

            if (previewError) {
                alert(previewError);
                return;
            }

            const formattedQuestions = previewQuiz.questions.map((q, i) => ({
                id: `q${i + 1}`,
                question_text: q.question_text,
                options: q.options,
                correct_option: q.options[q.correct_answer_index]
            }));

            createQuizMutation.mutate(
                {
                    title: previewQuiz.title,
                    questions: formattedQuestions
                },
                {
                    onSuccess: () => {
                        navigate("/");
                    }
                }
            );
        }
    };

    const loading = generateMutation.isPending || createQuizMutation.isPending;
    const error = validationError || (generateMutation.isError ? (generateMutation.error as Error).message : null);

    return {
        state: {
            topic,
            numQuestions,
            difficulty,
            language,
            loading,
            error,
            previewQuiz,
            previewError,
            isPreviewValid: previewQuiz !== null && previewError === null
        },
        actions
    };
}