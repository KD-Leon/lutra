import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useNotes } from "@/context/notes-context";
import { useT } from "@/i18n";

const Editor = lazy(() => import("@/components/editor").then((m) => ({ default: m.Editor })));

export function MobileNotePage() {
    const t = useT();
    const { id } = useParams<{ id: string }>();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { deleteNote } = useNotes();

    const folderId = searchParams.get("folder") ?? undefined;
    const saveGuardRef = useRef(false);

    // Keyboard-aware height: track the visual viewport so the editor fills exactly
    // the space *above* the software keyboard. Without this the screen stays a
    // keyboard-agnostic 100dvh — content hides behind the keyboard, the caret
    // drifts off-screen, and the uncovered strip shows a black bar.
    useEffect(() => {
        const vv = window.visualViewport;
        if (!vv) return;
        const apply = () => {
            document.documentElement.style.setProperty("--kb-vh", `${vv.height}px`);
        };
        apply();
        vv.addEventListener("resize", apply);
        vv.addEventListener("scroll", apply);
        return () => {
            vv.removeEventListener("resize", apply);
            vv.removeEventListener("scroll", apply);
            document.documentElement.style.removeProperty("--kb-vh");
        };
    }, []);

    if (!id) return null;

    // Prefer history (returns you to wherever you opened the note from — Home,
    // Search, etc.); fall back to Home on a cold deep-link with no history.
    const handleBack = () => (window.history.length > 1 ? navigate(-1) : navigate("/m"));
    const handleDelete = () => {
        deleteNote(id);
        navigate("/m");
    };

    return (
        <div
            className="bg-[var(--color-paper)] flex flex-col overflow-hidden"
            style={{ height: "var(--kb-vh, 100dvh)" }}
        >
            <header
                className="shrink-0 z-30 flex items-center justify-between px-2 py-2 bg-[var(--color-paper)]/85 backdrop-blur-xl border-b border-[var(--color-border-warm)]/60"
                style={{ paddingTop: "calc(env(safe-area-inset-top) + 4px)" }}
            >
                <button
                    onClick={handleBack}
                    className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-[var(--color-ink-muted)] active:bg-[var(--color-sidebar-active)] transition-colors"
                    aria-label={t("shortcuts.editor.backToNotes")}
                >
                    <ArrowLeft size={20} />
                    <span className="font-semibold tracking-tight text-[15px]">{t("common.appName")}</span>
                </button>
                <div className="flex items-center gap-0.5">
                    {/* Sharing / public publishing is intentionally not exposed in
                        the iOS app for the first App Store release (avoids the
                        user-generated-content moderation requirements). Notes can
                        still be shared from kern.local. */}
                    <button
                        onClick={handleDelete}
                        className="p-2.5 rounded-lg text-red-500 active:bg-red-500/10 transition-colors"
                        aria-label={t("common.delete")}
                    >
                        <Trash2 size={19} />
                    </button>
                </div>
            </header>

            {/* Momentum-scrolling editor region. Native iOS rubber-band bounce is
                preserved (no overscroll-contain), and the generous bottom padding
                gives headspace so the active line can scroll up to the middle of
                the screen rather than being pinned to the bottom edge. */}
            <div
                className="flex-1 overflow-y-auto"
                style={{ WebkitOverflowScrolling: "touch" }}
            >
                <div
                    className="pt-2"
                    style={{ paddingBottom: "max(45vh, calc(env(safe-area-inset-bottom) + 33vh))" }}
                >
                    <Suspense fallback={<div className="pt-8 text-center text-sm text-[var(--color-ink-muted)]">{t("common.loadingEllipsis")}</div>}>
                        <Editor noteId={id} folderId={folderId} saveGuardRef={saveGuardRef} compact />
                    </Suspense>
                </div>
            </div>

        </div>
    );
}
