import { documentCacheName, rememberDocumentCache, setDocumentUnsynced, unsyncedDocuments } from "./account-cache";
import type { SyncState } from "./note-flush";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { IndexeddbPersistence } from "y-indexeddb";
import { WEB_API_URL } from "./cloud-config";

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

export class KernProvider {
    doc: Y.Doc;
    awareness: awarenessProtocol.Awareness;
    persistence: IndexeddbPersistence | null;
    private ws: WebSocket | null = null;
    connected = false;
    destroyed = false;
    synced = false;
    private pendingUpdates: Uint8Array[] = [];
    private composing: Uint8Array[] | null = null;
    private incoming: Uint8Array[] = [];

    beginComposition() {
        this.composing ??= [];
        clearTimeout(this.ackTimer);
    }

    endComposition() {
        const edits = this.composing;
        this.composing = null;
        const incoming = this.incoming;
        this.incoming = [];
        if (!edits || this.destroyed || this.reset || this.revoked) return;
        if (edits.length) {
            const update = Y.mergeUpdates(edits);
            if (this.connected) this.sendUpdate(update);
            else this.pendingUpdates.push(update);
        }
        if (incoming.length && this.ws && this.ws.readyState === WebSocket.OPEN) {
            for (const data of incoming) this.receiveSync(decoding.createDecoder(data), this.ws);
        }
        if (this.synced && this.unsynced) this.scheduleAck();
    }
    private reconnectDelay = 1000;
    private failedConnects = 0;
    private syncResolve: (() => void) | null = null;
    readonly whenSynced: Promise<void>;

