import satori from "satori";
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { translate, type Language } from "../i18n/translate";
import { getEntityBlockTexts, isDefaultNoteTitle } from "../lib/note-preview";
const require = createRequire(import.meta.url);
let wasmInit: Promise<void> | null = null;

function ensureWasm(): Promise<void> {
    if (!wasmInit) {
        wasmInit = (async () => {
            const wasmPath = require.resolve("@resvg/resvg-wasm/index_bg.wasm");
            await initWasm(readFileSync(wasmPath));
        })().catch((err) => {
            wasmInit = null;
            throw err;
        });
    }
    return wasmInit;
}

const FETCH_TIMEOUT_MS = 8000;
const TRANSPARENT_PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

async function fetchOk(url: string): Promise<Response> {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`OG asset fetch failed (${res.status})`);
    return res;
}

const WIDTH = 1200;
const HEIGHT = 630;

/** Extract body lines for preview */
function extractContentLines(content: string, maxLines = 6): string[] {
    try {
        return getEntityBlockTexts(content)
            .slice(0, maxLines)
            .map((line) => (line.length > 80 ? line.slice(0, 80) + "…" : line));
    } catch {
        return [];
    }
}

async function loadFont(language: Language): Promise<ArrayBuffer> {
    if (language === "zh") {
        const res = await fetchOk("https://cdn.jsdelivr.net/fontsource/fonts/noto-sans-sc@latest/chinese-simplified-400-normal.ttf");
        return res.arrayBuffer();
    }
    const cssRes = await fetchOk("https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&display=swap");
    const css = await cssRes.text();
    const urls = [...css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1]).filter((u): u is string => Boolean(u));
    if (urls.length === 0) throw new Error("OG font CSS contains no font URL");
    const fontRes = await fetchOk(urls[0]);
    return fontRes.arrayBuffer();
}

const fontCache = new Map<Language, ArrayBuffer>();
const fontInFlight = new Map<Language, Promise<ArrayBuffer>>();
let logoCache: string | null = null;

async function getFont(language: Language): Promise<ArrayBuffer> {
    const cached = fontCache.get(language);
    if (cached) return cached;
    let pending = fontInFlight.get(language);
    if (!pending) {
        pending = loadFont(language)
            .then((data) => {
                fontCache.set(language, data);
                return data;
            })
            .finally(() => { fontInFlight.delete(language); });
        fontInFlight.set(language, pending);
    }
    return pending;
}

export async function getLogoDataUri(logoUrl: string): Promise<string> {
    if (logoCache) return logoCache;
    try {
        const res = await fetchOk(logoUrl);
        const buf = await res.arrayBuffer();
        const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
        logoCache = `data:image/png;base64,${b64}`;
        return logoCache;
    } catch {
        return TRANSPARENT_PIXEL;
    }
}

export async function generateOgImage(
    noteTitle: string,
    content: string,
    logoUrl: string,
    language: Language = "en",
): Promise<ArrayBuffer> {
    await ensureWasm();
    const lines = extractContentLines(content);
    // Crawlers rarely send a language, so the note's own script decides the font.
    if (language !== "zh" && /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(noteTitle + lines.join(""))) language = "zh";
    // The Chinese subset has no Latin glyphs, so both fonts are loaded together.
    const [latin, cjk] = await Promise.all([getFont("en"), language === "zh" ? getFont("zh") : null]);
    const faces: [string, ArrayBuffer][] = cjk ? [["DM Sans", latin], ["Noto Sans SC", cjk]] : [["DM Sans", latin]];

    const title = isDefaultNoteTitle(noteTitle) ? translate(language, "common.untitled") : noteTitle;
    const logoDataUri = await getLogoDataUri(logoUrl);
    const fontFamily = faces.map(([name]) => name).join(", ");
    const branding = translate(language, "public.sharedViaApp");

    // Content lines with decreasing opacity for fade effect
    const contentChildren = lines.map((line, i) => ({
        type: "div",
        props: {
            style: {
                fontSize: "22px",
                color: "#2C2416",
                lineHeight: 1.6,
                opacity: Math.max(0.15, 1 - i * 0.18),
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap" as const,
            },
            children: line,
        },
    }));

    const svg = await satori(
        ({
            type: "div",
            props: {
                style: {
                    width: "100%",
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    padding: "56px 72px",
                    background: "linear-gradient(160deg, #F0F2F3 0%, #E7EAEC 100%)",
                    fontFamily,
                },
                children: [
                    // Logo + branding
                    {
                        type: "div",
                        props: {
                            style: {
                                display: "flex",
                                alignItems: "center",
                                gap: "14px",
                                marginBottom: "40px",
                            },
                            children: [
                                {
                                    type: "img",
                                    props: {
                                        src: logoDataUri,
                                        width: 40,
                                        height: 40,
                                    },
                                },
                                {
                                    type: "div",
                                    props: {
                                        style: {
                                            fontSize: "20px",
                                            color: "#8C8474",
                                            fontWeight: 500,
                                            letterSpacing: "0.02em",
                                        },
                                        children: branding,
                                    },
                                },
                            ],
                        },
                    },
                    // Title
                    {
                        type: "div",
                        props: {
                            style: {
                                fontSize: title.length > 40 ? "40px" : "48px",
                                fontWeight: 700,
                                color: "#2C2416",
                                lineHeight: 1.2,
                                marginBottom: "28px",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                display: "-webkit-box",
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: "vertical",
                            },
                            children: title,
                        },
                    },
                    // Separator
                    {
                        type: "div",
                        props: {
                            style: {
                                width: "60px",
                                height: "3px",
                                background: "#2AA198",
                                borderRadius: "2px",
                                marginBottom: "24px",
                            },
                            children: "",
                        },
                    },
                    // Content preview with fade
                    ...(contentChildren.length > 0
                        ? contentChildren
                        : [{
                              type: "div",
                              props: {
                                  style: { fontSize: "22px", color: "#8C8474" },
                                  children: "",
                              },
                          }]),
                ],
            },
        }) as any,
        {
            width: WIDTH,
            height: HEIGHT,
            fonts: faces.flatMap(([name, data]) => ([400, 500, 700] as const).map((weight) => ({ name, data, weight, style: "normal" as const }))),
        }
    );

    const resvg = new Resvg(svg, {
        fitTo: { mode: "width" as const, value: WIDTH },
    });
    const png = resvg.render();
    return png.asPng().buffer as ArrayBuffer;
}
