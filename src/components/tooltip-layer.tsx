import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const OPEN_DELAY = 450;
const CLOSE_DELAY = 80;
const WARM_WINDOW = 400;

type Tip = { anchor: HTMLElement; text: string; keys?: string; instant: boolean };

/**
 * One shared tooltip for every `[data-tip]` control. Optional `data-tip-keys`
 * shows the shortcut. Moving between nearby controls skips the delay.
 */
export function TooltipLayer() {
    const [tip, setTip] = useState<Tip | null>(null);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let current: HTMLElement | null = null;
        let openTimer = 0;
        let closeTimer = 0;
        let closedAt = 0;
        let visible = false;

        const find = (target: EventTarget | null) =>
            target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;

        const hide = () => {
            window.clearTimeout(openTimer);
            window.clearTimeout(closeTimer);
            if (visible) closedAt = Date.now();
            visible = false;
            current = null;
            setTip(null);
        };

        const show = (anchor: HTMLElement, instant: boolean) => {
            const text = anchor.dataset.tip;
            if (!text || !anchor.isConnected) return;
            visible = true;
            setTip({ anchor, text, keys: anchor.dataset.tipKeys, instant });
        };

        const enter = (anchor: HTMLElement, immediate = false) => {
            window.clearTimeout(closeTimer);
            if (anchor === current) return;
            window.clearTimeout(openTimer);
            const warm = visible || Date.now() - closedAt < WARM_WINDOW;
            current = anchor;
            if (warm || immediate) show(anchor, warm);
            else openTimer = window.setTimeout(() => show(anchor, false), OPEN_DELAY);
        };

        const leave = () => {
            window.clearTimeout(openTimer);
            if (!visible) { current = null; return; }
            window.clearTimeout(closeTimer);
            closeTimer = window.setTimeout(hide, CLOSE_DELAY);
        };

        const onOver = (event: PointerEvent) => {
            if (event.pointerType !== "mouse") return;
            if (event.target instanceof Node && ref.current?.contains(event.target)) {
                window.clearTimeout(closeTimer);
                return;
            }
            const anchor = find(event.target);
            if (anchor) enter(anchor);
            else if (current) leave();
        };
        const onOut = (event: PointerEvent) => {
            if (!event.relatedTarget && current) leave();
        };
        const onFocus = (event: FocusEvent) => {
            const anchor = find(event.target);
            if (anchor?.matches(":focus-visible")) enter(anchor, true);
        };
        const onBlur = (event: FocusEvent) => {
            if (current && find(event.target) === current) hide();
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape" && current) hide();
        };

        document.addEventListener("pointerover", onOver);
        document.addEventListener("pointerout", onOut);
        document.addEventListener("pointerdown", hide, true);
        document.addEventListener("focusin", onFocus);
        document.addEventListener("focusout", onBlur);
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("scroll", hide, true);
        window.addEventListener("blur", hide);
        return () => {
            window.clearTimeout(openTimer);
            window.clearTimeout(closeTimer);
            document.removeEventListener("pointerover", onOver);
            document.removeEventListener("pointerout", onOut);
            document.removeEventListener("pointerdown", hide, true);
            document.removeEventListener("focusin", onFocus);
            document.removeEventListener("focusout", onBlur);
            window.removeEventListener("keydown", onKey, true);
            window.removeEventListener("scroll", hide, true);
            window.removeEventListener("blur", hide);
        };
    }, []);

    useLayoutEffect(() => {
        const el = ref.current;
        if (!tip || !el) return;
        const a = tip.anchor.getBoundingClientRect();
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        const below = a.top < h + 12;
        const x = Math.min(Math.max(6, a.left + a.width / 2 - w / 2), window.innerWidth - w - 6);
        const y = below ? a.bottom + 6 : a.top - h - 6;
        el.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
        el.style.transformOrigin = `${a.left + a.width / 2 - x}px ${below ? "top" : "bottom"}`;
    }, [tip]);

    if (!tip) return null;
    return createPortal(
        <div key={tip.text} ref={ref} className="ui-tip" aria-hidden="true" data-instant={tip.instant ? "" : undefined}>
            {tip.text}
            {tip.keys && <kbd>{tip.keys}</kbd>}
        </div>,
        document.body,
    );
}
