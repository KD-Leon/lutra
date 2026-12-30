import * as Y from "yjs";
import { commentMentions, commentText } from "../lib/comment-body";

type Json = Record<string, any>;

const MAX_COMMENT_BYTES = 64 * 1024;

function stable(value: unknown): string {
    if (value === undefined) return "null";
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
    const entries = Object.keys(value).sort().filter((key) => (value as Json)[key] !== undefined);
    return `{${entries.map((key) => `${JSON.stringify(key)}:${stable((value as Json)[key])}`).join(",")}}`;
}

const same = (a: unknown, b: unknown) => stable(a) === stable(b);
const isCommentMark = (key: string) => key === "comment" || key.startsWith("comment--");

function bodyShape(node: unknown): unknown {
    if (node instanceof Y.XmlText) {
        const runs: { text: unknown; attrs: string }[] = [];
        for (const op of node.toDelta() as { insert: unknown; attributes?: Json }[]) {
            const attrs = stable(Object.fromEntries(Object.entries(op.attributes ?? {}).filter(([key, value]) => value != null && !isCommentMark(key))));
            const last = runs[runs.length - 1];
            if (last && last.attrs === attrs && typeof last.text === "string" && typeof op.insert === "string") last.text += op.insert;
            else runs.push({ text: op.insert, attrs });
        }
        return { t: runs, a: node.getAttributes() };
    }
    if (node instanceof Y.XmlElement) return { n: node.nodeName, a: node.getAttributes(), c: node.toArray().map(bodyShape) };
    if (node instanceof Y.XmlFragment) return node.toArray().map(bodyShape);
    return node instanceof Y.AbstractType ? node.toJSON() : node;
}

function otherRoots(doc: Y.Doc) {
    const out: Json = {};
    for (const [name, root] of doc.share) {
        if (name === "threads" || name === "default") continue;
        if (name === "title") out[name] = doc.getText("title").toString();
        else if (name === "meta") out[name] = doc.getMap("meta").toJSON();
        else out[name] = rootFingerprint(root);
    }
    return out;
}

function rootFingerprint(root: Y.AbstractType<any>) {
    const items: string[] = [];
    const walk = (type: any) => {
        const visit = (item: any) => {
            items.push(`${item.id.client}:${item.id.clock}:${item.length}:${item.deleted ? 1 : 0}`);
            if (item.content?.type) walk(item.content.type);
        };
        for (let item = type._start; item; item = item.right) visit(item);
        for (const item of type._map.values()) visit(item);
    };
    walk(root);
    return items;
}

function threadsOf(doc: Y.Doc): Json {
    return doc.getMap("threads").toJSON();
}

function validNewComment(comment: Json, userId: string) {
    return comment && typeof comment === "object" && typeof comment.id === "string" && comment.userId === userId
        && !comment.deletedAt && Array.isArray(comment.body) && stable(comment.body).length <= MAX_COMMENT_BYTES
        && Object.keys(comment.reactionsByUser ?? {}).length === 0;
}

function reactionsAllowed(before: Json = {}, after: Json = {}, userId: string) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (same(before[key], after[key])) continue;
        const reaction = after[key] ?? before[key];
        if (reaction?.userId !== userId || !key.startsWith(`${userId}-`)) return false;
        if (before[key] && after[key]) return false;
    }
    return true;
}

function commentChangeAllowed(before: Json, after: Json, userId: string) {
    if (!reactionsAllowed(before.reactionsByUser, after.reactionsByUser, userId)) return false;
    const strip = ({ reactionsByUser: _r, ...rest }: Json) => rest;
    if (same(strip(before), strip(after))) return true;
    if (before.userId !== userId || after.userId !== userId || before.deletedAt) return false;
    if (before.id !== after.id || before.createdAt !== after.createdAt) return false;
    if (after.deletedAt) return after.body == null;
    return Array.isArray(after.body) && stable(after.body).length <= MAX_COMMENT_BYTES;
}

