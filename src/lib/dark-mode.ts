import { useState, useEffect, useSyncExternalStore } from "react";

export type ThemeMode = "system" | "light" | "dark";

const KEY = "theme";
const listeners = new Set<() => void>();
const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");

function readTheme(): ThemeMode {
    try {
        const stored = localStorage.getItem(KEY);
        return stored === "dark" || stored === "light" ? stored : "system";
    } catch {
        return "system";
    }
}

let mode: ThemeMode = typeof window === "undefined" ? "system" : readTheme();

function apply() {
    const dark = mode === "dark" || (mode === "system" && systemDark().matches);
    document.documentElement.classList.toggle("dark", dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#141517" : "#F0F2F3");
    for (const listener of listeners) listener();
}

export function initTheme() {
    apply();
    systemDark().addEventListener("change", () => { if (mode === "system") apply(); });
    window.addEventListener("storage", (event) => {
        if (event.key !== KEY && event.key !== null) return;
        mode = readTheme();
        apply();
    });
}

export function setTheme(next: ThemeMode) {
    mode = next;
    try {
        if (next === "system") localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next);
    } catch {}
    apply();
}

export function toggleDarkMode() {
    const dark = !document.documentElement.classList.contains("dark");
    // Switching back to what the system uses follows the system again.
    setTheme(dark === systemDark().matches ? "system" : dark ? "dark" : "light");
}

export function useThemeMode() {
    return useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }, () => mode);
}

export function useIsDark() {
    const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
    useEffect(() => {
        const sync = () => setDark(document.documentElement.classList.contains("dark"));
        sync();
        const observer = new MutationObserver(sync);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
        return () => observer.disconnect();
    }, []);
    return dark;
}
