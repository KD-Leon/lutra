import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useAdapter } from "./adapter-context";
import { useAuth } from "./auth-context";
import { useT } from "@/i18n";
import type { AppNotification, SharedFolder, SharedNote } from "@/lib/adapter";
import { isDefaultNoteTitle } from "@/lib/note-preview";

type CollaborationState = {
    notes: SharedNote[];
    folders: SharedFolder[];
    status: "loading" | "ready" | "error";
    refresh: () => void;
    notifications: AppNotification[];
    unreadNotices: number;
    markRead: (id?: string) => void;
    refreshNotices: () => void;
};

const CollaborationContext = createContext<CollaborationState | null>(null);

export function noticeTarget(notice: AppNotification): string {
    if (notice.folder_id) return notice.own ? "/" : `/shared-with-me?folder=${encodeURIComponent(`${notice.owner_id}:${notice.folder_id}`)}`;
    const params = new URLSearchParams();
    if (!notice.own) params.set("shared", "1");
    if (notice.thread_id) params.set("thread", notice.thread_id);
    if (notice.kind === "access_request") params.set("manage", "1");
    const query = params.toString();
    return `/note/${notice.note_id}${query ? `?${query}` : ""}`;
}

export function noticeText(notice: AppNotification, t: ReturnType<typeof useT>) {
    const title = notice.folder_id || !isDefaultNoteTitle(notice.title) ? notice.title : t("common.untitled");
    return t(`collab.notice.${notice.kind}`, { name: notice.actor_name || t("share.visitor"), title });
}

export function CollaborationProvider({ children }: { children: ReactNode }) {
    const adapter = useAdapter();
    const { user } = useAuth();
    const t = useT();
    const navigate = useNavigate();
    const [notes, setNotes] = useState<SharedNote[]>([]);
    const [folders, setFolders] = useState<SharedFolder[]>([]);
    const [status, setStatus] = useState<CollaborationState["status"]>("loading");
    const [notifications, setNotifications] = useState<AppNotification[]>([]);
    const userId = user?.id;
    const shareSeq = useRef(0);
    const noticeSeq = useRef(0);
    const latest = useRef({ t, navigate });
    latest.current = { t, navigate };

    const refresh = useCallback(() => {
        if (!userId) return;
        const seq = ++shareSeq.current;
        Promise.all([adapter.getSharedWithMe(), adapter.getSharedFolders().catch(() => [])]).then(([list, groups]) => {
            if (seq !== shareSeq.current) return;
            setNotes(list);
            setFolders(groups);
            setStatus("ready");
        }).catch(() => { if (seq === shareSeq.current) setStatus((s) => s === "ready" ? s : "error"); });
    }, [adapter, userId]);

    const loadNotices = useCallback(async (announce?: string | null) => {
        if (!userId) return;
        const seq = ++noticeSeq.current;
        try {
            const list = await adapter.getNotifications();
            if (seq !== noticeSeq.current) return;
            setNotifications(list);
            const fresh = announce ? list.find((n) => n.id === announce) : undefined;
            if (fresh && !fresh.read_at) {
                const { t, navigate } = latest.current;
                toast(noticeText(fresh, t), {
                    id: `notice-${fresh.id}`,
                    description: fresh.excerpt || undefined,
                    action: { label: t("collab.open"), onClick: () => navigate(noticeTarget(fresh)) },
                });
            }
        } catch {}
    }, [adapter, userId]);

    useEffect(() => {
        setNotes([]);
        setFolders([]);
        setNotifications([]);
        setStatus("loading");
        if (!userId) return;
        const timer = window.setTimeout(() => { refresh(); void loadNotices(); }, 600);
        let pending: number | undefined;
        const onShares = () => { window.clearTimeout(pending); pending = window.setTimeout(refresh, 120); };
        const onNotice = (event: Event) => void loadNotices((event as CustomEvent<string | null>).detail);
        window.addEventListener("kern:shares-changed", onShares);
        window.addEventListener("kern:notifications", onNotice);
        return () => {
            shareSeq.current++;
            noticeSeq.current++;
            window.clearTimeout(timer);
            window.clearTimeout(pending);
            window.removeEventListener("kern:shares-changed", onShares);
            window.removeEventListener("kern:notifications", onNotice);
        };
    }, [userId, refresh, loadNotices]);

    const markRead = useCallback((id?: string) => {
        const now = Math.floor(Date.now() / 1000);
        setNotifications((list) => list.map((n) => (!id || n.id === id) && !n.read_at ? { ...n, read_at: now } : n));
        adapter.markNotificationsRead(id).catch(() => {});
    }, [adapter]);

    const refreshNotices = useCallback(() => void loadNotices(), [loadNotices]);
    const value = useMemo(() => ({
        notes, folders, status, refresh, notifications, markRead, refreshNotices,
        unreadNotices: notifications.filter((n) => !n.read_at).length,
    }), [notes, folders, status, refresh, notifications, markRead, refreshNotices]);
    return <CollaborationContext.Provider value={value}>{children}</CollaborationContext.Provider>;
}

export function useCollaboration() {
    const value = useContext(CollaborationContext);
    if (!value) throw new Error("useCollaboration requires CollaborationProvider");
    return value;
}
