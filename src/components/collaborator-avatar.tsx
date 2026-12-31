import { useState } from "react";
import { collaboratorImage } from "@/lib/account-profile";
import { hashStr } from "@/lib/note-style";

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
            data-editing={collaborator.editing || undefined}
            className={`collab-avatar inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-[var(--color-ink)] ${size === "large" ? "size-7 text-xs" : "size-[22px] text-[10px]"}`}
            style={{ outlineColor: color, background: `color-mix(in srgb, ${color} 18%, var(--color-card))`, boxShadow: `0 0 0 1.5px var(--color-card), inset 0 0 0 1.5px ${color}` }}
        >
            {avatarUrl && avatarUrl !== failedUrl
                ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setFailedUrl(avatarUrl)} />
                : initial || "?"}
        </span>
    );
}

const PERSON_COLORS = [
    "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899",
    "#06B6D4", "#10B981", "#F97316", "#6366F1",
    "#14B8A6", "#E11D48", "#7C3AED", "#0EA5E9",
];

export function personColor(id: string) {
    return PERSON_COLORS[hashStr(id || "anon") % PERSON_COLORS.length]!;
}

export function PersonAvatar({ id, name, image, size = 24 }: { id?: string | null; name?: string | null; image?: string | null; size?: number }) {
    const url = collaboratorImage(image);
    const [failedUrl, setFailedUrl] = useState<string>();
    const color = personColor(id || name || "anon");
    const initial = Array.from((name || "").trim())[0]?.toUpperCase() || "?";
    return (
        <span aria-hidden className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-[var(--color-ink)]"
            style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.44)), background: `color-mix(in srgb, ${color} 16%, var(--color-card))`, boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--color-ink) 8%, transparent)" }}>
            {url && url !== failedUrl
                ? <img src={url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setFailedUrl(url)} />
                : initial}
        </span>
    );
}
