export const MAX_IMAGE_MB = 10;
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;

export function mediaFilePath(id: string) {
    return `/api/media/${id}/file`;
}

const STORED_MEDIA = new RegExp('^(?:https://api[.](?:notes[.]tanumo[.]com|lutra[.]stream))?(/api/media/[a-zA-Z0-9_-]+/file(?:[?#].*)?)$');

export function resolveMediaUrl(src: string, apiOrigin: string) {
    const match = STORED_MEDIA.exec(src);
    return match ? apiOrigin + match[1] : src;
}

const MEDIA_FILE = /^(?:https?:\/\/[^/?#]+)?\/api\/(?:media|public\/[^/?#]+\/media)\/[^/?#]+\/file(?:\?[^#]*)?$/;

/** The lighter preview of an uploaded image. Other URLs are returned unchanged. */
export function mediaThumbnailUrl(src: string): string {
    if (!src || !MEDIA_FILE.test(src)) return src;
    const [path, query] = src.split("?");
    const params = new URLSearchParams(query);
    params.set("size", "thumb");
    return `${path}?${params}`;
}

export function mediaThumbnailKey(key: string): string {
    return `${key}.thumb.webp`;
}

export function withThumbnailKeys(keys: string[]): string[] {
    return keys.flatMap((key) => [key, mediaThumbnailKey(key)]);
}
