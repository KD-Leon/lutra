import type { Note } from "./adapter";
import { hashStr } from "./note-style";

export const editions = ["ridge", "orbit", "garden", "tide", "portico", "letter",
    "dusk", "lunar", "olive", "lagoon", "clay", "rose"] as const;
export type Edition = typeof editions[number];
export type Cover = Edition | `media:${string}`;

const mediaId = /^[\w-]{1,128}$/;
export function coverKey(owner: string, id: string) {
    return `kern-book:${encodeURIComponent(owner)}:${encodeURIComponent(id)}`;
}

export function shelfEditions(notes: readonly Note[]) {
    const result = new Map<string, Edition>();
    const recent: number[] = [];
    const motifs = editions.length / 2;
    const ordered = [...notes].sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || a.id.localeCompare(b.id));
    for (const { id } of ordered) {
        let index = hashStr(id) % editions.length;
        while (recent.includes(index % motifs)) index = (index + 1) % editions.length;
        result.set(id, editions[index]);
        recent.push(index % motifs);
        if (recent.length >= motifs - 1) recent.shift();
    }
    return result;
}

export function readCover(key: string): Cover | undefined {
    try {
        const value = localStorage.getItem(key);
        if (value?.startsWith("media:") && mediaId.test(value.slice(6))) return `media:${value.slice(6)}`;
        return editions.find(edition => edition === value);
    } catch { return undefined; }
}

export function firstCoverImage(content: string): Cover | undefined {
    const pending: unknown[] = [JSON.parse(content)];
    while (pending.length) {
        const node = pending.pop();
        if (!node || typeof node !== "object") continue;
        if ("type" in node && node.type === "image") {
            const attrs = "attrs" in node ? node.attrs : "props" in node ? node.props : null;
            if (attrs && typeof attrs === "object" && "url" in attrs && typeof attrs.url === "string") {
                const id = attrs.url.match(/^(?:https?:\/\/[^/?#]+)?\/api\/media\/([\w-]+)\/file(?:\?|$)/)?.[1];
                if (id && mediaId.test(id)) return `media:${id}`;
            }
        }
        const children = Array.isArray(node) ? node : "content" in node ? node.content : undefined;
        if (Array.isArray(children)) {
            for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
        }
    }
}

export function recordBookDetails(key: string, size: number, comments: number) {
    try { sessionStorage.setItem(key, JSON.stringify({ size, comments })); } catch {}
}

export function bookDetails(key: string) {
    try {
        const data = JSON.parse(sessionStorage.getItem(key) || "null");
        if (Number.isFinite(data?.size) && Number.isFinite(data.comments)) {
            return { size: Number(data.size), comments: Number(data.comments) };
        }
    } catch {}
}
