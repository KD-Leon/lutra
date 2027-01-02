import { toast } from "sonner";
import { getActiveAdapter } from "@/context/adapter-context";
import { apiUrl } from "@/lib/cloud-config";
import { MAX_IMAGE_BYTES, MAX_IMAGE_MB, mediaFilePath, mediaThumbnailUrl } from "@/lib/media-image";
import { t } from "@/i18n";

const HEIC = /^image\/hei[cf]$/;

function loadImage(file: File): Promise<HTMLImageElement | undefined> {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(undefined);
        };
        img.src = url;
    });
}

// The server cannot decode HEIC, so browsers that can convert it first.
async function convertHeic(file: File, img: HTMLImageElement): Promise<File> {
    const scale = Math.min(1, 2560 / img.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) throw new Error(t("errors.unsupportedImage"));
    return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" });
}

function uploadError(error: unknown): Error {
    const { status, detail } = (error ?? {}) as { status?: number; detail?: string };
    if (status === 415) return new Error(t("errors.unsupportedImage"));
    if (status === 413) return new Error(/quota/i.test(detail ?? "") ? t("errors.storageFull") : t("errors.imageTooLarge", { max: MAX_IMAGE_MB }));
    if (status === 429) return new Error(t("errors.uploadLimited"));
    if (status === 403 || status === 404) return new Error(t("errors.uploadDenied"));
    if (!status && error instanceof TypeError) return new RetryableUploadError(t("errors.uploadOffline"));
    if (status && status >= 500) return new RetryableUploadError(t("errors.uploadFailed"));
    return new Error(t("errors.uploadFailed"));
}

export class RetryableUploadError extends Error {}

export async function uploadImageFile(file: File, noteId: string, shareToken?: string, retry?: () => void): Promise<string> {
    if (!file.type.startsWith("image/")) {
        toast.error(t("errors.onlyImages"));
        throw new Error(t("errors.onlyImages"));
    }
    if (file.size > MAX_IMAGE_BYTES) {
        toast.error(t("errors.imageTooLarge", { max: MAX_IMAGE_MB }));
        throw new Error(t("errors.imageTooLarge", { max: MAX_IMAGE_MB }));
    }

    const adapter = getActiveAdapter();

    const promise = (async () => {
        const img = await loadImage(file);
        let upload = file;
        if (HEIC.test(file.type)) {
            if (!img) throw new Error(t("errors.unsupportedImage"));
            upload = await convertHeic(file, img);
        }
        const dimensions = img ? { width: img.naturalWidth, height: img.naturalHeight } : undefined;
        let src: string;
        if (adapter) {
            const media = await adapter.uploadMedia(upload, dimensions, noteId, shareToken).catch((e) => { throw uploadError(e); });
            src = mediaFilePath(media.id);
        } else {
            const form = new FormData();
            form.append("noteId", noteId);
            if (shareToken) form.append("share", shareToken);
            form.append("file", upload);
            if (dimensions) {
                form.append("width", String(dimensions.width));
                form.append("height", String(dimensions.height));
            }
            const res = await fetch(apiUrl("/api/media"), { method: "POST", body: form, credentials: "include" });
            if (!res.ok) throw uploadError({ status: res.status, detail: await res.text().catch(() => "") });
            const mediaId = ((await res.json()) as { id: string }).id;
            src = mediaFilePath(mediaId);
        }
        // Collaborators gain read access once the block referencing the upload syncs.
        if (shareToken) return src;
        return new Promise<string>((resolve) => {
            const preview = new Image();
            preview.onload = () => resolve(src);
            preview.onerror = () => resolve(src);
            preview.src = apiUrl(mediaThumbnailUrl(src));
        });
    })();

    toast.promise(promise, {
        loading: t("errors.uploadingImage"),
        success: t("errors.imageUploaded"),
        error: (e: unknown) => e instanceof RetryableUploadError && retry
            ? { message: e.message, action: { label: t("common.retry"), onClick: retry } }
            : { message: e instanceof Error ? e.message : t("errors.uploadFailed") },
    });

    return await promise;
}
