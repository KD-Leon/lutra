import { artifactLabels } from "./labels";
import type { ArtifactFile } from "../lib/artifact";
import "./controls.css";

export function attachControls(shell: HTMLElement, file: ArtifactFile, title: string, language: string, canCopy: boolean) {
    const labels = artifactLabels(language);
    const frame = shell.querySelector("iframe")!;
    const toolbar = document.createElement("div");
    toolbar.className = "work-tools";
    const code = document.createElement("pre");
    code.className = "work-code";
    code.tabIndex = 0;
    code.hidden = true;
    shell.prepend(toolbar);
    shell.append(code);
    function button(label: string, action: () => void) {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = label;
        el.onclick = action;
        toolbar.append(el);
        return el;
    }
    const initial = frame.srcdoc;
    function icon(el: HTMLButtonElement, label: string, path: string) {
        el.title = label;
        el.setAttribute("aria-label", label);
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const line = document.createElementNS(svg.namespaceURI, "path");
        line.setAttribute("d", path);
        svg.append(line);
        const text = document.createElement("span");
        text.textContent = label;
        el.replaceChildren(svg, text);
    }
    let presenting = false;
    function display(mode: "source" | "preview" | "slides") {
        const reading = mode === "source";
        if (reading && !code.textContent) code.textContent = file.source;
        code.hidden = !reading;
        frame.hidden = reading;
        preview.setAttribute("aria-pressed", String(mode === "preview"));
        source.setAttribute("aria-pressed", String(reading));
        slides?.setAttribute("aria-pressed", String(mode === "slides"));
        if (!reading && presenting !== (mode === "slides")) {
            presenting = !presenting;
            frame.srcdoc = presenting ? initial.replace('data-slides="false"', 'data-slides="true"') : initial;
        }
        if (presenting && !reading) frame.focus();
    }
    const preview = button(labels.preview, () => display("preview"));
    const source = button(labels.source, () => display("source"));
    const slides = file.format === "md" ? button(labels.slides, () => display("slides")) : null;
    display("preview");
    const download = button(labels.download, () => {
        const link = document.createElement("a");
        const url = URL.createObjectURL(new Blob([file.source], { type: "text/plain;charset=utf-8" }));
        link.href = url;
        link.download = title.toLowerCase().endsWith("." + file.format) || (file.format === "md" && /\.markdown$/i.test(title)) ? title : title + "." + file.format;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    download.className = "work-download";
    icon(download, labels.download, "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4");
    if (canCopy) {
        const share = button(labels.share, async () => {
            try {
                await navigator.clipboard.writeText(location.href);
                icon(share, labels.copied, "M4 12l5 5L20 6");
                setTimeout(() => icon(share, labels.share, sharePath), 1600);
            } catch { window.prompt(labels.share, location.href); }
        });
        const sharePath = "M12 15V3m-5 5 5-5 5 5M6 11H4v10h16V11h-2";
        icon(share, labels.share, sharePath);
    }
    const full = button(labels.fullscreen, async () => {
        if (document.fullscreenElement === shell) await document.exitFullscreen();
        else if (shell.classList.contains("work-expanded")) shell.classList.remove("work-expanded");
        else {
            try { await shell.requestFullscreen(); } catch { shell.classList.add("work-expanded"); }
        }
        sync();
    });
    function sync() {
        const active = document.fullscreenElement === shell || shell.classList.contains("work-expanded");
        icon(full, active ? labels.exit : labels.fullscreen, active
            ? "M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5"
            : "M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5");
    }
    function escape(event: KeyboardEvent) {
        if (event.key === "Escape") { shell.classList.remove("work-expanded"); sync(); }
    }
    sync();
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("keydown", escape);
    return () => {
        toolbar.remove();
        code.remove();
        frame.hidden = false;
        shell.classList.remove("work-expanded");
        document.removeEventListener("fullscreenchange", sync);
        document.removeEventListener("keydown", escape);
    };
}
