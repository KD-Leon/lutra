import { createBundledHighlighter } from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";

const langs = {
    "c": () => import("@shikijs/langs-precompiled/c"),
    "csharp": () => import("@shikijs/langs-precompiled/csharp"),
    "cpp": () => import("@shikijs/langs-precompiled/cpp"),
    "css": () => import("@shikijs/langs-precompiled/css"),
    "dart": () => import("@shikijs/langs-precompiled/dart"),
    "diff": () => import("@shikijs/langs-precompiled/diff"),
    "docker": () => import("@shikijs/langs-precompiled/docker"),
    "go": () => import("@shikijs/langs-precompiled/go"),
    "graphql": () => import("@shikijs/langs-precompiled/graphql"),
    "html": () => import("@shikijs/langs-precompiled/html"),
    "ini": () => import("@shikijs/langs-precompiled/ini"),
    "java": () => import("@shikijs/langs-precompiled/java"),
    "javascript": () => import("@shikijs/langs-precompiled/javascript"),
    "json": () => import("@shikijs/langs-precompiled/json"),
    "jsx": () => import("@shikijs/langs-precompiled/jsx"),
    "kotlin": () => import("@shikijs/langs-precompiled/kotlin"),
    "latex": () => import("@shikijs/langs-precompiled/latex"),
    "lua": () => import("@shikijs/langs-precompiled/lua"),
    "make": () => import("@shikijs/langs-precompiled/make"),
    "markdown": () => import("@shikijs/langs-precompiled/markdown"),
    "objective-c": () => import("@shikijs/langs-precompiled/objective-c"),
    "php": () => import("@shikijs/langs-precompiled/php"),
    "powershell": () => import("@shikijs/langs-precompiled/powershell"),
    "python": () => import("@shikijs/langs-precompiled/python"),
    "r": () => import("@shikijs/langs-precompiled/r"),
    "ruby": () => import("@shikijs/langs-precompiled/ruby"),
    "rust": () => import("@shikijs/langs-precompiled/rust"),
    "scss": () => import("@shikijs/langs-precompiled/scss"),
    "shellscript": () => import("@shikijs/langs-precompiled/shellscript"),
    "sql": () => import("@shikijs/langs-precompiled/sql"),
    "swift": () => import("@shikijs/langs-precompiled/swift"),
    "toml": () => import("@shikijs/langs-precompiled/toml"),
    "tsx": () => import("@shikijs/langs-precompiled/tsx"),
    "typescript": () => import("@shikijs/langs-precompiled/typescript"),
    "vue": () => import("@shikijs/langs-precompiled/vue"),
    "xml": () => import("@shikijs/langs-precompiled/xml"),
    "yaml": () => import("@shikijs/langs-precompiled/yaml"),
};

const themes = {
    "github-dark": () => import("@shikijs/themes/github-dark"),
    "github-light": () => import("@shikijs/themes/github-light"),
};

const createHighlighter = createBundledHighlighter<keyof typeof langs, keyof typeof themes>({
    langs,
    themes,
    engine: () => createJavaScriptRegexEngine(),
});

export function createCodeHighlighter() {
    return createHighlighter({ themes: ["github-dark", "github-light"], langs: [] });
}
