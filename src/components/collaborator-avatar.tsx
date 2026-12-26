import { useState } from "react";

export type Collaborator = {
    id: string;
    name: string;
    color: string;
    editing?: boolean;
    avatarUrl?: string;
};

export function CollaboratorAvatar({ collaborator, size = "small" }: {
    collaborator: Collaborator;
    size?: "small" | "large";
}) {
    const { name, color, avatarUrl, id } = collaborator;
    const [failedUrl, setFailedUrl] = useState<string>();
    const suffix = id.slice(-4).toUpperCase();
    const initial = name.endsWith(` ${suffix}`) ? suffix.slice(-1) : Array.from(name.trim())[0]?.toUpperCase();

    return (
        <span
            role="img"
            aria-label={name}
            title={name}
            className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 bg-[var(--color-card)] text-xs font-medium text-[var(--color-ink)] ${size === "large" ? "size-7" : "size-6"}`}
            style={{ borderColor: color }}
        >
            {avatarUrl && avatarUrl !== failedUrl
                ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setFailedUrl(avatarUrl)} />
                : initial || "?"}
        </span>
    );
}
