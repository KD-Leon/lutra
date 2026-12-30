import {
    BasicTextStyleButton, BlockTypeSelect, FormattingToolbar, getFormattingToolbarItems,
    NestBlockButton, TextAlignButton, UnnestBlockButton, useUIMode, type FormattingToolbarProps,
} from "@blocknote/react";
import { flip, offset, shift, type Middleware, type UseFloatingOptions } from "@floating-ui/react";

// A multi-block range also includes full-width wrappers between its endpoints.
function selectedTextBounds(range: Range) {
    const root = range.commonAncestorContainer;
    if (root.nodeType === Node.TEXT_NODE) return range.getBoundingClientRect();
    const part = range.cloneRange();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, node => {
        if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
        return node.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    });
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        part.selectNodeContents(node);
        if (node === range.startContainer) part.setStart(node, range.startOffset);
        if (node === range.endContainer) part.setEnd(node, range.endOffset);
        const rect = part.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
    }
    return left < right ? new DOMRect(left, top, right - left, bottom - top) : range.getBoundingClientRect();
}

const selectionBounds: Middleware = {
    name: "selectionBounds",
    async fn({ elements, middlewareData, platform, strategy }) {
        if (middlewareData.selectionBounds) return {};
        const selection = elements.floating.ownerDocument.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return {};
        const range = selection.getRangeAt(0);
        const context = "contextElement" in elements.reference ? elements.reference.contextElement : undefined;
        if (!context?.contains(range.commonAncestorContainer)) return {};
        const bounds = selectedTextBounds(range);
        if (!bounds.width || !bounds.height) return {};
        const rects = await platform.getElementRects({
            reference: { contextElement: context, getBoundingClientRect: () => bounds },
            floating: elements.floating,
            strategy,
        });
        return { data: { measured: true }, reset: { rects } };
    },
};

export const selectionPosition = {
    placement: "right",
    middleware: [
        selectionBounds,
        offset(8),
        flip({ fallbackPlacements: ["left", "bottom", "top"], crossAxis: false, padding: 12 }),
        shift({ padding: 12, crossAxis: true }),
    ],
} satisfies UseFloatingOptions;

export function SelectionToolbar({ blockTypeSelectItems }: FormattingToolbarProps) {
    if (useUIMode() === "mobile") return <FormattingToolbar blockTypeSelectItems={blockTypeSelectItems} />;
    type Items = ReturnType<typeof getFormattingToolbarItems>;
    const groups: Record<"block" | "style" | "layout" | "actions", Items> = { block: [], style: [], layout: [], actions: [] };
    for (const item of getFormattingToolbarItems(blockTypeSelectItems)) {
        if (item.type === BlockTypeSelect) groups.block.push(item);
        else if (item.type === BasicTextStyleButton) groups.style.push(item);
        else if ([TextAlignButton, NestBlockButton, UnnestBlockButton].includes(item.type)) groups.layout.push(item);
        else groups.actions.push(item);
    }
    return (
        <FormattingToolbar>
            {Object.entries(groups).map(([name, items]) => (
                <div className="kern-selection-row" data-group={name} key={name}>{items}</div>
            ))}
        </FormattingToolbar>
    );
}
