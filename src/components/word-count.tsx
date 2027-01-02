import { useEffect, useState } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { useLanguage, useT } from "@/i18n";
import { countWords } from "@/lib/note-preview";

/** Word count of the open note, recomputed after typing pauses. */
export function WordCount({ editor }: { editor: BlockNoteEditor<any, any, any> }) {
    const t = useT();
    const language = useLanguage();
    const [stats, setStats] = useState({ words: 0, characters: 0, selected: 0 });

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const update = () => {
            const doc = editor.prosemirrorState.doc;
            const text = doc.textBetween(0, doc.content.size, "\n", "\n");
            const words = countWords(text);
            const characters = Array.from(text.replace(/\s/g, "")).length;
            setStats((prev) => prev.words === words && prev.characters === characters ? prev : { ...prev, words, characters });
        };
        update();
        const selection = () => {
            const { doc, selection: { from, to } } = editor.prosemirrorState;
            const selected = from === to ? 0 : countWords(doc.textBetween(from, to, "\n", "\n"));
            setStats(prev => prev.selected === selected ? prev : { ...prev, selected });
        };
        const offSelection = editor.onSelectionChange(selection);
        const off = editor.onChange(() => {
            clearTimeout(timer);
            timer = setTimeout(update, 400);
        });
        return () => { clearTimeout(timer); off?.(); offSelection(); };
    }, [editor]);

    if (!stats.words) return null;
    const format = new Intl.NumberFormat(language === "zh" ? "zh-CN" : "en-US");
    const words = format.format(stats.words);
    const detail = t("editor.wordCountTitle", { words, characters: format.format(stats.characters) });
    return (
        <span tabIndex={0} data-tip={detail} aria-label={detail}
            className="pointer-events-auto cursor-default rounded-md bg-[var(--color-card)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--color-ink-muted)]">
            {stats.selected ? t("editor.selectedCount", { selected: format.format(stats.selected), words }) : t("editor.wordCount", { words })}
        </span>
    );
}