    private shareToken: string | undefined;
    private readonly shared: boolean;
    private offlineOnly: boolean;
    private onContentReset: (() => void) | undefined;
    private onAccessRevoked: (() => void) | undefined;
    // Set once the server evicts this doc (close 4000). The local doc is now
    // stale relative to the server; no more sends, and the editor must remount
    // off fresh server state instead of pushing this doc's history back.
    reset = false;
    revoked = false;
    private readonly cacheOwner: string;
    private unsynced = false;
    private interrupted = false;
    private listeners = new Set<() => void>();
    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };
    syncState = (): SyncState => this.interrupted ? "interrupted"
        : this.unsynced || !this.synced ? "pending" : "confirmed";

    private notifySync(interrupted: boolean) {
        this.interrupted = interrupted;
        this.listeners.forEach(listener => listener());
    }

    private edits = 0;
    private ackTimer: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private noteId: string,
        doc: Y.Doc,
        options?: { connect?: boolean; shared?: boolean; shareToken?: string; cacheOwner?: string; onContentReset?: () => void; onAccessRevoked?: () => void }
    ) {
        this.doc = doc;
        this.awareness = new awarenessProtocol.Awareness(doc);
        this.offlineOnly = options?.connect === false;
        this.shareToken = options?.shareToken;
        this.shared = !!options?.shared || !!this.shareToken;
        this.onContentReset = options?.onContentReset;
        this.onAccessRevoked = options?.onAccessRevoked;
        this.whenSynced = new Promise(resolve => { this.syncResolve = resolve; });

        this.cacheOwner = this.shared ? "" : options?.cacheOwner ?? "";
        this.persistence = this.cacheOwner ? new IndexeddbPersistence(documentCacheName(this.cacheOwner, noteId), doc) : null;
        if (this.cacheOwner) {
            rememberDocumentCache(this.cacheOwner, noteId);
            this.unsynced = unsyncedDocuments(this.cacheOwner).includes(noteId);
        }

        this.doc.on("update", (update: Uint8Array, origin: any) => {
            if (origin === this || this.reset) return;
            if (this.cacheOwner && origin !== this.persistence) {
                this.edits++;
                this.markUnsynced(true);
                if (this.synced && !this.composing) this.scheduleAck();
            }
            if (this.composing) {
                this.composing.push(update);
                return;
            }
            if (this.connected) {
                this.sendUpdate(update);
            } else {
                // Queue updates while offline — they'll sync on reconnect
                this.pendingUpdates.push(update);
            }
        });

        this.awareness.on("update", ({ added, updated, removed }: any, origin: any) => {
            // Ignore updates we just applied from the server, otherwise every
            // remote awareness message would be echoed back forever.
            if (origin === this || this.reset) return;
            const changed = added.concat(updated).concat(removed);
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, MSG_AWARENESS);
            encoding.writeVarUint8Array(
                encoder,
                awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed)
            );
            this.broadcastMessage(encoding.toUint8Array(encoder));
        });

        if (options?.connect !== false) this.connect();
    }

    connect() {
        if (this.destroyed || this.connected || this.ws || this.revoked || this.reset) return;
        this.offlineOnly = false;
        let wsUrl: string;
        const serverUrl = WEB_API_URL;
        if (serverUrl) {
            let wsOrigin: string;
            try {
                const parsed = new URL(serverUrl);
                wsOrigin = `${parsed.protocol === "https:" ? "wss:" : "ws:"}//${parsed.host}`;
            } catch {
                wsOrigin = `${serverUrl.startsWith("https") ? "wss:" : "ws:"}//${serverUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
            }
            wsUrl = `${wsOrigin}/api/sync?noteId=${this.noteId}`;
        } else {
            const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
            wsUrl = `${proto}//${window.location.host}/api/sync?noteId=${this.noteId}`;
        }
        if (this.shareToken) wsUrl += `&share=${encodeURIComponent(this.shareToken)}`;
        else if (this.shared) wsUrl += "&shared=1";
        const ws = new WebSocket(wsUrl);
        ws.binaryType = "arraybuffer";
        this.ws = ws;
        this.notifySync(false);

        ws.onopen = () => {
            this.connected = true;
            this.reconnectDelay = 1000;
            this.failedConnects = 0;

            // Sync step 1 — tells server what we have, server sends what we're missing
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, MSG_SYNC);
            syncProtocol.writeSyncStep1(encoder, this.doc);
            ws.send(encoding.toUint8Array(encoder));

            // Flush any updates queued while offline. Swap the array first —
            // if the socket dies mid-flush, sendUpdate re-queues into the new
            // array instead of being cleared away below.
            const queued = this.pendingUpdates;
            this.pendingUpdates = [];
            for (const update of queued) {
                this.sendUpdate(update);
            }

            // Send awareness
            if (this.awareness.getLocalState() !== null) {
                const ae = encoding.createEncoder();
                encoding.writeVarUint(ae, MSG_AWARENESS);
                encoding.writeVarUint8Array(
                    ae,
                    awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID])
                );
                ws.send(encoding.toUint8Array(ae));
            }
        };

        ws.onmessage = (event) => {
            // The DO's broadcastJson (note-updated / note-deleted / media-*) sends
            // JSON *string* frames to every owner socket, including this editor
            // one. They're not part of the binary CRDT protocol — feeding them to
            // the yjs decoder throws "Unexpected end of array". The notes list
            // handles those via subscribeToNoteEvents; here we just ignore them.
            if (typeof event.data === "string") return;
            const data = new Uint8Array(event.data);
            const decoder = decoding.createDecoder(data);
            const msgType = decoding.readVarUint(decoder);

            if (msgType === MSG_SYNC) {
                // A remote edit may replace the IME's DOM range before confirmation.
                if (this.composing) this.incoming.push(data.subarray(decoder.pos));
                else this.receiveSync(decoder, ws);
            } else if (msgType === MSG_AWARENESS) {
                const update = decoding.readVarUint8Array(decoder);
                awarenessProtocol.applyAwarenessUpdate(this.awareness, update, this);
            }
        };

        ws.onclose = (event) => {
            this.incoming = [];
            const wasConnected = this.connected;
            this.ws = null;
            this.connected = false;
            this.synced = false;
            this.notifySync(true);
            if (this.destroyed) return;
            if (event.code === 4000) {
                // Server reset this note's content (restore/
                // delete on another client). Our doc is now stale — stop all
                // sends and tell the editor to remount off fresh server state.
                // Without this, the next keystroke would push this stale doc's
                // full history back and clobber the reset.
                this.reset = true;
                this.pendingUpdates = [];
                this.markUnsynced(false);
                try { this.onContentReset?.(); } catch {}
                return;
            }
            if (event.code === 4403) {
                // The share that granted access was revoked. Do not reconnect:
                // every retry would be rejected and the editor must stop
                // pretending it can still save.
                this.reset = true;
                this.revoked = true;
                this.markUnsynced(false);
                this.pendingUpdates = [];
                try { this.onAccessRevoked?.(); } catch {}
                return;
            }
            if (!wasConnected) {
                // Connection refused before opening — with a dead session the
                // server 401s the upgrade and this loops forever in silence.
                // After a few failures, ask the auth layer to recover the
                // session; keep backing off and retrying regardless.
                this.failedConnects++;
                if (this.failedConnects === 3) {
                    try { window.dispatchEvent(new CustomEvent("kern:auth-expired")); } catch {}
                }
            }
            this.reconnectDelay = Math.min((this.reconnectDelay || 1000) * 2, 30000);
            setTimeout(() => this.connect(), this.reconnectDelay);
        };

        ws.onerror = () => {
            console.warn("[kern] WebSocket error for note", this.noteId);
            this.connected = false;
            ws.close();
        };
    }

    private receiveSync(decoder: decoding.Decoder, ws: WebSocket) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        const syncType = syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
        if (encoding.length(encoder) > 1) ws.send(encoding.toUint8Array(encoder));
        if (syncType === syncProtocol.messageYjsSyncStep2 && !this.synced) {
            this.synced = true;
            this.notifySync(false);
            if (this.unsynced) this.scheduleAck(0);
            this.syncResolve?.();
            this.syncResolve = null;
        }
    }

    private sendUpdate(update: Uint8Array) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            // Socket mid-close/opening — queue instead of dropping so the edit
            // reaches the server on reconnect even before syncStep1 completes.
            this.pendingUpdates.push(update);
            return;
        }
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        syncProtocol.writeUpdate(encoder, update);
        this.ws.send(encoding.toUint8Array(encoder));
    }

    // Ordered on the same socket as the edits, unlike a parallel HTTP save.
    async flush() {
        const ws = this.ws;
        if (this.composing || !this.connected || !this.synced || this.reset || ws?.readyState !== WebSocket.OPEN) {
            throw Object.assign(new Error("Note not synced"), { status: 409 });
        }
        const request = `flush:${crypto.randomUUID()}`;
        const edits = this.edits;
        await new Promise<void>((resolve, reject) => {
            const controller = new AbortController();
            const finish = (ok: boolean) => {
                controller.abort();
                clearTimeout(timer);
                if (ok) resolve();
                else reject(Object.assign(new Error("Note sync interrupted"), { status: 409 }));
            };
            const timer = setTimeout(() => finish(false), 5000);
            ws.addEventListener("message", event => {
                if (event.data === request) finish(true);
            }, { signal: controller.signal });
            ws.addEventListener("close", () => finish(false), { signal: controller.signal });
            ws.send(request);
        });
        if (edits === this.edits) {
            this.markUnsynced(false);
            if (this.interrupted) this.notifySync(false);
        }
    }

    private markUnsynced(unsynced: boolean) {
        if (!this.cacheOwner || this.unsynced === unsynced) return;
        this.unsynced = unsynced;
        this.notifySync(false);
        setDocumentUnsynced(this.cacheOwner, this.noteId, unsynced);
    }

    private scheduleAck(delay = 1000) {
        clearTimeout(this.ackTimer);
        this.ackTimer = setTimeout(() => {
            if (!this.destroyed && this.unsynced) void this.flush().catch(() => {
                if (this.unsynced && !this.destroyed) this.notifySync(true);
            });
        }, delay);
    }

    private broadcastMessage(data: Uint8Array) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.ws.send(data);
    }

    destroy() {
        this.destroyed = true;
        this.incoming = [];
        this.composing = null;
        clearTimeout(this.ackTimer);
        this.awareness.destroy();
        this.persistence?.destroy();
        this.ws?.close();
        this.ws = null;
    }
}

/** Pushes edits left in the local cache to the server. */
export async function syncCachedDocuments(userId: string, timeoutMs = 4000) {
    const pending = unsyncedDocuments(userId);
    await Promise.all(pending.map(async (noteId) => {
        const doc = new Y.Doc();
        let gone: () => void = () => {};
        const removed = new Promise<void>((resolve) => { gone = resolve; });
        const provider = new KernProvider(noteId, doc, {
            cacheOwner: userId, connect: false,
            onAccessRevoked: () => { setDocumentUnsynced(userId, noteId, false); gone(); },
        });
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                removed,
                (async () => {
                    await provider.persistence?.whenSynced;
                    provider.connect();
                    await provider.whenSynced;
                    await provider.flush();
                })(),
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Sync timed out")), timeoutMs); }),
            ]);
        } catch {
            // The cached copy stays until it can be synced.
        } finally {
            clearTimeout(timer);
            provider.destroy();
            doc.destroy();
        }
    }));
}
