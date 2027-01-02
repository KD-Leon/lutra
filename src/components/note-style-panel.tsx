import { Check, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { useT } from "@/i18n";
import { NoteColorPicker } from "@/components/note-color-picker";
import { Dialog } from "@/components/dialog";
import { paperColors, wallpaperImage, wallpapers, type EditorWallpaper, type NoteEditorStyle } from "@/lib/editor-style";

type NoteStylePanelProps = {
    style: NoteEditorStyle;
    onChange: (change: Partial<NoteEditorStyle>) => void;
};

export function NoteStylePanel({ style, onChange }: NoteStylePanelProps) {
    const t = useT();
    const group = useId();
    const fonts = [
        ["system", t("settings.editorFontSystem")],
        ["serif", t("settings.editorFontSerif")],
        ["mono", t("settings.editorFontMono")],
    ] as const;

    return (
        <section className="note-style">
            <h2 className="text-sm font-semibold">{t("settings.publicSection.pageStyle")}</h2>
            <div className="page-colors" data-wallpaper={style.wallpaper} style={paperColors(style)}>
                <WallpaperPicker font={style.font} value={style.wallpaper} colors={style} onChange={wallpaper => onChange({ wallpaper })} />
                <label className="page-color-row cursor-pointer" title={t("settings.syncWallpaperHint")}>
                    <span>{t("settings.syncWallpaper")}</span>
                    <button type="button" role="switch" className="ui-switch me-1" aria-checked={!!style.syncWallpaper}
                        aria-label={t("settings.syncWallpaper")} onClick={() => onChange({ syncWallpaper: !style.syncWallpaper })}>
                        <span />
                    </button>
                </label>
                {(["paperColor", "textColor"] as const).map(key => (
                    <NoteColorPicker key={key} field={key} style={style} onChange={color => onChange({ [key]: color })} />
                ))}
            </div>
            <fieldset>
                <legend>{t("settings.editorFont")}</legend>
                <div className="grid grid-cols-3 gap-2">
                    {fonts.map(([value, label]) => (
                        <label key={value} className="flex-col">
                            <input className="sr-only" type="radio" name={`${group}-font`} checked={style.font === value} onChange={() => onChange({ font: value })} />
                            <span aria-hidden data-font={value} className="text-lg">Aa</span>
                            {label}
                            {style.font === value && <Check size={12} aria-hidden />}
                        </label>
                    ))}
                </div>
            </fieldset>
            <fieldset>
                <legend>{t("settings.lineSpacing")}</legend>
                <div className="ui-segmented ui-segmented-tabs w-full">
                    {(["compact", "standard", "relaxed"] as const).map(spacing => {
                        const selected = (style.spacing ?? "standard") === spacing;
                        return <button type="button" key={spacing} aria-pressed={selected} onClick={() => onChange({ spacing })}>
                            {t(`settings.spacing.${spacing}`)}
                        </button>;
                    })}
                </div>
            </fieldset>
        </section>
    );
}

export function WallpaperPicker({ value, font, colors, onChange }: {
    colors?: Pick<NoteEditorStyle, "paperColor" | "textColor">;
    font: NoteEditorStyle["font"];
    value: EditorWallpaper;
    onChange: (wallpaper: EditorWallpaper) => void;
}) {
    const t = useT();
    const group = useId();
    const [open, setOpen] = useState(false);
    const selected = wallpapers.find(option => option.value === value) ?? wallpapers[0];
    return (
        <>
            <button type="button" className="page-color-row" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
                <span>{t("settings.pageBackground")}</span>
                <span className="text-xs text-ink-muted">{t(selected.label)}</span>
                <span className="page-swatch" style={{ backgroundImage: wallpaperImage(value, true) }}>
                    {!selected.file && <Plus size={15} />}
                </span>
            </button>
            <Dialog open={open} onClose={() => setOpen(false)} title={t("settings.wallpaper")} panelClassName="wallpaper-dialog">
                <div className="ui-dialog-head">
                    {t("settings.wallpaper")}
                    <button type="button" className="ui-icon-btn" onClick={() => setOpen(false)} aria-label={t("common.close")}><X size={16} /></button>
                </div>
                <div className="wallpaper-scroll">
                    <fieldset className="wallpaper-picker" style={paperColors(colors ?? {})}>
                        <legend className="sr-only">{t("settings.wallpaper")}</legend>
                        {wallpapers.map(option => (
                            <label key={option.value} data-wallpaper={option.value}>
                                <input className="sr-only" type="radio" name={group} value={option.value}
                                    checked={value === option.value} onChange={() => onChange(option.value)} />
                                <span className="wallpaper-tile" aria-hidden style={{ backgroundImage: wallpaperImage(option.value, true) }}>
                                    <span className="wallpaper-sheet" data-font={font}>Aa</span>
                                    {value === option.value && <Check size={14} aria-hidden />}
                                </span>
                                {t(option.label)}
                            </label>
                        ))}
                    </fieldset>
                </div>
            </Dialog>
        </>
    );
}
