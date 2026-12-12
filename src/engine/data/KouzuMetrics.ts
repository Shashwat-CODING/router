import { CacheStats, DatabaseStats, ExternalDbPayload } from '../../types/router';

/**
 * Real-time aggregate metrics from https://data.kouzu.in (open, read-only, no auth).
 *
 *   GET  /api/metrics          one full snapshot
 *   WS   /api/metrics/ws       the same snapshot pushed once per second (and on connect)
 *
 * The client prefers the WebSocket, falls back to polling the REST snapshot while the
 * socket is down, and keeps retrying the socket in the background.
 */

export const KOUZU_METRICS_BASE_URL = 'https://data.kouzu.in';
export const KOUZU_METRICS_WS_URL = 'wss://data.kouzu.in/api/metrics/ws';

export interface KouzuMetricsSnapshot {
  time: string;
  uptimeSec: number;
  requests: {
    total: number;
    today: number;
    handledSinceBoot: number;
    live: number;
    peakLive: number;
    perSec: number;
    errors5xxPerSec: number;
    activeStreams: number;
    status: { '2xx': number; '3xx': number; '4xx': number; '5xx': number };
    avgMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
  };
  cache: {
    entries: number;
    maxEntries: number;
    usedMb: number;
    maxMb: number;
    usedPct: number;
    lookups: number;
    hits: number;
    misses: number;
    hitRatePct: number;
    hitsPerSec: number;
    missesPerSec: number;
    upstreamFetches: number;
    upstreamFetchesPerSec: number;
    upstreamErrors: number;
    coalesced: number;
    staleServed: number;
    evictions: number;
    expirations: number;
    inFlight: number;
  };
  database: {
    connected: boolean;
    queries: number;
    queriesPerSec: number;
    errors: number;
    slowOver500ms: number;
    avgMs: number;
    inFlight: number;
    peakInFlight: number;
    pool: { max: number; total: number; idle: number; waiting: number };
  };
  process: {
    cpuPct: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    eventLoopLagMeanMs: number;
    eventLoopLagP99Ms: number;
    cpus: number;
    loadAvg1m: number;
    systemMemUsedPct: number;
    node: string;
  };
  websocket: { clients: number; peakClients: number; totalConnections: number; messagesSent: number };
  history: {
    requests: number[];
    errors5xx: number[];
    cacheHits: number[];
    cacheMisses: number[];
    dbQueries: number[];
    upstreamFetches: number[];
  };
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const nums = (v: unknown): number[] => (Array.isArray(v) ? v.map(num) : []);

/**
 * Validates one snapshot. Returns null when the payload is not a metrics snapshot at all
 * (no requests/cache/database groups); missing numeric fields become 0.
 */
export function parseMetricsSnapshot(raw: unknown): KouzuMetricsSnapshot | null {
  const r = obj(raw);
  if (!r.requests || !r.cache || !r.database) return null;
  const q = obj(r.requests);
  const st = obj(q.status);
  const c = obj(r.cache);
  const d = obj(r.database);
  const pool = obj(d.pool);
  const p = obj(r.process);
  const w = obj(r.websocket);
  const h = obj(r.history);
  return {
    time: typeof r.time === 'string' ? r.time : new Date(0).toISOString(),
    uptimeSec: num(r.uptimeSec),
    requests: {
      total: num(q.total),
      today: num(q.today),
      handledSinceBoot: num(q.handledSinceBoot),
      live: num(q.live),
      peakLive: num(q.peakLive),
      perSec: num(q.perSec),
      errors5xxPerSec: num(q.errors5xxPerSec),
      activeStreams: num(q.activeStreams),
      status: { '2xx': num(st['2xx']), '3xx': num(st['3xx']), '4xx': num(st['4xx']), '5xx': num(st['5xx']) },
      avgMs: num(q.avgMs),
      p50Ms: num(q.p50Ms),
      p95Ms: num(q.p95Ms),
      p99Ms: num(q.p99Ms),
    },
    cache: {
      entries: num(c.entries),
      maxEntries: num(c.maxEntries),
      usedMb: num(c.usedMb),
      maxMb: num(c.maxMb),
      usedPct: num(c.usedPct),
      lookups: num(c.lookups),
      hits: num(c.hits),
      misses: num(c.misses),
      hitRatePct: num(c.hitRatePct),
      hitsPerSec: num(c.hitsPerSec),
      missesPerSec: num(c.missesPerSec),
      upstreamFetches: num(c.upstreamFetches),
      upstreamFetchesPerSec: num(c.upstreamFetchesPerSec),
      upstreamErrors: num(c.upstreamErrors),
      coalesced: num(c.coalesced),
      staleServed: num(c.staleServed),
      evictions: num(c.evictions),
      expirations: num(c.expirations),
      inFlight: num(c.inFlight),
    },
    database: {
      connected: d.connected === true,
      queries: num(d.queries),
      queriesPerSec: num(d.queriesPerSec),
      errors: num(d.errors),
      slowOver500ms: num(d.slowOver500ms),
      avgMs: num(d.avgMs),
      inFlight: num(d.inFlight),
      peakInFlight: num(d.peakInFlight),
      pool: { max: num(pool.max), total: num(pool.total), idle: num(pool.idle), waiting: num(pool.waiting) },
    },
    process: {
      cpuPct: num(p.cpuPct),
      rssMb: num(p.rssMb),
      heapUsedMb: num(p.heapUsedMb),
      heapTotalMb: num(p.heapTotalMb),
      eventLoopLagMeanMs: num(p.eventLoopLagMeanMs),
      eventLoopLagP99Ms: num(p.eventLoopLagP99Ms),
      cpus: num(p.cpus),
      loadAvg1m: num(p.loadAvg1m),
      systemMemUsedPct: num(p.systemMemUsedPct),
      node: typeof p.node === 'string' ? p.node : '',
    },
    websocket: {
      clients: num(w.clients),
      peakClients: num(w.peakClients),
      totalConnections: num(w.totalConnections),
      messagesSent: num(w.messagesSent),
    },
    history: {
      requests: nums(h.requests),
      errors5xx: nums(h.errors5xx),
      cacheHits: nums(h.cacheHits),
      cacheMisses: nums(h.cacheMisses),
      dbQueries: nums(h.dbQueries),
      upstreamFetches: nums(h.upstreamFetches),
    },
  };
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Maps the real PostgreSQL group onto the DB vault payload. Only fields the API really
 * provides are set; anything it does not report (replication lag, storage TB, coolant)
 * is left out so the vault keeps its own value instead of showing an invented one.
 * The API has no read/write split, so all queries are reported as reads.
 */
export function metricsToDbPayload(
  snap: KouzuMetricsSnapshot,
  prev: KouzuMetricsSnapshot | null
): ExternalDbPayload {
  const db = snap.database;
  const newQueries = prev ? Math.max(0, db.queries - prev.database.queries) : 0;
  const newErrors = prev ? Math.max(0, db.errors - prev.database.errors) : 0;
  const payload: ExternalDbPayload = {
    qps: round1(db.queriesPerSec),
    readsPerSec: round1(db.queriesPerSec),
    writesPerSec: 0,
    p99LatencyMs: round1(Math.max(0.1, db.avgMs)),
    activeConnections: db.pool.total,
    cacheHitPct: round1(clamp(snap.cache.hitRatePct, 0, 100)),
    shards: [
      {
        id: 'db-exa-01',
        cpuLoad: round1(clamp(snap.process.cpuPct, 0, 100)),
        activeQueries: db.inFlight,
        status: !db.connected ? 'degraded' : db.pool.waiting > 0 || db.inFlight >= db.pool.max ? 'busy' : 'online',
      },
    ],
  };
  if (newQueries > 0 || newErrors > 0) {
    payload.queries = [
      {
        op: 'SELECT',
        targetShard: 'DB-EXA-01',
        durationMs: round1(db.avgMs),
        rowsAffected: newQueries,
        ok: newErrors === 0,
      },
    ];
  }
  return payload;
}

/** Real server LRU cache counters in the office's CacheStats shape. */
export function metricsToCacheStats(snap: KouzuMetricsSnapshot): Partial<CacheStats> {
  const c = snap.cache;
  return {
    entries: c.entries,
    capacity: c.maxEntries,
    hits: c.hits,
    misses: c.misses,
    evictions: c.evictions,
    expirations: c.expirations,
    hitRatePct: round1(clamp(c.hitRatePct, 0, 100)),
  };
}

/** Real PostgreSQL counters in the office's DatabaseStats shape. */
export function metricsToDatabaseStats(snap: KouzuMetricsSnapshot): Partial<DatabaseStats> {
  const d = snap.database;
  return {
    reads: d.queries,
    found: Math.max(0, d.queries - d.errors),
    errors: d.errors,
    avgLatencyMs: round1(d.avgMs),
  };
}

export type KouzuMetricsStatus = 'idle' | 'connecting' | 'live' | 'polling' | 'offline';

interface WsLike {
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev?: unknown) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
  close(): void;
}

export interface KouzuMetricsClientOptions {
  baseUrl?: string;
  wsUrl?: string;
  /** WebSocket constructor; null disables the socket (REST polling only). */
  WebSocketImpl?: (new (url: string) => WsLike) | null;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  /** REST poll interval while the socket is down. */
  pollMs?: number;
  /** Delay before retrying the socket. */
  reconnectMs?: number;
}

export class KouzuMetricsClient {
  public readonly baseUrl: string;
  public readonly wsUrl: string;
  private readonly WS: KouzuMetricsClientOptions['WebSocketImpl'];
  private readonly fetchImpl: KouzuMetricsClientOptions['fetchImpl'];
  private readonly pollMs: number;
  private readonly reconnectMs: number;

