import { CSSProperties, FormEvent } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "../ui/Button";

interface Props {
    topic: string;
    numQuestions: number;
    difficulty: string;
    language: string;
    onTopicChange: (val: string) => void;
    onNumQuestionsChange: (val: number) => void;
    onDifficultyChange: (val: string) => void;
    onLanguageChange: (val: string) => void;
    onSubmit: () => void;
    onCancel: () => void;
}

const SUGGESTIONS = [
    "History of space exploration",
    "Italian cuisine",
    "90s pop music",
    "World capitals",
    "Basics of machine learning",
    "Greek mythology",
];

const DIFFICULTIES = [
    { value: "easy", label: "Easy" },
    { value: "medium", label: "Medium" },
    { value: "hard", label: "Hard" },
];

const LANGUAGES = ["English", "Spanish", "French", "German", "Italian", "Portuguese", "Chinese", "Japanese"];

export function AIConfigForm({
    topic,
    numQuestions,
    difficulty,
    language,
    onTopicChange,
    onNumQuestionsChange,
    onDifficultyChange,
    onLanguageChange,
    onSubmit,
    onCancel
}: Props) {
    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        onSubmit();
    };

    return (
        <form className="card card--padded ai-form animate-in" onSubmit={handleSubmit}>
            <div className="field">
                <label className="field__label" htmlFor="ai-topic">What should the quiz be about?</label>
                <textarea
                    id="ai-topic"
                    className="textarea"
                    placeholder="Describe a topic, paste some notes, or be as specific as you like…"
                    value={topic}
                    onChange={(e) => onTopicChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSubmit();
                    }}
                    rows={4}
                    autoFocus
                />
                <div className="chips" aria-label="Topic suggestions">
                    {SUGGESTIONS.map((s) => (
                        <button type="button" key={s} className="chip" onClick={() => onTopicChange(s)}>
                            {s}
                        </button>
                    ))}
                </div>
            </div>

            <div className="ai-form__grid">
                <div className="field">
                    <div className="field__label-row">
                        <label className="field__label" htmlFor="ai-count">Questions</label>
                        <output className="badge badge--primary" htmlFor="ai-count">{numQuestions}</output>
                    </div>
                    <input
                        id="ai-count"
                        className="range"
                        type="range"
                        min={1}
                        max={15}
                        value={numQuestions}
                        onChange={(e) => onNumQuestionsChange(parseInt(e.target.value, 10) || 5)}
                        style={{ "--fill": `${((numQuestions - 1) / 14) * 100}%` } as CSSProperties}
                    />
                </div>

                <div className="field">
                    <span className="field__label" id="ai-difficulty">Difficulty</span>
                    <div className="segmented" role="radiogroup" aria-labelledby="ai-difficulty">
                        {DIFFICULTIES.map((d) => (
                            <button
                                type="button"
                                key={d.value}
                                role="radio"
                                aria-checked={difficulty === d.value}
                                className="segmented__item"
                                onClick={() => onDifficultyChange(d.value)}
                            >
                                {d.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="field">
                    <label className="field__label" htmlFor="ai-language">Language</label>
                    <select
                        id="ai-language"
                        className="select"
                        value={language}
                        onChange={(e) => onLanguageChange(e.target.value)}
                    >
                        {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                </div>
            </div>

            <div className="ai-form__footer">
                <span className="field__hint">Tip: press ⌘/Ctrl + Enter to generate</span>
                <div className="ai-form__buttons">
                    <Button variant="ghost" onClick={onCancel}>Cancel</Button>
                    <Button type="submit" variant="ai" size="lg" disabled={!topic.trim()}>
                        <Sparkles size={18} /> Generate quiz
                    </Button>
                </div>
            </div>
        </form>
    );
}
