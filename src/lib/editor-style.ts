export type EditorFont = "system" | "serif" | "mono";

export const wallpapers = [
    { value: "plain", label: "settings.wallpaperPlain", file: null },
    { value: "spring", label: "settings.wallpaperSpring", file: "spring" },
    { value: "mist", label: "settings.wallpaperMist", file: "daisy-breeze" },
    { value: "hills", label: "settings.wallpaperHills", file: "hills" },
    { value: "midnight", label: "settings.wallpaperMidnight", file: "midnight" },
    { value: "sea-salt", label: "settings.wallpaperSeaSalt", file: "sea-salt" },
    { value: "orange-dusk", label: "settings.wallpaperOrangeDusk", file: "orange-dusk" },
    { value: "iridescence", label: "settings.wallpaperIridescence", file: "iridescence" },
    { value: "fireworks", label: "settings.wallpaperFireworks", file: "fireworks" },
    { value: "otter-study", label: "settings.wallpaperOtterStudy", file: "otter-study" },
    { value: "cyanotype", label: "settings.wallpaperCyanotype", file: "cyanotype" },
    { value: "peach", label: "settings.wallpaperPeach", file: "peach" },
    { value: "sunny", label: "settings.wallpaperSunny", file: "sunny" },
    { value: "latte", label: "settings.wallpaperLatte", file: "latte" },
    { value: "matcha", label: "settings.wallpaperMatcha", file: "matcha" },
] as const;

export type EditorWallpaper = typeof wallpapers[number]["value"];

function isWallpaper(value: unknown): value is EditorWallpaper {
    return wallpapers.some(item => item.value === value);
}

export function wallpaperImage(value: EditorWallpaper, thumbnail = false) {
    const file = wallpapers.find(item => item.value === value)?.file;
    return file ? `url("/wallpapers/${thumbnail ? "thumb/" : ""}${file}.webp")` : undefined;
}

export const EDITOR_FONT_KEY = "kern-editor-font";
export const EDITOR_WALLPAPER_KEY = "kern-editor-wallpaper";
export const SYNC_WALLPAPER_KEY = "kern-synced-wallpaper";
const NOTE_EDITOR_STYLE_PREFIX = "kern-note-style:";

export type NoteEditorStyle = {
    font: EditorFont;
    spacing?: "compact" | "standard" | "relaxed";
    wallpaper: EditorWallpaper;
    syncWallpaper?: boolean;
    paperColor?: string;
    textColor?: string;
};

export function paperColors(style: Pick<NoteEditorStyle, "paperColor" | "textColor">) {
    return { "--note-paper": style.paperColor, "--note-text": style.textColor } as React.CSSProperties;
}

function readColor(value: unknown) {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
}

export function readEditorFont(): EditorFont {
    try {
        const value = localStorage.getItem(EDITOR_FONT_KEY);
        return value === "serif" || value === "mono" ? value : "system";
    } catch {
        return "system";
    }
}

export function syncedWallpaper() {
    const value = localStorage.getItem(SYNC_WALLPAPER_KEY);
    return isWallpaper(value) ? value : undefined;
}

export function readEditorWallpaper(): EditorWallpaper {
    try {
        const value = syncedWallpaper() ?? localStorage.getItem(EDITOR_WALLPAPER_KEY);
        return isWallpaper(value) ? value : "plain";
    } catch {
        return "plain";
    }
}

export function readNoteEditorStyle(noteId: string): NoteEditorStyle {
    try {
        const value = JSON.parse(localStorage.getItem(`${NOTE_EDITOR_STYLE_PREFIX}${noteId}`) || "null") as Partial<NoteEditorStyle> | null;
        const synced = syncedWallpaper();
        return {
            syncWallpaper: !!synced,
            paperColor: readColor(value?.paperColor),
            spacing: value?.spacing === "compact" || value?.spacing === "relaxed" ? value.spacing : "standard",
            textColor: readColor(value?.textColor),
            font: value?.font === "system" || value?.font === "serif" || value?.font === "mono" ? value.font : readEditorFont(),
            wallpaper: synced ?? (isWallpaper(value?.wallpaper) ? value.wallpaper :
                noteId.startsWith("tutorial-0-") && localStorage.getItem(EDITOR_WALLPAPER_KEY) === null ? "spring" : readEditorWallpaper()),
        };
    } catch {
        return { font: readEditorFont(), wallpaper: readEditorWallpaper() };
    }
}

export function writeNoteEditorStyle(noteId: string, change: Partial<NoteEditorStyle>) {
    const key = NOTE_EDITOR_STYLE_PREFIX + noteId;
    try {
        const { syncWallpaper, ...local } = change;
        if (syncWallpaper === false) localStorage.setItem(SYNC_WALLPAPER_KEY, "");
        if (syncWallpaper || (local.wallpaper && syncedWallpaper())) {
            localStorage.setItem(SYNC_WALLPAPER_KEY, local.wallpaper ?? readNoteEditorStyle(noteId).wallpaper);
            delete local.wallpaper;
        }
        if (!Object.keys(local).length) return true;
        const current = JSON.parse(localStorage.getItem(key) || "{}");
        localStorage.setItem(key, JSON.stringify({ ...current, ...local }));
        return true;
    } catch { return false; }
}
