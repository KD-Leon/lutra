import { Moon, Sun } from "lucide-react";
import { useIsDark, toggleDarkMode } from "@/lib/dark-mode";
import { isMac } from "@/lib/hotkeys";
import { useT } from "@/i18n";

const icon = "absolute inset-0 motion-safe:transition-[opacity,scale,rotate,filter] motion-safe:duration-200 ease-out";
const hidden = "opacity-0 scale-50 rotate-90 blur-[2px]";

export function DarkModeToggle() {
    const dark = useIsDark();
    const t = useT();

    return (
        <button
            onClick={toggleDarkMode}
            className="sidebar-icon-button"
            aria-label={t("settings.mobile.darkMode")}
            aria-pressed={dark}
            data-tip={t("settings.mobile.darkMode")}
            data-tip-keys={isMac ? "⌘D" : "Ctrl+D"}
        >
            <span className="relative size-[15px]" aria-hidden>
                <Sun size={15} strokeWidth={1.7} className={`${icon} ${dark ? "" : hidden}`} />
                <Moon size={15} strokeWidth={1.7} className={`${icon} ${dark ? hidden : ""}`} />
            </span>
        </button>
    );
}
