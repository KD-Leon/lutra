export function resendSeconds(deadlines: ReadonlyMap<string, number>, email: string, now: number) {
    const until = deadlines.get(email.trim().toLowerCase()) ?? 0;
    return Math.max(0, Math.ceil((until - now) / 1000));
}
