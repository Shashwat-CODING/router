import test from 'node:test';
import assert from 'node:assert/strict';
import { CacheLayer } from './CacheLayer';

/** Controllable clock so TTL behaviour is deterministic. */
function fakeClock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

test('CacheLayer: set then get returns the value and counts a hit', () => {
  const clock = fakeClock();
  const cache = new CacheLayer<string>({ capacity: 4, ttlMs: 1000, now: clock.now });

  cache.set('A', 'alpha', 120);
  assert.equal(cache.get('A'), 'alpha');

  const stats = cache.stats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 0);
  assert.equal(stats.entries, 1);
  assert.equal(stats.hitRatePct, 100);
});

test('CacheLayer: unknown key is a miss', () => {
  const cache = new CacheLayer<string>({ capacity: 4, ttlMs: 1000 });
  assert.equal(cache.get('nope'), undefined);
  assert.equal(cache.stats().misses, 1);
  assert.equal(cache.stats().hits, 0);
});

test('CacheLayer: an entry past its TTL expires and is removed', () => {
  const clock = fakeClock();
  const cache = new CacheLayer<string>({ capacity: 4, ttlMs: 500, now: clock.now });

  cache.set('A', 'alpha');
  clock.advance(501);

  assert.equal(cache.get('A'), undefined, 'expired value must not be served');
  const stats = cache.stats();
  assert.equal(stats.expirations, 1);
  assert.equal(stats.misses, 1);
  assert.equal(stats.entries, 0);
  assert.equal(cache.has('A'), false);
});

test('CacheLayer: evicts the least recently used entry at capacity', () => {
  const clock = fakeClock();
  const cache = new CacheLayer<string>({ capacity: 2, ttlMs: 10_000, now: clock.now });

  cache.set('A', 'alpha');
  cache.set('B', 'bravo');
  // Touch A so B becomes the least recently used entry.
  assert.equal(cache.get('A'), 'alpha');
  cache.set('C', 'charlie');

  assert.equal(cache.stats().evictions, 1);
  assert.equal(cache.has('B'), false, 'B was least recently used and must be evicted');
  assert.equal(cache.has('A'), true);
  assert.equal(cache.has('C'), true);
  assert.equal(cache.stats().entries, 2);
});

test('CacheLayer: entries() lists live entries most recently used first', () => {
  const clock = fakeClock();
  const cache = new CacheLayer<string>({ capacity: 4, ttlMs: 10_000, now: clock.now });

  cache.set('A', 'alpha');
  cache.set('B', 'bravo');
  cache.get('A');

  const keys = cache.entries().map((e) => e.key);
  assert.deepEqual(keys, ['A', 'B']);
  assert.equal(cache.ttlRemainingMs('A'), 10_000);
});

test('CacheLayer: delete and clear remove entries', () => {
  const cache = new CacheLayer<string>({ capacity: 4, ttlMs: 10_000 });
  cache.set('A', 'alpha');
  cache.set('B', 'bravo');

  assert.equal(cache.delete('A'), true);
  assert.equal(cache.has('A'), false);

  cache.clear();
  assert.equal(cache.stats().entries, 0);
});
