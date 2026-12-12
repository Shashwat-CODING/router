import {
  DbAdapterConfig,
  DbClusterSummary,
  DbQueryLogEntry,
  DbShardEngine,
  DbShardNodeState,
  DbShardRole,
  DbShardStatus,
  ExternalDbPayload,
  RouterSummary,
} from '../types/router';

const INITIAL_SHARDS: Array<{
  id: string;
  code: string;
  name: string;
  role: DbShardRole;
  baseStoragePct: number;
  /** Availability zone the shard runs in. */
  region: string;
  /** Storage engine family. */
  engine: DbShardEngine;
  /** Engine build string. */
  version: string;
  /** Uptime at boot of the visualizer, seconds. */
  baseUptimeSec: number;
  /** Minutes since the last backup at boot of the visualizer. */
  backupAgeMin: number;
}> = [
  {
    id: 'db-exa-01',
    code: 'DB-EXA-01',
    name: 'Primary Ledger NVMe',
    role: 'PRIMARY',
    baseStoragePct: 68.4,
    region: 'ap-south-1a',
    engine: 'postgres-16',
    version: '16.4',
    baseUptimeSec: 3_871_204,
    backupAgeMin: 37,
  },
  {
    id: 'db-exa-02',
    code: 'DB-EXA-02',
    name: 'Write-Ahead Shard A',
    role: 'PRIMARY',
    baseStoragePct: 64.1,
    region: 'ap-south-1b',
    engine: 'postgres-16',
    version: '16.4',
    baseUptimeSec: 2_904_877,
    backupAgeMin: 52,
  },
  {
    id: 'db-exa-03',
    code: 'DB-EXA-03',
    name: 'Hot Index Cache Bank',
    role: 'REPLICA',
    baseStoragePct: 58.7,
    region: 'ap-south-1a',
    engine: 'scylla-5',
    version: '5.4.9',
    baseUptimeSec: 1_206_331,
    backupAgeMin: 118,
  },
  {
    id: 'db-exa-04',
    code: 'DB-EXA-04',
    name: 'Sync Read Replica B',
    role: 'REPLICA',
    baseStoragePct: 61.9,
    region: 'ap-south-1c',
    engine: 'postgres-16',
    version: '16.3',
    baseUptimeSec: 5_412_090,
    backupAgeMin: 71,
  },
  {
    id: 'db-exa-05',
    code: 'DB-EXA-05',
    name: 'Columnar Analytics Core',
    role: 'ANALYTICS',
    baseStoragePct: 74.2,
    region: 'ap-south-1b',
    engine: 'clickhouse-24',
    version: '24.8.4.13',
    baseUptimeSec: 864_517,
    backupAgeMin: 203,
  },
  {
    id: 'db-exa-06',
    code: 'DB-EXA-06',
    name: 'Cold Snapshot Vault',
    role: 'ARCHIVE',
    baseStoragePct: 81.5,
    region: 'ap-south-1c',
    engine: 'clickhouse-24',
    version: '24.3.12.75',
    baseUptimeSec: 9_733_402,
    backupAgeMin: 14,
  },
];

export const DB_SAMPLE_JSON_SCHEMA = `{
  "qps": 4820,
  "readsPerSec": 3910,
  "writesPerSec": 910,
  "p99LatencyMs": 4.2,
  "activeConnections": 348,
  "cacheHitPct": 99.1,
  "replicationLagMs": 1.8,
  "storageUsedTb": 842.6,
  "storageTotalTb": 1280,
  "coolantTempC": 21.4,
  "shards": [
    { "id": "db-exa-01", "cpuLoad": 54, "iops": 62000, "storagePct": 68.4, "tempC": 37.2, "activeQueries": 44, "status": "online" }
  ],
  "queries": [
    { "op": "SELECT", "targetShard": "DB-EXA-01", "durationMs": 1.4, "rowsAffected": 128, "ok": true }
  ]
}`;

const CONFIG_STORAGE_KEY = 'aether_mesh_db_adapter_v1';

