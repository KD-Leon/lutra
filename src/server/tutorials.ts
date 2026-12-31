import english from "../i18n/locales/en/tutorials";
import chinese from "../i18n/locales/zh/tutorials";

function paragraph(text: string, type = "paragraph", attrs = {}) {
    return { type, attrs, content: [{ type: "text", text }] };
}

function heading(text: string, level = 2) {
    return paragraph(text, "heading", { level });
}

function book(title: string, blocks: object[]) {
    const containers = blocks.map(block => ({
        type: "blockContainer", attrs: { id: crypto.randomUUID() }, content: [block],
    }));
    return {
        title,
        content: JSON.stringify({ type: "doc", content: [{ type: "blockGroup", content: containers }] }),
    };
}

export function tutorialBooks(language: "en" | "zh") {
    const editions = language === "zh" ? [chinese, english] : [english, chinese];
    return editions.map(copy =>
        book(copy.writing, [
            { type: "image", attrs: { url: "/tutorial/lutra.png", name: copy.writing, previewWidth: 690 } },
            heading(copy.edit), paragraph(copy.create), paragraph(copy.format), paragraph(copy.style),
            heading(copy.organize), paragraph(copy.find), paragraph(copy.search),
            heading(copy.share), paragraph(copy.access), paragraph(copy.publish),
            heading(copy.ai), paragraph(copy.connect), paragraph(copy.artifact),
        ]),
    );
}