  private ws: WsLike | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pollInFlight = false;
  private started = false;
  private stopped = false;
  private status: KouzuMetricsStatus = 'idle';
  private latest: KouzuMetricsSnapshot | null = null;
  private readonly snapshotListeners = new Set<(s: KouzuMetricsSnapshot, prev: KouzuMetricsSnapshot | null) => void>();
  private readonly statusListeners = new Set<(s: KouzuMetricsStatus) => void>();

  constructor(options: KouzuMetricsClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? KOUZU_METRICS_BASE_URL).replace(/\/+$/, '');
    this.wsUrl = options.wsUrl ?? KOUZU_METRICS_WS_URL;
    this.WS =
      options.WebSocketImpl !== undefined
        ? options.WebSocketImpl
        : typeof WebSocket !== 'undefined'
          ? (WebSocket as unknown as new (url: string) => WsLike)
          : null;
    this.fetchImpl =
      options.fetchImpl ?? (typeof fetch !== 'undefined' ? (u, i) => fetch(u, i) : undefined);
    this.pollMs = options.pollMs ?? 2000;
    this.reconnectMs = options.reconnectMs ?? 5000;
  }

  public getStatus(): KouzuMetricsStatus {
    return this.status;
  }

  public getLatest(): KouzuMetricsSnapshot | null {
    return this.latest;
  }

