import type { WebSocket } from "ws";

export interface SocketMeta {
    storeId: string;
    noteId: string;
    permission: string;
    userId: string;
    shareToken?: string;
}

/** Registry of live WebSocket connections, isolated by owner store and note. */
export class SocketHub {
    private readonly sockets = new Map<WebSocket, SocketMeta>();

    add(ws: WebSocket, meta: SocketMeta) {
        this.sockets.set(ws, meta);
    }

    remove(ws: WebSocket) {
        this.sockets.delete(ws);
    }

    meta(ws: WebSocket): SocketMeta | undefined {
        return this.sockets.get(ws);
    }

    byNote(storeId: string, noteId: string): WebSocket[] {
        const out: WebSocket[] = [];
        for (const [ws, meta] of this.sockets) {
            if (meta.storeId === storeId && meta.noteId === noteId) out.push(ws);
        }
        return out;
    }

    byStore(storeId: string): WebSocket[] {
        const out: WebSocket[] = [];
        for (const [ws, meta] of this.sockets) {
            if (meta.storeId === storeId) out.push(ws);
        }
        return out;
    }

    all(): WebSocket[] {
        return [...this.sockets.keys()];
    }

    tags(ws: WebSocket): string[] {
        const meta = this.sockets.get(ws);
        return meta ? [meta.noteId, `perm:${meta.permission}`, `user:${meta.userId}`, `store:${meta.storeId}`] : [];
    }

    closeNote(storeId: string, noteId: string, code: number, reason: string) {
        for (const ws of this.byNote(storeId, noteId)) {
            try { ws.close(code, reason); } catch {}
        }
    }

    closeStore(storeId: string, code: number, reason: string) {
        for (const ws of this.byStore(storeId)) {
            try { ws.close(code, reason); } catch {}
        }
    }

    revokeUser(userId: string) {
        for (const [ws, meta] of this.sockets) {
            if (meta.userId !== userId) continue;
            meta.permission = "revoked";
            try { ws.close(1001, "password-reset"); } catch {}
        }
    }

    closeAll(code: number, reason: string) {
        for (const ws of this.all()) {
            try { ws.close(code, reason); } catch {}
        }
    }

    /** Tells a person's open workspaces that something changed for them. */
    notifyUser(userId: string, message: object) {
        const data = JSON.stringify(message);
        for (const [ws, meta] of this.sockets) {
            if (meta.userId !== userId || meta.storeId !== userId || meta.noteId !== "__events__") continue;
            try { ws.send(data); } catch {}
        }
    }

    /** Close a user's sockets on a note and mark them revoked so in-flight messages are dropped. */
    revokeUserNote(storeId: string, noteId: string, userId: string, code: number, reason: string) {
        for (const [ws, meta] of this.sockets) {
            if (meta.storeId === storeId && meta.noteId === noteId && meta.userId === userId) {
                meta.permission = "revoked";
                try { ws.close(code, reason); } catch {}
            }
        }
    }

    /** Close sockets that joined through a link token (the link itself was revoked). */
    revokeShareToken(storeId: string, noteId: string, token: string, code: number, reason: string) {
        for (const [ws, meta] of this.sockets) {
            if (meta.storeId === storeId && meta.noteId === noteId && meta.shareToken === token) {
                meta.permission = "revoked";
                try { ws.close(code, reason); } catch {}
            }
        }
    }
}
