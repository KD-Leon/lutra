const LIGHT_COLORS = [
    { bg: "#F0E6D3", text: "#5C4A2E" },
    { bg: "#D4E8D0", text: "#2D4A28" },
    { bg: "#D6E4F0", text: "#2A3F5C" },
    { bg: "#F0D6D6", text: "#5C2A2A" },
    { bg: "#E8D8F0", text: "#3F2A5C" },
    { bg: "#F0EAD6", text: "#5C5028" },
    { bg: "#D6F0EA", text: "#2A5C4A" },
    { bg: "#F0D6E8", text: "#5C2A4A" },
    { bg: "#E0E8D0", text: "#3A4A28" },
    { bg: "#D6E0F0", text: "#2A355C" },
    { bg: "#F0E0D6", text: "#5C3A2A" },
    { bg: "#D8F0D6", text: "#2A5C2E" },
];

const DARK_COLORS = [
    { bg: "#2E2820", text: "#D4C4A8" },
    { bg: "#1E2C1A", text: "#A8CCA0" },
    { bg: "#1A2433", text: "#9AB4D4" },
    { bg: "#301E1E", text: "#D4A0A0" },
    { bg: "#261E30", text: "#B8A0D4" },
    { bg: "#2C2818", text: "#D4C898" },
    { bg: "#1A2C26", text: "#98D4BC" },
    { bg: "#301E28", text: "#D4A0BC" },
    { bg: "#222C1A", text: "#B0C898" },
    { bg: "#1A1E30", text: "#9CA8D4" },
    { bg: "#2C2018", text: "#D4B098" },
    { bg: "#1A2C1C", text: "#98D4A0" },
];

export function hashStr(s: string): number {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h);
}

export function getNoteColor(id: string, dark?: boolean) {
    const colors = dark ? DARK_COLORS : LIGHT_COLORS;
    return colors[hashStr(id) % colors.length];
}

function extractText(node: any): string {
    if (node.text) return node.text;
    if (node.content) return node.content.map(extractText).join("");
    return "";
}

export function extractPreview(content: string): string {
    if (!content) return "";
    try {
        const parsed = typeof content === "string" ? JSON.parse(content) : content;
        if (parsed?.type === "doc" && parsed.content) {
            return parsed.content.slice(1, 5).map(extractText).filter(Boolean).join(" ").slice(0, 200);
        }
        return "";
    } catch {
        return content.replace(/<[^>]*>/g, "").slice(0, 200);
    }
}
