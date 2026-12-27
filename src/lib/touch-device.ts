import { useSyncExternalStore } from "react";

// True on phones and tablets, where touch is the main input. Checking the input
// rather than the width keeps narrow desktop windows and touchscreen laptops out.
const QUERY = "(pointer: coarse)";

function subscribe(onChange: () => void) {
    const media = window.matchMedia(QUERY);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
}

export function useTouchDevice() {
    return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}
