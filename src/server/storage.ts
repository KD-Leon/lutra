import { mkdirSync, existsSync, readFileSync, writeFileSync, unlinkSync, rmSync, statSync, createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { dirname, join, resolve } from "node:path";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectsCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

export interface StoredObject {
    text(): Promise<string>;
    arrayBuffer(): Promise<ArrayBuffer>;
    bytes(): Buffer;
}

export interface StoredStream {
    stream: Readable;
    contentLength: number;
}

export interface ObjectStorage {
    put(key: string, value: string | Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<void>;
    get(key: string): Promise<StoredObject | null>;
    open?(key: string, range?: { start: number; end: number }): Promise<StoredStream | null>;
    delete(keys: string | string[]): Promise<void>;
}

function toBuffer(value: string | Uint8Array): Buffer {
    return typeof value === "string" ? Buffer.from(value) : Buffer.from(value);
}

function bufferObject(buf: Buffer): StoredObject {
    return {
        text: async () => buf.toString("utf8"),
        arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
        bytes: () => buf,
    };
}

export class LocalDiskStorage implements ObjectStorage {
    private readonly root: string;

    constructor(rootDir: string) {
        this.root = resolve(rootDir);
        mkdirSync(this.root, { recursive: true });
    }

    private pathFor(key: string): string {
        const resolved = resolve(join(this.root, key));
        if (!resolved.startsWith(this.root)) throw new Error(`Invalid storage key: ${key}`);
        return resolved;
    }

    async put(key: string, value: string | Uint8Array): Promise<void> {
        const filePath = this.pathFor(key);
        mkdirSync(dirname(filePath), { recursive: true });
        writeFileSync(filePath, toBuffer(value));
    }

    async get(key: string): Promise<StoredObject | null> {
        const filePath = this.pathFor(key);
        if (!existsSync(filePath)) return null;
        return bufferObject(readFileSync(filePath));
    }

    async open(key: string, range?: { start: number; end: number }): Promise<StoredStream | null> {
        const filePath = this.pathFor(key);
        if (!existsSync(filePath)) return null;
        const size = statSync(filePath).size;
        const start = range ? Math.max(0, range.start) : 0;
        const end = range ? Math.min(size - 1, range.end) : size - 1;
        if (size === 0 || start > end) {
            return { stream: Readable.from([]), contentLength: 0 };
        }
        return {
            stream: createReadStream(filePath, { start, end }),
            contentLength: end - start + 1,
        };
    }

    async delete(keys: string | string[]): Promise<void> {
        for (const key of Array.isArray(keys) ? keys : [keys]) {
            const filePath = this.pathFor(key);
            try {
                if (existsSync(filePath)) unlinkSync(filePath);
            } catch {
                // Missing/already-deleted objects are a no-op, matching R2 delete.
            }
        }
    }

    removeAll() {
        rmSync(this.root, { recursive: true, force: true });
        mkdirSync(this.root, { recursive: true });
    }
}

export class S3Storage implements ObjectStorage {
    private readonly client: S3Client;
    private readonly bucket: string;

    constructor(options: {
        bucket: string;
        region?: string;
        endpoint?: string;
        accessKeyId?: string;
        secretAccessKey?: string;
        forcePathStyle?: boolean;
    }) {
        this.bucket = options.bucket;
        this.client = new S3Client({
            region: options.region || "auto",
            endpoint: options.endpoint,
            forcePathStyle: options.forcePathStyle ?? !!options.endpoint,
            credentials: options.accessKeyId && options.secretAccessKey
                ? { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey }
                : undefined,
        });
    }

    async put(key: string, value: string | Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<void> {
        await this.client.send(new PutObjectCommand({
            Bucket: this.bucket,
            Key: key,
            Body: toBuffer(value),
            ContentType: options?.httpMetadata?.contentType,
        }));
    }

    async get(key: string): Promise<StoredObject | null> {
        try {
            const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
            const bytes = Buffer.from(await res.Body!.transformToByteArray());
            return bufferObject(bytes);
        } catch (e: any) {
            if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return null;
            throw e;
        }
    }

    async open(key: string, range?: { start: number; end: number }): Promise<StoredStream | null> {
        try {
            const res = await this.client.send(new GetObjectCommand({
                Bucket: this.bucket,
                Key: key,
                Range: range ? `bytes=${range.start}-${range.end}` : undefined,
            }));
            if (!res.Body) return null;
            const contentLength = Number(res.ContentLength ?? (range ? range.end - range.start + 1 : 0));
            return { stream: res.Body as unknown as Readable, contentLength };
        } catch (e: any) {
            if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return null;
            throw e;
        }
    }

    async delete(keys: string | string[]): Promise<void> {
        const list = Array.isArray(keys) ? keys : [keys];
        if (list.length === 0) return;
        if (list.length === 1) {
            await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: list[0] }));
            return;
        }
        for (let i = 0; i < list.length; i += 1000) {
            await this.client.send(new DeleteObjectsCommand({
                Bucket: this.bucket,
                Delete: { Objects: list.slice(i, i + 1000).map((Key) => ({ Key })) },
            }));
        }
    }
}

export function createStorage(dataDir: string): ObjectStorage {
    const bucket = process.env.S3_BUCKET;
    if (bucket) {
        return new S3Storage({
            bucket,
            region: process.env.S3_REGION,
            endpoint: process.env.S3_ENDPOINT,
            accessKeyId: process.env.S3_ACCESS_KEY_ID,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
            forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true" || !!process.env.S3_ENDPOINT,
        });
    }
    return new LocalDiskStorage(join(dataDir, "uploads"));
}
