import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUGHNESS_MAX,
  ROUGHNESS_MIN,
  TextureBuffers,
  acousticCeilingTile,
  brushedMetal,
  carpetTile,
  chooseTextureSize,
  concreteFormwork,
  epoxyFloor,
  fbm2D,
  mulberry32,
  powderCoat,
  valueNoise2D,
  woodGrain,
} from './textureRecipes';

const W = 64;
const H = 64;

const recipes: Array<[string, (w: number, h: number, s: number) => TextureBuffers]> = [
  ['concreteFormwork', (w, h, s) => concreteFormwork(w, h, s)],
  ['epoxyFloor', (w, h, s) => epoxyFloor(w, h, s)],
  ['brushedMetal', (w, h, s) => brushedMetal(w, h, s)],
  ['powderCoat', (w, h, s) => powderCoat(w, h, s)],
  ['carpetTile', (w, h, s) => carpetTile(w, h, s)],
  ['woodGrain', (w, h, s) => woodGrain(w, h, s)],
  ['acousticCeilingTile', (w, h, s) => acousticCeilingTile(w, h, s)],
];

test('mulberry32 is deterministic per seed', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const c = mulberry32(43);
  const sa = [a(), a(), a()];
  assert.deepEqual(sa, [b(), b(), b()]);
  assert.notDeepEqual(sa, [c(), c(), c()]);
  assert.ok(sa.every((v) => v >= 0 && v < 1));
});

test('value noise and fbm are seamlessly tileable over their period', () => {
  const period = 8;
  for (let i = 0; i < 50; i++) {
    const x = (i * 0.37) % period;
    const y = (i * 0.61) % period;
    assert.ok(Math.abs(valueNoise2D(x, y, period, 3) - valueNoise2D(x + period, y, period, 3)) < 1e-6);
    assert.ok(Math.abs(fbm2D(x, y, period, 4, 9) - fbm2D(x + period, y, period, 4, 9)) < 1e-6, 'columns repeat');
    assert.ok(Math.abs(fbm2D(x, y, period, 4, 9) - fbm2D(x, y + period, period, 4, 9)) < 1e-6, 'rows repeat');
    const v = fbm2D(x, y, period, 4, 9);
    assert.ok(v >= 0 && v <= 1);
  }
});

test('chooseTextureSize respects the per-tier caps', () => {
  assert.equal(chooseTextureSize('software', 512), 256);
  assert.equal(chooseTextureSize('software', 1024), 512);
  assert.equal(chooseTextureSize('software', 2048), 512);
  assert.equal(chooseTextureSize('compact', 512), 512);
  assert.equal(chooseTextureSize('compact', 2048), 1024);
  assert.equal(chooseTextureSize('desktop', 1024), 1024);
  assert.equal(chooseTextureSize('desktop', 2048), 2048);
});

for (const [name, make] of recipes) {
  test(`${name}: deterministic, seed-sensitive, correctly sized and in sane ranges`, () => {
    const a = make(W, H, 7);
    const b = make(W, H, 7);
    const c = make(W, H, 8);
    for (const buf of [a.albedo, a.roughness, a.bump]) assert.equal(buf.length, W * H * 4);
    assert.deepEqual(a.albedo, b.albedo, 'same seed gives identical bytes');
    assert.deepEqual(a.roughness, b.roughness);
    assert.notDeepEqual(a.albedo, c.albedo, 'different seeds differ');
    for (let i = 3; i < a.albedo.length; i += 4) {
      assert.equal(a.albedo[i], 255);
      assert.equal(a.roughness[i], 255);
      assert.equal(a.bump[i], 255);
    }
    for (let i = 0; i < a.roughness.length; i += 4) {
      assert.ok(a.roughness[i] >= ROUGHNESS_MIN && a.roughness[i] <= ROUGHNESS_MAX, `roughness ${a.roughness[i]}`);
    }
  });
}
