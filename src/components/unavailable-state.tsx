import type { ReactNode } from "react";
import { Link } from "react-router";
import { Link2Off, type LucideIcon } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { useT } from "@/i18n";
import { usePageTitle } from "@/lib/use-page-title";

const sheet = "absolute inset-0 rounded-[10px] bg-[var(--color-card)] shadow-[0_0_0_1px_color-mix(in_srgb,var(--color-ink)_9%,transparent),0_1px_2px_rgb(0_0_0/0.06),0_12px_28px_-12px_rgb(0_0_0/0.22)]";
const line = "block h-[5px] rounded-[3px] bg-[color-mix(in_srgb,var(--color-ink)_10%,transparent)]";

/** Full-area notice for a document or link that cannot be opened. */
export function UnavailableState({
    title,
    description,
    icon: Icon = Link2Off,
    standalone = false,
    alert = false,
    footer,
    children,
}: {
    title: string;
    description?: string;
    icon?: LucideIcon;
    standalone?: boolean;
    alert?: boolean;
    footer?: ReactNode;
    children: ReactNode;
}) {
    const t = useT();
    usePageTitle(title);
    return (
        <div className={`relative isolate flex flex-col overflow-hidden text-[var(--color-ink)] ${standalone ? "min-h-dvh bg-[var(--color-paper)]" : "min-h-full"}`}>
            <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(color-mix(in_srgb,var(--color-ink)_10%,transparent)_1px,transparent_1px)] bg-[length:18px_18px] [mask-image:radial-gradient(ellipse_46%_42%_at_50%_46%,#000_10%,transparent_75%)]" />
            {standalone && (
                <header className="px-[22px] py-[18px]">
                    <Link to="/" className="inline-flex items-center gap-2 rounded-md text-sm font-semibold">
                        <BrandMark size={20} />
                        {t("common.appName")}
                    </Link>
                </header>
            )}
            <div className="flex flex-1 flex-col items-center justify-center px-6 pt-6 pb-24 text-center motion-safe:animate-[unavailable-rise_360ms_var(--ease-ui)_both]">
                <div aria-hidden className="relative mb-7 h-[108px] w-[92px]">
                    <div className={`${sheet} translate-x-3 translate-y-1 rotate-[7deg] opacity-70`} />
                    <div className={`${sheet} flex -rotate-3 flex-col gap-2 px-3.5 py-4`}>
                        <span className="mb-1 block h-[7px] w-[58%] rounded-[3px] bg-[color-mix(in_srgb,var(--color-ink)_18%,transparent)]" />
                        <span className={line} />
                        <span className={`${line} w-[86%]`} />
                        <span className={`${line} w-[94%]`} />
                        <span className={`${line} w-[62%]`} />
                    </div>
                    <span className={`absolute -right-3.5 -bottom-2.5 grid size-9 place-items-center rounded-full bg-[var(--color-ink)] text-[var(--color-paper)] ${standalone ? "shadow-[0_0_0_4px_var(--color-paper)]" : "shadow-[0_0_0_4px_var(--color-card)]"}`}>
                        <Icon size={17} strokeWidth={2} />
                    </span>
                </div>
                <h1 role={alert ? "alert" : undefined} className="text-xl leading-snug font-semibold tracking-[-0.01em] text-balance">{title}</h1>
                {description && <p className="mt-2 max-w-[22rem] text-sm leading-relaxed text-balance text-[var(--color-ink-muted)]">{description}</p>}
                <div className="mt-[22px] flex flex-wrap justify-center gap-2 [&>.ui-btn]:h-[34px] [&>.ui-btn]:rounded-lg [&>.ui-btn]:px-3.5">{children}</div>
                {footer}
            </div>
        </div>
    );
}
