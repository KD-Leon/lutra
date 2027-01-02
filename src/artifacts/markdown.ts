import { Marked, type Token } from "marked";
import katex from "marked-katex-extension";
import purify from "dompurify";
import "katex/dist/katex.min.css";
import "./markdown.css";
import { artifactLabels } from "./labels";
import type { ArtifactFile } from "../lib/artifact";

const labels = artifactLabels(document.documentElement.lang);
const root = document.getElementById("root")!;
const { source }: ArtifactFile = JSON.parse(document.getElementById("source")!.textContent!);
const slides = document.body.dataset.slides === "true";
const parser = new Marked(katex({ throwOnError: false, trust: false, nonStandard: true, maxSize: 20 }));
const runtime = document.currentScript as HTMLScriptElement;
let diagrams: Promise<void> | undefined;

function render(page: Token[]) {
    const fragment = purify.sanitize(parser.parser(page), { RETURN_DOM_FRAGMENT: true, SANITIZE_NAMED_PROPS: true });
    if (!fragment) throw new Error(labels.error);
    root.replaceChildren(fragment);
    root.querySelectorAll("a").forEach(link => {
        if (!link.getAttribute("href")?.startsWith("#")) link.removeAttribute("href");
    });
    root.scrollTop = 0;
    if (!root.querySelector("code.language-mermaid")) return;
    diagrams ??= new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.nonce = runtime.nonce;
        script.src = new URL("diagram.js", runtime.src).href;
        script.onload = () => resolve();
        script.onerror = reject;
        document.body.append(script);
    });
    diagrams.then(() => document.dispatchEvent(new Event("render-diagrams"))).catch(() => {
        root.prepend(labels.diagram);
    });
}

function present() {
    const pages: Token[][] = [[]];
    for (const token of parser.lexer(source)) {
        if (slides && token.type === "hr") {
            if (pages.at(-1)!.length) pages.push([]);
        } else if (token.type !== "space") pages.at(-1)!.push(token);
    }
    if (pages.length > 1 && !pages.at(-1)!.length) pages.pop();
    render(pages[0]);
    if (!slides) return;
    const nav = document.createElement("nav");
    const count = document.createElement("output");
    const prev = document.createElement("button");
    const next = document.createElement("button");
    prev.textContent = labels.previous;
    next.textContent = labels.next;
    let index = 0;
    function move(delta: number) {
        const target = index + delta;
        if (!pages[target]) return;
        if (delta) render(pages[target]);
        index = target;
        prev.disabled = index === 0;
        next.disabled = index === pages.length - 1;
        count.textContent = `${index + 1} / ${pages.length}`;
    }
    prev.onclick = () => move(-1);
    next.onclick = () => move(1);
    document.addEventListener("keydown", event => {
        if (event.key === "ArrowRight" || event.key === "PageDown") move(1);
        if (event.key === "ArrowLeft" || event.key === "PageUp") move(-1);
    });
    nav.append(prev, count, next);
    document.body.append(nav);
    move(0);
}
try { present(); } catch { root.textContent = labels.error; }
