import { apiUrl } from "./cloud-config";

type PMNode = { type?: string; attrs?: Record<string, any>; content?: PMNode[] };

const MEDIA_ID = /^(?:https?:\/\/[^/?#]+)?\/api\/media\/([^/?#]+)\/file(?:[?#].*)?$/;

const EXTENSIONS: Record<string, string> = {
    "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif",
};

export type ExportImage = { id: string; blob: Blob; ext: string };

export function mediaIdOf(src: string | undefined): string | null {
    return MEDIA_ID.exec(src || "")?.[1] ?? null;
}

function walk(node: PMNode | null | undefined, visit: (node: PMNode) => void) {
    if (!node || typeof node !== "object") return;
    visit(node);
    if (Array.isArray(node.content)) for (const child of node.content) walk(child, visit);
}

function parse(content: string): PMNode | null {
    try { return JSON.parse(content); } catch { return null; }
}

export function noteMediaIds(content: string): string[] {
    const ids = new Set<string>();
    walk(parse(content), (node) => {
        if (node.type !== "image") return;
        const id = mediaIdOf(node.attrs?.url || node.attrs?.src);
        if (id) ids.add(id);
    });
    return [...ids];
}

/** Rewrites the uploaded images of a note; images without a replacement stay as they are. */
export function rewriteNoteImages(content: string, replace: (id: string) => string | undefined): string {
    const doc = parse(content);
    if (!doc) return content;
    walk(doc, (node) => {
        if (node.type !== "image" || !node.attrs) return;
        const key = node.attrs.url ? "url" : "src";
        const id = mediaIdOf(node.attrs[key]);
        const next = id ? replace(id) : undefined;
        if (next) node.attrs[key] = next;
    });
    return JSON.stringify(doc);
}

export async function fetchExportImages(ids: Iterable<string>): Promise<Map<string, ExportImage>> {
    const queue = [...new Set(ids)];
    const images = new Map<string, ExportImage>();
    const worker = async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
            try {
                const res = await fetch(apiUrl(`/api/media/${encodeURIComponent(id)}/file`), { credentials: "include" });
                if (!res.ok) continue;
                const blob = await res.blob();
                const ext = EXTENSIONS[blob.type];
                if (ext) images.set(id, { id, blob, ext });
            } catch (e) {
                console.error("Failed to load image for export:", e);
            }
        }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    return images;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}
