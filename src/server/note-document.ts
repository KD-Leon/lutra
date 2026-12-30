import * as Y from "yjs";
import { normalizeSeedDoc } from "../lib/note-seed";
import { normalizeNoteTitle } from "../lib/note-preview";
import { columnTitleToText, isDocTitleMigrated, markDocTitleMigrated, readDocTitle, writeDocTitle } from "../lib/note-title-doc";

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

function xmlPlainText(node: Y.XmlElement | Y.XmlText): string {
    if (node instanceof Y.XmlText) return node.toString();
    return node.toArray().map((child) => child instanceof Y.XmlText || child instanceof Y.XmlElement ? xmlPlainText(child) : "").join("");
}

function firstBodyContainer(fragment: Y.XmlFragment): { parent: Y.XmlElement | Y.XmlFragment; container: Y.XmlElement } | null {
    const tops = fragment.toArray().filter((n): n is Y.XmlElement => n instanceof Y.XmlElement);
    if (!tops.length) return null;
    const head = tops[0];
    if (head.nodeName === "blockGroup") {
        const container = head.toArray().find((n): n is Y.XmlElement => n instanceof Y.XmlElement);
        return container ? { parent: head, container } : null;
    }
    if (head.nodeName === "blockContainer") {
        return { parent: fragment, container: head };
    }
    return null;
}

function emptyParagraphGroup(): Y.XmlElement {
    const group = new Y.XmlElement("blockGroup");
    const container = new Y.XmlElement("blockContainer");
    container.setAttribute("id", crypto.randomUUID());
    container.insert(0, [new Y.XmlElement("paragraph")]);
    group.insert(0, [container]);
    return group;
}

function removeFirstBodyContainer(fragment: Y.XmlFragment) {
    const found = firstBodyContainer(fragment);
    if (!found) return;
    const index = found.parent.toArray().indexOf(found.container);
    if (index < 0) return;
    found.parent.delete(index, 1);
    if (found.parent instanceof Y.XmlElement && found.parent.length === 0) {
        const parentIndex = fragment.toArray().indexOf(found.parent);
        if (parentIndex >= 0) fragment.delete(parentIndex, 1);
    }
    const groups = fragment.toArray().filter((n): n is Y.XmlElement => n instanceof Y.XmlElement);
    if (!groups.length) {
        fragment.insert(0, [emptyParagraphGroup()]);
    }
}

/**
 * Reconcile the Yjs title text with the stored `title` column, lifting a legacy
 * note's leading H1 into the title field once per document. Body paragraphs are
 * never removed — only that leading H1 block (or an empty starter H1).
 */
export function syncDocTitleFromMeta(doc: Y.Doc, storedTitle: string | null | undefined): { title: string; changed: boolean } {
    const normalizedStored = normalizeNoteTitle(storedTitle).replace(/\r?\n/g, " ");
    const expectedText = columnTitleToText(storedTitle);
    if (isDocTitleMigrated(doc)) {
        const current = readDocTitle(doc);
        if (expectedText !== current) {
            writeDocTitle(doc, expectedText, false);
            return { title: readDocTitle(doc), changed: true };
        }
        return { title: current, changed: false };
    }

    const fragment = doc.getXmlFragment("default");
    const found = firstBodyContainer(fragment);
    let migratedTitle = normalizedStored;
    let shouldRemoveBlock = false;
    if (found) {
        const blocks = found.container.toArray().filter((n): n is Y.XmlElement => n instanceof Y.XmlElement);
        const first = blocks[0];
        if (blocks.length === 1 && first?.nodeName === "heading") {
            const blockText = xmlPlainText(first).replace(/\s+/g, " ").trim();
            const storedIsUntitled = expectedText === "";
            const isH1 = Number(first.getAttribute("level") || 1) === 1;
            const shouldLift = isH1 && (!blockText || (storedIsUntitled ? Boolean(blockText) : normalizeNoteTitle(normalizedStored) === blockText));
            if (shouldLift) {
                if (storedIsUntitled) migratedTitle = blockText;
                shouldRemoveBlock = true;
            }
        }
    }

    doc.transact(() => {
        writeDocTitle(doc, columnTitleToText(migratedTitle), false);
        if (shouldRemoveBlock) removeFirstBodyContainer(fragment);
        markDocTitleMigrated(doc);
    });
    return { title: readDocTitle(doc), changed: true };
}

export function stateSnapshot(doc: Y.Doc) {
    const snapshot = new Y.Doc();
    const target = snapshot.getMap("threads");
    for (const [id, thread] of doc.getMap("threads")) {
        target.set(id, thread instanceof Y.AbstractType ? thread.clone() : thread);
    }
    writeDocTitle(snapshot, readDocTitle(doc));
    if (isDocTitleMigrated(doc)) markDocTitleMigrated(snapshot);
    return Y.encodeStateAsUpdate(snapshot);
}

export { readDocTitle, writeDocTitle as setDocTitle } from "../lib/note-title-doc";
export { markDocTitleMigrated as markDocTitleInitialized } from "../lib/note-title-doc";

/** The block group holding a document's top-level blocks, created when missing. */
export function bodyGroup(doc: Y.Doc): Y.XmlElement {
    const fragment = doc.getXmlFragment("default");
    const group = fragment.toArray().find((node): node is Y.XmlElement => node instanceof Y.XmlElement && node.nodeName === "blockGroup");
    if (group) return group;
    const created = new Y.XmlElement("blockGroup");
    if (fragment.length) fragment.delete(0, fragment.length);
    fragment.insert(0, [created]);
    return created;
}

export function spliceBlocks(group: Y.XmlElement, splices: { index: number; remove: number; insert: unknown[] }[]) {
    for (const { index, remove, insert } of [...splices].reverse()) {
        if (remove) group.delete(index, remove);
        if (insert.length) group.insert(index, xmlChildren(insert as Node[]));
    }
    if (!group.length) {
        const container = new Y.XmlElement("blockContainer");
        container.setAttribute("id", crypto.randomUUID());
        container.insert(0, [new Y.XmlElement("paragraph")]);
        group.insert(0, [container]);
    }
}
