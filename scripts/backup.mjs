import Database from "better-sqlite3";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

function timestamp() {
    return new Date().toISOString().replace(/[:.]/g, "-");
}

async function backupSqlite(source, destination) {
    const db = new Database(source, { fileMustExist: true });
    try {
        await db.backup(destination);
    } finally {
        db.close();
    }
}

function listFiles(dir) {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
    const files = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...listFiles(fullPath));
        else if (entry.isFile()) files.push(fullPath);
    }
    return files;
}

function createS3Client() {
    const endpoint = process.env.S3_ENDPOINT;
    const accessKeyId = process.env.S3_ACCESS_KEY_ID;
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
    return new S3Client({
        region: process.env.S3_REGION || "auto",
        endpoint,
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true" || !!endpoint,
        credentials: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined,
    });
}

async function main() {
    const dataDir = resolve(process.env.DATA_DIR || "data");
    const s3Bucket = process.env.S3_BUCKET;
    const s3Enabled = !!s3Bucket;
    const explicitTarget = process.argv[2];
    const stamp = timestamp();
    const useTempTarget = s3Enabled && !explicitTarget;
    const targetRoot = resolve(explicitTarget || (useTempTarget ? join(tmpdir(), `kern-backup-${stamp}`) : join("backups", stamp)));
    if (!existsSync(dataDir)) {
        console.error(`Data directory not found: ${dataDir}`);
        process.exit(1);
    }
    const usersDir = join(dataDir, "users");
    const uploadsDir = join(dataDir, "uploads");
    mkdirSync(join(targetRoot, "users"), { recursive: true });

    let count = 0;
    const authDb = join(dataDir, "auth.db");
    if (existsSync(authDb)) {
        await backupSqlite(authDb, join(targetRoot, "auth.db"));
        count++;
    }
    if (existsSync(usersDir)) {
        for (const file of readdirSync(usersDir)) {
            if (!file.endsWith(".db")) continue;
            await backupSqlite(join(usersDir, file), join(targetRoot, "users", file));
            count++;
        }
    }
    if (existsSync(uploadsDir) && statSync(uploadsDir).isDirectory()) {
        cpSync(uploadsDir, join(targetRoot, "uploads"), { recursive: true });
    }

    let uploaded = 0;
    if (s3Enabled) {
        const client = createS3Client();
        const prefix = (process.env.S3_BACKUP_PREFIX || "backups").replace(/^\/+|\/+$/g, "");
        const baseKey = prefix ? `${prefix}/${stamp}` : stamp;
        for (const file of listFiles(targetRoot)) {
            const key = `${baseKey}/${relative(targetRoot, file).split("\\").join("/")}`;
            await client.send(new PutObjectCommand({
                Bucket: s3Bucket,
                Key: key,
                Body: readFileSync(file),
            }));
            uploaded++;
        }
        if (useTempTarget) rmSync(targetRoot, { recursive: true, force: true });
    }

    const destination = s3Enabled
        ? `s3://${s3Bucket}/${(process.env.S3_BACKUP_PREFIX || "backups").replace(/^\/+|\/+$/g, "") || ""}`.replace(/\/$/, "") + (useTempTarget ? "" : ` and ${targetRoot}`)
        : targetRoot;
    console.log(`Backed up ${count} SQLite database(s)${uploaded ? `, uploaded ${uploaded} file(s)` : ""} from ${dataDir} to ${destination}`);
}

await main();
