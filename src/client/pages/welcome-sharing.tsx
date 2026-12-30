import { useState } from "react";
import { gsap } from "gsap";
import {
    ArrowUp, BatteryFull, Check, ChevronDown, Eye, Link2, MessageCircle, MousePointer2,
    PenLine, Share2, Wifi,
} from "lucide-react";
import { BrandMark } from "@/components/brand";
import { useDemoPlayback } from "./welcome-playback";
import { useT } from "@/i18n";
import river from "./river.webp";
import "@/styles/welcome-sharing.css";

const accessIcons = { view: Eye, comment: MessageCircle, edit: PenLine };

function SampleNote() {
    const t = useT();
    return <div className="transfer-note">
        <strong>{t("home.welcome.demo.title")}</strong>
        <img src={river} alt="" />
        <p>{t("home.welcome.demo.text")}</p>
    </div>;
}

function shareSequence(_stage: HTMLElement, finish: () => void) {
    const sequence = gsap.timeline({ paused: true, defaults: { ease: "power2.inOut", duration: .4 }, onComplete: finish });
    function click(left: string, top: string) {
        sequence.to(".transfer-pointer", { left, top, duration: .68 })
            .to(".transfer-pointer", { scale: .72, duration: .12, repeat: 1, yoyo: true });
    }
    sequence.set(".transfer-phone, .transfer-reader, .transfer-sent, .transfer-chat, .transfer-panel, .transfer-copied, .transfer-choice", { autoAlpha: 0 })
        .set(".transfer-pointer", { left: "41%", top: "56%" })
        .set(".transfer-link", { opacity: 0 })
        .to(".transfer-pointer", { opacity: 1, duration: .45 });
    click("93%", "8%");
    sequence.fromTo(".transfer-panel", { y: -8, scale: .96 }, { y: 0, scale: 1, autoAlpha: 1 });
    click("86%", "30%");
    sequence.fromTo(".transfer-choice", { y: -5 }, { autoAlpha: 1, y: 0, duration: .2 });
    click("74%", "41%");
    sequence.set(".transfer-private", { autoAlpha: 0 })
        .to(".transfer-choice", { autoAlpha: 0, duration: .16 });
    click("78%", "54%");
    sequence.to(".transfer-copied", { autoAlpha: 1, duration: .15 })
        .to(".transfer-panel", { autoAlpha: 0, y: -8 }, "+=.75")
        .fromTo(".transfer-chat", { y: 24 }, { autoAlpha: 1, y: 0 }, "<.15");
    click("68%", "75%");
    sequence.to(".transfer-link", { opacity: 1, duration: .2 });
    click("91%", "75%");
    sequence.set(".transfer-link", { opacity: 0 })
        .fromTo(".transfer-sent", { y: 25 }, { y: 0, autoAlpha: 1 })
        .to(".transfer-pointer", { opacity: 0 }, "<")
        .to(".transfer-chat", { autoAlpha: 0 }, "+=.7")
        .to(".transfer-screen > .transfer-bar span", { opacity: 0 }, "<")
        .fromTo(".transfer-phone", { yPercent: 18, xPercent: 16 }, { autoAlpha: 1, yPercent: 0, xPercent: 0, duration: .75, ease: "power3.out" }, "<")
        .from(".transfer-alert", { y: -22, opacity: 0 }, "-=.25")
        .fromTo(".transfer-touch", { scale: .5, opacity: 0 }, { scale: 1.6, opacity: 1, duration: .25 }, "+=.55")
        .to(".transfer-touch", { opacity: 0, duration: .16 })
        .fromTo(".transfer-reader", { yPercent: 100 }, { yPercent: 0, autoAlpha: 1, duration: .6, ease: "power3.out" })
        .from(".transfer-reader .transfer-note", { opacity: 0, y: 12 }, "-=.25");
    return sequence;
}

export function SharingSection() {
    const t = useT();
    const [mode, setMode] = useState<keyof typeof accessIcons>("view");
    const Icon = accessIcons[mode];
    const { stage, control } = useDemoPlayback(shareSequence, mode);
    return (
        <section className="river-sharing" id="sharing">
            <div className="transfer-heading">
                <div>
                    <h2>{t("home.welcome.landing.open")}{" "}{t("home.welcome.landing.guest")}</h2>
                    <p>{t("home.welcome.landing.permissions")}</p>
                </div>
                <div className="transfer-controls">
                    <div className="river-modes" role="group" aria-label={t("share.access.label")}>
                        {(["view", "comment", "edit"] as const).map(level => {
                            const Symbol = accessIcons[level];
                            return <button key={level} type="button" aria-pressed={mode === level} onClick={() => setMode(level)}>
                                <Symbol size={16} />{t(`share.permission.${level}`)}
                            </button>;
                        })}
                    </div>
                    {control}
                </div>
            </div>
            <div className="transfer-stage" ref={stage} aria-hidden>
                <div className="transfer-laptop">
                    <div className="transfer-screen">
                        <div className="transfer-bar">
                            <BrandMark />{t("common.appName")}
                            <span><Share2 />{t("share.title")}</span>
                        </div>
                        <SampleNote />
                        <div className="transfer-panel">
                            <strong>{t("share.viaLink")}</strong>
                            <div>
                                <Icon />{t(`share.access.${mode}`)}
                                <em className="transfer-private">{t("share.access.collab")}</em>
                                <ChevronDown />
                            </div>
                            <div className="transfer-choice"><Icon />{t(`share.access.${mode}`)}</div>
                            <p>{t(`share.hints.${mode}`)}</p>
                            <span><Link2 />{t("share.copyLink")}<b className="transfer-copied"><Check />{t("share.linkCopied")}</b></span>
                        </div>
                        <div className="transfer-chat">
                            <strong><MessageCircle />{t("home.welcome.demo.guest")}</strong>
                            <div className="transfer-sent"><Link2 />{t("home.welcome.demo.title")}<Check /></div>
                            <div><span className="transfer-link">{t("home.welcome.demo.title")}</span><ArrowUp /></div>
                        </div>
                        <MousePointer2 className="transfer-pointer" />
                    </div>
                </div>
                <div className="transfer-phone">
                    <div className="transfer-status">9:41 <Wifi /><BatteryFull /></div>
                    <div className="transfer-alert">
                        <b><MessageCircle />{t("home.welcome.landing.incoming")}</b>
                        <span><Link2 />{t("home.welcome.demo.title")}</span>
                        <i className="transfer-touch" />
                    </div>
                    <div className="transfer-reader">
                        <div className="transfer-bar"><BrandMark />{t("common.appName")}<span><Icon />{t(`share.permission.${mode}`)}</span></div>
                        <SampleNote />
                        <div><Check />{t("home.welcome.landing.opened")}</div>
                    </div>
                </div>
            </div>
            <p className="transfer-caption" aria-live="polite">{t(`share.hints.${mode}`)}</p>
        </section>
    );
}
