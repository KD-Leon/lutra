import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router";
import { useT } from "@/i18n";
import { apiUrl } from "@/lib/cloud-config";
import { NoteWorkspace } from "./note";

export function SharedResolvePage() {
    const { token } = useParams<{ token: string }>();
    return <SharedDocument key={token} token={token} />;
}

function SharedDocument({ token }: { token?: string }) {
    const t = useT();
    const navigate = useNavigate();
    const [noteId, setNoteId] = useState<string>();
    const [failure, setFailure] = useState<"invalid" | "network" | null>(null);

    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        setFailure(null);
        fetch(apiUrl(`/api/shared/${encodeURIComponent(token)}`), {
            signal: controller.signal,
            headers: { "Accept": "application/json" },
            credentials: "include",
        })
            .then((res) => {
                if (res.status === 404 || res.status === 403) return null;
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then((data: { noteId?: string } | null) => {
                if (controller.signal.aborted) return;
                if (data?.noteId) {
                    window.dispatchEvent(new Event("kern:shares-changed"));
                    setNoteId(data.noteId);
                } else {
                    setFailure("invalid");
                }
            })
            .catch(() => { if (!controller.signal.aborted) setFailure("network"); });
        return () => controller.abort();
    }, [token, navigate]);

    if (noteId && token) {
        return (
            <main className="h-dvh overflow-y-auto bg-[var(--color-card)]">
                <NoteWorkspace id={noteId} shared shareToken={token} />
            </main>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--color-paper)]">
            {failure ? (
                <div className="text-center space-y-4 p-8 text-[var(--color-ink)]">
                    <h1 role="alert" className="font-serif text-xl">{failure === "invalid" ? t("errors.invalidShareLink") : t("editor.note.loadFailed")}</h1>
                    <div className="flex justify-center gap-4 text-sm">
                        <button onClick={() => navigate("/")}>{t("editor.note.goHome")}</button>
                        {failure === "network" && <button onClick={() => navigate(0)}>{t("common.retry")}</button>}
                    </div>
                </div>
            ) : <p role="status" className="text-sm text-[var(--color-ink-muted)]">{t("share.openingSharedNote")}</p>}
        </div>
    );
}
