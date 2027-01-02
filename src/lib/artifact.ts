export function artifactSource(content: string): string | null {
    try {
        const block = JSON.parse(content).content?.[0]?.content?.[0]?.content?.[0];
        if (block?.type !== "codeBlock" || block.attrs?.language !== "html" || !Array.isArray(block.content)) return null;
        return block.content.map((part: { text?: string }) => part.text ?? "").join("");
    } catch {
        return null;
    }
}

export const blockedElements = ["script", "meta", "link", "base", "iframe", "frame", "object", "embed", "template", "noscript", "foreignObject"];
export const blockedAttributes = ["href", "action", "formaction"];

export function staticDocument(body: string) {
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"><style>html{color-scheme:light}</style>${body}`;
}