function formatClockTime(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export class DbTelemetryEngine {
  public shards: DbShardNodeState[];
  public queries: DbQueryLogEntry[] = [];
  private summary: DbClusterSummary;
  private config: DbAdapterConfig;

  private ws: WebSocket | null = null;
  private restTimer: number | null = null;
  /** True while a REST poll is awaiting its response (prevents overlapping polls). */
  private restInFlight = false;
  private reconnectTimer: number | null = null;
  private simAccumulator = 0;
  private queryAccumulator = 0;
  private seqCounter = 100;
  private disposed = false;
  private listeners = new Set<() => void>();

  constructor() {
    this.config = this.loadSavedConfig();
    this.shards = INITIAL_SHARDS.map((s, idx) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      role: s.role,
      status: 'online',
      cpuLoad: 36 + idx * 4,
      iops: 34000 + idx * 4800,
      storagePct: s.baseStoragePct,
      tempC: 34.5 + idx * 0.8,
      activeQueries: 18 + idx * 5,
      replicationLagMs: idx === 0 ? 0 : 1.1 + idx * 0.3,
      region: s.region,
      engine: s.engine,
      version: s.version,
      uptimeSec: s.baseUptimeSec,
      connections: 41 + idx * 13,
      readMBps: Number((182.4 - idx * 17.3).toFixed(1)),
      writeMBps: Number((s.role === 'PRIMARY' ? 64.7 : s.role === 'ARCHIVE' ? 3.2 : 11.8 + idx).toFixed(1)),
      lastBackupAt: new Date(Date.now() - s.backupAgeMin * 60_000).toISOString(),
    }));

    this.summary = {
      mode: this.config.mode,
      connectionStatus: this.config.mode === 'sim' ? 'sim' : 'connecting',
      endpointUrl: this.config.endpointUrl,
      lastError: null,
      qps: 3640,
      readsPerSec: 2980,
      writesPerSec: 660,
      p99LatencyMs: 4.1,
      activeConnections: 264,
      cacheHitPct: 98.8,
      replicationLagMs: 1.9,
      storageUsedTb: 842.6,
      storageTotalTb: 1280,
      coolantTempC: 21.4,
      clusterLoad: 44,
      lastUpdateMs: Date.now(),
    };

    // Seed initial realistic query stream
    const seedOps: Array<DbQueryLogEntry['op']> = ['SELECT', 'INSERT', 'SELECT', 'UPDATE', 'SYNC', 'SELECT'];
    for (let i = 0; i < seedOps.length; i++) {
      this.pushQueryEntry({
        op: seedOps[i],
        targetShard: this.shards[i % this.shards.length].code,
        durationMs: Number((0.9 + (i * 0.7) % 4.4).toFixed(1)),
        rowsAffected: 12 + i * 24,
        ok: true,
      });
    }

    if (this.config.mode !== 'sim' && this.config.endpointUrl) {
      this.connectExternalAdapter();
    }
  }

  private loadSavedConfig(): DbAdapterConfig {
    try {
      const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DbAdapterConfig>;
        if (
          (parsed.mode === 'sim' || parsed.mode === 'websocket' || parsed.mode === 'rest') &&
          typeof parsed.endpointUrl === 'string'
        ) {
          return {
            mode: parsed.mode,
            endpointUrl: parsed.endpointUrl,
            pollIntervalMs:
              typeof parsed.pollIntervalMs === 'number' && parsed.pollIntervalMs >= 400
                ? parsed.pollIntervalMs
                : 1500,
          };
        }
      }
    } catch {
      // Ignore storage failures
    }
    return {
      mode: 'sim',
      endpointUrl: '',
      pollIntervalMs: 1500,
    };
  }

  private saveConfig(cfg: DbAdapterConfig) {
    try {
      window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // Ignore storage failures
    }
  }

  public getConfig(): DbAdapterConfig {
    return { ...this.config };
  }

  public getSummary(): DbClusterSummary {
    return { ...this.summary };
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public configureAdapter(next: DbAdapterConfig) {
    const endpointUrl = next.endpointUrl.trim();
    // Normalize first: an external mode without a URL is really 'sim'. The config is only
    // persisted after normalization, so a blank URL can no longer be saved as websocket/rest
    // and then reloaded into a permanently 'connecting' state.
    this.config = {
      mode: next.mode === 'sim' || !endpointUrl ? 'sim' : next.mode,
      endpointUrl,
      pollIntervalMs: Math.max(400, next.pollIntervalMs || 1500),
    };
    this.saveConfig(this.config);
    this.teardownExternal();

    this.summary.mode = this.config.mode;
    this.summary.endpointUrl = this.config.endpointUrl;
    this.summary.lastError = null;

    if (this.config.mode === 'sim') {
      this.summary.connectionStatus = 'sim';
      this.notify();
      return;
    }

    this.connectExternalAdapter();
  }

  private teardownExternal() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    if (this.restTimer !== null) {
      window.clearInterval(this.restTimer);
      this.restTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private connectExternalAdapter() {
    if (this.disposed) return;
    this.teardownExternal();

    const url = this.config.endpointUrl;
    if (!url) {
      this.summary.connectionStatus = 'sim';
      this.notify();
      return;
    }

    this.summary.connectionStatus = 'connecting';
    this.summary.lastError = null;
    this.notify();

    if (this.config.mode === 'websocket') {
      try {
        const ws = new WebSocket(url);
        this.ws = ws;
        ws.onopen = () => {
          if (this.disposed || this.ws !== ws) return;
          this.summary.connectionStatus = 'live';
          this.summary.lastError = null;
          this.notify();
        };
        ws.onmessage = (evt) => {
          if (this.disposed || this.ws !== ws) return;
          try {
            const payload = JSON.parse(String(evt.data)) as ExternalDbPayload;
            this.ingestExternalPayload(payload);
          } catch {
            // Ignore malformed JSON frames while keeping connection open
          }
        };
        ws.onerror = () => {
          if (this.disposed || this.ws !== ws) return;
          this.summary.connectionStatus = 'error';
          this.summary.lastError = 'WebSocket error — running fallback live sim.';
          this.notify();
        };
        ws.onclose = () => {
          if (this.disposed || this.ws !== ws) return;
          this.ws = null;
          this.summary.connectionStatus = 'error';
          this.summary.lastError = 'WebSocket closed — retrying automatically.';
          this.notify();
          this.reconnectTimer = window.setTimeout(() => {
            if (!this.disposed && this.config.mode === 'websocket') {
              this.connectExternalAdapter();
            }
          }, 4000);
        };
      } catch (err) {
        this.summary.connectionStatus = 'error';
        this.summary.lastError =
          err instanceof Error ? err.message : 'Invalid WebSocket URL';
        this.notify();
      }
    } else if (this.config.mode === 'rest') {
      const fetchOnce = async () => {
        if (this.disposed || this.config.mode !== 'rest') return;
        // Guard against overlapping polls: a response slower than pollIntervalMs would
        // otherwise stack requests and apply payloads out of order.
        if (this.restInFlight) return;
        this.restInFlight = true;
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const payload = (await res.json()) as ExternalDbPayload;
          this.summary.connectionStatus = 'live';
          this.summary.lastError = null;
          this.ingestExternalPayload(payload);
        } catch (err) {
          this.summary.connectionStatus = 'error';
          this.summary.lastError =
            err instanceof Error
              ? `${err.message} — showing fallback sim.`
              : 'REST poll failed — showing fallback sim.';
          this.notify();
        } finally {
          this.restInFlight = false;
        }
      };
      void fetchOnce();
      this.restTimer = window.setInterval(fetchOnce, this.config.pollIntervalMs);
    }
  }

  public ingestExternalPayload(payload: ExternalDbPayload) {
    if (typeof payload.qps === 'number') this.summary.qps = Math.max(0, payload.qps);
    if (typeof payload.readsPerSec === 'number')
      this.summary.readsPerSec = Math.max(0, payload.readsPerSec);
    if (typeof payload.writesPerSec === 'number')
      this.summary.writesPerSec = Math.max(0, payload.writesPerSec);
    if (typeof payload.p99LatencyMs === 'number')
      this.summary.p99LatencyMs = Math.max(0.1, payload.p99LatencyMs);
    if (typeof payload.activeConnections === 'number')
      this.summary.activeConnections = Math.max(0, Math.round(payload.activeConnections));
    if (typeof payload.cacheHitPct === 'number')
      this.summary.cacheHitPct = Math.min(100, Math.max(0, payload.cacheHitPct));
    if (typeof payload.replicationLagMs === 'number')
      this.summary.replicationLagMs = Math.max(0, payload.replicationLagMs);
    if (typeof payload.storageUsedTb === 'number')
      this.summary.storageUsedTb = Math.max(0, payload.storageUsedTb);
    if (typeof payload.storageTotalTb === 'number')
      this.summary.storageTotalTb = Math.max(1, payload.storageTotalTb);
    if (typeof payload.coolantTempC === 'number')
      this.summary.coolantTempC = payload.coolantTempC;

    if (Array.isArray(payload.shards)) {
      payload.shards.forEach((incoming, idx) => {
        const target =
          this.shards.find(
            (s) =>
              (incoming.id && s.id === incoming.id) ||
              (incoming.code && s.code === incoming.code)
          ) ?? this.shards[idx];
        if (!target) return;
        if (typeof incoming.cpuLoad === 'number')
          target.cpuLoad = Math.min(100, Math.max(0, incoming.cpuLoad));
        if (typeof incoming.iops === 'number') target.iops = Math.max(0, incoming.iops);
        if (typeof incoming.storagePct === 'number')
          target.storagePct = Math.min(100, Math.max(0, incoming.storagePct));
        if (typeof incoming.tempC === 'number') target.tempC = incoming.tempC;
        if (typeof incoming.activeQueries === 'number')
          target.activeQueries = Math.max(0, Math.round(incoming.activeQueries));
        if (typeof incoming.replicationLagMs === 'number')
          target.replicationLagMs = Math.max(0, incoming.replicationLagMs);
        if (
          incoming.status === 'online' ||
          incoming.status === 'busy' ||
          incoming.status === 'syncing' ||
          incoming.status === 'degraded'
        ) {
          target.status = incoming.status;
        }
      });
    }

    if (Array.isArray(payload.queries)) {
      payload.queries.slice(0, 8).forEach((q) => {
        this.pushQueryEntry({
          op:
            q.op === 'INSERT' || q.op === 'UPDATE' || q.op === 'SYNC'
              ? q.op
              : 'SELECT',
          targetShard: q.targetShard || 'DB-EXA-01',
          durationMs: typeof q.durationMs === 'number' ? q.durationMs : 1.5,
          rowsAffected: typeof q.rowsAffected === 'number' ? q.rowsAffected : 1,
          ok: q.ok !== false,
        });
      });
    }

    const avgCpu =
      this.shards.reduce((acc, s) => acc + s.cpuLoad, 0) / Math.max(1, this.shards.length);
    this.summary.clusterLoad = Math.round(avgCpu);
    this.summary.lastUpdateMs = Date.now();
    this.notify();
  }

  /**
   * Apply one real PostgreSQL snapshot from the data.kouzu.in metrics feed. While these
   * arrive the vault shows real numbers and the local simulation is paused (see step()).
   * A user-configured custom adapter takes priority and is never overridden.
   */
  public ingestLiveMetrics(payload: ExternalDbPayload, sourceUrl: string) {
    if (this.disposed || this.config.mode !== 'sim') return;
    this.summary.connectionStatus = 'live';
    this.summary.endpointUrl = sourceUrl;
    this.summary.lastError = null;
    this.ingestExternalPayload(payload);
  }

  /** The real metrics feed is unreachable: fall back to simulated values, and say so. */
  public markLiveMetricsDown(reason: string) {
    if (this.disposed || this.config.mode !== 'sim') return;
    if (this.summary.connectionStatus === 'error' && this.summary.lastError === reason) return;
    this.summary.connectionStatus = 'error';
    this.summary.lastError = reason;
    this.notify();
  }

  private pushQueryEntry(entry: Omit<DbQueryLogEntry, 'id' | 'timestamp'>) {
    this.seqCounter += 1;
    this.queries.unshift({
      id: `q-${this.seqCounter}`,
      timestamp: formatClockTime(),
      ...entry,
    });
    if (this.queries.length > 36) {
      this.queries.length = 36;
    }
  }

  /**
   * Advances telemetry smoothly when in `sim` mode (or while an external endpoint is offline),
   * organically coupling Database Vault activity to live Swarm Router traffic.
   */
  public step(dt: number, elapsed: number, swarmSummary: RouterSummary) {
    if (this.disposed) return;

    // When a real external DB stream is connected and healthy, keep live external numbers intact
    if (this.summary.connectionStatus === 'live') {
      return;
    }

    this.simAccumulator += dt;
    this.queryAccumulator += dt;

    if (this.simAccumulator >= 0.28) {
      this.simAccumulator = 0;
      const swarmFactor = Math.max(0.25, swarmSummary.coreLoad / 100);
      const rpsFactor = Math.min(2.2, 0.55 + swarmSummary.liveRps * 0.045);
      const spikeBoost = swarmSummary.spikeActive ? 1.42 : 1.0;

      const targetQps = Math.round(
        (2400 + swarmFactor * 3600 * rpsFactor + Math.sin(elapsed * 1.4) * 320) * spikeBoost
      );
      this.summary.qps = Math.round(this.summary.qps * 0.65 + targetQps * 0.35);
      this.summary.readsPerSec = Math.round(this.summary.qps * (0.76 + Math.sin(elapsed * 0.5) * 0.04));
      this.summary.writesPerSec = Math.max(80, this.summary.qps - this.summary.readsPerSec);
      this.summary.p99LatencyMs = Number(
        (2.4 + swarmFactor * 4.8 + (swarmSummary.spikeActive ? 5.6 : 0) + Math.abs(Math.sin(elapsed * 1.1)) * 1.3).toFixed(1)
      );
      this.summary.activeConnections = Math.round(
        180 + swarmFactor * 260 + Math.sin(elapsed * 0.8) * 18
      );
      this.summary.cacheHitPct = Number(
        Math.max(94.2, Math.min(99.8, 99.1 - (swarmSummary.spikeActive ? 2.1 : swarmFactor * 1.2))).toFixed(1)
      );
      this.summary.replicationLagMs = Number(
        (0.8 + swarmFactor * 2.4 + (swarmSummary.spikeActive ? 3.5 : 0)).toFixed(1)
      );
      this.summary.coolantTempC = Number(
        (19.8 + swarmFactor * 3.4 + (swarmSummary.spikeActive ? 1.8 : 0)).toFixed(1)
      );

      let totalLoad = 0;
      for (let i = 0; i < this.shards.length; i++) {
        const sh = this.shards[i];
        const roleBias =
          sh.role === 'PRIMARY'
            ? 1.15
            : sh.role === 'ANALYTICS'
              ? 0.92
              : sh.role === 'REPLICA'
                ? 0.88
                : 0.55;
        const targetCpu = Math.min(
          98,
          Math.max(
            18,
            (22 + swarmFactor * 52 * roleBias + Math.sin(elapsed * (0.9 + i * 0.25) + i) * 9) *
              (swarmSummary.spikeActive ? 1.2 : 1.0)
          )
        );
        sh.cpuLoad = Number((sh.cpuLoad * 0.72 + targetCpu * 0.28).toFixed(1));
        sh.iops = Math.round(14000 + sh.cpuLoad * 960 * roleBias);
        sh.tempC = Number((30.2 + sh.cpuLoad * 0.24).toFixed(1));
        sh.activeQueries = Math.max(4, Math.round(sh.cpuLoad * 0.72 * roleBias));
        sh.replicationLagMs =
          sh.role === 'PRIMARY'
            ? 0
            : Number((0.7 + (sh.cpuLoad / 100) * 3.2).toFixed(1));
        // Drift the extended shard telemetry with the same load signal
        sh.uptimeSec += 0.28;
        sh.connections = Math.max(8, Math.round(sh.activeQueries * 1.9 + 23 + Math.sin(elapsed * 0.7 + i) * 4));
        sh.readMBps = Number((sh.iops * 0.0042 * (sh.role === 'ARCHIVE' ? 0.4 : 1)).toFixed(1));
        sh.writeMBps = Number(
          (sh.iops * (sh.role === 'PRIMARY' ? 0.0016 : sh.role === 'ARCHIVE' ? 0.0002 : 0.0005)).toFixed(1)
        );
        sh.status =
          sh.cpuLoad > 82
            ? 'busy'
            : sh.role === 'ARCHIVE' && Math.sin(elapsed * 0.6) > 0.65
              ? 'syncing'
              : 'online';
        totalLoad += sh.cpuLoad;
      }

      this.summary.clusterLoad = Math.round(totalLoad / this.shards.length);
      this.summary.lastUpdateMs = Date.now();
    }

    const queryCadence = swarmSummary.spikeActive ? 0.35 : 0.75;
    if (this.queryAccumulator >= queryCadence) {
      this.queryAccumulator = 0;
      const idx = Math.floor((elapsed * 13.7 + this.seqCounter) % this.shards.length);
      const shard = this.shards[idx];
      const ops: Array<DbQueryLogEntry['op']> = ['SELECT', 'SELECT', 'INSERT', 'UPDATE', 'SYNC'];
      const op = ops[(this.seqCounter + idx) % ops.length];
      this.pushQueryEntry({
        op,
        targetShard: shard.code,
        durationMs: Number((0.7 + (shard.cpuLoad / 100) * 6.4).toFixed(1)),
        rowsAffected: op === 'SELECT' ? 24 + (this.seqCounter % 180) : 1 + (this.seqCounter % 14),
        ok: !(swarmSummary.spikeActive && this.seqCounter % 19 === 0),
      });
    }
  }

  public dispose() {
    this.disposed = true;
    this.teardownExternal();
    this.listeners.clear();
  }
}
