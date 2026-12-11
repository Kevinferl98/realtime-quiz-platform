import { useEffect, useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AuthContext } from "../auth/AuthContext";
import { Quiz } from "../types/quiz";
import { ApiError } from "../api/apiError";
import { useMyQuizzeList, useDeleteQuiz } from "./queries/useQuizQueries";

export function useMyQuizzes() {
    const navigate = useNavigate();
    const { keycloak, authenticated } = useContext(AuthContext);

    useEffect(() => {
        if (!authenticated) {
            navigate("/");
            return;
        }
    }, [authenticated, navigate]);

    const { data, isLoading, isError, error } = useMyQuizzeList(authenticated);

    const deleteQuizMutation = useDeleteQuiz();

    // The quiz waiting for the user to confirm its deletion, if any.
    const [quizToDelete, setQuizToDelete] = useState<Quiz | null>(null);

    const actions = {
        logout: () => keycloak.logout({ redirectUri: window.location.origin }),

        goHome: () => navigate("/"),

        playSolo: (quizId: string) => {
            navigate(`/solo-quiz/${quizId}`);
        },

        requestDelete: (quiz: Quiz) => {
            deleteQuizMutation.reset();
            setQuizToDelete(quiz);
        },

        cancelDelete: () => {
            if (deleteQuizMutation.isPending) return;
            deleteQuizMutation.reset();
            setQuizToDelete(null);
        },

        confirmDelete: () => {
            if (!quizToDelete || deleteQuizMutation.isPending) return;

            deleteQuizMutation.mutate(quizToDelete.quizId, {
                onSuccess: () => setQuizToDelete(null)
            });
        }
    };

    return {
        state: {
            myQuizzes: data?.quizzes || [],
            loading: isLoading,
            error: isError ? (error as Error).message || "Error loading your quizzes" : null,
            username: keycloak.tokenParsed?.preferred_username,
            quizToDelete,
            deleting: deleteQuizMutation.isPending,
            deleteError: deleteQuizMutation.isError ? deleteErrorMessage(deleteQuizMutation.error) : null
        },
        actions
    };
}

/** Prefers the backend's human-readable `detail` over the bare HTTP status text. */
function deleteErrorMessage(error: unknown): string {
    if (error instanceof ApiError) {
        const detail = (error.data as { detail?: unknown } | undefined)?.detail;
        if (typeof detail === "string" && detail.trim()) return detail;
    }
    if (error instanceof Error && error.message) return error.message;
    return "We couldn't delete this quiz. Please try again.";
}
