import { useT } from "@/i18n";

export function BrandMark({ size = 24 }: { size?: number }) {
    return <img src="/logo.svg" alt="" width={size} height={size} className="shrink-0 dark:invert" />;
}

export function BrandHeading() {
    const t = useT();
    return (
        <h1 className="flex items-center justify-center gap-2.5 text-3xl font-semibold tracking-tight text-[var(--color-ink)]">
            <BrandMark size={40} />
            {t("common.appName")}
        </h1>
    );
}
