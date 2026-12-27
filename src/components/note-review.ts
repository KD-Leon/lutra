import { createExtension, type BlockNoteEditor } from "@blocknote/core";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { getLanguage, translate } from "@/i18n";
import { diffText, isLightEdit, type DiffPart, type NoteChange } from "@/lib/note-edits";

type DocumentNode = BlockNoteEditor["prosemirrorState"]["doc"];
type Placed = { node: DocumentNode; pos: number };

type PendingChange = {
    key: number;
    change: NoteChange;
    /** The block as it was when the change was proposed. */
    node: DocumentNode | null;
    /** Set when the change can be shown inside the existing text. */
    parts: DiffPart[] | null;
};

export type ReviewResult = { pending: number; accepted: number; rejected: number; outdated: number };

export type NoteReviewHandle = {
    /** Shows a proposal in the note, in place of any earlier one, and returns its ID. */
    begin: (changes: readonly NoteChange[]) => number;
    resolveAll: (accept: boolean) => void;
    showNext: () => void;
    getResult: (id: number) => ReviewResult | undefined;
    subscribe: (listener: () => void) => () => void;
};

// Looks that Markdown can't express, so a rewritten block keeps its own.
const LOOKS = ["textColor", "backgroundColor", "textAlignment"];

function topBlocks(doc: DocumentNode): Map<string, Placed> {
    const blocks = new Map<string, Placed>();
    doc.firstChild?.forEach((node, offset) => {
        blocks.set(node.attrs.id, { node, pos: offset + 1 });
    });
    return blocks;
}

function plainText(content: unknown): string {
    if (!Array.isArray(content)) return "";
    return content.map((item) => (typeof item.text === "string" ? item.text : plainText(item.content))).join("");
}

function changedText(parts: readonly DiffPart[]): string {
    return JSON.stringify(parts.filter((part) => part.kind !== "same"));
}

function isCurrent({ change, node }: PendingChange, blocks: Map<string, Placed>): boolean {
    if (change.kind === "insert") return change.blockId === null || blocks.has(change.blockId);
    const now = blocks.get(change.blockId)?.node;
    return Boolean(now && node && now.eq(node));
}

