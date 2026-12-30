function walk(node: unknown, visit: (node: Record<string, any>) => void) {
    if (Array.isArray(node)) {
        for (const child of node) walk(child, visit);
        return;
    }
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, any>;
    visit(record);
    walk(record.content, visit);
    walk(record.children, visit);
}

export function commentMentions(body: unknown): string[] {
    const ids = new Set<string>();
    walk(body, (node) => {
        if (node.type === "mention" && typeof node.props?.userId === "string" && node.props.userId) ids.add(node.props.userId);
    });
    return [...ids];
}

export function commentText(body: unknown): string {
    const blocks = Array.isArray(body) ? body : [body];
    return blocks.map((block) => {
        let text = "";
        walk(block, (node) => {
            if (node.type === "mention") text += `@${node.props?.name ?? ""}`;
            else if (typeof node.text === "string") text += node.text;
        });
        return text;
    }).join(" ").replace(/\s+/g, " ").trim();
}
