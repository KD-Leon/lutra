import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// Routes handled by the Worker; everything else is served by Vite's SPA dev server.
const workerTarget = "http://localhost:8787";
// /shared must stay on Vite in dev so its SPA route loads the dev bundle; the
// server's /shared/:token page only rewrites OG tags onto the production build.
const workerRoutes = ["/api", "/u", "/privacy", "/mcp", "/oauth", "/.well-known"];

export default defineConfig({
    plugins: [react(), tailwindcss()],
    server: {
        host: "localhost",
        port: 5174,
        strictPort: true,
        proxy: Object.fromEntries(
            workerRoutes.map((route) => [route, { target: workerTarget, ws: route === "/api" }]),
        ),
    },
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        },
    },
    build: {
        outDir: "dist/client",
        emptyOutDir: true,
    },
});
