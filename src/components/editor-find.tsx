import { createExtension, type BlockNoteEditor } from "@blocknote/core";
import { yUndoPluginKey } from "y-prosemirror";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, X } from "lucide-react";
import { useT } from "@/i18n";
import { isImeComposing, useHotkeys } from "@/lib/hotkeys";
import { findText, replaceText, type TextRange } from "@/lib/editor-search";

const highlight = new PluginKey<DecorationSet>("documentFind");
export const FindHighlights = createExtension(() => ({
    key: "documentFind",
    prosemirrorPlugins: [new Plugin({
        key: highlight,
        state: {
            init: () => DecorationSet.empty,
            apply: (tr, current) => tr.getMeta(highlight) ?? current.map(tr.mapping, tr.doc),
        },
        props: { decorations: state => highlight.getState(state) },
    })],
}));

export function EditorFind({ editor, readOnly }: { editor: BlockNoteEditor; readOnly: boolean }) {
    const [panel, setPanel] = useState<{ replace: boolean; selection?: TextRange; initial: string }>();
    const open = useCallback((replace = false) => {
        const { doc, selection: { from, to } } = editor.prosemirrorState;
        const initial = to - from <= 120 ? doc.textBetween(from, to, "\n") : "";
        setPanel({ replace: replace && !readOnly, selection: from === to ? undefined : { from, to }, initial: initial.includes("\n") ? "" : initial });
    }, [editor, readOnly]);
    useEffect(() => {
        const show = () => open();
        window.addEventListener("lutra:find", show);
        return () => window.removeEventListener("lutra:find", show);
    }, [open]);
    useHotkeys([
        { key: "mod+f", page: true, allowInInput: true, handler: () => open() },
        { key: "mod+alt+f", page: true, allowInInput: true, handler: () => open(true) },
    ]);
    if (!panel) return null;
    return createPortal(<FindPanel editor={editor} readOnly={readOnly} panel={panel} close={() => {
        setPanel(undefined);
        editor.prosemirrorView.focus();
    }} />, document.body);
}

