import { memo, useState } from "react";
import { CheckCircle2, ChevronRight, Crosshair, MessageSquare } from "lucide-react";
import type { BlockNoteEditor } from "@blocknote/core";
import { CommentsExtension, type ThreadData } from "@blocknote/core/comments";
import { useBlockNoteEditor, useExtension, useExtensionState } from "@blocknote/react";
import { Thread, useThreads } from "@blocknote/react/comments";
import { useT } from "@/i18n";
import { badgeClass, commentNumbers } from "./comment-markers";

const SidebarThread = memo(Thread);

export function focusComment(editor: BlockNoteEditor, threadId: string, select = true) {
    const comments = editor.getExtension(CommentsExtension);
    const range = comments?.store.state.threadPositions.get(threadId);
    if (!comments || !range) return false;
    if (select) comments.selectThread(threadId, false);
    const marks = Array.from(editor.domElement?.querySelectorAll<HTMLElement>("[data-bn-thread-id]") ?? [])
        .filter((el) => el.dataset.bnThreadId === threadId);
    const target = marks[0] ?? (() => {
        const node = editor.prosemirrorView?.domAtPos(range.from).node;
        return node instanceof HTMLElement ? node : node?.parentElement;
    })();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target?.scrollIntoView({ block: "center", inline: "nearest", behavior: reduced ? "instant" : "smooth" });
    for (const mark of marks) {
        mark.classList.remove("kern-comment-flash");
        void mark.offsetWidth;
        mark.classList.add("kern-comment-flash");
        window.setTimeout(() => mark.classList.remove("kern-comment-flash"), 1600);
    }
    return true;
}

export function CommentsSidebarPanel({ focusThread }: { focusThread?: string | null }) {
    const t = useT();
    const editor = useBlockNoteEditor();
    const comments = useExtension(CommentsExtension);
    const { threadPositions, selectedThreadId } = useExtensionState(CommentsExtension);
    const threads = useThreads();
    const [showResolved, setShowResolved] = useState(() => !!focusThread && !!threads.get(focusThread)?.resolved);
    const doc = editor.prosemirrorState.doc;
    const numbers = commentNumbers(doc, threadPositions);
    const ordered = Array.from(threads.values()).filter((thread) => !thread.deletedAt).sort((a, b) =>
        (numbers.get(a.id) ?? Infinity) - (numbers.get(b.id) ?? Infinity) ||
        (threadPositions.get(a.id)?.from ?? Infinity) - (threadPositions.get(b.id)?.from ?? Infinity)
    );
    const open = ordered.filter((thread) => !thread.resolved);
    const resolved = ordered.filter((thread) => thread.resolved);
    const canComment = comments.threadStore.auth.canCreateThread();

    const renderThread = (thread: ThreadData) => {
        const number = numbers.get(thread.id);
        const range = threadPositions.get(thread.id);
        const selected = thread.id === selectedThreadId;
        const excerpt = range
            ? doc.textBetween(range.from, Math.min(range.to, range.from + 120), " ")
            : editor.dictionary.comments.deleted_reference_text;
        const jump = () => focusComment(editor, thread.id, !thread.resolved);
        return (
            <section key={thread.id} data-thread={thread.id} className="min-w-0 border-t border-[var(--color-border-warm)] first:border-t-0">
                <div className="px-3 pt-3">
                    <button type="button" aria-current={selected} disabled={!range}
                        aria-description={number ? t("editor.comments.locate", { number }) : t("collab.focusComment")}
                        data-tip={range ? t("collab.focusComment") : t("collab.commentGone")}
                        className="flex w-full items-center gap-2 rounded-lg bg-hover px-2 py-1.5 text-left text-xs text-[var(--color-ink-muted)] transition-colors enabled:cursor-pointer enabled:hover:bg-pressed enabled:hover:text-[var(--color-ink)] focus-visible:outline-offset-2"
                        onClick={jump}>
                        {number ? <span className={badgeClass(number)}>{number}</span>
                            : thread.resolved ? <CheckCircle2 size={13} aria-hidden className="shrink-0 text-emerald-600 dark:text-emerald-400" /> : null}
                        <span className={`flex-1 truncate ${range ? "" : "italic"}`}>{excerpt || editor.dictionary.comments.deleted_reference_text}</span>
                        {range && <Crosshair size={13} strokeWidth={1.8} className="shrink-0" aria-hidden />}
                    </button>
                </div>
                <SidebarThread
                    thread={thread}
                    orphaned={!range}
                    selected={!range && selected}
                    tabIndex={range ? -1 : 0}
                    onFocus={range ? undefined : event => {
                        if (!event.target.closest(".bn-action-toolbar")) comments.selectThread(thread.id, false);
                    }}
                />
            </section>
        );
    };

    return (
        <div className={`kern-comments text-[var(--color-ink)] ${canComment ? "" : "kern-no-comment"}`}>
            <div className="sticky top-0 z-10 flex h-10 items-center gap-2 border-b border-[var(--color-border-warm)] bg-[var(--color-card)] px-4 text-sidebar-row font-semibold">
                {t("editor.comments.title")}
                <span className="ui-count">{open.length}</span>
            </div>
            {!open.length && (
                <div className={`flex flex-col items-center gap-2 px-4 text-center ${resolved.length ? "py-5" : "py-8"}`}>
                    <span className="ui-tile">{resolved.length ? <CheckCircle2 size={14} strokeWidth={1.7} /> : <MessageSquare size={14} strokeWidth={1.7} />}</span>
                    <p className="text-xs leading-relaxed text-pretty text-[var(--color-ink-muted)]">{resolved.length ? t("collab.allResolved") : t("editor.comments.empty")}</p>
                    {canComment && !resolved.length && <p className="-mt-1 text-[11px] text-[var(--color-ink-muted)]/80">{t("collab.mentionHint")}</p>}
                </div>
            )}
            <div className="bn-threads-sidebar">{open.map(renderThread)}</div>
            {resolved.length > 0 && (
                <div className="border-t border-[var(--color-border-warm)]">
                    <button type="button" aria-expanded={showResolved} onClick={() => setShowResolved((v) => !v)}
                        className="flex h-9 w-full items-center gap-1.5 px-3 text-xs font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-hover hover:text-[var(--color-ink)] focus-visible:-outline-offset-2">
                        <ChevronRight size={13} aria-hidden className={`motion-safe:transition-transform motion-safe:duration-150 ${showResolved ? "rotate-90" : ""}`} />
                        {t("collab.resolvedCount", { count: resolved.length })}
                    </button>
                    {showResolved && <div className="bn-threads-sidebar border-t border-[var(--color-border-warm)] opacity-80">{resolved.map(renderThread)}</div>}
                </div>
            )}
        </div>
    );
}
