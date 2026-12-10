import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationProps {
    page: number;
    pages: number;
    onChange: (page: number) => void;
}

/** Page numbers with ellipses around the current page, e.g. 1 … 4 5 6 … 12 */
function pageItems(page: number, pages: number): (number | "gap")[] {
    if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);

    const items: (number | "gap")[] = [1];
    const start = Math.max(2, page - 1);
    const end = Math.min(pages - 1, page + 1);

    if (start > 2) items.push("gap");
    for (let p = start; p <= end; p++) items.push(p);
    if (end < pages - 1) items.push("gap");
    items.push(pages);

    return items;
}

export function Pagination({ page, pages, onChange }: PaginationProps) {
    if (pages <= 1) return null;

    return (
        <nav className="pagination" aria-label="Pagination">
            <button
                type="button"
                className="pagination__item"
                onClick={() => onChange(page - 1)}
                disabled={page <= 1}
                aria-label="Previous page"
            >
                <ChevronLeft size={18} />
            </button>

            {pageItems(page, pages).map((item, i) =>
                item === "gap" ? (
                    <span key={`gap-${i}`} className="pagination__item" aria-hidden="true">…</span>
                ) : (
                    <button
                        type="button"
                        key={item}
                        className="pagination__item"
                        onClick={() => onChange(item)}
                        aria-current={item === page ? "page" : undefined}
                    >
                        {item}
                    </button>
                )
            )}

            <button
                type="button"
                className="pagination__item"
                onClick={() => onChange(page + 1)}
                disabled={page >= pages}
                aria-label="Next page"
            >
                <ChevronRight size={18} />
            </button>
        </nav>
    );
}
