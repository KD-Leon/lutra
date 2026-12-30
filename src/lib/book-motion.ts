export function turnBook(id: string, direction: "open" | "close", navigate: () => void) {
    const root = document.documentElement;
    const pane = document.querySelector<HTMLElement>("main.workspace-sheet > .overflow-y-auto");
    if (!pane || !document.startViewTransition || root.dataset.bookTurn || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        navigate();
        return;
    }

    const book = () => pane.querySelector<HTMLElement>(`.note-card[data-note-id="${CSS.escape(id)}"] .book-volume`);
    const opening = direction === "open";
    const source = opening ? book() : pane;
    if (!source) return navigate();

    root.dataset.bookTurn = direction;
    source.style.viewTransitionName = "book-surface";
    let destination: HTMLElement | null = null;
    const transition = document.startViewTransition(() => new Promise<void>(resolve => {
        source.style.removeProperty("view-transition-name");
        const finish = () => {
            observer.disconnect();
            clearTimeout(limit);
            if (destination) destination.style.viewTransitionName = "book-surface";
            else transition.skipTransition();
            resolve();
        };
        const observer = new MutationObserver(() => {
            destination = opening ? (pane.querySelector(".note-workspace-shell") ? pane : null) : book();
            if (destination || pane.querySelector(".library-page")) finish();
        });
        observer.observe(pane, { childList: true, subtree: true });
        // Never hold a frozen frame for a cold chunk or an unavailable book.
        const limit = window.setTimeout(finish, 120);
        navigate();
    }));
    // Skipping rejects ready even when navigation succeeds.
    void transition.ready.catch(() => {});
    const interrupt = () => transition.skipTransition();
    window.addEventListener("pointerdown", interrupt, true);
    window.addEventListener("keydown", interrupt, true);
    const cleanup = () => {
        window.removeEventListener("pointerdown", interrupt, true);
        window.removeEventListener("keydown", interrupt, true);
        source.style.removeProperty("view-transition-name");
        destination?.style.removeProperty("view-transition-name");
        delete root.dataset.bookTurn;
    };
    void transition.finished.then(cleanup, cleanup);
}
