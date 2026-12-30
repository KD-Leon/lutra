import { gsap } from "gsap";

export function annotationSequence(stage: HTMLElement, finish: () => void) {
    const sequence = gsap.timeline({ paused: true, onComplete: finish, defaults: { duration: .4, ease: "power2.inOut" } });
    const screen = stage.querySelector(".transfer-screen")!;
    function point(selector: string, fraction = .5) {
        const target = screen.querySelector(selector)!;
        function position() {
            const bounds = screen.getBoundingClientRect();
            const rect = target.getBoundingClientRect();
            return {
                left: (rect.left + rect.width * fraction - bounds.left) / bounds.width * 100 + "%",
                top: (rect.top + rect.height / 2 - bounds.top) / bounds.height * 100 + "%",
            };
        }
        return { left: () => position().left, top: () => position().top };
    }
    function click(selector: string) {
        sequence.to(".transfer-pointer", { ...point(selector), duration: .55 })
            .to(".transfer-pointer", { scale: .74, duration: .12, repeat: 1, yoyo: true });
    }

    sequence.set(".annotation-tool, .annotation-compose, .river-thread, .annotation-reply", { autoAlpha: 0 })
        .set(".annotation-count", { autoAlpha: 0 })
        .set(".river-passage mark", { "--badge": 0 })
        .set(".transfer-pointer", { left: "15%", top: "45%" })
        .set(".river-passage mark", { backgroundSize: "0% 100%" })
        .to(".transfer-pointer", { opacity: 1, duration: .3 }, .35)
        .to(".transfer-pointer", { ...point("mark", 0), duration: .7 })
        .to(".transfer-pointer", { ...point("mark", 1), duration: .95, ease: "power1.inOut" })
        .to(".river-passage mark", { backgroundSize: "100% 100%", duration: .95, ease: "power1.inOut" }, "<")
        .to(".annotation-tool", { autoAlpha: 1, duration: .2 });
    click(".annotation-tool");
    sequence.to(".annotation-tool", { autoAlpha: 0, duration: .18 })
        .fromTo(".annotation-compose", { y: 12 }, { autoAlpha: 1, y: 0 }, "<");
    click(".annotation-draft");
    sequence.fromTo(".annotation-draft span", { opacity: 0 }, { opacity: 1, duration: .04, stagger: { amount: 1.9 } })
        .to(".transfer-pointer", { opacity: 0, duration: .15 }, "<")
        .to(".transfer-pointer", { opacity: 1, duration: .15 });
    click(".annotation-send");
    sequence.to(".annotation-compose", { autoAlpha: 0, duration: .18 })
        .set(".river-passage mark", { "--badge": 1, textDecorationLine: "underline" })
        .set(".annotation-count", { autoAlpha: 1 });
    click("mark");
    sequence.to(".transfer-pointer", { autoAlpha: 0, duration: .18 })
        .fromTo(".river-thread", { y: 8 }, { autoAlpha: 1, y: 0 })
        .fromTo(".annotation-reply", { y: 8 }, { autoAlpha: 1, y: 0 }, "+=.95");
    return sequence;
}