function threadsAllowed(before: Json, after: Json, userId: string) {
    for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
        const prev = before[id];
        const next = after[id];
        if (same(prev, next)) continue;
        if (!next) {
            const comments: Json[] = prev.comments ?? [];
            if (!comments.every((comment) => comment.userId === userId || comment.deletedAt)) return false;
            continue;
        }
        if (typeof next !== "object" || next.id !== id || !Array.isArray(next.comments)) return false;
        if (!prev) {
            if (next.comments.length !== 1 || !validNewComment(next.comments[0], userId) || next.resolved) return false;
            continue;
        }
        if (prev.createdAt !== next.createdAt || !same(prev.metadata, next.metadata)) return false;
        if (!same(prev.resolvedBy, next.resolvedBy) && next.resolvedBy !== userId) return false;
        if (!prev.deletedAt && next.deletedAt && !next.comments.every((comment: Json) => comment.deletedAt)) return false;
        const old = new Map<string, Json>((prev.comments ?? []).map((comment: Json) => [comment.id, comment]));
        const seen = new Set<string>();
        let index = 0;
        const order = [...old.keys()];
        for (const comment of next.comments as Json[]) {
            if (!comment || seen.has(comment.id)) return false;
            seen.add(comment.id);
            const existing = old.get(comment.id);
            if (existing) {
                const at = order.indexOf(comment.id, index);
                if (at < 0 || !commentChangeAllowed(existing, comment, userId)) return false;
                index = at + 1;
            } else {
                if (!validNewComment(comment, userId)) return false;
                index = order.length;
            }
        }
        for (const [commentId, comment] of old) {
            if (!seen.has(commentId) && comment.userId !== userId) return false;
        }
    }
    return true;
}

function rootName(doc: Y.Doc, id: Y.ID): string | null {
    let item: any;
    try { item = Y.getItem(doc.store, id); } catch { return null; }
    while (item && item.parent) {
        const parent = item.parent;
        if (typeof parent === "string") return parent;
        if (parent._item) item = parent._item;
        else return Y.findRootTypeKey(parent);
    }
    return null;
}

/** Whether an update may change the comment threads. Errs on the side of checking. */
export function touchesThreads(doc: Y.Doc, update: Uint8Array): boolean {
    const decoded = Y.decodeUpdate(update);
    const local = new Map<string, string | null>();
    const resolve = (id: Y.ID) => local.has(`${id.client}:${id.clock}`) ? local.get(`${id.client}:${id.clock}`)! : rootName(doc, id);
    for (const struct of decoded.structs as any[]) {
        if (!(struct instanceof Y.Item)) continue;
        const item = struct as any;
        let root: string | null = null;
        if (typeof item.parent === "string") root = item.parent;
        else if (item.parent) root = resolve(item.parent);
        else if (item.origin) root = resolve(item.origin);
        else if (item.rightOrigin) root = resolve(item.rightOrigin);
        if (root === null || root === "threads") return true;
        local.set(`${item.id.client}:${item.id.clock}`, root);
        if (item.length > 1) local.set(`${item.id.client}:${item.id.clock + item.length - 1}`, root);
    }
    for (const [client, ranges] of decoded.ds.clients) {
        for (const range of ranges) {
            const root = resolve(Y.createID(client, range.clock));
            if (root === null || root === "threads") return true;
        }
    }
    return false;
}

/** Checks a collaborator's update against a copy of the document. */
export function updateAllowed(doc: Y.Doc, update: Uint8Array, userId: string, commentOnly: boolean): boolean {
    const copy = new Y.Doc();
    try {
        Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
        const beforeThreads = threadsOf(copy);
        const beforeBody = commentOnly ? stable(bodyShape(copy.getXmlFragment("default"))) : "";
        const beforeRoots = commentOnly ? stable(otherRoots(copy)) : "";
        Y.applyUpdate(copy, update);
        if (copy.store.pendingStructs || copy.store.pendingDs) return false;
        if (commentOnly) {
            if (stable(bodyShape(copy.getXmlFragment("default"))) !== beforeBody) return false;
            if (stable(otherRoots(copy)) !== beforeRoots) return false;
        }
        return threadsAllowed(beforeThreads, threadsOf(copy), userId);
    } catch {
        return false;
    } finally {
        copy.destroy();
    }
}

export type CommentActivity = {
    threadId: string;
    commentId: string;
    authorId: string;
    text: string;
    mentions: string[];
    participants: string[];
    isNew: boolean;
};

export function commentSnapshot(doc: Y.Doc): Json {
    return threadsOf(doc);
}

export function commentActivity(before: Json, after: Json): CommentActivity[] {
    const out: CommentActivity[] = [];
    for (const [threadId, thread] of Object.entries(after)) {
        const comments: Json[] = Array.isArray(thread?.comments) ? thread.comments : [];
        const previous = new Map<string, Json>(((before[threadId]?.comments ?? []) as Json[]).map((comment) => [comment.id, comment]));
        for (const comment of comments) {
            if (!comment || comment.deletedAt || !comment.body) continue;
            const old = previous.get(comment.id);
            if (old && same(old.body, comment.body)) continue;
            const known = new Set(old ? commentMentions(old.body) : []);
            const mentions = commentMentions(comment.body).filter((id) => !known.has(id));
            if (old && !mentions.length) continue;
            const participants = [...new Set(comments.filter((c) => c !== comment && !c.deletedAt).map((c) => String(c.userId)))];
            out.push({
                threadId, commentId: String(comment.id), authorId: String(comment.userId),
                text: commentText(comment.body), mentions, participants, isNew: !old,
            });
        }
    }
    return out;
}
