type Visit = { id: string; openedAt: number; shared: boolean };

export function recentKey(userId: string) {
    return `kern:recent:${userId}`;
}

export function readVisits(userId: string): Visit[] {
    const stored = localStorage.getItem(recentKey(userId));
    if (!stored) return [];
    const visits: unknown = JSON.parse(stored);
    if (!Array.isArray(visits) || !visits.every(v => typeof v?.id === "string" && Number.isFinite(v.openedAt) && typeof v.shared === "boolean")) {
        throw new TypeError("Invalid recent notes");
    }
    return visits;
}

export function recordVisit(userId: string, id: string, shared: boolean) {
    try {
        const visits = readVisits(userId).filter(v => v.id !== id);
        visits.unshift({ id, openedAt: Date.now(), shared });
        localStorage.setItem(recentKey(userId), JSON.stringify(visits.slice(0, 100)));
    } catch {
        // Storage restrictions must never prevent opening the editor.
    }
}
