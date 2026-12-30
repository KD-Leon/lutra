import { gsap } from "gsap";

export function animateWelcome(hero: HTMLElement) {
    const entrance = gsap.context(() => {
        gsap.from(".river-lead > *", { y: 14, opacity: 0, stagger: .09, duration: .7, ease: "power3.out" });
        gsap.from(".river-landscape", { scale: 1.035, duration: 2, ease: "power2.out" });
    }, hero);

    const canvas = hero.querySelector("canvas");
    const image = hero.querySelector("img");
    let disposed = false;
    let release: (() => void) | undefined;
    if (canvas && image) {
        void Promise.all([import("./welcome-current"), image.decode()])
            .then(([{ drawCurrent }]) => {
                if (!disposed) release = drawCurrent(canvas, image);
            })
            .catch(() => console.warn("Welcome animation unavailable"));
    }
    return () => {
        disposed = true;
        release?.();
        entrance.revert();
    };
}