function FindPanel({ editor, readOnly, panel, close }: {
    editor: BlockNoteEditor; readOnly: boolean;
    panel: { replace: boolean; initial: string; selection?: TextRange }; close: () => void;
}) {
    const t = useT();
    const input = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState(panel.initial);
    const [draft, setDraft] = useState(panel.initial);
    const commitQuery = (value: string) => {
        setQuery(value);
        setIndex(0);
    };
    const [replacement, setReplacement] = useState("");
    const [expanded, setExpanded] = useState(panel.replace);
    const [matchCase, setMatchCase] = useState(false);
    const [limited, setLimited] = useState(false);
    const [range, setRange] = useState(panel.selection);
    const [index, setIndex] = useState(0);
    const [doc, setDoc] = useState(editor.prosemirrorState.doc);
    const matches = useMemo(() => findText(doc, query, { matchCase, ...(limited ? range : {}) }), [doc, query, matchCase, limited, range]);
    const active = index < matches.length ? index : 0;
    const canReplace = !readOnly && expanded;
    const step = (amount: number) => {
        if (matches.length) setIndex((active + amount + matches.length) % matches.length);
    };
    useLayoutEffect(() => {
        setExpanded(panel.replace);
        if (panel.initial) {
            setDraft(panel.initial);
            setQuery(panel.initial);
            setIndex(0);
        }
        setRange(panel.selection);
        setLimited(false);
        input.current?.select();
    }, [panel]);
    useEffect(() => editor.onChange((_, { tr }) => {
        setDoc(tr.doc);
        setRange(previous => previous && { from: tr.mapping.map(previous.from, -1), to: tr.mapping.map(previous.to, 1) });
    }, true), [editor]);
    useLayoutEffect(() => {
        const view = editor.prosemirrorView;
        if (view.state.doc !== doc) return;
        const first = Math.max(0, active - 100);
        const marks = matches.slice(first, active + 101).map(({ from, to }, i) => Decoration.inline(from, to, {
            class: active === first + i ? "note-match note-match-current" : "note-match",
        }));
        view.dispatch(view.state.tr.setMeta(highlight, DecorationSet.create(doc, marks)));
        view.dom.querySelector(".note-match-current")?.scrollIntoView({ block: "center", inline: "nearest" });
    }, [editor, matches, doc, active]);
    useLayoutEffect(() => {
        const view = editor.prosemirrorView;
        return () => { if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(highlight, DecorationSet.empty)); };
    }, [editor]);
    function replace(all: boolean) {
        const view = editor.prosemirrorView;
        if (draft !== query || !canReplace || !editor.isEditable || view.state.doc !== doc || !matches.length || view.composing) return;
        const targets = all ? matches : [matches[active]!];
        const tr = replaceText(view.state, targets, replacement);
        const next = targets[0]!.from + replacement.length;
        const history = yUndoPluginKey.getState(view.state)?.undoManager;
        history?.stopCapturing();
        view.dispatch(tr);
        history?.stopCapturing();
        const scope = limited && range ? { from: tr.mapping.map(range.from, -1), to: tr.mapping.map(range.to, 1) } : {};
        setIndex(all ? 0 : Math.max(0, findText(tr.doc, query, { matchCase, ...scope }).findIndex(hit => hit.from >= next)));
    }
    useHotkeys([{ key: "escape", allowInInput: true, page: true, handler: close }]);
    const toggle = t("editor.find.replace");
    const label = t("editor.find.title");
    return <section data-editor-find role="search" aria-label={label} className="fixed top-16 right-3 z-50 w-[min(25rem,calc(100vw-1.5rem))]" onKeyDown={event => {
        if (isImeComposing(event)) return;
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
        if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "text") {
            event.preventDefault();
            if (event.target === input.current) step(event.shiftKey ? -1 : 1);
            else replace(false);
        }
    }}>
        <div className="ui-menu">
            <div className="flex items-center gap-1 p-1">
                {!readOnly && <button className="ui-icon-btn" aria-label={toggle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                    {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </button>}
                <div className="min-w-0 flex-1"><input ref={input} className="ui-input" placeholder={label} aria-label={label} value={draft}
                    onCompositionEnd={event => commitQuery(event.currentTarget.value)}
                    onChange={event => {
                        setDraft(event.target.value);
                        if (!(event.nativeEvent instanceof InputEvent && event.nativeEvent.isComposing)) commitQuery(event.target.value);
                    }} /></div>
                <span role="status" className="px-1 text-xs tabular-nums text-[var(--color-ink-muted)]">{query && (matches.length ? (active + 1) + " / " + matches.length : t("editor.find.empty"))}</span>
                <button className="ui-icon-btn" disabled={!matches.length} aria-label={t("editor.find.previous")} onClick={() => step(-1)}><ArrowUp size={15} /></button>
                <button className="ui-icon-btn" disabled={!matches.length} aria-label={t("editor.find.next")} onClick={() => step(1)}><ArrowDown size={15} /></button>
                <button className="ui-icon-btn" aria-label={t("common.close")} onClick={close}><X size={15} /></button>
            </div>
            {canReplace && <div className="flex items-center gap-1 px-2 pb-1">
                <div className="min-w-0 flex-1"><input className="ui-input" aria-label={t("editor.find.with")} placeholder={t("editor.find.with")} value={replacement} onChange={e => setReplacement(e.target.value)} /></div>
                <button className="ui-btn ui-btn-sm" disabled={!matches.length} onClick={() => replace(false)}>{toggle}</button>
                <button className="ui-btn ui-btn-sm" disabled={!matches.length} onClick={() => replace(true)}>{t("editor.find.all")}</button>
            </div>}
            <div className="flex flex-wrap gap-4 px-3 py-1.5 text-xs text-[var(--color-ink-muted)]">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={matchCase} onChange={e => { setIndex(0); setMatchCase(e.target.checked); }} />{t("editor.find.case")}</label>
                {range && <label className="flex items-center gap-1.5"><input type="checkbox" checked={limited} onChange={e => { setIndex(0); setLimited(e.target.checked); }} />{t("editor.find.selection")}</label>}
            </div>
        </div>
    </section>;
}
