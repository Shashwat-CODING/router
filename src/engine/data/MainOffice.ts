import {
  CacheEntry,
  CacheStats,
  DatabaseStats,
  LookupResult,
  OfficeActivity,
  OfficeRecord,
  OfficeStaff,
  RouterDeviceProfile,
} from '../../types/router';
import { CacheLayer } from './CacheLayer';
import { DatabaseLayer } from './DatabaseLayer';
import { DummyRouterInfoSource, RouterInfoSource } from './RouterInfoSource';

/** Options for {@link MainOffice}. */
export interface MainOfficeOptions {
  /** The shelf of hot records. */
  cache: CacheLayer<OfficeRecord>;
  /** The authoritative vault. */
  db: DatabaseLayer;
  /** Router device information provider (dummy until an endpoint exists). */
  routerInfo?: RouterInfoSource;
  /** Clock injection for deterministic tests. */
  now?: () => number;
}

/** Everything the UI needs in one immutable snapshot. */
export interface OfficeSnapshot {
  /** Staff roster with what each person is doing. */
  staff: OfficeStaff[];
  /** Most recent lookups, newest first. */
  activity: OfficeActivity[];
  /** Cache counters. */
  cacheStats: CacheStats;
  /** Database counters. */
  dbStats: DatabaseStats;
  /** Live cache entries, most recently used first. */
  cacheEntries: CacheEntry<OfficeRecord>[];
  /** Last fetched router device profile, or null before the first fetch. */
  routerProfile: RouterDeviceProfile | null;
  /** Lookups that found nothing anywhere. */
  notFoundCount: number;
  /** Lookups served without touching the database. */
  cacheServedCount: number;
  /** Lookups that had to fall back to the database. */
  dbServedCount: number;
}

const MAX_ACTIVITY = 50;

const STAFF_SEED: Array<Omit<OfficeStaff, 'state' | 'currentRecordId'>> = [
  { id: 'STF-01', name: 'Ananya Rao', role: 'clerk', desk: 'cache' },
  { id: 'STF-02', name: 'Marcus Feld', role: 'cache-keeper', desk: 'cache' },
  { id: 'STF-03', name: 'Priya Natarajan', role: 'clerk', desk: 'database' },
  { id: 'STF-04', name: 'Tomas Lindqvist', role: 'db-archivist', desk: 'database' },
  { id: 'STF-05', name: 'Dana Okonkwo', role: 'router-operator', desk: 'router' },
  { id: 'STF-06', name: 'Hiroshi Tanabe', role: 'clerk', desk: 'cache' },
];

/**
 * The main office: the floor where every request is handled.
 *
 * It owns the cache layer, the database layer and the staff, and it is the single hub the
 * screens subscribe to. Every read follows exactly one path:
 *
 *   1. ask the cache          -> HIT, the database is never touched
 *   2. on a miss, ask the DB  -> MISS_DB_HIT, and the record is filed into the cache
 *   3. nothing anywhere       -> NOT_FOUND, reported explicitly (negatives are not cached)
 */
export class MainOffice {
  public readonly cache: CacheLayer<OfficeRecord>;
  public readonly db: DatabaseLayer;
  public readonly routerInfo: RouterInfoSource;

  private readonly now: () => number;
  private readonly listeners = new Set<(snapshot: OfficeSnapshot) => void>();
  /**
   * Lookup-event listeners. The 3D office subscribes here to turn each read into a
   * physical errand (a clerk walking to the cache shelf, or a runner going to the vault).
   */
  private readonly lookupListeners = new Set<
    (recordId: string, result: LookupResult<OfficeRecord>) => void
  >();

  private staff: OfficeStaff[];
  private activity: OfficeActivity[] = [];
  private routerProfile: RouterDeviceProfile | null = null;
  /** Real counters from data.kouzu.in; when set they replace the local cache/DB stats. */
  private liveCacheStats: Partial<CacheStats> | null = null;
  private liveDbStats: Partial<DatabaseStats> | null = null;

  private activitySeq = 0;
  private notFoundCount = 0;
  private cacheServedCount = 0;
  private dbServedCount = 0;

  private simAccumulator = 0;
  private simCursor = 0;
  private knownIds: string[] = [];
  private disposed = false;

