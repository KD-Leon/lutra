import type { Transition, Variants } from "motion/react";

// Single motion language for the app: short, soft deceleration, small travel.
// Every animated surface imports its variants from here so timing and easing
// never drift between dialogs, popovers and lists.
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN: [number, number, number, number] = [0.4, 0, 1, 1];

export const enter: Transition = { duration: 0.22, ease: EASE_OUT };
const exit: Transition = { duration: 0.14, ease: EASE_IN };

export const backdrop: Variants = {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: { duration: 0.18, ease: "linear" } },
    exit: { opacity: 0, transition: exit },
};

export const dialogPanel: Variants = {
    hidden: { opacity: 0, scale: 0.97, y: 8 },
    show: { opacity: 1, scale: 1, y: 0, transition: enter },
    exit: { opacity: 0, scale: 0.98, y: 4, transition: exit },
};

export const popover: Variants = {
    hidden: { opacity: 0, scale: 0.96, y: -4 },
    show: { opacity: 1, scale: 1, y: 0, transition: { ...enter, duration: 0.16 } },
    exit: { opacity: 0, scale: 0.97, y: -2, transition: { ...exit, duration: 0.1 } },
};

export const collapse: Variants = {
    hidden: { height: 0, opacity: 0 },
    show: { height: "auto", opacity: 1, transition: enter },
    exit: { height: 0, opacity: 0, transition: exit },
};

export const slideInRight: Variants = {
    hidden: { opacity: 0, x: 32 },
    show: { opacity: 1, x: 0, transition: enter },
    exit: { opacity: 0, x: 32, transition: exit },
};

export const sheet: Variants = {
    hidden: { y: "100%" },
    show: { y: 0, transition: enter },
    exit: { y: "100%", transition: exit },
};

export const sidePanel: Variants = {
    hidden: { opacity: 0, scale: 0.95, x: -12 },
    show: { opacity: 1, scale: 1, x: 0, transition: { ...enter, duration: 0.16 } },
    exit: { opacity: 0, scale: 0.97, x: -8, transition: { ...exit, duration: 0.12 } },
};
