import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHouseLogEntry, parseMetricsSnapshot } from './KouzuMetrics';

const snap = (over: {
  handled: number;
  hits: number;
  misses: number;
  queries: number;
  e5xx?: number;
  dbErrors?: number;
  slow?: number;
  time?: string;
}) => {
  const s = parseMetricsSnapshot({
    time: over.time ?? '2026-12-12T06:38:47.629Z',
    uptimeSec: 2986,
    requests: {
      handledSinceBoot: over.handled,
      perSec: 5.6,
      status: { '2xx': 1, '3xx': 0, '4xx': 0, '5xx': over.e5xx ?? 0 },
    },
    cache: { hits: over.hits, misses: over.misses, hitRatePct: 37.2 },
    database: {
      connected: true,
      queries: over.queries,
      errors: over.dbErrors ?? 0,
      slowOver500ms: over.slow ?? 0,
    },
  });
  assert.ok(s, 'fixture parses');
  return s!;
};

test('first snapshot logs the connection with real rates', () => {
  const e = buildHouseLogEntry(snap({ handled: 100, hits: 4, misses: 2, queries: 9 }), null, 1);
  assert.equal(e.id, 'H-00001');
  assert.equal(e.level, 'info');
  assert.match(e.text, /Stream connected/);
  assert.match(e.text, /5\.6 req\/s/);
  assert.match(e.text, /37\.2% hit/);
});

test('later snapshots log the real counter deltas', () => {
  const a = snap({ handled: 100, hits: 4, misses: 2, queries: 9 });
  const b = snap({ handled: 112, hits: 9, misses: 4, queries: 10 });
  const e = buildHouseLogEntry(b, a, 2);
  assert.equal(e.level, 'info');
  assert.equal(e.text, '12 requests · 5 hit / 2 miss · 1 DB query');
});

test('5xx and DB errors make the line an error, slow queries a warning', () => {
  const a = snap({ handled: 100, hits: 0, misses: 0, queries: 0 });
  const err = buildHouseLogEntry(snap({ handled: 101, hits: 0, misses: 0, queries: 0, e5xx: 2 }), a, 3);
  assert.equal(err.level, 'error');
  assert.match(err.text, /2 5xx errors/);
  const slow = buildHouseLogEntry(snap({ handled: 101, hits: 0, misses: 0, queries: 1, slow: 1 }), a, 4);
  assert.equal(slow.level, 'warn');
  assert.match(slow.text, /1 slow query/);
});

test('a counter reset is reported as a restart, never as negative traffic', () => {
  const a = snap({ handled: 5000, hits: 50, misses: 50, queries: 50 });
  const b = snap({ handled: 3, hits: 0, misses: 1, queries: 0 });
  const e = buildHouseLogEntry(b, a, 5);
  assert.equal(e.level, 'warn');
  assert.match(e.text, /Server restarted/);
});
