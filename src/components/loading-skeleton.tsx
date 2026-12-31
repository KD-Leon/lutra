import { useT } from "@/i18n";
import "@/styles/loading-skeleton.css";

const paragraphs = [[94, 100, 81, 54], [86, 98, 67], [93, 72, 44]];

export function LoadingSkeleton({ variant = "page", label, title = true }: {
    variant?: "page" | "body" | "list";
    label?: string;
    title?: boolean;
}) {
    const t = useT();
    return <div role="status" className={variant === "page" ? "mx-auto max-w-3xl px-8 py-20" : undefined}>
        <span className="sr-only">{label ?? t("common.loading")}</span>
        <div aria-hidden="true" className="loading-ink">
            {variant === "list" ? [42, 58, 35, 51, 39].map(width => (
                <div key={width} className="flex items-center gap-4 py-4">
                    <span className="size-8 rounded-lg" />
                    <span className="h-3 rounded-full" style={{ width: width + "%" }} />
                    <span className="ml-auto h-2.5 w-12 rounded-full" />
                </div>
            )) : <>
                {title && <span className="mb-7 block h-6 w-2/5 rounded-lg" />}
                {paragraphs.map(lines => (
                    <div className="mb-6 grid gap-4 py-2 last:mb-0" key={lines[0]}>
                        {lines.map(width => <span key={width} className="h-3 rounded-full" style={{ width: width + "%" }} />)}
                    </div>
                ))}
            </>}
        </div>
    </div>;
}
