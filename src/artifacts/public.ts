import { attachControls } from "./controls";
const shell = document.querySelector<HTMLElement>(".work-view");
const file = document.getElementById("artifact-file");
if (shell && file?.textContent) {
    attachControls(shell, JSON.parse(file.textContent), shell.querySelector("iframe")!.title, document.documentElement.lang, true);
}
