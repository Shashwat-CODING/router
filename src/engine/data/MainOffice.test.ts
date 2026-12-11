import test from 'node:test';
import assert from 'node:assert/strict';
import { CacheLayer } from './CacheLayer';
import { DatabaseLayer } from './DatabaseLayer';
import { MainOffice } from './MainOffice';
import { DummyRecordsDataSource } from './RecordsDataSource';
import { RecordsDataSource } from './RecordsDataSource';
import { OfficeRecord } from '../../types/router';

function makeRecord(id: string): OfficeRecord {
  return {
    id,
    kind: 'customer',
    title: `Record ${id}`,
    owner: 'billing-platform',
    region: 'ap-south-1',
    createdAt: '2026-01-04T08:11:00.000Z',
    updatedAt: '2026-02-18T14:02:00.000Z',
    version: 3,
    sizeBytes: 842,
    tags: ['audited'],
    payload: { accountTier: 'enterprise', openTickets: 2 },
  };
}

/** Data source that counts calls, so we can prove the DB was or was not touched. */
class SpyDataSource implements RecordsDataSource {
  public getByIdCalls: string[] = [];
  public listCalls = 0;

  constructor(private readonly rows: Map<string, OfficeRecord>) {}

  async getById(id: string): Promise<OfficeRecord | null> {
    this.getByIdCalls.push(id);
    return this.rows.get(id) ?? null;
  }

  async list(limit = 50): Promise<OfficeRecord[]> {
    this.listCalls += 1;
    return [...this.rows.values()].slice(0, limit);
  }
}

function buildOffice(rows: OfficeRecord[], opts: { ttlMs?: number; capacity?: number } = {}) {
  let t = 2_000_000;
  const now = () => t;
  const advance = (ms: number) => {
    t += ms;
  };
  const source = new SpyDataSource(new Map(rows.map((r) => [r.id, r])));
  const cache = new CacheLayer<OfficeRecord>({
    capacity: opts.capacity ?? 8,
    ttlMs: opts.ttlMs ?? 30_000,
    now,
  });
  const db = new DatabaseLayer({ source, latencyMs: 0, now });
  const office = new MainOffice({ cache, db, now });
  return { office, cache, db, source, advance };
}

test('cache miss falls back to the database, returns the record and stores it in the cache', async () => {
  const { office, cache, source } = buildOffice([makeRecord('CUS-1001')]);

  const result = await office.lookup('CUS-1001');

  assert.equal(result.status, 'MISS_DB_HIT');
  assert.equal(result.source, 'database');
  assert.ok(result.status === 'MISS_DB_HIT' && result.record.id === 'CUS-1001');
  assert.deepEqual(source.getByIdCalls, ['CUS-1001'], 'the database must be read exactly once');
  assert.equal(cache.has('CUS-1001'), true, 'the record must be filed into the cache');
  assert.equal(office.getSnapshot().dbServedCount, 1);
});

test('cache hit skips the database entirely', async () => {
  const { office, source } = buildOffice([makeRecord('CUS-1001')]);

  const first = await office.lookup('CUS-1001');
  assert.equal(first.status, 'MISS_DB_HIT');
  assert.equal(source.getByIdCalls.length, 1);

  const second = await office.lookup('CUS-1001');

  assert.equal(second.status, 'HIT');
  assert.equal(second.source, 'cache');
  assert.ok(second.status === 'HIT' && second.record.id === 'CUS-1001');
  assert.equal(
    source.getByIdCalls.length,
    1,
    'the second lookup must be served from cache without touching the DB'
  );
  assert.equal(office.getSnapshot().cacheServedCount, 1);
});

test('a record in neither cache nor database reports NOT_FOUND clearly', async () => {
  const { office, cache, source } = buildOffice([makeRecord('CUS-1001')]);

  const result = await office.lookup('XYZ-0000');

  assert.equal(result.status, 'NOT_FOUND');
  assert.equal(result.source, 'none');
  assert.ok(result.status === 'NOT_FOUND' && result.id === 'XYZ-0000');
  assert.ok(
    result.status === 'NOT_FOUND' &&
      result.message === 'Record XYZ-0000 not found in cache or database',
    'the not-found message must name the record and both layers'
  );
  assert.deepEqual(source.getByIdCalls, ['XYZ-0000'], 'the DB must be consulted before giving up');
  assert.equal(cache.has('XYZ-0000'), false, 'negatives must not be cached');
  assert.equal(office.getSnapshot().notFoundCount, 1);
});

test('a repeated missing id consults the database again (no negative caching)', async () => {
  const { office, source } = buildOffice([makeRecord('CUS-1001')]);

  await office.lookup('XYZ-0000');
  await office.lookup('XYZ-0000');

  assert.equal(source.getByIdCalls.length, 2);
  assert.equal(office.getSnapshot().notFoundCount, 2);
});

test('once the TTL expires the office reads the database again', async () => {
  const { office, advance, source } = buildOffice([makeRecord('CUS-1001')], { ttlMs: 1000 });

  await office.lookup('CUS-1001');
  assert.equal(source.getByIdCalls.length, 1);

  advance(1001);
  const afterExpiry = await office.lookup('CUS-1001');

  assert.equal(afterExpiry.status, 'MISS_DB_HIT', 'an expired entry must not be served from cache');
  assert.equal(source.getByIdCalls.length, 2);
  assert.equal(office.cache.stats().expirations, 1);
});

test('ids are normalized, so lower-case input hits the same cache entry', async () => {
  const { office, source } = buildOffice([makeRecord('CUS-1001')]);

  await office.lookup('CUS-1001');
  const second = await office.lookup('  cus-1001 ');

  assert.equal(second.status, 'HIT');
  assert.equal(source.getByIdCalls.length, 1);
});

