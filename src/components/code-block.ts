import { createCodeBlockSpec } from "@blocknote/core";
import { SyntaxHighlightingExtension } from "@blocknote/core/extensions";
import { t } from "@/i18n";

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
                if (args[0].props.language === "html") {
                    const preview = document.createElement("button");
                    preview.type = "button";
                    preview.className = "ui-btn ui-btn-sm ui-btn-secondary absolute top-1 right-2";
                    preview.dataset.artifactPreview = "";
                    preview.textContent = t("editor.htmlPreview");
                    preview.onmousedown = event => event.preventDefault();
                    select.after(preview);
                }
            }
            return view;
        },
        meta: {
            ...spec.implementation.meta,
            // Only languages we can highlight load the highlighter.
            highlight: (block) => {
                const id = languageIds.get(String(block.props.language ?? "").trim().toLowerCase());
                return id && id !== "text" ? id : undefined;
            },
        },
    },
};

export const syntaxHighlighter = SyntaxHighlightingExtension({
    createHighlighter: () => import("./code-highlighter").then((m) => m.createCodeHighlighter()),
});
