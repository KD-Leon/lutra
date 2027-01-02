export const formats = ["html", "md", "svg", "jsx", "tsx"] as const;
export type ArtifactFormat = typeof formats[number];
export type ArtifactFile = { format: ArtifactFormat; source: string };

export function artifactFormat(filename: string) {
    const ext = filename.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
    return ext === "markdown" ? "md" : formats.find(format => format === ext) ?? null;
}

export function artifactContent(format: ArtifactFormat, source: string) {
    const code = { type: "codeBlock", attrs: { language: format }, content: [{ type: "text", text: source }] };
    const block = { type: "blockContainer", attrs: { id: crypto.randomUUID() }, content: [code] };
    return JSON.stringify({ type: "doc", content: [{ type: "blockGroup", content: [block] }] });
}

export function readArtifact(content: string): ArtifactFile | null {
    try {
        const block = JSON.parse(content).content?.[0]?.content?.[0]?.content?.[0];
        const format = formats.find(value => value === block?.attrs?.language);
        if (block?.type !== "codeBlock" || !format || !Array.isArray(block.content)) return null;
        return { format, source: block.content.map((part: { text?: string }) => part.text ?? "").join("") };
    } catch {
        return null;
    }
}

export function artifactSource(content: string) {
    const file = readArtifact(content);
    if (!file) return null;
    if (file.format === "html" || file.format === "svg") return file.source;
    const label = file.format === "md" ? "Markdown" : "React · " + file.format.toUpperCase();
    return `<style>body{margin:0;display:grid;place-items:center;height:100vh;background:Canvas;color:CanvasText;font:600 12vw system-ui}</style><strong>${label}</strong>`;
}

export const blockedElements = ["script", "meta", "link", "base", "iframe", "frame", "object", "embed", "template", "noscript", "foreignObject"];
export const blockedAttributes = ["href", "action", "formaction"];

export function staticDocument(body: string) {
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"><style>html{color-scheme:light}</style>${body}`;
}

export function workFormat(note: { artifact_format?: string | null; title: string }) {
    return formats.find(format => format === note.artifact_format) ?? artifactFormat(note.title);
}

export function formatLabel(format: ArtifactFormat) {
    return format === "md" ? "Markdown" : format.toUpperCase();
}
