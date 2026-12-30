import { BlockNoteSchema, createToggleFrame, defaultBlockSpecs, defaultToggledState } from "@blocknote/core";
import { WEB_API_URL } from "@/lib/cloud-config";
import { mediaThumbnailUrl, resolveMediaUrl } from "@/lib/media-image";
import { codeBlockSpec } from "./code-block";

const image = defaultBlockSpecs.image;

const previewImage: typeof image = {
    ...image,
    implementation: {
        ...image.implementation,
        render(block, editor) {
            const url = resolveMediaUrl(block.props.url, WEB_API_URL);
            const preview = mediaThumbnailUrl(url);
            const visible = preview === block.props.url ? block : { ...block, props: { ...block.props, url: preview } };
            const view = image.implementation.render!.call(this, visible, editor);
            const img = view.dom.querySelector("img");
            if (img) {
                img.decoding = "async";
                if (preview !== url) img.addEventListener("error", () => { img.src = url; }, { once: true });
                if (!block.props.previewWidth) {
                    const wrapper = img.closest<HTMLElement>(".bn-file-block-content-wrapper");
                    img.addEventListener("load", () => {
                        if (wrapper?.style.width !== "fit-content") return;
                        const scale = Math.min(1, 420 / img.naturalWidth, 480 / img.naturalHeight);
                        wrapper.style.width = Math.max(1, Math.round(img.naturalWidth * scale)) + "px";
                    }, { once: true });
                }
            }
            return view;
        },
    },
};

export function createEditorSchema(noteId: string) {
    const scoped = ({ id }: { id: string }) => ({ id: noteId + ":" + id });
    const state: typeof defaultToggledState = {
        get: block => defaultToggledState.get(scoped(block)),
        set: (block, open) => defaultToggledState.set(scoped(block), open),
    };
    const { heading, toggleListItem } = defaultBlockSpecs;
    const toggle: typeof toggleListItem = {
        ...toggleListItem,
        implementation: {
            ...toggleListItem.implementation,
            renderFrame: (block, editor) => createToggleFrame(block, editor, state),
            experimental_keyboard(block) {
                const keyboard = toggleListItem.implementation.experimental_keyboard;
                return typeof keyboard === "function" ? keyboard({ ...block, ...scoped(block) }) : keyboard ?? {};
            },
        },
    };
    const title: typeof heading = {
        ...heading,
        implementation: {
            ...heading.implementation,
            renderFrame(block, editor) {
                if (!block.props.isToggleable) return;
                const frame = createToggleFrame(block, editor, state);
                return { ...frame, update: next => !!next.props.isToggleable && frame.update(next) };
            },
            experimental_keyboard(block) {
                const keyboard = heading.implementation.experimental_keyboard;
                return typeof keyboard === "function" ? keyboard({ ...block, ...scoped(block) }) : keyboard ?? {};
            },
        },
    };
    return BlockNoteSchema.create({
        blockSpecs: { ...defaultBlockSpecs, heading: title, toggleListItem: toggle, image: previewImage, codeBlock: codeBlockSpec },
    });
}

// Only images can be uploaded; the other file blocks stay in the schema for older notes.
export const UNSUPPORTED_FILE_BLOCKS = new Set(["video", "audio", "file"]);
