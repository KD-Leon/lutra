import { toast } from "sonner";
import { getActiveAdapter } from "@/context/adapter-context";
import { apiUrl, WEB_API_URL } from "@/lib/cloud-config";
import { t } from "@/i18n";

const MAX_SIZE_MB = 50;

function getImageDimensions(file: File): Promise<{ width: number; height: number } | undefined> {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(undefined);
        };
        img.src = url;
    });
}

// Pure R2 image upload for BlockNote's `uploadFile` hook. Resolves to the display URL.
// Routes through the active adapter (never a bare same-origin fetch on mobile WebView,
// where origin differs and auth uses an X-Session-Token header).
export async function uploadImageFile(file: File, noteId: string, shareToken?: string): Promise<string> {
    if (!file.type.startsWith("image/")) {
        toast.error(t("errors.onlyImages"));
        throw new Error(t("errors.onlyImages"));
    }
    if (file.size / 1024 / 1024 > MAX_SIZE_MB) {
        toast.error(t("errors.imageTooLarge", { max: MAX_SIZE_MB }));
        throw new Error(t("errors.imageTooLarge", { max: MAX_SIZE_MB }));
    }

    const dimensions = await getImageDimensions(file);
    const adapter = getActiveAdapter();

    const promise = (async () => {
        let src: string;
        if (adapter) {
            const media = await adapter.uploadMedia(file, dimensions, noteId, shareToken);
            src = adapter.getMediaUrl(media.id);
        } else {
            const form = new FormData();
            form.append("noteId", noteId);
            if (shareToken) form.append("share", shareToken);
            form.append("file", file);
            if (dimensions) {
                form.append("width", String(dimensions.width));
                form.append("height", String(dimensions.height));
            }
            const res = await fetch(apiUrl("/api/media"), { method: "POST", body: form, credentials: "include" });
            if (!res.ok) throw new Error(await res.text().catch(() => "Upload failed"));
            const mediaId = ((await res.json()) as { id: string }).id;
            src = `${WEB_API_URL}/api/media/${mediaId}/file`;
        }
        // Collaborators gain read access once the block referencing the upload syncs.
        if (shareToken) return src;
        return new Promise<string>((resolve) => {
            const img = new Image();
            img.src = src;
            img.onload = () => resolve(src);
            img.onerror = () => resolve(src);
        });
    })();

    toast.promise(promise, {
        loading: t("errors.uploadingImage"),
        success: t("errors.imageUploaded"),
        error: (e) => (e instanceof Error ? e.message : t("errors.uploadFailed")),
    });

    return await promise;
}
