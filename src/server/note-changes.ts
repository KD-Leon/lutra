import { createHash } from "node:crypto";

type Block = { id: string; hash: string };

// The editor writes these defaults the first time a seeded block is touched.
const DEFAULTS: Record<string, unknown> = { backgroundColor: "default", textColor: "default", textAlignment: "left", level: 1, colspan: 1, rowspan: 1, language: "text" };

function strip(node: any): any {
    if (!node || typeof node !== "object") return node;
    if (node.type === "text") {
        const marks = (node.marks ?? []).filter((mark: any) => mark.type !== "comment" && !String(mark.type).startsWith("comment--"));
        return marks.length ? { type: "text", text: node.text, marks } : { type: "text", text: node.text };
    }
    const content: any[] = [];
    for (const child of node.content ?? []) {
        if (child.type === "blockGroup") continue;
        const next = strip(child);
        const last = content[content.length - 1];
        if (next.type === "text" && last?.type === "text" && JSON.stringify(last.marks) === JSON.stringify(next.marks)) last.text += next.text;
        else content.push(next);
    }
    const attrs = Object.fromEntries(Object.entries(node.attrs ?? {})
        .filter(([key, v]) => v != null && v !== "" && v !== false && DEFAULTS[key] !== v)
        .sort(([a], [b]) => a.localeCompare(b)));
    return { type: node.type, attrs, content };
}

function blocks(content: string): Block[] {
    const out: Block[] = [];
    let root: any;
    try { root = JSON.parse(content); } catch { return out; }
    const walk = (node: any) => {
        if (!node || typeof node !== "object") return;
        if (node.type === "blockContainer" && node.attrs?.id) {
            const body = (node.content ?? []).find((child: any) => child.type !== "blockGroup");
            if (body && (body.type !== "paragraph" || body.content?.length)) {
                out.push({ id: String(node.attrs.id), hash: createHash("sha1").update(JSON.stringify(strip(body))).digest("base64url").slice(0, 10) });
            }
        }
        for (const child of node.content ?? []) walk(child);
    };
    walk(root);
    return out;
}

export function blockFingerprint(content: string): string {
    return blocks(content).map((block) => `${block.id}:${block.hash}`).join("\n");
}

export function changedBlocks(previous: string, content: string): { changed: string[]; removed: number } {
    const before = new Map<string, string>();
    for (const line of previous.split("\n")) {
        const at = line.lastIndexOf(":");
        if (at > 0) before.set(line.slice(0, at), line.slice(at + 1));
    }
    const changed: string[] = [];
    for (const block of blocks(content)) {
        if (before.get(block.id) !== block.hash) changed.push(block.id);
        before.delete(block.id);
    }
    return { changed, removed: before.size };
}