  constructor(options: MainOfficeOptions) {
    this.cache = options.cache;
    this.db = options.db;
    this.routerInfo = options.routerInfo ?? new DummyRouterInfoSource(options.now);
    this.now = options.now ?? (() => Date.now());
    this.staff = STAFF_SEED.map((s) => ({ ...s, state: 'idle', currentRecordId: null }));
  }

  /** Preload the id list used by the simulated background traffic and the router profile. */
  public async warmUp(): Promise<void> {
    try {
      const records = await this.db.list(100);
      this.knownIds = records.map((r) => r.id);
    } catch {
      this.knownIds = [];
    }
    await this.refreshRouterProfile();
    this.emit();
  }

  /** Fetch the router device profile through {@link RouterInfoSource}. */
  public async refreshRouterProfile(): Promise<RouterDeviceProfile | null> {
    try {
      this.routerProfile = await this.routerInfo.getProfile();
    } catch {
      // Keep the previous profile when the provider fails.
    }
    if (!this.disposed) this.emit();
    return this.routerProfile;
  }

  /**
   * Run one lookup through the office. This is the only read path:
   * cache -> database -> explicit not-found.
   */
  public async lookup(id: string, staffId?: string): Promise<LookupResult<OfficeRecord>> {
    const requestedId = id.trim().toUpperCase();
    const startedAt = this.now();
    const clerk = this.pickStaff(staffId);

    // 1. The clerk checks the shelf next to the desk.
    this.setStaffState(clerk, 'searching-cache', requestedId);
    const cached = this.cache.get(requestedId);
    if (cached) {
      const result: LookupResult<OfficeRecord> = {
        status: 'HIT',
        source: 'cache',
        record: cached,
        latencyMs: Math.max(0, this.now() - startedAt),
      };
      this.cacheServedCount += 1;
      this.finishLookup(clerk, requestedId, result);
      return result;
    }

    // 2. Nothing on the shelf: walk down to the records vault.
    this.setStaffState(clerk, 'walking-to-db', requestedId);
    let record: OfficeRecord | null = null;
    try {
      record = await this.db.get(requestedId);
    } catch {
      record = null;
    }

    if (record) {
      // 3. Found it: file a copy on the shelf for the next person who asks.
      this.setStaffState(clerk, 'filing', requestedId);
      this.cache.set(requestedId, record, record.sizeBytes);
      const result: LookupResult<OfficeRecord> = {
        status: 'MISS_DB_HIT',
        source: 'database',
        record,
        latencyMs: Math.max(0, this.now() - startedAt),
      };
      this.dbServedCount += 1;
      this.finishLookup(clerk, requestedId, result);
      return result;
    }

    // 4. Neither the cache nor the vault has it. Negatives are deliberately not cached.
    const result: LookupResult<OfficeRecord> = {
      status: 'NOT_FOUND',
      source: 'none',
      id: requestedId,
      latencyMs: Math.max(0, this.now() - startedAt),
      message: `Record ${requestedId} not found in cache or database`,
    };
    this.notFoundCount += 1;
    this.finishLookup(clerk, requestedId, result);
    return result;
  }

