import { defineConfig, type Plugin } from "vite";
import { build } from "esbuild";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// Routes handled by the Worker; everything else is served by Vite's SPA dev server.
const workerTarget = "http://localhost:8787";
// /shared must stay on Vite in dev so its SPA route loads the dev bundle; the
// server's /shared/:token page only rewrites OG tags onto the production build.
const workerRoutes = ["/api", "/u", "/privacy", "/mcp", "/oauth", "/.well-known"];

function artifactRuntime(): Plugin {
    const entries = ["markdown", "react", "diagram", "public"];
    async function compile(name: string) {
        const result = await build({
            entryPoints: [`src/artifacts/${name}.ts`], bundle: true, minify: true, write: false,
            outdir: "lutra-runtime", define: { "process.env.NODE_ENV": '"production"' },
            loader: { ".woff2": "dataurl", ".woff": "dataurl", ".ttf": "dataurl" },
        });
        return result.outputFiles;
    }
    return {
        name: "lutra-artifacts",
        configureServer(server) {
            server.middlewares.use("/lutra-runtime", async (req, res, next) => {
                const file = req.url?.split("?")[0].slice(1) ?? "";
                const name = file.split(".")[0];
                if (!entries.includes(name)) return next();
                try {
                    const asset = (await compile(name)).find(output => path.basename(output.path) === file);
                    if (!asset) return next();
                    res.setHeader("Content-Type", file.endsWith(".css") ? "text/css" : "text/javascript");
                    res.end(asset.contents);
                } catch (error) { next(error); }
            });
        },
        async generateBundle() {
            for (const entry of entries) {
                for (const asset of await compile(entry)) {
                    this.emitFile({ type: "asset", fileName: "lutra-runtime/" + path.basename(asset.path), source: asset.contents });
                }
            }
        },
    };
}

export default defineConfig({
    plugins: [react(), tailwindcss(), artifactRuntime()],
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
