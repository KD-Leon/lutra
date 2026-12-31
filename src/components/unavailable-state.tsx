import type { ReactNode } from "react";
import { Link } from "react-router";
import { Link2Off, type LucideIcon } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { useT } from "@/i18n";
import { usePageTitle } from "@/lib/use-page-title";

import { ReadingOtter } from "./reading-otter";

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
                <ReadingOtter icon={Icon} />
                <h1 role={alert ? "alert" : undefined} className="text-xl leading-snug font-semibold tracking-[-0.01em] text-balance">{title}</h1>
                {description && <p className="mt-2 max-w-[22rem] text-sm leading-relaxed text-balance text-[var(--color-ink-muted)]">{description}</p>}
                <div className="mt-[22px] flex flex-wrap justify-center gap-2 [&>.ui-btn]:h-[34px] [&>.ui-btn]:px-3.5">{children}</div>
                {footer}
            </div>
        </div>
    );
}
