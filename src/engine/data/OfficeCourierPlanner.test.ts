import test from 'node:test';
import assert from 'node:assert/strict';
import { OfficeCourierPlanner, shelfSlotForId } from './OfficeCourierPlanner';
import { LookupResult, OfficeRecord } from '../../types/router';

function record(id: string): OfficeRecord {
  return {
    id,
    kind: 'customer',
    title: `Record ${id}`,
    owner: 'ops',
    region: 'ap-south-1a',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    version: 1,
    sizeBytes: 1024,
    tags: ['test'],
    payload: {},
  };
}

const hit = (id: string): LookupResult<OfficeRecord> => ({
  status: 'HIT',
  source: 'cache',
  record: record(id),
  latencyMs: 0.4,
});

const dbHit = (id: string): LookupResult<OfficeRecord> => ({
  status: 'MISS_DB_HIT',
  source: 'database',
  record: record(id),
  latencyMs: 180,
});

const notFound = (id: string): LookupResult<OfficeRecord> => ({
  status: 'NOT_FOUND',
  source: 'none',
  id,
  latencyMs: 182,
  message: `Record ${id} not found in cache or database`,
});

test('a cache HIT becomes a cache-fetch errand for a clerk', () => {
  const planner = new OfficeCourierPlanner({ clerks: 2, couriers: 4 });
  const task = planner.onLookup(hit('CUS-1001'), 'CUS-1001');

  assert.ok(task, 'a free clerk must take the errand');
  assert.equal(task.kind, 'cache-fetch');
  assert.equal(task.outcome, 'HIT');
  assert.equal(task.recordId, 'CUS-1001');
  assert.equal(task.shelfSlot, planner.shelfSlotFor('CUS-1001'));
  assert.equal(planner.stats().clerksBusy, 1);
  assert.equal(planner.stats().couriersBusy, 0, 'a HIT must not occupy a vault runner');
});

test('a cache miss served by the database becomes a vault run', () => {
  const planner = new OfficeCourierPlanner({ clerks: 2, couriers: 4 });
  const task = planner.onLookup(dbHit('ORD-20417'), 'ORD-20417');

  assert.ok(task);
  assert.equal(task.kind, 'vault-run');
  assert.equal(task.outcome, 'MISS_DB_HIT');
  // The fetched record gets filed on the shelf on the way back.
  assert.equal(task.shelfSlot, planner.shelfSlotFor('ORD-20417'));
  assert.equal(planner.stats().couriersBusy, 1);
  assert.equal(planner.stats().clerksBusy, 0);
});

test('a NOT_FOUND lookup still sends a runner, but with nothing to file', () => {
  const planner = new OfficeCourierPlanner({ clerks: 2, couriers: 4 });
  const task = planner.onLookup(notFound('XYZ-0000'), 'XYZ-0000');

  assert.ok(task);
  assert.equal(task.kind, 'vault-run');
  assert.equal(task.outcome, 'NOT_FOUND');
  assert.equal(task.shelfSlot, null, 'a missing record is never filed on the shelf');
});

test('errands spread round-robin over the walker pool', () => {
  const planner = new OfficeCourierPlanner({ clerks: 1, couriers: 3 });
  const a = planner.onLookup(dbHit('A-1'), 'A-1');
  const b = planner.onLookup(dbHit('B-2'), 'B-2');
  const c = planner.onLookup(dbHit('C-3'), 'C-3');

  assert.ok(a && b && c);
  const used = [a.courierIdx, b.courierIdx, c.courierIdx].sort();
  assert.deepEqual(used, [0, 1, 2], 'each runner must be used once before reuse');
  assert.equal(planner.stats().couriersBusy, 3);

  // Desks rotate too, so walkers do not all leave from desk 0.
  assert.notEqual(a.deskIdx, b.deskIdx);
});

test('task ids are unique', () => {
  const planner = new OfficeCourierPlanner({ clerks: 2, couriers: 2 });
  const ids = new Set<number>();
  for (const id of ['A', 'B']) {
    const t = planner.onLookup(hit(id), id);
    assert.ok(t);
    assert.ok(!ids.has(t.id));
    ids.add(t.id);
  }
});

test('lookups arriving while every walker is out are queued, not dropped on the floor', () => {
  const planner = new OfficeCourierPlanner({ clerks: 1, couriers: 1 });
  const first = planner.onLookup(dbHit('A-1'), 'A-1');
  assert.ok(first, 'the only runner takes the first errand');

  const second = planner.onLookup(dbHit('B-2'), 'B-2');
  assert.equal(second, null, 'no runner free -> queued');
  assert.equal(planner.stats().queued, 1);
  assert.equal(planner.stats().couriersBusy, 1);
});

