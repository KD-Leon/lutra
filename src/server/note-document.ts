import * as Y from "yjs";
import { normalizeSeedDoc } from "../lib/note-seed";

type Node = {
    type: string;
    attrs?: Record<string, string>;
    marks?: { type: string; attrs?: Record<string, unknown> }[];
    text?: string;
    content?: Node[];
};

// y-prosemirror groups adjacent marked text runs into a single XmlText.
function xmlChildren(nodes: Node[]) {
    const children: (Y.XmlText | Y.XmlElement)[] = [];
    const runs = [] as { insert: string; attributes: Record<string, unknown> }[];
    const flushText = () => {
        if (!runs.length) return;
        const text = new Y.XmlText();
        text.applyDelta(runs.splice(0));
        children.push(text);
    };
    for (const node of nodes) {
        if (node.type === "text") {
            const attributes = Object.fromEntries((node.marks ?? []).map(mark => [mark.type, mark.attrs ?? {}]));
            if (node.text) runs.push({ insert: node.text, attributes });
            continue;
        }
        flushText();
        const element = new Y.XmlElement(node.type);
        for (const [key, value] of Object.entries(node.attrs ?? {})) {
            if (value != null) element.setAttribute(key, value);
        }
        if (node.type === "blockContainer" && !node.attrs?.id) element.setAttribute("id", crypto.randomUUID());
        if (node.content?.length) element.insert(0, xmlChildren(node.content));
        children.push(element);
    }
    flushText();
    return children;
}

export function seedDocument(doc: Y.Doc, content: string) {
    const root = normalizeSeedDoc(content);
    if (!root?.content?.length) return false;
    const fragment = doc.getXmlFragment("default");
    const children = xmlChildren(root.content);
    doc.transact(() => {
        if (fragment.length) fragment.delete(0, fragment.length);
        fragment.insert(0, children);
    });
    return true;
}

export function threadSnapshot(doc: Y.Doc) {
    const threads = doc.getMap("threads");
    if (!threads.size) return null;
    const snapshot = new Y.Doc();
    const target = snapshot.getMap("threads");
    for (const [id, thread] of threads) {
        target.set(id, thread instanceof Y.AbstractType ? thread.clone() : thread);
    }
    return Y.encodeStateAsUpdate(snapshot);
}
