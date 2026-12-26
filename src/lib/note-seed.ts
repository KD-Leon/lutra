export type PMJson = { type?: string; text?: string; content?: any[]; attrs?: any };

// Wrap any entity block into BlockNote's blockContainer structure.
function toContainer(node: any): any | null {
    if (!node) return null;
    if (node.type === "blockContainer") return node;
    if (node.type === "bulletList" || node.type === "orderedList" || node.type === "taskList") return null;
    return { type: "blockContainer", content: [node] };
}

function convertLegacyList(listNode: any): any[] {
    const isTask = listNode.type === "taskList";
    const type = isTask ? "checkListItem" : listNode.type === "orderedList" ? "numberedListItem" : "bulletListItem";
    const out: any[] = [];
    for (const item of listNode.content || []) {
        if (item.type !== "listItem" && item.type !== "taskItem") continue;
        const inner = (item.content || []).filter((c: any) => c.type !== "bulletList" && c.type !== "orderedList" && c.type !== "taskList");
        const inline = inner.flatMap((c: any) => (c.type === "paragraph" ? (c.content || []) : [c]));
        const childrenLists = (item.content || []).filter((c: any) => c.type === "bulletList" || c.type === "orderedList" || c.type === "taskList");
        const childContainers = childrenLists.flatMap(convertLegacyList);
        out.push({
            type: "blockContainer",
            content: [
                { type, attrs: isTask ? { checked: Boolean(item.attrs?.checked) } : undefined, content: inline },
                ...(childContainers.length ? [{ type: "blockGroup", content: childContainers }] : []),
            ].map((part) => {
                // Strip undefined attrs key for clean JSON
                if (part && part.attrs === undefined) {
                    const { attrs: _omit, ...rest } = part;
                    return rest;
                }
                return part;
            }),
        });
    }
    return out;
}

// Normalize stored PM JSON (BlockNote PM JSON, legacy bare PM JSON, or plain text)
// into BlockNote's doc -> blockGroup -> blockContainer structure for seeding.
export function normalizeSeedDoc(raw: unknown): PMJson | null {
    if (!raw) return null;
    let parsed: any = raw;
    if (typeof raw === "string") {
        try { parsed = JSON.parse(raw); } catch {
            const paragraphs = raw.split(/\n{2,}/).map((b) => b.replace(/\n/g, " ").trim()).filter(Boolean)
                .map((text) => ({ type: "paragraph", content: [{ type: "text", text }] }));
            return paragraphs.length ? wrapContainers(paragraphs.map((p) => ({ type: "blockContainer", content: [p] }))) : null;
        }
    }
    if (!parsed || typeof parsed !== "object") return null;
    const topChildren: any[] = Array.isArray(parsed.content) ? parsed.content : [];
    if (!topChildren.length) return null;
    // Already wrapped in BlockNote's blockGroup structure
    if (topChildren.some((c) => c?.type === "blockGroup")) return parsed;

    const containers: any[] = [];
    for (const child of topChildren) {
        if (child?.type === "bulletList" || child?.type === "orderedList" || child?.type === "taskList") {
            containers.push(...convertLegacyList(child));
        } else {
            const c = toContainer(child);
            if (c) containers.push(c);
        }
    }
    return containers.length ? wrapContainers(containers) : null;
}

function wrapContainers(containers: any[]): PMJson {
    return { type: "doc", content: [{ type: "blockGroup", content: containers }] };
}
