import "dotenv/config";
import { resolve } from "node:path";
import { buildApp } from "./app";
import { Services } from "./services";
import { assertProductionConfig } from "./config";

assertProductionConfig();

const dataDir = resolve(process.env.DATA_DIR || "data");
const services = new Services(dataDir);
services.startMaintenance();
const app = await buildApp(services);

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || "127.0.0.1";

let closing = false;
async function shutdown(signal: string) {
    if (closing) return;
    closing = true;
    console.log(`[server] ${signal} received, shutting down`);
    const force = setTimeout(() => {
        console.error("[server] shutdown timed out, forcing exit");
        process.exit(1);
    }, 10_000);
    force.unref();
    try {
        services.hub.closeAll(1001, "server-shutdown");
        await app.close();
        services.close();
        clearTimeout(force);
        process.exit(0);
    } catch (err) {
        console.error("[server] shutdown error:", err);
        process.exit(1);
    }
}

process.on("SIGINT", () => { void shutdown("SIGINT"); });
process.on("SIGTERM", () => { void shutdown("SIGTERM"); });

try {
    await app.listen({ port, host });
    console.log(`[server] Lutra API listening on http://${host}:${port} (data: ${dataDir})`);
} catch (err) {
    console.error("[server] failed to start:", err);
    process.exit(1);
}
