import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, FileText, Loader2, type LucideIcon } from "lucide-react";
import { useT } from "@/i18n";
import { isTauriMobile } from "@/lib/platform";
import { Dialog } from "./dialog";

export function LibraryList({ title, status, count, empty, icon: Icon, retry, action, children }: {
    title: string;
    status: "loading" | "error" | "ready";
    count: number;
    empty: string;
    icon: LucideIcon;
    retry: () => void;
    action?: ReactNode;
    children: ReactNode;
}) {
    const t = useT();
    const navigate = useNavigate();
    return (
        <section className="mx-auto max-w-[1080px] px-5 py-7 sm:px-10 sm:py-9" style={isTauriMobile ? { paddingBlock: "calc(env(safe-area-inset-top) + 1rem) calc(env(safe-area-inset-bottom) + 1rem)" } : undefined}>
            <header className="flex items-center justify-between gap-3 mb-6">
                {isTauriMobile && <button aria-label={t("common.back")} onClick={() => window.history.length > 1 ? navigate(-1) : navigate("/m")}><ArrowLeft size={20} /></button>}
                <div className="flex-1">
                    <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-ink)]">{title}</h1>
                    {status === "ready" && <p className="mt-1.5 text-xs text-[var(--color-ink-muted)]">{t(count === 1 ? "home.mobile.noteCount.one" : "home.mobile.noteCount.other", { count })}</p>}
                </div>
                {status === "ready" && action}
            </header>
            {status === "loading" ? (
                <p role="status" className="flex items-center justify-center gap-2 py-24 text-sm text-[var(--color-ink-muted)]"><Loader2 size={16} className="animate-spin" />{t("common.loading")}</p>
            ) : status === "error" ? (
                <div role="alert" className="py-24 text-center text-sm">
                    <p className="mb-3 text-[var(--color-ink-muted)]">{t("home.loadFailed")}</p>
                    <ListAction label={t("common.retry")} onClick={retry} />
                </div>
            ) : count === 0 ? (
                <div className="py-24 text-center text-[var(--color-ink-muted)]">
                    <Icon size={32} strokeWidth={1.4} className="mx-auto mb-4" />
                    <p className="text-sm">{empty}</p>
                </div>
            ) : (
                <ul className="divide-y divide-[var(--color-border-warm)] rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-card)] px-4 sm:px-5 shadow-[var(--shadow-hairline)]">{children}</ul>
            )}
        </section>
    );
}

export function LibraryRow({ title, detail, date, onOpen, children }: {
    title: string; detail?: string; date?: string; onOpen?: () => void; children?: ReactNode;
}) {
    const content = <>
        <FileText size={19} strokeWidth={1.6} className="shrink-0 text-[var(--color-ink-muted)]" />
        <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium group-hover:underline underline-offset-4" title={title}>{title}</span>
            {detail && <span className="block truncate mt-1 text-xs text-[var(--color-ink-muted)]" title={detail}>{detail}</span>}
            {date && <span className="block mt-1 text-xs text-[var(--color-ink-muted)] sm:hidden">{date}</span>}
        </span>
    </>;
    const layout = "flex items-center gap-3 min-w-0 flex-1 text-left";
    return (
        <li className="flex flex-wrap items-center gap-3 py-4 sm:gap-5">
            {onOpen ? <button className={`${layout} group`} onClick={onOpen}>{content}</button> : <div className={layout}>{content}</div>}
            {date && <span className="hidden sm:block text-xs tabular-nums text-[var(--color-ink-muted)]">{date}</span>}
            {children && <div className="flex gap-2 max-sm:w-full max-sm:pl-8">{children}</div>}
        </li>
    );
}

export function ListAction({ label, onClick, confirm, disabled, danger }: {
    label: string; onClick: () => void; confirm?: string; disabled?: boolean; danger?: boolean;
}) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const style = `rounded-lg border border-[var(--color-border-warm)] px-3 py-2 text-xs font-medium hover:bg-[var(--color-sidebar-active)]/60 disabled:opacity-50 ${danger ? "text-[var(--color-danger)]" : "text-[var(--color-ink)]"}`;
    return <>
        <button className={style} disabled={disabled} onClick={() => confirm ? setOpen(true) : onClick()}>{label}</button>
        {open && <Dialog open onClose={() => setOpen(false)} title={label} panelClassName="max-w-sm w-full p-5">
            <p className="text-sm break-words">{confirm}</p>
            <div className="flex gap-2 justify-end mt-5">
                <button className="text-sm px-3 text-[var(--color-ink-muted)]" onClick={() => setOpen(false)}>{t("common.cancel")}</button>
                <button className={style} disabled={disabled} onClick={() => { setOpen(false); onClick(); }}>{label}</button>
            </div>
        </Dialog>}
    </>;
}
