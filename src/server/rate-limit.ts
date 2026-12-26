type Bucket = { count: number; resetAt: number };

export class RateLimiter {
    private readonly buckets = new Map<string, Bucket>();
    private readonly sweepTimer: ReturnType<typeof setInterval>;

    constructor(private readonly maxKeys = 50_000) {
        this.sweepTimer = setInterval(() => this.sweep(), 60_000);
        this.sweepTimer.unref?.();
    }

    consume(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number } {
        const now = Date.now();
        let bucket = this.buckets.get(key);
        if (!bucket || bucket.resetAt <= now) {
            if (this.buckets.size >= this.maxKeys) this.sweep(now);
            if (this.buckets.size >= this.maxKeys) {
                const oldest = this.buckets.keys().next().value;
                if (oldest !== undefined) this.buckets.delete(oldest);
            }
            bucket = { count: 0, resetAt: now + windowMs };
            this.buckets.set(key, bucket);
        }
        bucket.count++;
        if (bucket.count > limit) {
            return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
        }
        return { allowed: true, retryAfterSeconds: 0 };
    }

    private sweep(now = Date.now()) {
        for (const [key, bucket] of this.buckets) {
            if (bucket.resetAt <= now) this.buckets.delete(key);
        }
    }

    close() {
        clearInterval(this.sweepTimer);
    }
}