  public onSnapshot(fn: (s: KouzuMetricsSnapshot, prev: KouzuMetricsSnapshot | null) => void): () => void {
    this.snapshotListeners.add(fn);
    return () => this.snapshotListeners.delete(fn);
  }

  public onStatus(fn: (s: KouzuMetricsStatus) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  public start() {
    if (this.started || this.stopped) return;
    this.started = true;
    this.openSocket();
  }

  public stop() {
    this.stopped = true;
    this.stopPolling();
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.snapshotListeners.clear();
    this.statusListeners.clear();
  }

  /** Applies one raw payload (WebSocket frame or REST body). Public for tests. */
  public ingest(raw: unknown, via: 'ws' | 'rest'): boolean {
    const snap = parseMetricsSnapshot(raw);
    if (!snap || this.stopped) return false;
    if (via === 'rest' && this.status === 'live') return false; // socket already feeds us
    const prev = this.latest;
    this.latest = snap;
    this.setStatus(via === 'ws' ? 'live' : 'polling');
    this.snapshotListeners.forEach((fn) => fn(snap, prev));
    return true;
  }

  private setStatus(next: KouzuMetricsStatus) {
    if (this.status === next) return;
    this.status = next;
    this.statusListeners.forEach((fn) => fn(next));
  }

  private openSocket() {
    if (this.stopped) return;
    const WS = this.WS;
    if (!WS) {
      this.startPolling();
      return;
    }
    if (this.status === 'idle') this.setStatus('connecting');
    let ws: WsLike;
    try {
      ws = new WS(this.wsUrl);
    } catch {
      this.startPolling();
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let raw: unknown;
      try {
        raw = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (this.ingest(raw, 'ws')) this.stopPolling();
    };
    ws.onerror = () => {
      if (this.ws !== ws) return;
      try {
        ws.close();
      } catch {
        // ignore
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped) return;
      if (this.status === 'live') this.setStatus('connecting');
      this.startPolling();
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer !== null || !this.WS) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.ws) this.openSocket();
    }, this.reconnectMs);
  }

  private startPolling() {
    if (this.stopped || this.pollTimer !== null || !this.fetchImpl) return;
    void this.pollOnce();
    this.pollTimer = setInterval(() => void this.pollOnce(), this.pollMs);
  }

  private stopPolling() {
    if (this.pollTimer !== null) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /** One REST snapshot request. Public for tests. */
  public async pollOnce(): Promise<void> {
    if (!this.fetchImpl || this.pollInFlight || this.stopped) return;
    this.pollInFlight = true;
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/metrics`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!this.ingest(await res.json(), 'rest') && this.status !== 'live' && !this.latest) {
        this.setStatus('offline');
      }
    } catch {
      if (this.status !== 'live') this.setStatus('offline');
    } finally {
      this.pollInFlight = false;
    }
  }
}

// ---------------------------------------------------------------------------
// HOUSE LOG: one readable line per real snapshot (what happened in the last second)
// ---------------------------------------------------------------------------

export interface HouseLogEntry {
  id: string;
  /** ISO timestamp of the snapshot the line describes. */
  time: string;
  level: 'info' | 'warn' | 'error';
  text: string;
}

/** How many house log lines the UI keeps. */
export const HOUSE_LOG_MAX = 60;

const grew = (now: number, before: number): number => Math.max(0, now - before);
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * Describe one snapshot. With a previous snapshot it reports the real counter deltas
 * (requests, cache hits/misses, DB queries, 5xx, DB errors, slow queries); for the first
 * snapshot it reports the connection and current rates.
 */
export function buildHouseLogEntry(
  snap: KouzuMetricsSnapshot,
  prev: KouzuMetricsSnapshot | null,
  seq: number
): HouseLogEntry {
  const id = `H-${String(seq).padStart(5, '0')}`;
  const time = snap.time;

  if (!prev) {
    return {
      id,
      time,
      level: snap.database.connected ? 'info' : 'warn',
      text: `Stream connected · ${snap.requests.perSec.toFixed(1)} req/s · cache ${snap.cache.hitRatePct.toFixed(1)}% hit · DB ${snap.database.connected ? 'connected' : 'disconnected'}`,
    };
  }

  if (snap.requests.handledSinceBoot < prev.requests.handledSinceBoot) {
    return { id, time, level: 'warn', text: `Server restarted · uptime ${snap.uptimeSec}s` };
  }

  const req = grew(snap.requests.handledSinceBoot, prev.requests.handledSinceBoot);
  const hits = grew(snap.cache.hits, prev.cache.hits);
  const misses = grew(snap.cache.misses, prev.cache.misses);
  const queries = grew(snap.database.queries, prev.database.queries);
  const e5xx = grew(snap.requests.status['5xx'], prev.requests.status['5xx']);
  const dbErrors = grew(snap.database.errors, prev.database.errors);
  const slow = grew(snap.database.slowOver500ms, prev.database.slowOver500ms);

  const parts = [
    plural(req, 'request', 'requests'),
    `${hits} hit / ${misses} miss`,
    plural(queries, 'DB query', 'DB queries'),
  ];
  if (e5xx > 0) parts.push(plural(e5xx, '5xx error', '5xx errors'));
  if (dbErrors > 0) parts.push(plural(dbErrors, 'DB error', 'DB errors'));
  if (slow > 0) parts.push(plural(slow, 'slow query', 'slow queries'));

  const level: HouseLogEntry['level'] = e5xx > 0 || dbErrors > 0 ? 'error' : slow > 0 ? 'warn' : 'info';
  return { id, time, level, text: parts.join(' · ') };
}
