import { createCodeBlockSpec } from "@blocknote/core";
import { SyntaxHighlightingExtension } from "@blocknote/core/extensions";
import { t } from "@/i18n";
import { toast } from "sonner";

const supportedLanguages: Record<string, { name: string; aliases?: string[] }> = {
    text: { name: "Plain Text", aliases: ["txt", "plain", "plaintext"] },
    "c": { name: "C" },
    "csharp": { name: "C#", aliases: ["cs", "c#"] },
    "cpp": { name: "C++", aliases: ["c++"] },
    "css": { name: "CSS" },
    "dart": { name: "Dart" },
    "diff": { name: "Diff", aliases: ["patch"] },
    "docker": { name: "Dockerfile", aliases: ["dockerfile"] },
    "go": { name: "Go", aliases: ["golang"] },
    "graphql": { name: "GraphQL", aliases: ["gql"] },
    "html": { name: "HTML" },
    "ini": { name: "INI" },
    "java": { name: "Java" },
    "javascript": { name: "JavaScript", aliases: ["js"] },
    "json": { name: "JSON", aliases: ["jsonc"] },
    "jsx": { name: "JSX" },
    "kotlin": { name: "Kotlin", aliases: ["kt", "kts"] },
    "latex": { name: "LaTeX", aliases: ["tex"] },
    "lua": { name: "Lua" },
    "make": { name: "Makefile", aliases: ["makefile"] },
    "markdown": { name: "Markdown", aliases: ["md"] },
    "objective-c": { name: "Objective-C", aliases: ["objc"] },
    "php": { name: "PHP" },
    "powershell": { name: "PowerShell", aliases: ["ps1"] },
    "python": { name: "Python", aliases: ["py"] },
    "r": { name: "R" },
    "ruby": { name: "Ruby", aliases: ["rb"] },
    "rust": { name: "Rust", aliases: ["rs"] },
    "scss": { name: "SCSS" },
    "shellscript": { name: "Shell", aliases: ["bash", "sh", "shell", "zsh"] },
    "sql": { name: "SQL" },
    "swift": { name: "Swift" },
    "toml": { name: "TOML" },
    "tsx": { name: "TSX" },
    "typescript": { name: "TypeScript", aliases: ["ts"] },
    "vue": { name: "Vue" },
    "xml": { name: "XML" },
    "yaml": { name: "YAML", aliases: ["yml"] },
};

const languageIds = new Map<string, string>();
for (const [id, { aliases = [] }] of Object.entries(supportedLanguages)) {
    for (const name of [id, ...aliases]) languageIds.set(name, id);
}

const spec = createCodeBlockSpec({ defaultLanguage: "text", supportedLanguages });

export function codeLanguageId(value: string) {
    return languageIds.get(value.trim().toLowerCase());
}

export const codeBlockSpec: typeof spec = {
    ...spec,
    implementation: {
        ...spec.implementation,
        render(...args) {
            const view = spec.implementation.render!.apply(this, args);
            const select = view.dom.querySelector("select");
            if (select) {
                select.setAttribute("aria-label", t("editor.codeLanguage"));
                const plain = select.querySelector<HTMLOptionElement>('option[value="text"]');
                if (plain) plain.text = t("editor.plainText");
                const bar = select.parentElement!;
                const ignoreMutation = view.ignoreMutation?.bind(view);
                view.ignoreMutation = mutation => bar.contains(mutation.target) || (ignoreMutation?.(mutation) ?? false);
                const pre = view.dom.querySelector("pre")!;
                bar.className = "kern-code-bar";
                const button = (label: string, path: string, action?: () => void) => {
                    const control = document.createElement("button");
                    control.type = "button";
                    control.className = "ui-icon-btn";
                    control.setAttribute("aria-label", label);
                    control.dataset.tip = label;
                    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                    svg.setAttribute("viewBox", "0 0 24 24");
                    svg.setAttribute("aria-hidden", "true");
                    const line = document.createElementNS(svg.namespaceURI, "path");
                    line.setAttribute("d", path);
                    svg.append(line);
                    control.append(svg);
                    if (action) control.onclick = action;
                    bar.append(control);
                    return control;
                };
                const fold = button(t("editor.codeFold"), "M6 9l6 6 6-6", () => {
                    const collapsed = fold.getAttribute("aria-expanded") === "true";
                    fold.focus({ preventScroll: true });
                    fold.setAttribute("aria-expanded", String(!collapsed));
                    fold.dataset.tip = t(collapsed ? "editor.codeExpand" : "editor.codeFold");
                    fold.setAttribute("aria-label", fold.dataset.tip);
                    wrap.disabled = collapsed;
                });
                fold.setAttribute("aria-expanded", "true");
                bar.prepend(fold);
                const language = button(t("editor.codeLanguage"), "M6 9l6 6 6-6");
                language.className = "ui-btn ui-btn-sm ui-btn-ghost";
                language.dataset.codeLanguage = "";
                language.prepend(select.selectedOptions[0]?.text ?? t("editor.plainText"));
                language.disabled = select.disabled;
                select.hidden = true;
                const wrap = button(t("editor.codeWrap"), "M3 5h18M3 11h14a4 4 0 0 1 0 8h-5m3-3-3 3 3 3M3 17h4", () => {
                    wrap.setAttribute("aria-pressed", String(wrap.getAttribute("aria-pressed") !== "true"));
                });
                wrap.setAttribute("aria-pressed", "true");
                if (args[0].props.language === "html") {
                    const preview = button(t("editor.htmlPreview"), "M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z");
                    preview.dataset.artifactPreview = "";
                }
                const enlarge = button(t("editor.codeView"), "M14 4h6v6m0-6-7 7M4 14v6h6m-6 0 7-7");
                enlarge.dataset.codeView = "";
                const copy = button(t("editor.codeCopy"), "M8 8h12v13H8zM4 16H3V3h12v1", async () => {
                    copy.disabled = true;
                    try {
                        await navigator.clipboard.writeText(pre.textContent ?? "");
                        toast.success(t("editor.codeCopied"));
                    } catch {
                        toast.error(t("editor.codeCopyFailed"));
                    } finally {
                        copy.disabled = false;
                    }
                });
            }
            return view;
        },
        meta: {
            ...spec.implementation.meta,
            // Only languages we can highlight load the highlighter.
            highlight: (block) => {
                const id = codeLanguageId(String(block.props.language ?? ""));
                return id && id !== "text" ? id : undefined;
            },
        },
    },
};

export const syntaxHighlighter = SyntaxHighlightingExtension({
    createHighlighter: () => import("./code-highlighter").then((m) => m.createCodeHighlighter()),
});