  /** Subscribe to snapshots. Returns the unsubscribe function. */
  public subscribe(fn: (snapshot: OfficeSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /**
   * Subscribe to individual lookups as they complete (one event per lookup, after the
   * activity log is updated). Returns the unsubscribe function.
   */
  public onLookup(
    fn: (recordId: string, result: LookupResult<OfficeRecord>) => void
  ): () => void {
    this.lookupListeners.add(fn);
    return () => {
      this.lookupListeners.delete(fn);
    };
  }

  /** Immutable copy of the office state. */
  public getSnapshot(): OfficeSnapshot {
    return {
      staff: this.staff.map((s) => ({ ...s })),
      activity: this.activity.map((a) => ({ ...a })),
      cacheStats: { ...this.cache.stats(), ...(this.liveCacheStats ?? {}) },
      dbStats: { ...this.db.stats(), ...(this.liveDbStats ?? {}) },
      cacheEntries: this.cache.entries(),
      routerProfile: this.routerProfile
        ? {
            ...this.routerProfile,
            interfaces: this.routerProfile.interfaces.map((i) => ({ ...i })),
          }
        : null,
      notFoundCount: this.notFoundCount,
      cacheServedCount: this.cacheServedCount,
      dbServedCount: this.dbServedCount,
    };
  }

  /**
   * Feed real server metrics (data.kouzu.in) into the office snapshot, or pass nulls to
   * go back to the local cache/DB layer counters.
   */
  public setLiveMetrics(cache: Partial<CacheStats> | null, db: Partial<DatabaseStats> | null) {
    this.liveCacheStats = cache;
    this.liveDbStats = db;
    if (!this.disposed) this.emit();
  }

  /** True while real metrics are driving the cache/DB stats. */
  public get hasLiveMetrics(): boolean {
    return this.liveCacheStats !== null;
  }

  /** Remaining TTL of a cache key in ms (0 when absent). */
  public ttlRemainingMs(key: string): number {
    return this.cache.ttlRemainingMs(key);
  }

  /**
   * Background office traffic: roughly every 1.2s a clerk looks something up.
   * Repeats of recent ids produce cache hits; about one in ten is a bogus id so the
   * NOT FOUND path is visible in the log.
   */
  public step(dt: number): void {
    if (this.disposed || this.knownIds.length === 0) return;
    this.simAccumulator += dt;
    if (this.simAccumulator < 1.2) return;
    this.simAccumulator = 0;

    this.simCursor += 1;
    const roll = this.simCursor % 10;
    let targetId: string;
    if (roll === 7) {
      // Deliberate miss: an id that exists nowhere.
      targetId = `XYZ-${String(1000 + (this.simCursor % 900)).padStart(4, '0')}`;
    } else if (roll % 3 === 0 && this.activity.length > 0) {
      // Re-ask something recent so the cache gets credit for a hit.
      targetId = this.activity[0].recordId;
    } else {
      targetId = this.knownIds[(this.simCursor * 7) % this.knownIds.length];
    }

    const staffId = this.staff[this.simCursor % this.staff.length].id;
    void this.lookup(targetId, staffId);
  }

  /** Stop emitting and drop listeners. */
  public dispose(): void {
    this.disposed = true;
    this.listeners.clear();
    this.lookupListeners.clear();
  }

  /**
   * Resolve who handles the lookup. An explicit id wins; otherwise the first idle clerk
   * takes it (falling back to the first clerk) so manual lookups from the UI also show
   * up on the roster.
   */
  private pickStaff(staffId?: string): OfficeStaff | null {
    if (staffId) {
      return this.staff.find((s) => s.id === staffId) ?? null;
    }
    const clerks = this.staff.filter((s) => s.role === 'clerk' || s.role === 'cache-keeper');
    return clerks.find((s) => s.state === 'idle') ?? clerks[0] ?? this.staff[0] ?? null;
  }

  private setStaffState(
    clerk: OfficeStaff | null,
    state: OfficeStaff['state'],
    recordId: string | null
  ): void {
    if (!clerk) return;
    clerk.state = state;
    clerk.currentRecordId = recordId;
    clerk.desk = state === 'walking-to-db' ? 'database' : state === 'filing' ? 'database' : 'cache';
  }

  private finishLookup(
    clerk: OfficeStaff | null,
    recordId: string,
    result: LookupResult<OfficeRecord>
  ): void {
    this.activitySeq += 1;
    this.activity.unshift({
      id: `ACT-${String(this.activitySeq).padStart(6, '0')}`,
      at: this.now(),
      staffId: clerk?.id ?? 'operator',
      recordId,
      result: result.status,
      latencyMs: result.latencyMs,
    });
    if (this.activity.length > MAX_ACTIVITY) {
      this.activity.length = MAX_ACTIVITY;
    }
    if (clerk) {
      clerk.state = 'idle';
      clerk.currentRecordId = null;
    }
    this.emitLookup(recordId, result);
    this.emit();
  }

  /** Fire the lookup event exactly once per completed lookup. */
  private emitLookup(recordId: string, result: LookupResult<OfficeRecord>): void {
    if (this.disposed || this.lookupListeners.size === 0) return;
    this.lookupListeners.forEach((fn) => fn(recordId, result));
  }

  private emit(): void {
    if (this.disposed || this.listeners.size === 0) return;
    const snapshot = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snapshot));
  }
}
