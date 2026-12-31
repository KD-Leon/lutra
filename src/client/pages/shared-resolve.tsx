import { useCallback, useEffect, useState } from "react";
import { FileText, Lock } from "lucide-react";
import { AccessRequest, LevelBadge, SharedBy, WorkspaceLink } from "@/components/access-request";
import { InlineSignIn } from "@/components/auth-section";
import { FolderIcon } from "@/components/folder-icon";
import { useAuth } from "@/context/auth-context";
import type { AccessLevel, FolderRef, ResolvedUser } from "@/lib/adapter";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { usePageTitle } from "@/lib/use-page-title";
import { useParams, useNavigate } from "react-router";
import { useT } from "@/i18n";
import { apiUrl } from "@/lib/cloud-config";
import { WifiOff } from "lucide-react";
import { UnavailableState } from "@/components/unavailable-state";
import { NoteWorkspace } from "./note";
import { LoadingSkeleton } from "@/components/loading-skeleton";

export function SharedResolvePage() {
    const { token } = useParams<{ token: string }>();
    return <SharedDocument key={token} token={token} />;
}

type FolderShare = {
    folder: FolderRef;
    access: boolean;
    permission?: AccessLevel | "owner";
    owner?: ResolvedUser | null;
    notes?: { id: string; title: string; preview?: string }[];
};

function SharedFolderView({ data, token, onRetry }: { data: FolderShare; token: string; onRetry: () => void }) {
    const t = useT();
    const navigate = useNavigate();
    const { user } = useAuth();
    const [open, setOpen] = useState<string | null>(null);
    usePageTitle(data.access && !open ? data.folder.name : null);
    if (!data.access) {
        const canRequest = !!user && !user.isAnonymous;
        return (
            <main>
                <UnavailableState standalone icon={Lock} footer={user?.isAnonymous ? <InlineSignIn /> : undefined}
                    title={t("editor.note.noAccess")} description={t("editor.note.noAccessDescription")}>
                    {canRequest && <AccessRequest token={token} onGranted={onRetry} />}
                    <button type="button" onClick={() => navigate("/")} className={`ui-btn ${canRequest ? "ui-btn-secondary" : "ui-btn-primary"}`}>{t("editor.note.goHome")}</button>
                </UnavailableState>
            </main>
        );
    }
    if (open) {
        return (
            <main className="h-dvh overflow-y-auto bg-[var(--color-card)]">
                <NoteWorkspace key={open} id={open} shared shareToken={token} onBackToFolder={() => setOpen(null)} />
            </main>
        );
    }
    const notes = data.notes ?? [];
    return (
        <main className="h-dvh overflow-y-auto bg-[var(--color-card)]">
            <div className="sticky top-0 z-30 flex h-11 items-center justify-between gap-3 border-b border-[var(--color-border-warm)]/70 bg-[var(--color-card)] px-2 sm:px-2.5">
                <div className="flex min-w-0 pl-1">{data.owner && data.permission !== "owner" && <SharedBy owner={data.owner} />}</div>
                <div className="flex shrink-0 items-center gap-0.5">
                    {data.permission && data.permission !== "owner" && <LevelBadge level={data.permission} />}
                    <WorkspaceLink />
                </div>
            </div>
            <section className="ui-page max-w-3xl">
                <header className="mb-4 flex items-center gap-2">
                    <span className="inline-flex" style={{ color: data.folder.color }}><FolderIcon name={data.folder.icon} size={18} /></span>
                    <h1 className="ui-page-title truncate">{data.folder.name}</h1>
                    <span className="ui-count">{notes.length}</span>
                </header>
                {notes.length === 0 ? <p className="py-16 text-center text-[13px] text-[var(--color-ink-muted)]">{t("sidebar.emptyFolder")}</p> : (
                    <ul className="ui-surface space-y-px p-1">
                        {notes.map((note) => (
                            <li key={note.id}>
                                <button type="button" onClick={() => setOpen(note.id)} className="flex min-h-12 w-full items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors duration-100 hover:bg-hover">
                                    <span className="ui-tile"><FileText size={14} strokeWidth={1.7} /></span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[13px] font-medium text-[var(--color-ink)]">{isDefaultNoteTitle(note.title) ? t("common.untitled") : note.title}</span>
                                        {note.preview && <span className="block truncate text-xs text-[var(--color-ink-muted)]">{note.preview}</span>}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </main>
    );
}

function SharedDocument({ token }: { token?: string }) {
    const t = useT();
    const navigate = useNavigate();
    const [noteId, setNoteId] = useState<string>();
    const [failure, setFailure] = useState<"invalid" | "network" | null>(null);
    const [folder, setFolder] = useState<FolderShare>();
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => setAttempt((n) => n + 1), []);
    const { user, loading } = useAuth();
    const userId = user?.id;

    useEffect(() => {
        if (!token || loading) return;
        const controller = new AbortController();
        const timeout = window.setTimeout(() => {
            controller.abort();
            setFailure("network");
        }, 15000);
        setFailure(null);
        fetch(apiUrl(`/api/shared/${encodeURIComponent(token)}`), {
            signal: controller.signal,
            headers: { "Accept": "application/json" },
            credentials: "include",
        })
            .then((res) => {
                if (res.status === 404 || res.status === 403) return null;
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then((data: ({ noteId?: string } & Partial<FolderShare>) | null) => {
                if (controller.signal.aborted) return;
                if (data?.folder) {
                    if (data.access) window.dispatchEvent(new Event("kern:shares-changed"));
                    setFolder(data as FolderShare);
                } else if (data?.noteId) {
                    window.dispatchEvent(new Event("kern:shares-changed"));
                    setNoteId(data.noteId);
                } else {
                    setFailure("invalid");
                }
            })
            .catch(() => { if (!controller.signal.aborted) setFailure("network"); })
            .finally(() => window.clearTimeout(timeout));
        return () => { window.clearTimeout(timeout); controller.abort(); };
    }, [token, navigate, attempt, loading, userId]);

    if (folder && token) return <SharedFolderView data={folder} token={token} onRetry={retry} />;

    if (noteId && token) {
        return (
            <main className="h-dvh overflow-y-auto bg-[var(--color-card)]">
                <NoteWorkspace id={noteId} shared shareToken={token} />
            </main>
        );
    }

    if (failure) {
        const invalid = failure === "invalid";
        return (
            <main>
                <UnavailableState
                    standalone
                    alert
                    icon={invalid ? undefined : WifiOff}
                    title={invalid ? t("public.unavailable.title") : t("editor.note.loadFailed")}
                    description={invalid ? t("editor.note.invalidShareDescription") : undefined}
                >
                    {!invalid && <button type="button" className="ui-btn ui-btn-primary" onClick={() => navigate(0)}>{t("common.retry")}</button>}
                    <button type="button" className={`ui-btn ${invalid ? "ui-btn-primary" : "ui-btn-secondary"}`} onClick={() => navigate("/")}>{t("editor.note.goHome")}</button>
                </UnavailableState>
            </main>
        );
    }

    return <LoadingSkeleton label={t("share.openingSharedNote")} />;
}
