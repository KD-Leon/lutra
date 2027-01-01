import { spawn } from "node:child_process";

const children = [
    spawn(process.execPath, ["--watch", "--import", "tsx", "src/server/node.ts"], {
        stdio: "inherit", env: { ...process.env, NODE_ENV: process.env.NODE_ENV || "development" },
    }),
    spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "localhost", "--port", "5174", "--strictPort"], { stdio: "inherit" }),
];

let stopping = false;
function stop(exitCode: number) {
    if (stopping) return;
    stopping = true;
    process.exitCode = exitCode;
    for (const child of children) {
        if (child.exitCode === null && child.signalCode === null) child.kill();
    }
}

for (const child of children) {
    child.on("error", (error) => {
        console.error("Development service failed to start:", error.message);
        stop(1);
    });
    child.on("exit", (code) => stop(code ?? 1));
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
