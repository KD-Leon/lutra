import { useLayoutEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useLanguage, useT } from "@/i18n";

export function useDemoPlayback(
    build: (stage: HTMLElement, finish: () => void) => gsap.core.Timeline,
    variant: string,
    enabled = true,
) {
    const t = useT();
    const language = useLanguage();
    const [playback, setPlayback] = useState<"playing" | "paused" | "ended">("playing");
    const stage = useRef<HTMLDivElement>(null);
    const animation = useRef<{ sequence: gsap.core.Timeline; observer: IntersectionObserver } | null>(null);


    useLayoutEffect(() => {
        const element = stage.current;
        if (!element || !enabled) return;
        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        const context = gsap.context(() => {
            const sequence = build(element, () => setPlayback("ended"));
            const observer = new IntersectionObserver(([entry]) => {
                if (entry.intersectionRatio >= .55) sequence.play();
                else sequence.pause();
            }, { threshold: .55 });
            animation.current = { sequence, observer };
        }, element);
        const demo = animation.current;
        function update() {
            if (!demo) return;
            if (media.matches) {
                demo.observer.disconnect();
                demo.sequence.progress(1).pause();
                setPlayback("ended");
            } else {
                setPlayback("playing");
                demo.sequence.pause(0);
                if (element) demo.observer.observe(element);
            }
        }
        update();
        media.addEventListener("change", update);
        return () => {
            media.removeEventListener("change", update);
            animation.current?.observer.disconnect();
            animation.current = null;
            context.revert();
        };
    }, [build, variant, language, enabled]);

    function toggle() {
        const demo = animation.current;
        if (!demo || !stage.current) return;
        if (playback === "playing") {
            demo.observer.disconnect();
            demo.sequence.pause();
            setPlayback("paused");
        } else {
            if (playback === "ended") demo.sequence.pause(0);
            demo.observer.observe(stage.current);
            demo.sequence.play();
            setPlayback("playing");
        }
    }

    const label = playback === "playing" ? t("home.welcome.landing.pause")
        : playback === "paused" ? t("home.welcome.landing.resume") : t("home.welcome.demo.replay");
    const Control = playback === "playing" ? Pause : playback === "paused" ? Play : RotateCcw;
    return {
        stage,
        control: <button type="button" onClick={toggle} aria-label={label} title={label}><Control size={17} /></button>,
    };
}
