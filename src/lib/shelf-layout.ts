export const CARD_WIDTH = 187;
export const GRID_GAP = 24;
export const COVER_RATIO = 0.74;
export const META_HEIGHT = 32;
export const gridStyle = {
    gridTemplateColumns: `repeat(auto-fill, minmax(0, min(${CARD_WIDTH}px, (100% - ${GRID_GAP}px) / 2)))`,
    gap: GRID_GAP,
};
export const shelfSlot = { aspectRatio: COVER_RATIO, paddingBottom: META_HEIGHT, boxSizing: "content-box" } as const;
