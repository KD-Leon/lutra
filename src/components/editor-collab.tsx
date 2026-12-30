import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus } from "lucide-react";
import { createExtension, type BlockNoteEditor } from "@blocknote/core";
import { CommentsExtension } from "@blocknote/core/comments";
import { useBlockNoteEditor, useExtension, useExtensionState } from "@blocknote/react";
import { Plugin, PluginKey, TextSelection, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { ySyncPluginKey } from "y-prosemirror";
import { useT } from "@/i18n";

const changesKey = new PluginKey<{ ids: Set<string>; decorations: DecorationSet }>("kernChanges");

function changeDecorations(doc: BlockNoteEditor["prosemirrorState"]["doc"], ids: Set<string>) {
    if (!ids.size) return DecorationSet.empty;
    const found: Decoration[] = [];
    doc.descendants((node, pos) => {
        if (node.type.name !== "blockContainer") return !node.isTextblock;
        if (ids.has(node.attrs.id)) found.push(Decoration.node(pos, pos + node.nodeSize, { class: "kern-changed-block" }));
        return true;
    });
    return DecorationSet.create(doc, found);
}

export const ChangeHighlights = createExtension(() => ({
    key: "kernChanges",
    prosemirrorPlugins: [new Plugin({
        key: changesKey,
        state: {
            init: () => ({ ids: new Set<string>(), decorations: DecorationSet.empty }),
            apply(tr, value) {
                const next = tr.getMeta(changesKey) as string[] | undefined;
                if (next) {
                    const ids = new Set(next);
                    return { ids, decorations: changeDecorations(tr.doc, ids) };
                }
                if (!tr.docChanged || !value.ids.size) return value;
                return { ids: value.ids, decorations: changeDecorations(tr.doc, value.ids) };
            },
        },
        props: { decorations: (state) => changesKey.getState(state)?.decorations },
    })],
}));

export function highlightChanges(editor: BlockNoteEditor, ids: string[]) {
    const view = editor.prosemirrorView;
    if (!view) return;
    view.dispatch(view.state.tr.setMeta(changesKey, ids).setMeta("addToHistory", false));
    if (ids.length) {
        const first = editor.domElement?.querySelector(".kern-changed-block");
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        first?.scrollIntoView({ block: "center", behavior: reduced ? "instant" : "smooth" });
    }
}

export function animateRemoteBlocks(editor: BlockNoteEditor, tr: Transaction) {
    const root = editor.domElement;
    if (!root || !tr.docChanged || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const before = tr.before.content, after = tr.doc.content;
    const start = before.findDiffStart(after);
    if (start === null) return;
    const end = before.findDiffEnd(after);
    if (!end) return;
    const from = tr.doc.resolve(start);
    const large = end.b - start >= 12;
    if (!large && from.parent.isTextblock && from.textOffset > 0 && end.b <= from.end()) return;
    const blocks: { id: string; move: boolean }[] = [];
    tr.doc.nodesBetween(start, Math.min(after.size, Math.max(start + 1, end.b)), (node, pos) => {
        if (blocks.length >= 6 || node.isTextblock) return false;
        if (node.type.name !== "blockContainer" || !node.attrs.id) return;
        if (pos + 1 + (node.firstChild?.nodeSize ?? 0) <= start) return;
        const prior = pos < before.size ? tr.before.nodeAt(pos) : null;
        const changed = prior?.attrs.id !== node.attrs.id;
        const checked = node.firstChild?.type.name === "checkListItem" && prior?.firstChild?.attrs.checked !== node.firstChild.attrs.checked;
        if (changed || checked || large) blocks.push({ id: node.attrs.id, move: changed && before.size === after.size });
    });
    if (!blocks.length) return;
    requestAnimationFrame(() => {
        if (!root.isConnected) return;
        for (const { id, move } of blocks) {
            const block = root.querySelector<HTMLElement>('.bn-block[data-id="' + CSS.escape(id) + '"] > .bn-block-content');
            if (!block) continue;
            spotlight(block, "var(--color-link)");
            if (move) block.animate([{ translate: "0 -0.25em" }, { translate: "none" }], { id: "collab", duration: 180, easing: "ease-out" });
            const box = block.querySelector("input[type=checkbox]");
            box?.animate([{ scale: 0.9 }, { scale: 1.08 }, { scale: 1 }], { id: "collab", duration: 200 });
        }
    });
}

const CURSOR_IDLE_MS = 3000;

type RemoteCaret = {
    el: HTMLElement;
    marker: HTMLElement;
    label: HTMLElement;
    timer?: number;
    last?: string;
    point?: { x: number; y: number; time: number };
    motion?: Animation;
    selection?: { x: number; y: number; width: number; height: number; color: string }[];
};

function spotlight(block: Element, color: string) {
    block.animate([
        { backgroundColor: "color-mix(in srgb, " + color + " 15%, transparent)" },
        { backgroundColor: "transparent" },
    ], { id: "collab", duration: 850, easing: "ease-out" });
}

export function createCursorActivity(awareness: Awareness) {
    const cursors = new Map<string, RemoteCaret>();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let observer: ResizeObserver | undefined;
    let root: HTMLElement | null = null;

    function stopMotion() {
        if (!reduced.matches) return;
        for (const cursor of cursors.values()) cursor.motion?.cancel();
        for (const animation of root?.getAnimations({ subtree: true }) ?? []) {
            if (animation.id === "collab") animation.cancel();
        }
    }
    function position(time: number) {
        frame = 0;
        if (!cursors.size) return;
        if (!root?.isConnected) {
            root = Array.from(cursors.values()).find(c => c.el.isConnected)?.el.closest(".ProseMirror") ?? null;
            if (!root) return;
            observer?.observe(root);
        }
        const bounds = root.getBoundingClientRect();
        const occupied: { left: number; right: number; top: number; bottom: number }[] = [];
        const placements = [];
        for (const cursor of cursors.values()) {
            if (!cursor.el.isConnected) continue;
            const rect = cursor.el.getBoundingClientRect();
            const x = rect.left - bounds.left, y = rect.top - bounds.top;
            const width = cursor.label.offsetWidth, height = cursor.label.offsetHeight;
            const left = Math.max(0, Math.min(x, bounds.width - width));
            let top = y - height;
            const overlaps = () => occupied.some(r => left < r.right && left + width > r.left && top < r.bottom && top + height > r.top);
            if (overlaps()) top = y + rect.height;
            while (overlaps()) top += height + 2;
            if (!cursor.el.hasAttribute("data-idle")) occupied.push({ left, right: left + width, top, bottom: top + height });
            const selected = [cursor.el.previousSibling, cursor.el.nextSibling].find(
                (node): node is HTMLElement => node instanceof HTMLElement && node.matches(".ProseMirror-yjs-selection"),
            );
            const selection = !reduced.matches && selected
                ? Array.from(selected.getClientRects()).slice(0, 12).map(r => ({
                    x: r.left - bounds.left, y: r.top - bounds.top, width: r.width, height: r.height,
                    color: selected.style.backgroundColor,
                })) : undefined;
            placements.push({ cursor, x, y, left, top, selection });
        }
        for (const { cursor, x, y, left, top, selection } of placements) {
            if (!reduced.matches && !selection && cursor.selection) {
                for (const rect of cursor.selection) {
                    const ghost = document.createElement("span");
                    ghost.setAttribute("aria-hidden", "true");
                    Object.assign(ghost.style, {
                        position: "fixed", pointerEvents: "none", backgroundColor: rect.color,
                        left: (bounds.left + rect.x) + "px", top: (bounds.top + rect.y) + "px",
                        width: rect.width + "px", height: rect.height + "px",
                    });
                    document.body.appendChild(ghost);
                    const fade = ghost.animate([{ opacity: 0.6 }, { opacity: 0 }], { duration: 110 });
                    fade.onfinish = fade.oncancel = () => ghost.remove();
                }
            }
            cursor.selection = selection;
            cursor.label.style.left = (left - x) + "px";
            cursor.label.style.top = (top - y) + "px";
            const prev = cursor.point;
            if (prev && x === prev.x && y === prev.y) continue;
            cursor.point = { x, y, time };
            cursor.motion?.cancel();
            if (reduced.matches) continue;
            const nearby = prev && Math.abs(prev.y - y) < 65 && Math.abs(prev.x - x) < 250;
            const start = nearby ? { transform: "translate(" + (prev.x - x) + "px," + (prev.y - y) + "px)" } : { opacity: 0 };
            cursor.motion = cursor.marker.animate([start, { transform: "none", opacity: 1 }], {
                duration: nearby ? Math.min(100, Math.max(40, time - prev.time)) : 145, easing: "ease-out",
            });
        }
    }
    function schedule() {
        if (!frame) frame = requestAnimationFrame(position);
    }
    function wake(cursor: RemoteCaret, ms = CURSOR_IDLE_MS) {
        cursor.el.removeAttribute("data-idle");
        window.clearTimeout(cursor.timer);
        cursor.timer = window.setTimeout(() => {
            cursor.el.setAttribute("data-idle", "");
            schedule();
        }, ms);
        schedule();
    }
    function onChange({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) {
        for (const clientId of [...added, ...updated]) {
            const state = awareness.getStates().get(clientId);
            if (clientId === awareness.clientID) continue;
            const cursor = cursors.get(state?.user?.id);
            if (!cursor || !state?.cursor) continue;
            const value = JSON.stringify(state.cursor);
            if (cursor.last === value) continue;
            cursor.last = value;
            wake(cursor);
        }
        if (removed.length) {
            const online = new Set(Array.from(awareness.getStates().values(), state => state.user?.id));
            for (const [id, cursor] of cursors) if (!online.has(id)) {
                window.clearTimeout(cursor.timer);
                cursors.delete(id);
            }
            schedule();
        }
    }
    return {
        listen() {
            observer = new ResizeObserver(schedule);
            if (root) observer.observe(root);
            reduced.addEventListener("change", stopMotion);
            awareness.on("change", onChange);
            schedule();
            return () => {
                reduced.removeEventListener("change", stopMotion);
                awareness.off("change", onChange);
                observer?.disconnect();
                cancelAnimationFrame(frame);
                frame = 0;
                for (const cursor of cursors.values()) window.clearTimeout(cursor.timer);
                cursors.clear();
            };
        },
        register(id: string, el: HTMLElement) {
            const previous = cursors.get(id);
            window.clearTimeout(previous?.timer);
            const cursor: RemoteCaret = {
                el, marker: el.querySelector(".kern-collab-marker")!, label: el.querySelector(".kern-collab-cursor__label")!,
                point: previous?.point, selection: previous?.selection,
            };
            cursors.set(id, cursor);
            wake(cursor);
        },
        find(id: string) {
            const cursor = cursors.get(id);
            if (!cursor?.el.isConnected) return false;
            const rect = cursor.el.getBoundingClientRect();
            const pane = cursor.el.closest(".note-workspace-shell")?.getBoundingClientRect();
            if (rect.top < Math.max(64, pane?.top ?? 0) || rect.bottom > Math.min(innerHeight, pane?.bottom ?? innerHeight)) {
                cursor.el.scrollIntoView({ block: "center", inline: "nearest", behavior: reduced.matches ? "instant" : "smooth" });
            }
            wake(cursor, 4000);
            if (!reduced.matches) {
                const bar = cursor.marker.querySelector<HTMLElement>(".kern-collab-cursor__bar")!;
                const block = cursor.el.closest(".bn-block-content");
                if (block) spotlight(block, bar.style.color);
                bar.animate([{ boxShadow: "0 0 0 0 currentColor" }, { boxShadow: "0 0 0 8px transparent" }], { id: "collab", duration: 800, easing: "ease-out" });
            }
            return true;
        },
    };
}

type Target = { from: number; to: number; x: number; y: number };

/** Comment-only readers have no formatting toolbar, so offer a comment action on their selection. */
export function CommentSelectionButton() {
    const t = useT();
    const editor = useBlockNoteEditor();
    const comments = useExtension(CommentsExtension);
    const pending = useExtensionState(CommentsExtension, { selector: (state) => state.pendingComment });
    const [target, setTarget] = useState<Target | null>(null);

    useEffect(() => {
        let frame = 0;
        let dragging = false;
        const read = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const view = editor.prosemirrorView;
                const selection = document.getSelection();
                if (dragging || !view || !selection || selection.isCollapsed || !selection.rangeCount) return setTarget(null);
                const range = selection.getRangeAt(0);
                if (!view.dom.contains(range.startContainer) || !view.dom.contains(range.endContainer)) return setTarget(null);
                const from = view.posAtDOM(range.startContainer, range.startOffset);
                const to = view.posAtDOM(range.endContainer, range.endOffset);
                if (to <= from || !view.state.doc.textBetween(from, to).trim()) return setTarget(null);
                const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
                if (rect.bottom < 48 || rect.top > window.innerHeight) return setTarget(null);
                setTarget({ from, to, x: Math.min(Math.max(rect.left + rect.width / 2, 48), window.innerWidth - 48), y: Math.max(rect.top - 6, 80) });
            });
        };
        const down = (event: PointerEvent) => {
            if (event.target instanceof Element && event.target.closest(".kern-comment-trigger")) return;
            dragging = true;
            setTarget(null);
        };
        const up = () => { dragging = false; read(); };
        document.addEventListener("selectionchange", read);
        document.addEventListener("pointerdown", down);
        document.addEventListener("pointerup", up);
        window.addEventListener("scroll", read, true);
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener("selectionchange", read);
            document.removeEventListener("pointerdown", down);
            document.removeEventListener("pointerup", up);
            window.removeEventListener("scroll", read, true);
        };
    }, [editor]);

    if (!target || pending) return null;

    const start = () => {
        const view = editor.prosemirrorView;
        if (!view) return;
        const { doc } = view.state;
        const to = Math.min(target.to, doc.content.size);
        view.dispatch(view.state.tr.setSelection(TextSelection.between(doc.resolve(Math.min(target.from, to)), doc.resolve(to))));
        comments.startPendingComment();
        setTarget(null);
    };

    return createPortal(
        <button type="button" className="kern-comment-trigger" style={{ left: target.x, top: target.y }}
            onMouseDown={(event) => event.preventDefault()} onClick={start}>
            <MessageSquarePlus size={13} strokeWidth={1.8} aria-hidden />
            {t("collab.addComment")}
        </button>,
        document.body,
    );
}

