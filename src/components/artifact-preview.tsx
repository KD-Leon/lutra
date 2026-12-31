import { useMemo } from "react";
import { useT } from "@/i18n";
import { Dialog } from "./dialog";

function staticDocument(source: string) {
    const template = document.createElement("template");
    template.innerHTML = source;
    template.content.querySelectorAll("script, meta, link, base, iframe, frame, object, embed, template, noscript, foreignObject").forEach(node => node.remove());
    template.content.querySelectorAll("[href], [action], [formaction]").forEach(node => {
        node.removeAttribute("href");
        node.removeAttribute("action");
        node.removeAttribute("formaction");
    });
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"><style>html{color-scheme:light}</style>${template.innerHTML}`;
}

export function ArtifactPaper({ source, title }: { source: string; title: string }) {
    const html = useMemo(() => staticDocument(source), [source]);
    return <iframe key={html} title={title} sandbox="" referrerPolicy="no-referrer" srcDoc={html} className="block size-full border-0" />;
}

export function ArtifactPreview({ artifact, title, onClose }: {
    artifact: { source: string; trigger: HTMLElement } | null;
    title: string;
    onClose: () => void;
}) {
    const t = useT();
    const heading = title.trim() || t("editor.htmlPreview");
    return (
        <Dialog variant="preview" open={!!artifact} onClose={onClose} title={heading}
            onCloseAutoFocus={() => artifact?.trigger.focus({ preventScroll: true })}
            panelClassName="h-[92dvh] w-full max-w-6xl sm:h-[88dvh]">
            {artifact && <ArtifactPaper title={heading} source={artifact.source} />}
        </Dialog>
    );
}
