import { ColorPicker, MantineProvider } from "@mantine/core";
import "@mantine/core/styles/ColorPicker.css";
import { Check, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { useT } from "@/i18n";
import type { NoteEditorStyle } from "@/lib/editor-style";

type ColorKey = "paperColor" | "textColor";
type Colors = Record<ColorKey, string>;

const palettes = {
    paperColor: [
        "FFFFFF", "FAF5E9", "F7E9DC", "F6E5E9", "EDE8F7", "E2EFF7", "E2F0E7",
        "202125", "34312D", "402F29", "3E2C36", "312D43", "202F42", "223933",
    ],
    textColor: [
        "1F2125", "68553A", "984D32", "963D59", "604988", "305A87", "28634F",
        "F5F5F4", "F2DCA9", "F7B58D", "F4ADC3", "CFB9F6", "A9D4FA", "9EDAC2",
    ],
};

function luminance(hex: string) {
    return [0.2126, 0.7152, 0.0722].reduce((total, weight, index) => {
        const channel = parseInt(hex.slice(index * 2, index * 2 + 2), 16) / 255;
        return total + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    }, 0);
}

export function NoteColorPicker({ field, style, onChange }: {
    field: ColorKey;
    style: NoteEditorStyle;
    onChange: (color?: string) => void;
}) {
    const t = useT();
    const [initial, setInitial] = useState<Colors>();
    const title = t(`settings.${field}`);
    const close = () => setInitial(undefined);

    return (
        <div className="page-color-row">
            <button type="button" className="color-trigger" aria-haspopup="dialog" aria-expanded={!!initial}
                onClick={event => {
                    const tokens = getComputedStyle(event.currentTarget);
                    setInitial({
                        paperColor: style.paperColor ?? tokens.getPropertyValue("--color-card").trim(),
                        textColor: style.textColor ?? tokens.getPropertyValue("--color-ink").trim(),
                    });
                }}>
                {title}
                <span className="page-swatch" data-color={field} />
            </button>
            {style[field] && (
                <button type="button" className="ui-icon-btn" onClick={() => onChange()}
                    aria-label={t(field === "paperColor" ? "settings.resetPaperColor" : "settings.resetTextColor")}>
                    <RotateCcw size={14} />
                </button>
            )}
            <Dialog open={!!initial} onClose={close} title={title} panelClassName="note-color-dialog">
                {initial && <ColorDraft field={field} initial={initial} font={style.font} onCancel={close}
                    onApply={color => {
                        if (color.toLowerCase() !== initial[field].toLowerCase()) onChange(color);
                        close();
                    }} />}
            </Dialog>
        </div>
    );
}

function ColorDraft({ field, initial, font, onCancel, onApply }: {
    field: ColorKey;
    initial: Colors;
    font: NoteEditorStyle["font"];
    onCancel: () => void;
    onApply: (color: string) => void;
}) {
    const t = useT();
    const [hex, setHex] = useState(initial[field].slice(1).toUpperCase());
    const [input, setInput] = useState(hex);
    const valid = input === hex;
    const change = (value: string) => {
        const next = value.trim().replace(/^#/, "").toUpperCase();
        setInput(next);
        if (/^[0-9A-F]{6}$/.test(next)) setHex(next);
    };
    const paper = field === "paperColor" ? hex : initial.paperColor.slice(1);
    const ink = field === "textColor" ? hex : initial.textColor.slice(1);
    const a = luminance(paper) + 0.05;
    const b = luminance(ink) + 0.05;
    const lowContrast = Math.max(a, b) / Math.min(a, b) < 4.5;

    return (
        <form onSubmit={event => { event.preventDefault(); if (valid) onApply("#" + hex); }}>
            <div className="ui-dialog-head">
                {t(`settings.${field}`)}
                <button type="button" className="ui-icon-btn" onClick={onCancel} aria-label={t("common.close")}><X size={16} /></button>
            </div>
            <div className="note-color-body">
                <div className="color-sample" data-font={font} style={{ backgroundColor: "#" + paper, color: "#" + ink }}>
                    <strong className="text-2xl">Aa</strong>
                    <span>{t("settings.colorSample")}</span>
                </div>
                <div role="group" aria-label={t("settings.colorPresets")} className="note-palette">
                    {palettes[field].map(color => (
                        <button key={color} type="button" aria-label={"#" + color} aria-pressed={hex === color}
                            style={{ backgroundColor: "#" + color }} onClick={() => change(color)}>
                            {hex === color && <Check size={16} strokeWidth={2.5} color={luminance(color) > 0.18 ? "black" : "white"} />}
                        </button>
                    ))}
                </div>
                <div className="custom-color">
                    <h3 className="text-xs font-medium text-ink-muted">{t("settings.customColor")}</h3>
                    <MantineProvider withGlobalClasses={false} withCssVariables={false} getRootElement={() => undefined}>
                        <ColorPicker fullWidth size="md" format="hex" value={"#" + hex} onChange={change}
                            hueLabel={t("settings.hue")} saturationLabel={t("settings.saturation")} />
                    </MantineProvider>
                    <label className="flex items-center gap-3">
                        <span className="page-swatch shrink-0" style={{ backgroundColor: "#" + hex }} />
                        <span className="ui-input flex items-center gap-2">
                            <span className="text-ink-muted">HEX</span>
                            <input type="text" className="min-w-0 flex-1 font-mono" spellCheck={false} autoComplete="off"
                                value={"#" + input} onChange={event => change(event.currentTarget.value)} aria-invalid={!valid} />
                        </span>
                    </label>
                </div>
            </div>
            <div className="ui-dialog-foot">
                <span role="status" className={valid ? "mr-auto text-xs text-ink-muted" : "mr-auto ui-field-error"}>
                    {!valid ? t("settings.invalidHex") : lowContrast ? t("settings.lowContrast") : null}
                </span>
                <button type="button" className="ui-btn ui-btn-ghost" onClick={onCancel}>{t("common.cancel")}</button>
                <button type="submit" className="ui-btn ui-btn-primary" disabled={!valid}>{t("settings.applyColor")}</button>
            </div>
        </form>
    );
}
