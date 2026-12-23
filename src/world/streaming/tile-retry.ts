export const MISSING_RETRY_MS = 30_000;
const MAX_BACKOFF_MS = 300_000;
const MISSING_CACHE_LIMIT = 1_024;

export class RetryHints {
  serverUntil = 0;
  absent = false;

  observe(response: Response): void {
    if (response.status === 404 || response.status === 410) this.absent = true;
    if (response.status !== 429 && response.status !== 503) return;
    const value = response.headers.get('Retry-After')?.trim();
    if (!value) return;
    const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    if (Number.isFinite(ms) && ms > 0) {
      this.serverUntil = Math.max(this.serverUntil, performance.now() + ms);
    }
  }
}

export class TileRetryCache {
  private readonly failures = new Map<
    string,
    { delay: number; retryAt: number; serverUntil: number }
  >();

  retryAt(key: string, requireReal = false): number {
    const failure = this.failures.get(key);
    if (!failure) return 0;
    return requireReal ? failure.serverUntil : failure.retryAt;
  }

  defer(key: string, { serverUntil, absent }: RetryHints, requireReal: boolean): void {
    if (requireReal && !serverUntil) return;
    const previous = this.failures.get(key);
    const delay = absent
      ? MAX_BACKOFF_MS
      : previous
        ? Math.min(previous.delay * 2, MAX_BACKOFF_MS)
        : MISSING_RETRY_MS;
    this.failures.delete(key);
    if (this.failures.size >= MISSING_CACHE_LIMIT) {
      const oldest = this.failures.keys().next().value;
      if (oldest !== undefined) this.failures.delete(oldest);
    }
    this.failures.set(key, {
      delay,
      serverUntil,
      retryAt: Math.max(performance.now() + delay, serverUntil),
    });
  }

  delete(key: string): void {
    this.failures.delete(key);
  }

  clear(): void {
    this.failures.clear();
  }
}
