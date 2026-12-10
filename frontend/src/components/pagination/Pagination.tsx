import "../../styles/pagination/Pagination.css";

interface PaginationProps {
    page: number;
    pages: number;
    onChange: (page: number) => void;
}

export function Pagination({ page, pages, onChange }: PaginationProps) {
    return (
        <div className="mq-pagination">
            {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
                <button
                    key={p}
                    onClick={() => onChange(p)}
                    className={`mq-page-item ${p === page ? "active" : ""}`}
                >
                    {p}
                </button>
            ))}
        </div>
    );
}