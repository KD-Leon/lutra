import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router";
import { useT } from "@/i18n";
import { apiUrl } from "@/lib/cloud-config";

export function SharedResolvePage() {
    const t = useT();
    const { token } = useParams<{ token: string }>();
    const navigate = useNavigate();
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
                    navigate(`/note/${data.noteId}?share=${token}`, { replace: true });
                } else {
                    setFailure("invalid");
                }
            })
            .catch(() => { if (!controller.signal.aborted) setFailure("network"); });
        return () => controller.abort();
    }, [token, navigate]);

    return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--color-paper)]">
            {failure ? (
                <div className="text-center space-y-4 p-8 text-[var(--color-ink)]">
                    <h1 role="alert" className="font-serif text-xl">{failure === "invalid" ? t("errors.invalidShareLink") : t("editor.note.loadFailed")}</h1>
                    <div className="flex justify-center gap-4 text-sm">
                        {failure === "network" && <button onClick={() => navigate(0)}>{t("common.retry")}</button>}
                        <button onClick={() => navigate("/", { replace: true })}>{t("editor.note.goHome")}</button>
                    </div>
                </div>
            ) : <p className="text-sm text-[var(--color-ink-muted)]">{t("share.openingSharedNote")}</p>}
        </div>
    );
}
