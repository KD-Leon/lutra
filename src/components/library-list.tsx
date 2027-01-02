import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { ReadingOtter } from "./reading-otter";
import { CloudOff, Ellipsis, X, type LucideIcon } from "lucide-react";
import { LoadingSkeleton } from "./loading-skeleton";
import { useT } from "@/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import { noteDragProps } from "@/lib/note-drag";
import { Dialog } from "./dialog";
import { useFolders } from "@/context/folders-context";

export function useLibraryLocation() {
    const { allFolders } = useFolders();
    const t = useT();
    return useMemo(() => {
        const byId = new Map(allFolders.map(folder => [folder.id, folder]));
        return (id?: string | null) => {
            const folder = id ? byId.get(id) : undefined;
            if (id && !folder) return t("home.unknownLocation");
            const space = folder?.is_space ? folder : folder?.space_id ? byId.get(folder.space_id) : undefined;
            if (folder?.space_id && !space) return t("home.unknownLocation");
            return [space?.name ?? t("sidebar.workspace"), folder && !folder.is_space ? folder.name : t("sidebar.uncategorized")].join(" / ");
        };
    }, [allFolders, t]);
}

export function LibraryList({ title, description, status, count, empty, icon: Icon, retry, action, children, emptyHint }: {
    emptyHint?: string;
    title: string;
    description?: string;
    status: "loading" | "error" | "ready";
    count: number;
    empty: string;
    icon: LucideIcon;
    retry: () => void;
    action?: ReactNode;
    children: ReactNode;
}) {
    const t = useT();
    usePageTitle(title);
    return (
        <section className="ui-page library-page">
            <header className="mb-4 flex min-h-[30px] flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-auto items-center gap-2">
                    <h1 className="ui-page-title truncate">{title}</h1>
                    {status === "ready" && <>
                        <span className="ui-count" aria-hidden>{count}</span>
                        <span className="sr-only">{t(count === 1 ? "home.mobile.noteCount.one" : "home.mobile.noteCount.other", { count })}</span>
                    </>}
                </div>
                {status === "ready" && action}
            </header>
            {description && <p className="-mt-2 mb-4 text-xs text-[var(--color-ink-muted)]">{description}</p>}
            {status === "loading" ? (
                <LoadingSkeleton variant="list" />
            ) : status === "error" ? (
                <LibraryError retry={retry} />
            ) : count === 0 ? (
                <LibraryEmpty icon={Icon} title={empty} hint={emptyHint} />
            ) : (
                <ul className="library-list">{children}</ul>
            )}
        </section>
    );
}

export function LibraryError({ retry, compact = false }: { retry: () => void; compact?: boolean }) {
    const t = useT();
    return <div role="alert" className={compact ? "flex flex-wrap items-center gap-3 py-3" : "flex flex-col items-center gap-2 py-16 text-center"}>
        {!compact && <ReadingOtter icon={CloudOff} />}
        <p className="text-sm text-[var(--color-ink-muted)]">{t("home.loadFailed")}</p>
        <ListAction label={t("common.retry")} onClick={retry} />
    </div>;
}

export function LibraryEmpty({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint?: ReactNode }) {
    return (
        <div className="flex flex-col items-center py-24 text-center">
            <ReadingOtter icon={Icon} />
            <p className="text-sm font-medium text-[var(--color-ink)]">{title}</p>
            {hint && <p className="mt-1 text-sm text-[var(--color-ink-muted)]">{hint}</p>}
        </div>
    );
}

