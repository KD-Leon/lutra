import { strToU8, zipSync, type Zippable } from "fflate";
import { mediaIdOf, type ExportImage } from "./export-images";

const EMU_PER_PX = 9525;
const MAX_WIDTH = 600;

type Style = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; code?: boolean; link?: boolean; size?: number; color?: string; shade?: string };
type Para = { style?: string; indent?: number; align?: string; border?: "left" | "bottom"; shade?: boolean | string };

const xml = (text: string) => text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function hexColor(value: string): string | undefined {
    const match = /#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(value);
    if (!match) return undefined;
    const hex = match[1]!.length === 3 ? match[1]!.replace(/./g, "$&$&") : match[1]!;
    return hex.toUpperCase();
}

function colorsOf(el: Element): { color?: string; shade?: string } {
    const style = el.getAttribute("style") || "";
    const read = (prop: string) => hexColor(new RegExp(`(?:^|;)\\s*${prop}:([^;]*)`).exec(style)?.[1] ?? "");
    return { color: read("color"), shade: read("background-color") };
}

async function wordImage(image: ExportImage) {
    const bitmap = await createImageBitmap(image.blob);
    const { width, height } = bitmap;
    if (image.ext === "png" || image.ext === "jpg" || image.ext === "gif") {
        bitmap.close();
        return { data: new Uint8Array(await image.blob.arrayBuffer()), ext: image.ext, width, height };
    }
    // Word support for WebP and AVIF is uneven.
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let transparent = false;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! < 255) { transparent = true; break; }
    const type = transparent ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
    if (!blob) return null;
    return { data: new Uint8Array(await blob.arrayBuffer()), ext: transparent ? "png" : "jpg", width, height };
}