test('the queue is bounded and drops the oldest errand first', () => {
  const planner = new OfficeCourierPlanner({ clerks: 1, couriers: 1, queueLimit: 8 });
  planner.onLookup(dbHit('BUSY'), 'BUSY'); // occupies the only runner

  for (let i = 0; i < 8; i++) {
    assert.equal(planner.onLookup(dbHit(`Q-${i}`), `Q-${i}`), null);
  }
  assert.equal(planner.stats().queued, 8, 'queue fills to its limit');
  assert.equal(planner.stats().dropped, 0);

  // One more pushes the oldest out instead of growing without bound.
  planner.onLookup(dbHit('Q-NEW'), 'Q-NEW');
  assert.equal(planner.stats().queued, 8, 'queue must stay bounded');
  assert.equal(planner.stats().dropped, 1);

  // Freeing the runner starts the oldest SURVIVING errand (Q-1, since Q-0 was dropped).
  const next = planner.complete(1);
  assert.ok(next);
  assert.equal(next.recordId, 'Q-1');
  assert.equal(planner.stats().queued, 7);
});

test('completing an errand frees that walker for the next errand', () => {
  const planner = new OfficeCourierPlanner({ clerks: 1, couriers: 1 });
  const first = planner.onLookup(dbHit('A-1'), 'A-1');
  assert.ok(first);
  assert.equal(planner.stats().couriersBusy, 1);

  assert.equal(planner.complete(first.id), null, 'nothing queued -> nothing starts');
  assert.equal(planner.stats().couriersBusy, 0, 'the runner is back at their desk');
  assert.equal(planner.stats().active, 0);

  const second = planner.onLookup(dbHit('B-2'), 'B-2');
  assert.ok(second, 'the freed runner takes the next errand');
  assert.equal(second.courierIdx, first.courierIdx);
});

test('completing an unknown task id is a no-op', () => {
  const planner = new OfficeCourierPlanner();
  assert.equal(planner.complete(999), null);
});

test('a queued clerk errand waits for a clerk, not for a runner', () => {
  const planner = new OfficeCourierPlanner({ clerks: 1, couriers: 2 });
  const clerkTask = planner.onLookup(hit('A-1'), 'A-1');
  assert.ok(clerkTask);
  assert.equal(planner.onLookup(hit('B-2'), 'B-2'), null, 'the only clerk is busy');

  // Freeing a RUNNER must not start the queued clerk errand.
  const runnerTask = planner.onLookup(dbHit('C-3'), 'C-3');
  assert.ok(runnerTask);
  assert.equal(planner.complete(runnerTask.id), null);
  assert.equal(planner.stats().queued, 1, 'the clerk errand is still waiting');

  // Freeing the clerk starts it.
  const started = planner.complete(clerkTask.id);
  assert.ok(started);
  assert.equal(started.kind, 'cache-fetch');
  assert.equal(started.recordId, 'B-2');
});

test('a record always maps to the same shelf slot, inside the shelf range', () => {
  const planner = new OfficeCourierPlanner({ shelfSlots: 64 });
  for (const id of ['CUS-1001', 'ORD-20417', 'DEV-0042', 'INV-77810']) {
    const slot = planner.shelfSlotFor(id);
    assert.equal(slot, planner.shelfSlotFor(id), 'stable across calls');
    assert.equal(slot, shelfSlotForId(id, 64));
    assert.ok(Number.isInteger(slot) && slot >= 0 && slot < 64, `slot ${slot} in range`);
  }

  // Different ids should mostly land in different places (no pathological collapse).
  // 40 ids into 64 slots collide by the birthday effect, so ~27 distinct is expected;
  // anything above 20 proves the hash spreads rather than clustering.
  const slots = new Set<number>();
  for (let i = 0; i < 40; i++) slots.add(planner.shelfSlotFor(`CUS-${1000 + i}`));
  assert.ok(slots.size >= 20, `expected a good spread, got ${slots.size} distinct slots`);
});

test('reset frees every walker and clears the queue', () => {
  const planner = new OfficeCourierPlanner({ clerks: 1, couriers: 1 });
  planner.onLookup(dbHit('A-1'), 'A-1');
  planner.onLookup(dbHit('B-2'), 'B-2');
  assert.equal(planner.stats().queued, 1);

  planner.reset();
  const s = planner.stats();
  assert.equal(s.queued, 0);
  assert.equal(s.couriersBusy, 0);
  assert.equal(s.clerksBusy, 0);
  assert.equal(s.active, 0);
});
