import { useEffect } from "react";
import { useParams, useNavigate } from "react-router";
import { useT } from "@/i18n";
import { apiUrl } from "@/lib/cloud-config";

export function SharedResolvePage() {
    const t = useT();
    const { token } = useParams<{ token: string }>();
    const navigate = useNavigate();

    useEffect(() => {
        if (!token) return;
        fetch(apiUrl(`/api/shared/${encodeURIComponent(token)}`), {
            headers: { "Accept": "application/json" },
            credentials: "include",
        })
            .then((res) => res.ok ? res.json() : null)
            .then((data: any) => {
                if (data?.noteId) {
                    window.dispatchEvent(new Event("kern:shares-changed"));
                    navigate(`/note/${data.noteId}?share=${token}`, { replace: true });
                } else {
                    navigate("/", { replace: true });
                }
            })
            .catch(() => navigate("/", { replace: true }));
    }, [token, navigate]);

    return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--color-paper)]">
            <p className="text-sm text-[var(--color-ink-muted)]">{t("share.openingSharedNote")}</p>
        </div>
    );
}
