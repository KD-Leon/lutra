import sharp from "sharp";

sharp.cache(false);
sharp.concurrency(2);

const INPUT = { limitInputPixels: 100_000_000 };
const FORMATS: Record<string, { mime: string; ext: string }> = {
    jpeg: { mime: "image/jpeg", ext: "jpg" },
    png: { mime: "image/png", ext: "png" },
    gif: { mime: "image/gif", ext: "gif" },
    webp: { mime: "image/webp", ext: "webp" },
    heif: { mime: "image/avif", ext: "avif" },
};
const WEBP = FORMATS.webp!;

const FULL = { width: 2560, height: 12000, quality: 82 };
const THUMB = { width: 1280, height: 6000, quality: 72 };

export class InvalidImageError extends Error {}

export type ProcessedImage = { data: Buffer; mime: string; ext: string; width: number; height: number };

let running = 0;
const waiting: (() => void)[] = [];

async function limited<T>(task: () => Promise<T>): Promise<T> {
    if (running >= 2) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
        return await task();
    } finally {
        const next = waiting.shift();
        if (next) next();
        else running--;
    }
}

async function inspect(input: Buffer) {
    try {
        const meta = await sharp(input, INPUT).metadata();
        const format = FORMATS[meta.format];
        if (!format || !meta.width || !meta.height) throw new Error("unsupported");
        const animated = (meta.pages ?? 1) > 1;
        const width = animated ? meta.width : meta.autoOrient.width;
        const height = animated ? meta.pageHeight ?? meta.height : meta.autoOrient.height;
        return { format, animated, width, height };
    } catch {
        throw new InvalidImageError("Invalid image");
    }
}

async function encode(input: Buffer, animated: boolean, target: typeof FULL) {
    try {
        const pipeline = animated ? sharp(input, { ...INPUT, animated: true }) : sharp(input, INPUT).autoOrient();
        const { data, info } = await pipeline
            .resize({ width: target.width, height: target.height, fit: "inside", withoutEnlargement: true })
            .webp({ quality: target.quality, effort: animated ? 2 : 4 })
            .toBuffer({ resolveWithObject: true });
        return { data, width: info.width, height: info.pageHeight ?? info.height };
    } catch {
        throw new InvalidImageError("Invalid image");
    }
}

/** Compresses an upload for storage. The result is what downloads return. */
export function compressImage(input: Buffer): Promise<ProcessedImage> {
    return limited(async () => {
        const source = await inspect(input);
        const output = await encode(input, source.animated, FULL).catch((e) => {
            // Long animations can exceed the decode budget; keep them as uploaded.
            if (source.animated) return null;
            throw e;
        });
        if (!output) return { data: input, ...source.format, width: source.width, height: source.height };
        const withinBounds = source.width <= FULL.width && source.height <= FULL.height;
        if (withinBounds && output.data.length >= input.length) {
            return { data: input, ...source.format, width: source.width, height: source.height };
        }
        return { ...output, ...WEBP };
    });
}

/** A lighter preview for display, or null when the stored image is already as small. */
export function createThumbnail(input: Buffer): Promise<Buffer | null> {
    return limited(async () => {
        const source = await inspect(input);
        const output = await encode(input, source.animated, THUMB);
        return output.data.length < input.length ? output.data : null;
    });
}