test('the LRU cache evicts at capacity and the evicted record is re-read from the DB', async () => {
  const rows = [makeRecord('CUS-1001'), makeRecord('CUS-1002'), makeRecord('CUS-1003')];
  const { office, source } = buildOffice(rows, { capacity: 2 });

  await office.lookup('CUS-1001');
  await office.lookup('CUS-1002');
  await office.lookup('CUS-1003'); // evicts CUS-1001 (least recently used)

  assert.equal(office.cache.has('CUS-1001'), false);
  const again = await office.lookup('CUS-1001');
  assert.equal(again.status, 'MISS_DB_HIT', 'an evicted record comes back from the database');
  assert.equal(source.getByIdCalls.length, 4);
  assert.equal(office.cache.stats().evictions >= 1, true);
});

test('subscribers receive a snapshot after every lookup and the activity log is bounded', async () => {
  const { office } = buildOffice([makeRecord('CUS-1001')]);
  let snapshots = 0;
  const unsubscribe = office.subscribe(() => {
    snapshots += 1;
  });

  await office.lookup('CUS-1001');
  await office.lookup('CUS-1001');

  assert.equal(snapshots, 2);
  const snap = office.getSnapshot();
  assert.equal(snap.activity.length, 2);
  assert.equal(snap.activity[0].result, 'HIT', 'newest activity first');
  assert.ok(snap.activity.length <= 50);

  unsubscribe();
  await office.lookup('CUS-1001');
  assert.equal(snapshots, 2, 'unsubscribe must stop notifications');
});

test('the lookup is recorded against a staff member and the desk returns to idle', async () => {
  const { office } = buildOffice([makeRecord('CUS-1001')]);

  await office.lookup('CUS-1001', 'STF-03');

  const snap = office.getSnapshot();
  assert.equal(snap.activity[0].staffId, 'STF-03');
  const clerk = snap.staff.find((s) => s.id === 'STF-03');
  assert.ok(clerk);
  assert.equal(clerk?.state, 'idle', 'the clerk is free again after the lookup');
  assert.equal(clerk?.currentRecordId, null);
});

test('the dummy records data source is deterministic and serves known ids', async () => {
  const a = new DummyRecordsDataSource();
  const b = new DummyRecordsDataSource();

  const fromA = await a.getById('CUS-1001');
  const fromB = await b.getById('CUS-1001');

  assert.ok(fromA, 'CUS-1001 must exist in the dummy data');
  assert.deepEqual(fromA, fromB, 'two instances must produce identical dummy data');
  assert.equal(await a.getById('XYZ-0000'), null);

  const listed = await a.list(100);
  assert.equal(listed.length, 42, 'the dummy vault holds 42 seeded records');
  assert.ok(listed.every((r) => r.id && r.title && r.owner && r.region));
});

test('the database layer counts reads, hits and misses', async () => {
  const { office, db } = buildOffice([makeRecord('CUS-1001')]);

  await office.lookup('CUS-1001');
  await office.lookup('XYZ-0000');

  const stats = db.stats();
  assert.equal(stats.reads, 2);
  assert.equal(stats.found, 1);
  assert.equal(stats.notFound, 1);
  assert.equal(stats.errors, 0);
});

test('the router device profile comes from the RouterInfoSource seam', async () => {
  const { office } = buildOffice([makeRecord('CUS-1001')]);

  const profile = await office.refreshRouterProfile();

  assert.ok(profile, 'a dummy profile must be returned');
  assert.equal(profile?.id, 'RTR-EDGE-01');
  assert.ok((profile?.interfaces.length ?? 0) > 0);
  assert.equal(office.getSnapshot().routerProfile?.id, 'RTR-EDGE-01');
});

test('onLookup fires exactly once per lookup, with the status the office returned', async () => {
  const { office } = buildOffice([makeRecord('CUS-1001')]);
  const seen: Array<{ id: string; status: string }> = [];
  const unsubscribe = office.onLookup((recordId, result) => {
    seen.push({ id: recordId, status: result.status });
  });

  // 1. First read misses the cache and is served by the database.
  await office.lookup('CUS-1001');
  // 2. Second read is a cache hit.
  await office.lookup('CUS-1001');
  // 3. Unknown id is an explicit not-found.
  await office.lookup('XYZ-0000');

  assert.deepEqual(seen, [
    { id: 'CUS-1001', status: 'MISS_DB_HIT' },
    { id: 'CUS-1001', status: 'HIT' },
    { id: 'XYZ-0000', status: 'NOT_FOUND' },
  ]);

  // Unsubscribing stops the events without affecting the lookup itself.
  unsubscribe();
  const result = await office.lookup('CUS-1001');
  assert.equal(result.status, 'HIT');
  assert.equal(seen.length, 3, 'no further events after unsubscribe');
});

test('onLookup reports the normalised record id, not the raw input', async () => {
  const { office } = buildOffice([makeRecord('CUS-1001')]);
  const ids: string[] = [];
  office.onLookup((recordId) => ids.push(recordId));

  await office.lookup('  cus-1001  ');

  assert.deepEqual(ids, ['CUS-1001']);
});

test('dispose drops lookup listeners', async () => {
  const { office } = buildOffice([makeRecord('CUS-1001')]);
  let calls = 0;
  office.onLookup(() => {
    calls++;
  });

  await office.lookup('CUS-1001');
  assert.equal(calls, 1);

  office.dispose();
  await office.lookup('CUS-1001');
  assert.equal(calls, 1, 'no events are emitted after dispose');
});