export function LibraryRow({ title, detail, date, icon, unread, metadata, onOpen, children, noteId, index, selected, urgent, draggable = true }: {
    draggable?: boolean;
    urgent?: boolean;
    title: string;
    detail?: string;
    date?: string;
    icon?: ReactNode;
    unread?: boolean;
    metadata?: ReactNode;
    onOpen?: () => void;
    children?: ReactNode;
    noteId?: string;
    index?: number;
    selected?: boolean;
}) {
    const t = useT();
    const content = <>
        {icon ?? <span className="library-sheet" aria-hidden />}
        <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
                <span className="library-name truncate" title={title}>{title}</span>
                {unread && <span role="img" aria-label={t("collab.unread")} className="size-1.5 shrink-0 rounded-full bg-[var(--color-accent)]" />}
            </span>
            {(date || detail) && <span className="library-meta mt-1 text-xs text-[var(--color-ink-muted)]">
                {detail && <span className="truncate" title={detail}>{detail}</span>}
                {date && <span className="library-mobile-date shrink-0 tabular-nums">{date}</span>}
            </span>}
            {metadata && <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-ink-muted)]">{metadata}</span>}
        </span>
        {date && <span className="library-date text-xs tabular-nums text-[var(--color-ink-muted)]">{date}</span>}
    </>;
    const layout = "flex min-w-0 flex-1 items-center gap-[inherit] text-left";
    return (
        <li className="library-row relative" data-note-id={noteId} data-note-index={index} data-selected={selected || undefined} data-urgent={urgent || undefined}>
            {onOpen
                ? <button type="button" {...(draggable && noteId && noteDragProps(noteId))} className={`library-open ${layout} outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[var(--color-accent)]`} onClick={onOpen}>{content}</button>
                : <div className={layout}>{content}</div>}
            {children && <div className="relative flex items-center gap-1">{children}</div>}
        </li>
    );
}

const ActionSheet = createContext<(() => void) | null>(null);

export function RowActions({ title, children }: { title: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    const t = useT();
    const close = () => setOpen(false);
    return <>
        <div className="library-actions">{children}</div>
        <div className="library-more">
            <ListAction icon={<Ellipsis size={18} />} label={t("sidebar.moreActions")} onClick={() => setOpen(true)} />
        </div>
        {open && <Dialog title={title} open align="bottom" onClose={close} panelClassName="w-full max-w-sm">
            <div className="ui-dialog-head"><span className="truncate">{title}</span><button className="ui-icon-btn" aria-label={t("common.close")} onClick={close}><X size={16} /></button></div>
            <div className="p-2"><ActionSheet.Provider value={close}>{children}</ActionSheet.Provider></div>
        </Dialog>}
    </>;
}

export function ListAction({ label, onClick, confirm, disabled, danger, icon, leading, variant }: {
    variant?: "quiet" | "soft";
    leading?: ReactNode;
    label: string; onClick: () => void; confirm?: string; disabled?: boolean; danger?: boolean; icon?: ReactNode;
}) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const closeSheet = useContext(ActionSheet);
    const execute = () => { closeSheet?.(); onClick(); };
    const buttonStyle = {
        soft: "ui-btn ui-btn-soft",
        quiet: "ui-btn ui-btn-ghost",
        default: `ui-btn ui-btn-sm ui-btn-secondary ${danger ? "text-[var(--color-danger)]" : ""}`,
    };
    return <>
        <button type="button" className={closeSheet ? "ui-menu-item" : icon ? "ui-icon-btn" : buttonStyle[variant ?? "default"]}
            aria-label={icon ? label : undefined} data-tip={icon && !closeSheet ? label : undefined} data-danger={danger && variant !== "quiet" && icon ? "" : undefined}
            disabled={disabled} onClick={() => confirm ? setOpen(true) : execute()}>
            {closeSheet ? <>{icon ?? leading}{label}</> : icon ?? <>{leading}{label}</>}
        </button>
        {open && <Dialog open onClose={() => setOpen(false)} title={label} panelClassName="w-full max-w-[340px] overflow-hidden">
            <p className="p-3.5 text-[13px] leading-relaxed break-words text-[var(--color-ink)]">{confirm}</p>
            <div className="ui-dialog-foot">
                <button className="ui-btn ui-btn-ghost" onClick={() => setOpen(false)}>{t("common.cancel")}</button>
                <button className={`ui-btn ${danger ? "ui-btn-danger" : "ui-btn-primary"}`} disabled={disabled} onClick={() => { setOpen(false); execute(); }}>{label}</button>
            </div>
        </Dialog>}
    </>;
}
