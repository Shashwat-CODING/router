import { CacheEntry, CacheStats } from '../../types/router';

/**
 * Options for {@link CacheLayer}.
 */
export interface CacheLayerOptions {
  /** Maximum number of live entries before the least-recently-used one is evicted. */
  capacity?: number;
  /** Time-to-live for each entry in milliseconds. */
  ttlMs?: number;
  /** Clock injection so tests can advance time deterministically. */
  now?: () => number;
}

/**
 * The office cache layer: the shelf of recently pulled records right next to the clerks.
 *
 * A TTL + LRU store with no DOM or framework dependencies, so it can be unit tested in Node.
 * Insertion order of the backing Map is used as the recency list: reading or writing a key
 * deletes and re-inserts it, which moves it to the end (most recently used).
 */
export class CacheLayer<T> {
  public readonly capacity: number;
  public readonly ttlMs: number;

  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly now: () => number;

  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private expirations = 0;

  constructor(options: CacheLayerOptions = {}) {
    this.capacity = Math.max(1, Math.floor(options.capacity ?? 64));
    this.ttlMs = Math.max(1, Math.floor(options.ttlMs ?? 30_000));
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Read a key. Counts a hit, or a miss when the key is absent or its TTL has elapsed
   * (an expired entry is removed and also counted as an expiration).
   */
  public get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }

    if (entry.expiresAt <= this.now()) {
      this.store.delete(key);
      this.expirations += 1;
      this.misses += 1;
      return undefined;
    }

    // Refresh recency: delete + re-set moves the key to the end of the Map's order.
    this.store.delete(key);
    entry.hits += 1;
    this.store.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  /** Store (or replace) a value, evicting the least-recently-used entry when over capacity. */
  public set(key: string, value: T, sizeBytes = 0): void {
    const at = this.now();
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, {
      key,
      value,
      storedAt: at,
      expiresAt: at + this.ttlMs,
      hits: 0,
      sizeBytes,
    });

    while (this.store.size > this.capacity) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
      this.evictions += 1;
    }
  }

  /** True when the key is present and not expired. Does not affect hit/miss counters. */
  public has(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (entry.expiresAt <= this.now()) {
      this.store.delete(key);
      this.expirations += 1;
      return false;
    }
    return true;
  }

  /** Remove one key. Returns true when something was removed. */
  public delete(key: string): boolean {
    return this.store.delete(key);
  }

  /** Drop every entry. Counters are kept so the hit rate remains meaningful. */
  public clear(): void {
    this.store.clear();
  }

  /**
   * Snapshot of the live (non-expired) entries, most recently used first.
   * Copies are returned so callers cannot mutate cache state.
   */
  public entries(): CacheEntry<T>[] {
    const at = this.now();
    const out: CacheEntry<T>[] = [];
    for (const entry of this.store.values()) {
      if (entry.expiresAt <= at) continue;
      out.push({ ...entry });
    }
    return out.reverse();
  }

  /** Milliseconds until the entry expires, or 0 when absent/expired. */
  public ttlRemainingMs(key: string): number {
    const entry = this.store.get(key);
    if (!entry) return 0;
    return Math.max(0, entry.expiresAt - this.now());
  }

  /** Aggregate counters for the UI. */
  public stats(): CacheStats {
    const at = this.now();
    let live = 0;
    for (const entry of this.store.values()) {
      if (entry.expiresAt > at) live += 1;
    }
    const reads = this.hits + this.misses;
    return {
      entries: live,
      capacity: this.capacity,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      expirations: this.expirations,
      hitRatePct: reads === 0 ? 0 : Number(((this.hits / reads) * 100).toFixed(1)),
    };
  }
}
