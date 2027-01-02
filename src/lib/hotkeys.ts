import { useEffect, useRef } from "react";

type Handler = (e: KeyboardEvent) => void;

type HotkeyDef = {
    key: string; // e.g. "n", "mod+k", "escape", "mod+shift+p"
    handler: Handler;
    allowInInput?: boolean;
    /** A shortcut of the page itself, paused while a dialog or menu is open. */
    page?: boolean;
    when?: (e: KeyboardEvent) => boolean;
};

const OVERLAYS = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]';

export function isControlFocused(): boolean {
    const el = document.activeElement;
    return !!el && el !== document.body && !!el.closest('button, a[href], summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="option"]');
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** True while an input method is composing, when Enter and Escape belong to it. Safari reports the confirming Enter only as key code 229. */
type CompositionKey = Pick<KeyboardEvent, "isComposing" | "keyCode">;
export function isImeComposing(e: CompositionKey | { nativeEvent: CompositionKey }): boolean {
    const event = "nativeEvent" in e ? e.nativeEvent : e;
    return event.isComposing || event.keyCode === 229;
}

function isInputFocused(): boolean {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if ((el as HTMLElement).isContentEditable) return true;
    // Novel/TipTap editor uses ProseMirror which is contenteditable
    if (el.closest(".ProseMirror")) return true;
    return false;
}

function matchesKey(e: KeyboardEvent, pattern: string): boolean {
    const parts = pattern.toLowerCase().split("+");
    const key = parts.pop()!;

    const needMod = parts.includes("mod");
    const needShift = parts.includes("shift");
    const needAlt = parts.includes("alt");

    const hasMod = isMac ? e.metaKey : e.ctrlKey;
    if (needMod !== hasMod) return false;
    if (needShift !== e.shiftKey) return false;
    if (needAlt !== e.altKey) return false;

    // Don't match if extra modifier keys are pressed (unless part of the pattern)
    if (!needMod && (e.metaKey || e.ctrlKey)) return false;

    return e.key.toLowerCase() === key || (needAlt && e.code === "Key" + key.toUpperCase());
}

export function useHotkeys(hotkeys: HotkeyDef[]) {
    const ref = useRef(hotkeys);
    ref.current = hotkeys;

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            // A focused overlay/select/dialog that handled this key calls
            // preventDefault (e.g. Radix Escape-to-close) — don't also trigger
            // page-level shortcuts like Escape-to-go-back.
            if (e.defaultPrevented || isImeComposing(e)) return;
            if (document.querySelector("[data-settings-dialog]")) return;
            for (const hk of ref.current) {
                if (matchesKey(e, hk.key)) {
                    if (!hk.allowInInput && isInputFocused()) continue;
                    if (hk.page && document.querySelector(OVERLAYS)) continue;
                    if (hk.when && !hk.when(e)) continue;
                    e.preventDefault();
                    e.stopPropagation();
                    hk.handler(e);
                    return;
                }
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, []);
}

export { isMac };
