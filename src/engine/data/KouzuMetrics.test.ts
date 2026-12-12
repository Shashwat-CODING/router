import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KouzuMetricsClient,
  metricsToCacheStats,
  metricsToDatabaseStats,
  metricsToDbPayload,
  parseMetricsSnapshot,
} from './KouzuMetrics';

/** Trimmed copy of a real https://data.kouzu.in/api/metrics response. */
const SAMPLE = {
  time: '2026-12-12T06:11:44.416Z',
  uptimeSec: 1363,
  requests: {
    total: 5959673, today: 86943, handledSinceBoot: 9513, live: 19, peakLive: 54, perSec: 5.3,
    errors5xxPerSec: 0.1, activeStreams: 0, status: { '2xx': 7894, '3xx': 20, '4xx': 1363, '5xx': 236 },
    avgMs: 347.4, p50Ms: 10, p95Ms: 2500, p99Ms: 5000,
  },
  cache: {
    entries: 22120, maxEntries: 150000, usedMb: 98.14, maxMb: 512, usedPct: 19.2, lookups: 6757,
    hits: 2497, misses: 4260, hitRatePct: 37, hitsPerSec: 0.9, missesPerSec: 1.5, coalesced: 40,
    staleServed: 30, upstreamFetches: 4250, upstreamErrors: 3, upstreamFetchesPerSec: 1.5,
    evictions: 0, expirations: 3322, inFlight: 2,
  },
  database: {
    connected: true, queries: 11552, queriesPerSec: 4.1, errors: 0, slowOver500ms: 2, avgMs: 1.4,
    inFlight: 0, peakInFlight: 3, pool: { max: 20, total: 1, idle: 1, waiting: 0 },
  },
  process: { cpuPct: 8.2, rssMb: 316.7, cpus: 4, node: 'v20.20.2' },
  websocket: { clients: 0, peakClients: 0, totalConnections: 0, messagesSent: 0 },
  history: { requests: [4, 7, 5], dbQueries: [1, 1, 0] },
};

test('parseMetricsSnapshot keeps real values and zero-fills missing ones', () => {
  const s = parseMetricsSnapshot(SAMPLE);
  assert.ok(s);
  assert.equal(s.requests.total, 5959673);
  assert.equal(s.cache.hitRatePct, 37);
  assert.equal(s.database.connected, true);
  assert.equal(s.database.pool.max, 20);
  assert.equal(s.process.heapUsedMb, 0);
  assert.deepEqual(s.history.cacheHits, []);
  assert.equal(parseMetricsSnapshot({ hello: 1 }), null);
  assert.equal(parseMetricsSnapshot('nope'), null);
});

test('DB payload uses only fields the API reports, and logs real query deltas', () => {
  const s = parseMetricsSnapshot(SAMPLE)!;
  const first = metricsToDbPayload(s, null);
  assert.equal(first.qps, 4.1);
  assert.equal(first.activeConnections, 1);
  assert.equal(first.cacheHitPct, 37);
  assert.equal(first.p99LatencyMs, 1.4);
  assert.equal(first.storageUsedTb, undefined, 'storage is not reported by the API');
  assert.equal(first.replicationLagMs, undefined);
  assert.equal(first.queries, undefined, 'no delta yet on the first snapshot');
  assert.equal(first.shards?.[0].status, 'online');

  const next = parseMetricsSnapshot({ ...SAMPLE, database: { ...SAMPLE.database, queries: 11560, errors: 1 } })!;
  const second = metricsToDbPayload(next, s);
  assert.equal(second.queries?.[0].rowsAffected, 8);
  assert.equal(second.queries?.[0].ok, false);

  const down = parseMetricsSnapshot({ ...SAMPLE, database: { ...SAMPLE.database, connected: false } })!;
  assert.equal(metricsToDbPayload(down, null).shards?.[0].status, 'degraded');
});

test('office cache and DB stats come straight from the real counters', () => {
  const s = parseMetricsSnapshot(SAMPLE)!;
  assert.deepEqual(metricsToCacheStats(s), {
    entries: 22120, capacity: 150000, hits: 2497, misses: 4260, evictions: 0, expirations: 3322, hitRatePct: 37,
  });
  assert.deepEqual(metricsToDatabaseStats(s), { reads: 11552, found: 11552, errors: 0, avgLatencyMs: 1.4 });
});

class FakeWs {
  static last: FakeWs | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeWs.last = this;
  }
  close() {
    this.onclose?.();
  }
}

test('client goes live on a WebSocket frame and falls back to REST when the socket drops', async () => {
  const fetched: string[] = [];
  const client = new KouzuMetricsClient({
    WebSocketImpl: FakeWs,
    fetchImpl: async (url) => {
      fetched.push(url);
      return { ok: true, status: 200, json: async () => SAMPLE };
    },
    pollMs: 60_000,
    reconnectMs: 60_000,
  });
  const seen: number[] = [];
  client.onSnapshot((s) => seen.push(s.requests.total));
  client.start();
  assert.equal(client.getStatus(), 'connecting');
  assert.equal(FakeWs.last?.url, 'wss://data.kouzu.in/api/metrics/ws');

  FakeWs.last!.onmessage!({ data: JSON.stringify(SAMPLE) });
  assert.equal(client.getStatus(), 'live');
  assert.deepEqual(seen, [5959673]);
  FakeWs.last!.onmessage!({ data: 'not json' });
  assert.equal(seen.length, 1, 'malformed frames are ignored');

  FakeWs.last!.onerror!();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(fetched, ['https://data.kouzu.in/api/metrics']);
  assert.equal(client.getStatus(), 'polling');
  assert.equal(seen.length, 2);
  client.stop();
});

test('client reports offline when neither socket nor REST answers', async () => {
  const client = new KouzuMetricsClient({
    WebSocketImpl: null,
    fetchImpl: async () => {
      throw new Error('network down');
    },
    pollMs: 60_000,
  });
  client.start();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(client.getStatus(), 'offline');
  assert.equal(client.getLatest(), null);
  client.stop();
});
