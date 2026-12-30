import english from "../i18n/locales/en/tutorials";
import chinese from "../i18n/locales/zh/tutorials";

function paragraph(text: string, type = "paragraph", attrs = {}) {
    return { type, attrs, content: [{ type: "text", text }] };
}

function heading(text: string) {
    return paragraph(text, "heading", { level: 2 });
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
    const copy = language === "zh" ? chinese : english;
    return [
        book(copy.writing, [
            paragraph(copy.intro),
            heading(copy.format), paragraph(copy.select), paragraph(copy.sample),
            { type: "image", attrs: { url: "/spring-walk.webp", name: copy.sample, previewWidth: 690 } },
            heading(copy.insert), paragraph(copy.slash),
            heading(copy.style), paragraph(copy.palette),
            heading(copy.create), paragraph(copy.blank),
            heading(copy.account), paragraph(copy.activate),
        ]),
        book(copy.organize, [
            paragraph(copy.overview),
            heading(copy.folder), paragraph(copy.makeFolder), paragraph(copy.move),
            heading(copy.find), paragraph(copy.star), paragraph(copy.search),
            heading(copy.tasks), paragraph(copy.checklist),
            ...[copy.taskFolder, copy.taskStar, copy.taskSearch].map(task =>
                paragraph(task, "checkListItem", { checked: false })),
            heading(copy.restore), paragraph(copy.trash),
        ]),
        book(copy.sharing, [
            paragraph(copy.overviewShare),
            heading(copy.comment), paragraph(copy.sentence), paragraph(copy.annotate),
            heading(copy.link), paragraph(copy.access), paragraph(copy.send), paragraph(copy.revoke),
            heading(copy.publish), paragraph(copy.publicPage), paragraph(copy.exportFile),
        ]),
    ];
}