type PmNode = BlockNoteEditor["prosemirrorState"]["doc"];

function commentMarks(node: PmNode) {
    const out = new Map<string, string>();
    for (const mark of node.marks) if (mark.type.name === "comment") out.set(mark.attrs.threadId, JSON.stringify(mark.attrs));
    return out;
}

function markKey(threadId: string, attrs: string) {
    let hash = 2166136261;
    for (const ch of threadId + attrs) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    return `comment--${(hash >>> 0).toString(36).padStart(8, "0").slice(0, 8)}`;
}

function writeCommentMarks(fragment: Y.XmlFragment, doc: PmNode) {
    const walk = (y: Y.XmlFragment, node: PmNode) => {
        const children = y.toArray();
        let index = 0;
        for (let i = 0; i < node.childCount; i++) {
            const child = node.child(i);
            const target = children[index++];
            if (!target) return;
            if (child.isText) {
                if (!(target instanceof Y.XmlText)) return;
                const current = target.toDelta() as { insert: unknown; attributes?: Record<string, any> }[];
                let offset = 0;
                for (; i < node.childCount && node.child(i).isText; i++) {
                    const text = node.child(i);
                    const wanted = commentMarks(text);
                    const end = offset + text.nodeSize;
                    let at = 0;
                    for (const run of current) {
                        const size = typeof run.insert === "string" ? run.insert.length : 1;
                        const from = Math.max(at, offset), to = Math.min(at + size, end);
                        at += size;
                        if (to <= from) continue;
                        const patch: Record<string, unknown> = {};
                        const kept = new Set<string>();
                        for (const [key, value] of Object.entries(run.attributes ?? {})) {
                            if (!value || (key !== "comment" && !key.startsWith("comment--"))) continue;
                            const next = wanted.get(value.threadId);
                            if (next && !kept.has(value.threadId) && JSON.stringify(value) === next) kept.add(value.threadId);
                            else if (next && !kept.has(value.threadId) && value.orphan === JSON.parse(next).orphan) kept.add(value.threadId);
                            else patch[key] = null;
                        }
                        for (const [id, attrs] of wanted) if (!kept.has(id)) patch[markKey(id, attrs)] = JSON.parse(attrs);
                        if (Object.keys(patch).length) target.format(from, to - from, patch);
                    }
                    offset = end;
                }
                i--;
            } else if (target instanceof Y.XmlElement) walk(target, child);
        }
    };
    walk(fragment, doc);
}

/** Comment-only readers may only touch comment marks; writing them straight to Yjs keeps the rest of the body untouched. */
export const commentOnlySync = (active: () => boolean) => createExtension(() => ({
    key: "kernCommentOnly",
    prosemirrorPlugins: [new Plugin({
        key: new PluginKey("kernCommentOnly"),
        filterTransaction(tr, state) {
            if (!tr.docChanged || !active() || tr.getMeta(ySyncPluginKey)) return true;
            const sync = ySyncPluginKey.getState(state) as { doc: Y.Doc; type: Y.XmlFragment } | undefined;
            if (!sync?.doc) return true;
            const next = tr.doc;
            queueMicrotask(() => {
                if (!sync.doc.isDestroyed) sync.doc.transact(() => writeCommentMarks(sync.type, next));
            });
            return false;
        },
    })],
}))();
