import mermaid from "mermaid";
import { artifactLabels } from "./labels";

mermaid.initialize({ startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, flowchart: { htmlLabels: false } });
let serial = 0;
document.addEventListener("render-diagrams", async () => {
    // Mermaid measures labels while drawing. A hidden iframe reports zero-sized text.
    await new Promise<void>(resolve => {
        const observer = new ResizeObserver(([entry]) => {
            if (!entry.contentRect.width) return;
            observer.disconnect();
            resolve();
        });
        observer.observe(document.documentElement);
    });
    for (const code of document.querySelectorAll("#root pre > code.language-mermaid")) {
        if (!code.isConnected) continue;
        const pre = code.parentElement!;
        try {
            const { svg } = await mermaid.render("diagram-" + ++serial, code.textContent ?? "");
            const figure = document.createElement("figure");
            figure.innerHTML = svg;
            pre.replaceWith(figure);
        } catch {
            pre.before(artifactLabels(document.documentElement.lang).diagram);
        }
    }
});
