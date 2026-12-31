import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useAdapter } from "@/context/adapter-context";
import { useNotes } from "@/context/notes-context";
import { useT } from "@/i18n";

export function NoteIndex({ id, title, article, pinned, setPinned }: { id: string; title: string; article: React.RefObject<HTMLDivElement | null>; pinned: boolean; setPinned: (open: boolean) => void }) {
    const rail = useRef<HTMLDivElement>(null);
    const [hover, setHover] = useState(false);
    const [current, setCurrent] = useState(0);
    const open = pinned || hover;
    useEffect(() => {
        if (!open) return;
        function dismiss() { setHover(false); setPinned(false); }
        function outside(event: PointerEvent) {
            if (event.target instanceof Element && !rail.current?.contains(event.target) && !event.target.closest("[data-outline-trigger]")) dismiss();
        }
        function escape(event: KeyboardEvent) { if (event.key === "Escape") dismiss(); }
        document.addEventListener("pointerdown", outside);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("keydown", escape);
        };
    }, [open, setPinned]);
    const t = useT();
    const adapter = useAdapter();
    const { notes } = useNotes();
    const [ids, setIds] = useState<string[] | null>();
    const [blocks, setBlocks] = useState<HTMLElement[]>([]);
    useEffect(() => {
        const root = article.current;
        if (!root) return;
        let frame = 0;
        const refresh = () => {
            frame = 0;
            setBlocks(Array.from(root.querySelectorAll<HTMLElement>(".kern-blocknote .bn-block-content")));
        };
        const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(refresh); });
        observer.observe(root, { subtree: true, childList: true, characterData: true, attributeFilter: ["data-level", "data-content-type"] });
        refresh();
        return () => { observer.disconnect(); cancelAnimationFrame(frame); };
    }, [article]);
    const headings = useMemo(() => blocks.filter(block => block.dataset.contentType === "heading" && block.textContent?.trim()), [blocks]);
    useEffect(() => {
        if (!headings.length) return;
        const viewport = article.current?.closest<HTMLElement>("[data-workspace-scroll]");
        const scrollTarget = viewport ?? document;
        let frame = 0;
        function update() {
            frame = 0;
            const scroller = viewport ?? document.scrollingElement;
            if (scroller && scroller.scrollTop > 0 && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1) {
                setCurrent(headings.length - 1);
                return;
            }
            const threshold = (viewport?.getBoundingClientRect().top ?? 0) + Math.max(110, (viewport?.clientHeight ?? window.innerHeight) * 0.24);
            let low = 0, high = headings.length;
            while (low < high) {
                const mid = (low + high) >>> 1;
                if (headings[mid].getBoundingClientRect().top <= threshold) low = mid + 1;
                else high = mid;
            }
            setCurrent(Math.max(0, low - 1));
        }
        function schedule() { if (!frame) frame = requestAnimationFrame(update); }
        update();
        scrollTarget.addEventListener("scroll", schedule);
        window.addEventListener("resize", schedule);
        return () => {
            scrollTarget.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
            cancelAnimationFrame(frame);
        };
    }, [article, headings]);
    const names = new Set(blocks.flatMap(block => Array.from((block.textContent ?? "").matchAll(/\[\[([^\[\]\n]+)\]\]/g), match => match[1])));
    useEffect(() => {
        let active = true;
        if (!title || !adapter.backlinks) setIds([]);
        else adapter.backlinks(title).then(rows => { if (active) setIds(rows); }).catch(() => { if (active) setIds(null); });
        return () => { active = false; };
    }, [adapter, title]);
    const incoming = new Set(ids);
    const available = notes.filter(note => note.id !== id && note.kind !== "artifact");
    const linked = available.filter(note => names.has(note.title));
    const referring = available.filter(note => incoming.has(note.id));
    const start = Math.min(Math.max(0, current - 10), Math.max(0, headings.length - 22));
    const panel = useRef<HTMLElement>(null);
    const baseLevel = headings.reduce((level, node) => Math.min(level, Number(node.dataset.level) || 1), 3);
    useLayoutEffect(() => {
        const menu = panel.current;
        const active = menu?.querySelector<HTMLElement>('[aria-current="location"]');
        if (!menu || !active) return;
        const top = active.offsetTop - menu.scrollTop;
        if (top < 0 || top + active.offsetHeight > menu.clientHeight) {
            menu.scrollTop = active.offsetTop - (menu.clientHeight - active.offsetHeight) / 2;
        }
    }, [open, current, headings.length]);
    function close() { setPinned(false); setHover(false); }
    return <div ref={rail} className="relative mt-3 w-10 lg:mt-14" onPointerLeave={() => setHover(false)}>
        {!!headings.length && <button type="button" aria-label={t("sidebar.outline")} aria-expanded={open}
            className="hidden w-10 flex-col items-start gap-2.5 py-3 pl-3 text-[var(--color-ink)] lg:flex"
            onPointerEnter={event => { if (event.pointerType === "mouse") setHover(true); }} onClick={() => setPinned(!pinned)}>
            {headings.slice(start, start + 22).map((node, i) => <span key={i} className={`h-0.5 rounded-full bg-current transition-opacity motion-reduce:transition-none ${i + start === current ? "opacity-100" : "opacity-25"} ${node.dataset.level === "3" ? "w-2" : node.dataset.level === "2" ? "w-3" : "w-5"}`} />)}
        </button>}
        {open && <nav ref={panel} className="absolute left-2 top-0 max-h-[min(70dvh,36rem)] w-max min-w-32 max-w-[min(80vw,14rem)] xl:min-w-36 2xl:min-w-48 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-[var(--color-card)] px-2 py-3 text-sm text-[var(--color-ink-muted)] shadow-[var(--shadow-floating)] lg:left-full" onFocus={() => setPinned(true)}>
        {headings.map((node, i) => <button className="block w-full truncate rounded-md py-1 pr-3 text-left leading-5 transition-colors hover:bg-hover [&:not([aria-current]):hover]:text-[var(--color-ink)] aria-[current=location]:font-medium aria-[current=location]:text-blue-600 dark:aria-[current=location]:text-blue-400" aria-current={current === i ? "location" : undefined} key={i} title={node.textContent ?? ""} style={{ paddingInlineStart: 12 + ((Number(node.dataset.level) || 1) - baseLevel) * 14 }} onClick={() => {
            close();
            node.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
            setCurrent(i);
        }}>{node.textContent}</button>)}
        {([[t("sidebar.links"), linked], [t("sidebar.backlinks"), referring]] as const).map(([label, rows]) => rows.length > 0 && <section className="mt-4" key={label}>
            <h3 className="text-sm font-semibold">{label}</h3>
            {rows.map(note => <Link key={note.id} className="block truncate py-1.5 hover:underline" to={"/note/" + note.id}>{note.title}</Link>)}
        </section>)}
        {ids === undefined ? <progress /> : ids === null ? <p role="alert">{t("sidebar.failedAction")}</p> : !headings.length && !linked.length && !referring.length && <p>{t("sidebar.emptyIndex")}</p>}
        </nav>}
    </div>;
}