/** Builds a .docx from the HTML produced by renderContentHtml. */
export async function buildDocx(html: string, images: Map<string, ExportImage>): Promise<Blob> {
    const root = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
    const files: Zippable = {};
    const rels: string[] = ['<Relationship Id="rStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'];
    const embedded = new Map<string, { rid: string; width: number; height: number }>();
    for (const image of images.values()) {
        const converted = await wordImage(image).catch(() => null);
        if (!converted) continue;
        const n = embedded.size + 1;
        const name = `image${n}.${converted.ext}`;
        files[`word/media/${name}`] = [converted.data, { level: 0 }];
        rels.push(`<Relationship Id="rImg${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`);
        embedded.set(image.id, { rid: `rImg${n}`, width: converted.width, height: converted.height });
    }

    let drawing = 0;
    let links = 0;

    const run = (text: string, s: Style) => {
        if (!text) return "";
        const props = [
            s.code && '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>',
            s.bold && "<w:b/>",
            s.italic && "<w:i/>",
            s.strike && "<w:strike/>",
            (s.link || s.color) && `<w:color w:val="${s.color && !s.link ? s.color : "2F6F9F"}"/>`,
            s.size && `<w:sz w:val="${s.size}"/>`,
            (s.underline || s.link) && '<w:u w:val="single"/>',
            (s.shade || s.code) && `<w:shd w:val="clear" w:color="auto" w:fill="${s.shade || "F2F0EB"}"/>`,
        ].filter(Boolean).join("");
        const body = text.split("\n").map((line) => `<w:t xml:space="preserve">${xml(line)}</w:t>`).join("<w:br/>");
        return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${body}</w:r>`;
    };

    const inline = (node: Node, s: Style = {}): string => {
        if (node.nodeType === Node.TEXT_NODE) return run(node.textContent || "", s);
        if (node.nodeType !== Node.ELEMENT_NODE) return "";
        return element(node as HTMLElement, s);
    };

    const element = (node: HTMLElement, s: Style): string => {
        const children = (next: Style) => Array.from(node.childNodes, (c) => inline(c, next)).join("");
        switch (node.tagName) {
            case "STRONG": return children({ ...s, bold: true });
            case "EM": return children({ ...s, italic: true });
            case "U": return children({ ...s, underline: true });
            case "S": return children({ ...s, strike: true });
            case "CODE": return children({ ...s, code: true });
            case "SPAN": {
                const { color, shade } = colorsOf(node);
                return children({ ...s, color: color ?? s.color, shade: shade ?? s.shade });
            }
            case "BR": return "<w:r><w:br/></w:r>";
            case "INPUT": return run(node.hasAttribute("checked") ? "☑" : "☐", s);
            case "A": {
                const href = node.getAttribute("href") || "";
                if (!/^(https?:|mailto:)/i.test(href)) return children(s);
                const rid = `rLink${++links}`;
                rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xml(href)}" TargetMode="External"/>`);
                return `<w:hyperlink r:id="${rid}">${children({ ...s, link: true })}</w:hyperlink>`;
            }
            default: return children(s);
        }
    };

    const para = (content: string, p: Para = {}) => {
        const align = p.align === "justify" ? "both" : p.align;
        const props = [
            p.style && `<w:pStyle w:val="${p.style}"/>`,
            p.border && `<w:pBdr><w:${p.border} w:val="single" w:sz="8" w:space="8" w:color="D9D4C9"/></w:pBdr>`,
            p.shade && `<w:shd w:val="clear" w:color="auto" w:fill="${typeof p.shade === "string" ? p.shade : "F7F5F1"}"/>`,
            p.indent && `<w:ind w:left="${p.indent}"/>`,
            align && `<w:jc w:val="${align}"/>`,
        ].filter(Boolean).join("");
        return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${content}</w:p>`;
    };

    const isBlock = (node: Node) => node.nodeType === Node.ELEMENT_NODE && /^(P|H[1-6]|UL|OL|PRE|BLOCKQUOTE|HR|IMG|FIGURE|TABLE)$/.test((node as HTMLElement).tagName);

    const blocks = (parent: Node, indent = 0, s: Style = {}, extra: Para = {}): string => {
        let out = "";
        let pending = "";
        const flush = () => {
            if (pending) out += para(pending, { indent, ...extra });
            pending = "";
        };
        for (const node of Array.from(parent.childNodes)) {
            if (!isBlock(node)) { pending += inline(node, s); continue; }
            flush();
            out += block(node as HTMLElement, indent, s, extra);
        }
        flush();
        return out;
    };

    const block = (el: HTMLElement, indent: number, s: Style, extra: Para): string => {
        const align = el.style.textAlign || undefined;
        const own = colorsOf(el);
        const styled = own.color ? { ...s, color: own.color } : s;
        const content = (style: Style = styled) => Array.from(el.childNodes, (c) => inline(c, style)).join("");
        switch (el.tagName) {
            case "P": return para(el.innerHTML === "<br>" ? "" : content(), { indent, align, shade: own.shade, ...extra });
            case "PRE": return para(run(el.textContent || "", { code: true, size: 19 }), { indent, shade: true });
            case "BLOCKQUOTE": return blocks(el, indent + 240, { ...s, italic: true, color: "6B6F76" }, { border: "left" });
            case "HR": return para("", { indent, border: "bottom" });
            case "FIGURE": {
                const img = el.querySelector("img");
                const caption = el.querySelector("figcaption")?.textContent || "";
                return (img ? block(img, indent, s, extra) : "") + para(run(caption, { size: 18, color: "7A7F87" }), { indent });
            }
            case "IMG": {
                const id = mediaIdOf(el.getAttribute("src") || "");
                const image = id ? embedded.get(id) : undefined;
                const alt = el.getAttribute("alt") || "";
                if (!image) return alt ? para(run(alt, { italic: true, color: "7A7F87" }), { indent }) : "";
                const chosen = Number(el.getAttribute("width")) || image.width;
                const scale = Math.min(chosen / image.width, MAX_WIDTH / image.width, 800 / image.height);
                const cx = Math.round(image.width * scale * EMU_PER_PX);
                const cy = Math.round(image.height * scale * EMU_PER_PX);
                const n = ++drawing;
                return para(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Image ${n}" descr="${xml(alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="Image ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${image.rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, { indent });
            }
            case "UL":
            case "OL": {
                const task = el.classList.contains("task-list");
                return Array.from(el.children).map((li, i) => {
                    const start = Number(el.getAttribute("start") ?? 1);
                    const item = colorsOf(li);
                    const itemStyle = item.color ? { ...s, color: item.color } : s;
                    const marker = task ? "" : run(el.tagName === "OL" ? `${start + i}. ` : "• ", itemStyle);
                    const nodes = Array.from(li.childNodes);
                    const split = nodes.findIndex(isBlock);
                    const head = split === -1 ? nodes : nodes.slice(0, split);
                    const rest = split === -1 ? [] : nodes.slice(split);
                    const left = indent + 360;
                    return para(marker + head.map((c) => inline(c, itemStyle)).join(""), { indent: left, shade: item.shade, ...extra })
                        + rest.map((c) => isBlock(c) ? block(c as HTMLElement, left, s, extra) : para(inline(c, s), { indent: left })).join("");
                }).join("");
            }
            case "TABLE": {
                const rows = Array.from((el as HTMLTableElement).rows);
                const columns = Math.max(1, ...rows.map((r) => Array.from(r.cells).reduce((sum, c) => sum + c.colSpan, 0)));
                const width = Math.floor(9000 / columns);
                const borders = ["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="DDD7CC"/>`).join("");
                const body = rows.map((row) => `<w:tr>${Array.from(row.cells).map((cell) => {
                    const header = cell.tagName === "TH";
                    const inner = cell.innerHTML === "<br>" ? "" : blocks(cell, 0, header ? { ...s, bold: true } : s);
                    const props = `<w:tcW w:w="${width * cell.colSpan}" w:type="dxa"/>${cell.colSpan > 1 ? `<w:gridSpan w:val="${cell.colSpan}"/>` : ""}${header ? '<w:shd w:val="clear" w:color="auto" w:fill="F7F5F1"/>' : ""}`;
                    return `<w:tc><w:tcPr>${props}</w:tcPr>${inner.endsWith("</w:p>") ? inner : inner + "<w:p/>"}</w:tc>`;
                }).join("")}</w:tr>`).join("");
                if (!body) return "";
                return `<w:tbl><w:tblPr><w:tblW w:w="${width * columns}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(columns)}</w:tblGrid>${body}</w:tbl><w:p/>`;
            }
            default: {
                const level = el.tagName.slice(1);
                return para(content(), { style: `Heading${level}`, indent, align, shade: own.shade });
            }
        }
    };

    const body = blocks(root);
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const headings = [40, 32, 28, 24, 22, 22].map((size, i) =>
        `<w:style w:type="paragraph" w:styleId="Heading${i + 1}"><w:name w:val="heading ${i + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${i}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`).join("");

    files["[Content_Types].xml"] = strToU8(`${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
    files["_rels/.rels"] = strToU8(`${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
    files["word/_rels/document.xml.rels"] = strToU8(`${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`);
    files["word/styles.xml"] = strToU8(`${head}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings}</w:styles>`);
    files["word/document.xml"] = strToU8(`${head}<w:document ${ns}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`);
    return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}
