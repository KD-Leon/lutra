import { Compass, Search, Share2, Star, Trash2, Users, type LucideIcon } from "lucide-react";

const sizes = {
    star: [432, 395], book: [432, 395],
    peek: [320, 263], cover: [320, 263],
    mail: [384, 431], search: [384, 431],
    think: [384, 384], broom: [384, 384], gift: [384, 384], map: [384, 384],
} as const;
type Pose = keyof typeof sizes;

const scenes = new Map<LucideIcon, Pose>([
    [Star, "star"], [Search, "search"], [Trash2, "broom"],
    [Share2, "gift"], [Users, "gift"], [Compass, "map"],
]);

export function Mascot({ pose }: { pose: Pose }) {
    const [width, height] = sizes[pose];
    return <img src={`/otter-${pose}.webp`} alt="" width={width} height={height}
        draggable={false} data-pose={pose} className="pointer-events-none select-none" />;
}

export function ReadingOtter({ icon }: { icon: LucideIcon }) {
    return <div className="mb-4 w-32"><Mascot pose={scenes.get(icon) ?? "book"} /></div>;
}
