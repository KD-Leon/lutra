import type { BlockNoteEditor } from "@blocknote/core";
import { autoUpdate, flip, FloatingPortal, hide, offset, shift, size, useFloating } from "@floating-ui/react";
import { useEffect, useState } from "react";
import { ImageIcon } from "lucide-react";
import { useT } from "@/i18n";

const rowSelector = '.bn-toolbar-select [role="menuitem"], .bn-suggestion-menu [role="option"]';

function Sample({ kind, selection }: { kind: string; selection: string }) {
    const t = useT();
    const lines = selection.split("\n").filter(Boolean);
    const text = lines[0] || t("editor.previewSample");
    if (kind === "image") return <ImageIcon aria-hidden />;
    if (kind === "emoji") return <>🌿</>;
    if (kind === "divider") return <hr />;
    if (kind === "table") return <div className="kern-preview-grid" />;
    if (kind === "code_block") return <code>{lines[0] || 'let x = 42'}</code>;
    if (kind.endsWith("_list")) {
        const markers = kind === "numbered_list" ? ["1.", "2."] : kind === "check_list" ? ["☑", "☐"]
            : kind === "toggle_list" ? ["▾", "▸"] : ["•", "•"];
        return <div>{markers.slice(0, lines.length === 1 ? 1 : 2).map((marker, i) => <div className="kern-preview-line" key={i}>
            <span>{marker}</span><span>{lines[i] || t(i ? "editor.previewPhoto" : "editor.previewWalk")}</span>
        </div>)}</div>;
    }
    return <div>{kind.startsWith("toggle_") && "▸ "}{text}</div>;
}

export function BlockPreview({ editor }: { editor: BlockNoteEditor }) {
    const [row, setRow] = useState<HTMLElement | null>(null);
    const { refs, floatingStyles, middlewareData, isPositioned } = useFloating({
        elements: { reference: row }, placement: "right", strategy: "fixed",
        whileElementsMounted: autoUpdate,
        middleware: [offset(12), flip({ crossAxis: false }), shift({ padding: 8 }), hide(), size({
            apply({ availableWidth, rects, elements }) {
                elements.floating.toggleAttribute("data-clipped", availableWidth < rects.floating.width);
            },
        })],
    });
    useEffect(() => {
        const root = editor.domElement?.closest(".kern-bn-body");
        if (!root) return;
        const show = (event: Event) => {
            if (event.target instanceof Element) setRow(event.target.closest<HTMLElement>(rowSelector));
        };
        const leave = (event: Event) => {
            if (event.target instanceof Element && event.target.closest(rowSelector) &&
                (!(event instanceof MouseEvent) || !(event.relatedTarget instanceof Element) || !event.relatedTarget.closest(rowSelector))) setRow(null);
        };
        root.addEventListener("pointerover", show);
        root.addEventListener("pointerout", leave);
        root.addEventListener("focusin", show);
        return () => {
            root.removeEventListener("pointerover", show);
            root.removeEventListener("pointerout", leave);
            root.removeEventListener("focusin", show);
        };
    }, [editor]);
    useEffect(() => {
        const root = editor.domElement?.closest(".kern-bn-body");
        if (!root) return;
        const observer = new MutationObserver(records => {
            if (row && (!row.isConnected || row.textContent !== label)) setRow(null);
            for (const { target } of records) {
                if (target instanceof HTMLElement && target.matches('.bn-suggestion-menu-item[aria-selected="true"]')) setRow(target);
            }
        });
        const label = row?.textContent;
        observer.observe(root, { subtree: true, childList: !!row, characterData: !!row, attributeFilter: ["aria-selected"] });
        return () => observer.disconnect();
    }, [editor, row]);
    if (!row?.isConnected) return null;
    const title = (row.querySelector(".bn-mt-suggestion-menu-item-title, .mantine-Menu-itemLabel") ?? row).textContent?.trim();
    const match = Object.entries(editor.dictionary.slash_menu).find(([, item]) => item.title === title);
    if (!match) return null;
    const [kind, item] = match;
    const { doc, selection } = editor.prosemirrorState;
    const text = doc.textBetween(selection.from, Math.min(selection.from + 100, selection.to), "\n", "\n");
    return <FloatingPortal><aside aria-hidden="true" className="kern-block-preview" ref={refs.setFloating}
        style={{ ...floatingStyles, visibility: !isPositioned || middlewareData.hide?.referenceHidden ? "hidden" : "visible" }}>
        <div className="kern-block-sample" data-kind={kind}><Sample kind={kind} selection={text} /></div>
        <div>{item.subtext || title}</div>
    </aside></FloatingPortal>;
}
