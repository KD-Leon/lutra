import type { EditorState } from "prosemirror-state";

export type TextRange = { from: number; to: number };
type SearchScope = Partial<TextRange> & { matchCase?: boolean };

export function findText(doc: EditorState["doc"], query: string, scope: SearchScope = {}) {
    const matches: TextRange[] = [];
    if (!query) return matches;
    const literal = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), scope.matchCase ? "gu" : "giu");
    const start = scope.from ?? 0;
    const end = scope.to ?? doc.content.size;
    doc.nodesBetween(start, end, (node, pos) => {
        if (!node.inlineContent) return;
        let run = "";
        let base = pos + 1;
        function collect() {
            if (!run) return;
            const fragment = run.slice(Math.max(0, start - base), Math.max(0, end - base));
            for (const hit of fragment.matchAll(literal)) {
                const from = Math.max(start, base) + hit.index;
                matches.push({ from, to: from + hit[0].length });
            }
            run = "";
        }
        node.forEach((child, offset) => {
            if (!child.isText) return collect();
            if (!run) base = pos + offset + 1;
            run += child.text;
        });
        collect();
        return false;
    });
    return matches;
}

export function replaceText(state: EditorState, matches: TextRange[], replacement: string) {
    const tr = state.tr;
    for (let i = matches.length - 1; i >= 0; i--) {
        const { from, to } = matches[i]!;
        const start = state.doc.resolve(from);
        const node = start.parent.maybeChild(start.index());
        if (node?.isText && to - from + start.textOffset <= node.nodeSize) {
            const base = from - start.textOffset;
            const last = i;
            while (i > 0 && matches[i - 1]!.from >= base) i--;
            if (i < last) {
                let cursor = matches[i]!.from;
                const parts: string[] = [];
                for (let j = i; j <= last; j++) {
                    const hit = matches[j]!;
                    parts.push(node.text!.slice(cursor - base, hit.from - base), replacement);
                    cursor = hit.to;
                }
                const result = parts.join("");
                if (result) tr.replaceWith(matches[i]!.from, to, state.schema.text(result, node.marks));
                else tr.delete(matches[i]!.from, to);
                continue;
            }
        }
        if (!replacement) tr.delete(from, to);
        else tr.replaceWith(from, to, state.schema.text(replacement, state.doc.nodeAt(from)?.marks));
    }
    return tr;
}
