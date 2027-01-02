import React from "react";
import * as client from "react-dom/client";
import * as dom from "react-dom";
import { transform } from "sucrase";
import { artifactLabels } from "./labels";
import type { ArtifactFile } from "../lib/artifact";

const labels = artifactLabels(document.documentElement.lang);
const root = document.getElementById("root")!;
const { source, format }: ArtifactFile = JSON.parse(document.getElementById("source")!.textContent!);
function fail(error: unknown) {
    const message = document.createElement("pre");
    message.style.whiteSpace = "pre-wrap";
    message.textContent = labels.error + "\n" + (error instanceof Error ? error.message : String(error));
    root.replaceChildren(message);
}
window.addEventListener("error", event => fail(event.error ?? event.message));
try {
    const { code } = transform(source, { transforms: format === "tsx" ? ["typescript", "jsx", "imports"] : ["jsx", "imports"], production: true });
    const dependencies = new Map<string, unknown>([["react", React], ["react-dom", dom], ["react-dom/client", client]]);
    const exports: { default?: React.ElementType } = {};
    const requireModule = (id: string) => {
        if (!dependencies.has(id)) throw new Error(labels.dependency + " " + id);
        return dependencies.get(id);
    };
    Object.assign(window, { React, ReactDOM: { ...dom, ...client }, require: requireModule, exports, module: { exports } });
    const script = document.createElement("script");
    script.nonce = (document.currentScript as HTMLScriptElement).nonce;
    script.textContent = `(() => {\n${code}\nif (!exports.default && typeof App !== "undefined") exports.default = App;\n})();`;
    document.body.append(script);
    if (exports.default) client.createRoot(root, { onUncaughtError: fail }).render(React.createElement(exports.default));
    else if (!root.childNodes.length && !code.includes("createRoot")) fail(labels.react);
} catch (error) {
    fail(error);
}
