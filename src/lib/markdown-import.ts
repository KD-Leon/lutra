import { strFromU8, unzipSync } from "fflate";
import type { KernAdapter } from "./adapter";
import { inspectMarkdown, markdownToNoteContent, type KnownImages } from "./markdown-note";
import { MAX_IMAGE_BYTES, mediaFilePath } from "./media-image";

const MAX_MARKDOWN_BYTES = 2 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_NOTES = 1000;
const MARKDOWN = /\.(md|markdown|mdown)$/i;
const IMAGE_TYPES: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif",
};

type Source = { path: string; markdown: string; assets?: Record<string, Uint8Array> };

export type ImportResult = { imported: number; failed: number; failedImages: number; ids: string[] };

function imageType(path: string) {
    return IMAGE_TYPES[path.split(".").pop()?.toLowerCase() ?? ""];
}

function resolvePath(from: string, target: string) {
    let decoded = target;
    try { decoded = decodeURIComponent(target); } catch {}
    const parts = from.split("/").slice(0, -1);
    for (const part of decoded.split("/")) {
        if (part === "..") parts.pop();
        else if (part && part !== ".") parts.push(part);
    }
    return parts.join("/");
}

async function readSources(files: File[]): Promise<{ sources: Source[]; failed: number }> {
    const sources: Source[] = [];
    let failed = 0;
    const assets: Record<string, Uint8Array> = Object.create(null);
    const directory = files.filter(file => file.webkitRelativePath && (MARKDOWN.test(file.name) || imageType(file.name)));
    if (directory.reduce((total, file) => total + file.size, 0) > MAX_ARCHIVE_BYTES) return { sources, failed: directory.filter(file => MARKDOWN.test(file.name)).length };
    for (const file of files) {
        if (file.webkitRelativePath && !MARKDOWN.test(file.name)) {
            if (imageType(file.name) && file.size <= MAX_IMAGE_BYTES) assets[file.webkitRelativePath] = new Uint8Array(await file.arrayBuffer());
            continue;
        }
        if (MARKDOWN.test(file.name)) {
            if (sources.length >= MAX_NOTES || file.size > MAX_MARKDOWN_BYTES) failed++;
            else sources.push({ path: file.webkitRelativePath || file.name, assets: file.webkitRelativePath ? assets : undefined, markdown: await file.text() });
        } else if (/\.zip$/i.test(file.name)) {
            try {
                if (file.size > MAX_ARCHIVE_BYTES) throw new Error("Archive too large");
                let total = 0;
                const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
                    filter: (entry) => {
                        if (entry.name.startsWith("__MACOSX/")) return false;
                        const limit = MARKDOWN.test(entry.name) ? MAX_MARKDOWN_BYTES : imageType(entry.name) ? MAX_IMAGE_BYTES : 0;
                        if (!limit || entry.originalSize > limit) return false;
                        total += entry.originalSize;
                        if (total > MAX_ARCHIVE_BYTES) throw new Error("Archive too large");
                        return true;
                    },
                });
                const notes = Object.keys(entries).filter((name) => MARKDOWN.test(name));
                if (!notes.length) failed++;
                for (const name of notes) sources.push({ path: name, markdown: strFromU8(entries[name]!), assets: entries });
            } catch {
                failed++;
            }
        } else failed++;
    }
    return { sources: sources.slice(0, MAX_NOTES), failed: failed + Math.max(0, sources.length - MAX_NOTES) };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retries rate-limited and briefly failing requests. */
async function withRetry<T>(task: () => Promise<T>, onWait?: (seconds: number) => void): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await task();
        } catch (error) {
            const { status, retryAfter } = (error ?? {}) as { status?: number; retryAfter?: number };
            const limited = status === 429;
            const transient = status === undefined || status >= 500;
            if (attempt >= 3 || (!limited && !transient)) throw error;
            const wait = limited ? Math.min(Math.max(retryAfter || 30, 1), 600) : 2 ** attempt;
            for (let left = wait; left > 0; left--) {
                if (limited) onWait?.(left);
                await sleep(1000);
            }
            if (limited) onWait?.(0);
        }
    }
}

export async function importMarkdownFiles(
    adapter: KernAdapter,
    files: File[],
    folderFor: (name: string) => Promise<string | null>,
    onProgress?: (done: number, total: number) => void,
    onWait?: (seconds: number) => void,
    rootFolderId: string | null = null,
): Promise<ImportResult> {
    const { sources, failed: skipped } = await readSources(files);
    const result: ImportResult = { imported: 0, failed: skipped, failedImages: 0, ids: [] };
    const uploaded = new Map<Record<string, Uint8Array>, Map<string, string | null>>();
    let storageFull = false;

    for (const [index, source] of sources.entries()) {
        onProgress?.(index, sources.length);
        try {
            const segments = source.path.split("/");
            const fileName = segments.pop()!;
            const markdown = source.markdown.replace(/^\uFEFF/, "");
            const info = inspectMarkdown(markdown);
            const title = (info.title || fileName.replace(MARKDOWN, "")).slice(0, 500);
            const id = crypto.randomUUID();
            const images: KnownImages = new Map();
            if (source.assets) {
                const cache = uploaded.get(source.assets) ?? new Map<string, string | null>();
                uploaded.set(source.assets, cache);
                for (const image of info.images) {
                    if (/^[a-z]+:|^\//i.test(image.url) || images.has(image.url)) continue;
                    const path = resolvePath(source.path, image.url);
                    const data = source.assets[path];
                    const type = imageType(path);
                    if (!data || !type) continue;
                    const name = path.split("/").pop()!;
                    if (!cache.has(path)) {
                        const file = new File([data as Uint8Array<ArrayBuffer>], name, { type });
                        const media = storageFull ? null : await withRetry(() => adapter.uploadMedia(file), onWait).catch((error) => {
                            if (error?.status === 413 && /quota/i.test(error.detail ?? "")) storageFull = true;
                            return null;
                        });
                        if (!media) result.failedImages++;
                        cache.set(path, media ? mediaFilePath(media.id) : null);
                    }
                    const url = cache.get(path);
                    if (url) images.set(image.url, { type: "image", attrs: { url, name: image.alt || name } });
                }
            }
            const folderId = source.assets && segments.length ? await folderFor(segments[segments.length - 1]!) : rootFolderId;
            const content = markdownToNoteContent(title, markdown, images);
            await withRetry(() => adapter.saveNote(id, title, content, folderId), onWait);
            result.imported++;
            result.ids.push(id);
        } catch (e) {
            console.error("Failed to import", source.path, e);
            result.failed++;
        }
    }
    onProgress?.(sources.length, sources.length);
    return result;
}
