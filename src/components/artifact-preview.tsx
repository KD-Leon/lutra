import { useLayoutEffect, useMemo, useRef } from "react";
import { useLanguage, useT } from "@/i18n";
import { Dialog } from "./dialog";
import { blockedAttributes, blockedElements, staticDocument } from "@/lib/artifact";
import { artifactSandbox, artifactDocument } from "@/lib/artifact-document";
import type { ArtifactFile } from "@/lib/artifact";
import { attachControls } from "@/artifacts/controls";

function previewDocument(source: string) {
    const template = document.createElement("template");
    template.innerHTML = source;
    template.content.querySelectorAll(blockedElements.join(",")).forEach(node => node.remove());
    template.content.querySelectorAll("*").forEach(node => {
        for (const name of blockedAttributes) node.removeAttribute(name);
        node.removeAttribute("xlink:href");
        for (const name of node.getAttributeNames()) if (name.startsWith("on")) node.removeAttribute(name);
    });
    return staticDocument(template.innerHTML);
}

export function ArtifactPaper({ source, title }: { source: string; title: string }) {
    const html = useMemo(() => previewDocument(source), [source]);
    return <iframe key={html} title={title} sandbox="" referrerPolicy="no-referrer" srcDoc={html} className="block size-full border-0" />;
}

export function ArtifactViewer({ file, title, shared }: { file: ArtifactFile; title: string; shared: boolean }) {
    const language = useLanguage();
    const shell = useRef<HTMLDivElement>(null);
    const html = useMemo(() => artifactDocument(file, location.origin, language), [file, language]);
    useLayoutEffect(() => attachControls(shell.current!, file, title, language, shared), [file, title, language, shared]);
    return <div ref={shell} className="work-view h-full">
        <iframe title={title} sandbox={artifactSandbox} referrerPolicy="no-referrer" srcDoc={html} />
    </div>;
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