export const NoteReview = createExtension(({ editor }: { editor: BlockNoteEditor }) => {
    const results = new Map<number, ReviewResult>();
    const listeners = new Set<() => void>();
    let reviewId = 0;
    let pending: PendingChange[] = [];
    let drawn: { doc: DocumentNode; pending: PendingChange[]; set: DecorationSet } | null = null;

    const label = (key: "accept" | "reject") => translate(getLanguage(), `ai.proposal.${key}`);
    const notify = () => listeners.forEach((listener) => listener());
    const settle = (next: PendingChange[], outcome: "accepted" | "rejected" | "outdated") => {
        const result = results.get(reviewId);
        if (!result) return;
        results.set(reviewId, { ...result, pending: next.length, [outcome]: result[outcome] + pending.length - next.length });
        pending = next;
    };
    const redraw = () => {
        const view = editor.prosemirrorView;
        view?.dispatch(view.state.tr.setMeta("addToHistory", false));
    };

    /** The new text can sit inside the old when only words differ, not formatting or structure. */
    const inlineParts = (change: NoteChange, node: DocumentNode | null): DiffPart[] | null => {
        if (change.kind !== "replace" || !node || node.childCount !== 1) return null;
        const content = node.firstChild!;
        const parsed = editor.tryParseMarkdownToBlocks(change.after);
        const block = parsed[0];
        if (parsed.length !== 1 || !block || block.type !== content.type.name || block.children.length > 0) return null;
        if (!content.isTextblock || content.content.size !== content.textContent.length) return null;
        const parts = diffText(content.textContent, plainText(block.content));
        return isLightEdit(parts) && changedText(parts) === changedText(diffText(change.before, change.after)) ? parts : null;
    };

    /** Moves the insertions that followed `from`, so they still have a block to follow. */
    const reanchor = (items: PendingChange[], from: string | null, to: string | null, afterKey = -1) => {
        for (const item of items) {
            if (item.change.kind === "insert" && item.change.blockId === from && item.key > afterKey) {
                item.change = { ...item.change, blockId: to };
            }
        }
    };

    const write = ({ key, change }: PendingChange, items: PendingChange[]) => {
        if (change.kind === "delete") {
            const index = editor.document.findIndex((block) => block.id === change.blockId);
            reanchor(items, change.blockId, editor.document[index - 1]?.id ?? null);
            editor.removeBlocks([change.blockId]);
            return;
        }
        const blocks = editor.tryParseMarkdownToBlocks(change.after);
        if (change.kind === "insert") {
            const inserted =
                change.blockId === null
                    ? editor.insertBlocks(blocks, editor.document[0]!, "before")
                    : editor.insertBlocks(blocks, change.blockId, "after");
            const last = inserted.at(-1);
            if (last) reanchor(items, change.blockId, last.id, key);
            return;
        }
        const [first, ...rest] = blocks;
        if (!first) return;
        const sameType = editor.getBlock(change.blockId)?.type === first.type;
        const props = Object.fromEntries(Object.entries(first.props).filter(([name]) => !sameType || !LOOKS.includes(name)));
        editor.updateBlock(change.blockId, { type: first.type, props, content: first.content, children: first.children } as Parameters<typeof editor.updateBlock>[1]);
        const last = rest.length > 0 ? editor.insertBlocks(rest, change.blockId, "after").at(-1) : undefined;
        if (last) reanchor(items, change.blockId, last.id);
    };

    const resolve = (chosen: PendingChange[], accept: boolean) => {
        if (chosen.length === 0 || (accept && !editor.isEditable)) return;
        const next = pending.filter((item) => !chosen.includes(item));
        if (accept) {
            // One transaction, so one undo takes it all back.
            editor.transact(() => {
                for (const item of chosen) write(item, [...chosen, ...next]);
                settle(next, "accepted");
            });
            editor.focus();
        } else {
            settle(next, "rejected");
        }
        redraw();
        notify();
    };

    const controls = (item: PendingChange) => {
        const group = document.createElement("span");
        group.className = "kern-review-controls";
        group.contentEditable = "false";
        for (const accept of [false, true]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = accept ? "kern-review-accept" : "kern-review-reject";
            button.textContent = label(accept ? "accept" : "reject");
            button.onmousedown = (event) => event.preventDefault();
            button.onclick = () => resolve(pending.filter(({ key }) => key === item.key), accept);
            group.append(button);
        }
        return group;
    };

    const added = (text: string, tag: "ins" | "div", item?: PendingChange) => () => {
        const element = document.createElement(tag);
        element.className = tag === "ins" ? "kern-review-added" : "kern-review-block";
        element.contentEditable = "false";
        element.textContent = text;
        if (item) element.append(controls(item));
        return element;
    };

    const draw = (doc: DocumentNode): Decoration[] => {
        const blocks = topBlocks(doc);
        return pending.flatMap((item) => {
            if (!isCurrent(item, blocks)) return [];
            const { change, parts } = item;
            const name = `${reviewId}:${item.key}`;
            const options = { marks: [], stopEvent: () => true, ignoreSelection: true };
            const place = change.blockId === null ? null : blocks.get(change.blockId)!;
            const after = place ? place.pos + place.node.nodeSize : 1;

            if (change.kind === "insert") {
                return [Decoration.widget(after, added(change.after, "div", item), { ...options, key: name, side: place ? 2 + item.key / 1000 : -1 + item.key / 1000 })];
            }

            const content = place!.node.firstChild!;
            const inText = content.isTextblock;
            const controlsAt = inText ? place!.pos + content.nodeSize : after;
            const controlsWidget = Decoration.widget(controlsAt, () => controls(item), { ...options, key: `${name}:controls`, side: 2 });
            if (parts) {
                let at = place!.pos + 2;
                const marks = parts.flatMap((part, index) => {
                    if (part.kind === "added") {
                        return [Decoration.widget(at, added(part.text, "ins"), { ...options, key: `${name}:${index}`, side: 1 })];
                    }
                    const from = at;
                    at += part.text.length;
                    return part.kind === "removed" ? [Decoration.inline(from, at, { class: "kern-review-removed" })] : [];
                });
                return [...marks, controlsWidget];
            }

            const removed = Decoration.node(place!.pos, after, { class: "kern-review-removed-block" });
            return change.kind === "delete"
                ? [removed, controlsWidget]
                : [removed, Decoration.widget(after, added(change.after, "div", item), { ...options, key: name, side: 1 })];
        });
    };

    const handle: NoteReviewHandle = {
        begin(changes) {
            settle([], "outdated");
            reviewId += 1;
            results.set(reviewId, { pending: changes.length, accepted: 0, rejected: 0, outdated: 0 });
            const blocks = topBlocks(editor.prosemirrorState.doc);
            const markdown = new Map(editor.document.map((block) => [block.id, editor.blocksToMarkdownLossy([block]).trim()]));
            pending = changes.map((change, key) => {
                const node = change.blockId === null ? null : (blocks.get(change.blockId)?.node ?? null);
                return { key, change, node, parts: inlineParts(change, node) };
            });
            settle(
                pending.filter((item) => isCurrent(item, blocks) && (item.change.kind === "insert" || markdown.get(item.change.blockId) === item.change.before)),
                "outdated",
            );
            redraw();
            notify();
            return reviewId;
        },
        resolveAll: (accept) => resolve(pending, accept),
        showNext() {
            const spots = [...(editor.prosemirrorView?.dom.querySelectorAll(".kern-review-controls") ?? [])];
            const below = spots.find((spot) => spot.getBoundingClientRect().top > window.innerHeight / 2 + 40);
            const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            (below ?? spots[0])?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
        },
        getResult: (id) => results.get(id),
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };

    return {
        key: "noteReview",
        handle,
        prosemirrorPlugins: [new Plugin({
            props: {
                decorations({ doc }) {
                    if (pending.length === 0) return DecorationSet.empty;
                    if (drawn?.doc !== doc || drawn.pending !== pending) {
                        drawn = { doc, pending, set: DecorationSet.create(doc, draw(doc)) };
                    }
                    return drawn.set;
                },
            },
            view: () => ({
                // Someone may edit a block while a change to it is waiting.
                update(view, before) {
                    if (pending.length === 0 || view.state.doc === before.doc) return;
                    const blocks = topBlocks(view.state.doc);
                    const next = pending.filter((item) => isCurrent(item, blocks));
                    if (next.length === pending.length) return;
                    settle(next, "outdated");
                    notify();
                },
            }),
        })],
    };
});
