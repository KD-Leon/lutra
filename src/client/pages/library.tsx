import { AnimatePresence } from "motion/react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Clock3, Folder, Trash2, Globe, Share2 } from "lucide-react";
import { LibraryList, LibraryRow, ListAction } from "@/components/library-list";
import { useAuth } from "@/context/auth-context";
import { useAdapter } from "@/context/adapter-context";
import { useNotes } from "@/context/notes-context";
import { useLanguage, useT } from "@/i18n";
import type { OutgoingShare, SharedNote } from "@/lib/adapter";
import { formatShortDate, formatClockTime } from "@/lib/date-utils";
import { isDefaultNoteTitle } from "@/lib/note-preview";
import { readVisits, recentKey } from "@/lib/recent-notes";

const ShareDialog = lazy(() => import("@/components/share-dialog").then(m => ({ default: m.ShareDialog })));
const views = {
    recent: { title: "home.recentlyAccessed", empty: "home.noVisits", icon: Clock3 },
    "shared-by-me": { title: "sidebar.sharedByMe", empty: "home.noShares", icon: Share2 },
    published: { title: "sidebar.published", empty: "home.noPublications", icon: Globe },
} as const;
type View = keyof typeof views;

export function LibraryPage({ view }: { view: View }) {
    const { user } = useAuth();
    return user && <Collection key={`${user.id}:${view}`} userId={user.id} view={view} />;
}

function Collection({ userId, view }: { userId: string; view: View }) {
    const t = useT();
    const language = useLanguage();
    const adapter = useAdapter();
    const navigate = useNavigate();
    const { notes, loading, revalidate } = useNotes();
    const [manage, setManage] = useState<string>();
    const [outgoing, setOutgoing] = useState<OutgoingShare[]>([]);
    const [incoming, setIncoming] = useState<SharedNote[]>([]);
    const [visits, setVisits] = useState<ReturnType<typeof readVisits>>([]);
    const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
    const [revision, setRevision] = useState(0);
    const refresh = () => setRevision(r => r + 1);

    useEffect(() => {
        let active = true;
        async function load() {
            if (view === "shared-by-me" && adapter.getSharedByMe) {
                const rows = await adapter.getSharedByMe();
                if (active) setOutgoing(rows);
            } else if (view === "recent") {
                const history = readVisits(userId);
                const shared = history.some(v => v.shared) ? await adapter.getSharedWithMe() : [];
                if (active) {
                    setVisits(history);
                    setIncoming(shared);
                }
            }
            if (active) setStatus("ready");
        }
        load().catch(() => { if (active) setStatus("error"); });
        return () => { active = false; };
    }, [adapter, userId, view, revision]);

    useEffect(() => {
        const onFocus = () => { refresh(); void revalidate(); };
        window.addEventListener("focus", onFocus);
        return () => window.removeEventListener("focus", onFocus);
    }, [revalidate]);

    const rows = useMemo(() => {
        const titleOf = (value: string) => isDefaultNoteTitle(value) ? t("common.untitled") : value.trim();
        const stamp = (ts: number) => `${formatShortDate(ts, language, true)} ${formatClockTime(ts, language)}`;
        if (view === "published") {
            return notes.filter(note => note.published).sort((a, b) => (b.published_at ?? 0) - (a.published_at ?? 0)).map(note => {
                const title = titleOf(note.published_title ?? note.title);
                const draft = titleOf(note.title);
                return { id: note.id, title, shared: false, detail: title !== draft ? t("home.draftTitle", { title: draft }) : undefined,
                    date: note.published_at ? t("home.publishedAt", { date: stamp(note.published_at) }) : undefined };
            });
        }
        const owned = new Map(notes.map(note => [note.id, note]));
        if (view === "shared-by-me") {
            return outgoing.flatMap(({ id, recipients, link_access, shared_at, folder }) => {
                const note = folder ? { title: folder.name } : owned.get(id);
                if (!note) return [];
                const detail = [
                    link_access && t(`share.access.${link_access}`),
                    recipients > 0 && t(recipients === 1 ? "home.sharedCount.one" : "home.sharedCount.other", { count: recipients }),
                ].filter(Boolean).join(" · ");
                return [{ id, title: folder ? folder.name : titleOf(note.title), detail: folder ? [t("collab.folders"), detail].filter(Boolean).join(" · ") : detail, shared: false, date: t("home.sharedAt", { date: stamp(shared_at) }) }];
            });
        }
        const sharedNotes = new Map(incoming.map(note => [note.id, note]));
        return visits.flatMap(({ id, openedAt, shared }) => {
            const note = owned.get(id);
            const other = shared && !note ? sharedNotes.get(id) : undefined;
            if (!note && !other) return [];
            return [{ id, title: titleOf(note?.title ?? other!.title), shared: !!other,
                detail: other ? t("sidebar.sharedWithMe") : note?.preview, date: t("home.openedAt", { date: stamp(openedAt) }) }];
        });
    }, [view, notes, visits, incoming, outgoing, t, language]);

    const clearHistory = () => {
        try {
            localStorage.removeItem(recentKey(userId));
            setVisits([]);
        } catch { setStatus("error"); }
    };

    const config = views[view];
    const selected = rows.find(row => row.id === manage);
    return (
        <LibraryList title={t(config.title)} icon={config.icon} empty={t(config.empty)} count={rows.length}
            status={loading ? "loading" : status} retry={() => { setStatus("loading"); refresh(); }}
            action={view === "recent" && visits.length > 0 && <ListAction variant="quiet" leading={<Trash2 size={14} aria-hidden />} label={t("home.clearHistory")} confirm={t("home.confirmClear")} onClick={clearHistory} />}>
            {rows.map(({ id, title, detail, date, shared }) => (
                <LibraryRow key={id} title={title} detail={detail} date={date}
                    icon={id.startsWith("folder:") ? <Folder size={24} strokeWidth={1.5} aria-hidden /> : undefined}
                    onOpen={() => {
                        if (id.startsWith("folder:")) return setManage(id);
                        navigate(`/note/${id}?from=${view}${shared ? "&shared=1" : ""}`);
                    }}>
                    {view !== "recent" && <ListAction variant="soft" label={t(view === "published" ? "home.managePublication" : "home.manageAccess")} onClick={() => setManage(id)} />}
                </LibraryRow>
            ))}
            <AnimatePresence>{selected && (
                <Suspense key={selected.id} fallback={<li role="status">{t("common.loading")}</li>}>
                    <li><ShareDialog key={selected.id} noteId={selected.id} documentTitle={selected.title} showDocumentTitle initialTab={view === "published" ? "publish" : "share"}
                        onClose={() => { setManage(undefined); refresh(); }} /></li>
                </Suspense>
            )}</AnimatePresence>
        </LibraryList>
    );
}
