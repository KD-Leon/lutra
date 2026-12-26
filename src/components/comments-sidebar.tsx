import { memo } from "react";
import { CommentsExtension, type ThreadData } from "@blocknote/core/comments";
import { useBlockNoteEditor, useExtension, useExtensionState } from "@blocknote/react";
import { Thread, useThreads } from "@blocknote/react/comments";
import { useT } from "@/i18n";
import { badgeClass, commentNumbers } from "./comment-markers";

const SidebarThread = memo(Thread);

export function CommentsSidebarPanel() {
    const t = useT();
    const editor = useBlockNoteEditor();
    const comments = useExtension(CommentsExtension);
    const { threadPositions, selectedThreadId } = useExtensionState(CommentsExtension);
    const threads = useThreads();
    const doc = editor.prosemirrorState.doc;
    const numbers = commentNumbers(doc, threadPositions);
    const ordered = Array.from(threads.values()).sort((a, b) =>
        (numbers.get(a.id) ?? Infinity) - (numbers.get(b.id) ?? Infinity)
    );

    function locate(thread: ThreadData, number: number) {
        comments.selectThread(thread.id, false);
        editor.domElement?.querySelector(`[data-comment-number="${number}"]`)?.scrollIntoView({
            block: "center", inline: "nearest", behavior: "instant",
        });
    }

    return (
        <div className="kern-comments text-[var(--color-ink)]">
            <div className="flex items-center gap-2 px-4 py-3 text-sm font-semibold">
                {t("editor.comments.title")}
                <span className="text-xs font-normal text-[var(--color-ink-muted)]">{threads.size}</span>
            </div>
            {!threads.size && <p className="px-4 pb-4 text-sm text-[var(--color-ink-muted)]">{t("editor.comments.empty")}</p>}
            <div className="bn-threads-sidebar">
                {ordered.map(thread => {
                    const number = numbers.get(thread.id);
                    const range = threadPositions.get(thread.id);
                    const selected = thread.id === selectedThreadId;
                    const excerpt = range
                        ? doc.textBetween(range.from, Math.min(range.to, range.from + 120), " ")
                        : editor.dictionary.comments.deleted_reference_text;
                    return (
                        <section key={thread.id} className="min-w-0 border-t border-[var(--color-border-warm)]">
                            {number && range && (
                                <button type="button" aria-current={selected} title={t("editor.comments.locate", { number })}
                                    className="flex w-full cursor-pointer items-center gap-2 px-4 pt-3 pb-2 text-left text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                                    onClick={() => locate(thread, number)}>
                                    <span className={badgeClass(number)}>{number}</span>
                                    <span className="truncate">{excerpt}</span>
                                </button>
                            )}
                            <SidebarThread
                                thread={thread}
                                orphaned={!range}
                                selected={!range && selected}
                                referenceText={number ? undefined : excerpt}
                                tabIndex={number ? -1 : 0}
                                onFocus={number ? undefined : event => {
                                    if (!event.target.closest(".bn-action-toolbar")) comments.selectThread(thread.id, false);
                                }}
                            />
                        </section>
                    );
                })}
            </div>
        </div>
    );
}
