import { useState } from "react";
import { Popover } from "radix-ui";
import { Bell, CheckCheck } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { noticeTarget, noticeText, useCollaboration } from "@/context/collaboration-context";
import { useAdapter } from "@/context/adapter-context";
import { useLanguage, useT } from "@/i18n";
import type { AccessLevel, AppNotification } from "@/lib/adapter";
import { formatClockTime, formatShortDate } from "@/lib/date-utils";
import { PersonAvatar } from "./collaborator-avatar";
import { Select } from "./select";

function RequestActions({ notice, onDone }: { notice: AppNotification; onDone: () => void }) {
    const t = useT();
    const adapter = useAdapter();
    const [level, setLevel] = useState<AccessLevel>(notice.permission ?? "view");
    const [busy, setBusy] = useState(false);
    const answer = async (approve: boolean) => {
        setBusy(true);
        try {
            await adapter.answerAccessRequest(notice.id, approve, level);
            if (approve) toast.success(t("collab.approved"));
            onDone();
        } catch {
            toast.error(t("errors.adapter.createShare"));
            setBusy(false);
        }
    };
    return (
        <div className="mt-1.5 flex items-center gap-1">
            <Select value={level} onChange={setLevel} disabled={busy} ariaLabel={t("collab.requestLevel")}
                options={(["view", "comment", "edit"] as const).map((value) => ({ value, label: t(`collab.level.${value}`) }))}
                className="h-6 gap-1 px-1.5 text-xs" />
            <span className="flex-1" />
            <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" disabled={busy} onClick={() => void answer(false)}>{t("collab.decline")}</button>
            <button type="button" className="ui-btn ui-btn-sm ui-btn-primary" disabled={busy} onClick={() => void answer(true)}>{t("collab.approve")}</button>
        </div>
    );
}

export function NotificationsButton({ onNavigate }: { onNavigate?: () => void }) {
    const t = useT();
    const language = useLanguage();
    const navigate = useNavigate();
    const { notifications, unreadNotices, markRead, refreshNotices } = useCollaboration();
    const [open, setOpen] = useState(false);

    const go = (notice: AppNotification) => {
        if (!notice.read_at) markRead(notice.id);
        setOpen(false);
        navigate(noticeTarget(notice));
        onNavigate?.();
    };

    return (
        <Popover.Root open={open} onOpenChange={(next) => { setOpen(next); if (next) refreshNotices(); }}>
            <Popover.Trigger asChild>
                <button type="button" className="sidebar-icon-button relative data-[state=open]:bg-pressed"
                    aria-label={unreadNotices ? `${t("collab.notifications")} (${unreadNotices})` : t("collab.notifications")}
                    data-tip={t("collab.notifications")}>
                    <Bell size={15} strokeWidth={1.7} />
                    {unreadNotices > 0 && (
                        <span aria-hidden className="absolute right-0.5 top-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-[var(--color-accent)] px-[3px] text-[9px] font-semibold leading-none text-[var(--color-paper)] tabular-nums ring-2 ring-[var(--color-paper)]">
                            {unreadNotices > 9 ? "9+" : unreadNotices}
                        </span>
                    )}
                </button>
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Content side="right" align="start" sideOffset={8} collisionPadding={8}
                    onInteractOutside={(event) => { if ((event.target as HTMLElement | null)?.closest?.("[data-select-menu]")) event.preventDefault(); }}
                    className="z-50 flex max-h-[min(480px,80dvh)] w-[320px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-[12px] border border-line bg-[var(--color-card)] text-[13px] text-[var(--color-ink)] shadow-floating outline-none">
                    <div className="ui-dialog-head min-h-10 px-3">
                        <h2 className="text-[13px]">{t("collab.notifications")}</h2>
                        {unreadNotices > 0 && (
                            <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost -mr-1.5" onClick={() => markRead()}>
                                <CheckCheck size={13} aria-hidden />{t("collab.markAllRead")}
                            </button>
                        )}
                    </div>
                    {notifications.length === 0 ? (
                        <p className="px-3 py-8 text-center text-xs text-[var(--color-ink-muted)]">{t("collab.noNotifications")}</p>
                    ) : (
                        <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
                            {notifications.map((notice) => (
                                <li key={notice.id} className="relative flex gap-2.5 rounded-md px-2 py-2 transition-colors duration-100 hover:bg-hover">
                                    <PersonAvatar id={notice.actor_id} name={notice.actor_name} image={notice.actor_image} size={26} />
                                    <div className="min-w-0 flex-1">
                                        <button type="button" onClick={() => go(notice)}
                                            className="block w-full text-left outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[var(--color-accent)]">
                                            <span className={`block leading-[1.4] ${notice.read_at ? "text-[var(--color-ink)]/75" : "font-medium"}`}>{noticeText(notice, t)}</span>
                                            {notice.excerpt && <span className="mt-0.5 line-clamp-2 block text-xs text-[var(--color-ink-muted)]">{notice.excerpt}</span>}
                                            <span className="mt-0.5 block text-[11px] tabular-nums text-[var(--color-ink-muted)]/80">
                                                {formatShortDate(notice.created_at, language)} {formatClockTime(notice.created_at, language)}
                                            </span>
                                        </button>
                                        {notice.kind === "access_request" && <div className="relative"><RequestActions notice={notice} onDone={refreshNotices} /></div>}
                                    </div>
                                    {!notice.read_at && <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-accent)]" />}
                                </li>
                            ))}
                        </ul>
                    )}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
