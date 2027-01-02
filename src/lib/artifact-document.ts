import { parse, serialize, type DefaultTreeAdapterMap } from "parse5";
import type { ArtifactFile } from "./artifact";

export const artifactSandbox = "allow-scripts";

export function artifactDocument(file: ArtifactFile, origin: string, language: string, slides = false) {
    if (file.format === "html") return interactiveDocument(file.source);
    if (file.format === "svg") return interactiveDocument(`<style>body{margin:0;display:grid;place-items:center;min-height:100vh}svg{max-width:100%;max-height:100vh}</style>${file.source}`);
    const runtime = file.format === "md" ? "markdown" : "react";
    const assets = new URL("/lutra-runtime/", origin).href;
    const nonce = crypto.randomUUID();
    const policy = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline' ${assets}; img-src data: blob:; font-src data:; form-action 'none'; base-uri about:`;
    const payload = JSON.stringify(file).replaceAll("<", "\\u003c");
    return `<!doctype html><html lang="${language === "zh" ? "zh" : "en"}"><head>
        <meta http-equiv="Content-Security-Policy" content="${policy}"><base href="about:srcdoc">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        ${runtime === "markdown" ? `<link rel="stylesheet" href="${assets}markdown.css">` : ""}
        </head><body style="margin:0" data-slides="${slides}">
        <div id="root"></div><script type="application/json" id="source">${payload}</script>
        <script nonce="${nonce}" src="${assets}${runtime}.js"></script></body></html>`;
}

export function interactiveDocument(source: string) {
    const doc = parse(source);
    const pending: DefaultTreeAdapterMap["parentNode"][] = [doc];
    while (pending.length) {
        const parent = pending.pop()!;
        parent.childNodes = parent.childNodes.filter(node => {
            if (!("tagName" in node)) return true;
            if (node.tagName === "base" || node.tagName === "link") return false;
            if (node.tagName === "meta" && node.attrs.some(attr => attr.name === "http-equiv")) return false;
            if (node.tagName === "a" || node.tagName === "area") {
                node.attrs = node.attrs.filter(attr => attr.name !== "href" || attr.value.startsWith("#"));
            }
            pending.push(node);
            return true;
        });
    }
    const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri about:";
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><base href="about:srcdoc"><style>html{color-scheme:light}</style>${serialize(doc)}`;
}
