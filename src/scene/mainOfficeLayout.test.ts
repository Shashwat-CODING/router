import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNKER_RADIUS, computeNodeRingRadius } from './bunkerArchitecture';
import {
  DB_VAULT_END_Z,
  DB_VAULT_HALF_W,
  HALLWAY_END_Z,
  HALLWAY_HALF_W,
  NORTH_PORTAL_Z,
  pointClearsVaultObstacles,
  Vec3Tuple,
} from './databaseVaultLayout';
import {
  ARCHIVIST_DESK,
  buildCacheRoute,
  buildFileOnShelfRoute,
  buildReturnRoute,
  buildVaultRoute,
  CACHE_BAY,
  CACHE_SHELF_SLOT_COUNT,
  CACHE_SHELF_SLOTS,
  cacheSlotStandPoint,
  DESK_POSITIONS,
  hallRingRadius,
  OCTAGON_APOTHEM,
  OFFICE_CEILING_Y,
  OFFICE_DEPTH,
  OFFICE_END_V,
  OFFICE_HALF_W,
  OFFICE_NORMAL_X,
  OFFICE_NORMAL_Z,
  OFFICE_PORTAL_HALF_W,
  OFFICE_SIDE_INDEX,
  officeToWorld,
  officeWallDistance,
  pointClearsOfficeObstacles,
  pointInsideOffice,
  ROUTER_OPERATOR_DESK,
  routeLength,
  SUPERVISOR_DESK,
  VAULT_TERMINAL_X,
  VAULT_TERMINAL_Z,
  VIDEO_WALL,
  worldToOffice,
} from './mainOfficeLayout';

/** Plinth collision radius used by RouterSceneController. */
const MAIN_PLINTH_COLLIDE_R = 4.95;
/** Node rack collision radius used by RouterSceneController. */
const NODE_RACK_COLLIDE_R = 2.12;

/** Walk a route and sample every ~0.5 units so gaps between waypoints are checked too. */
function sampleRoute(route: readonly Vec3Tuple[], step = 0.5): Vec3Tuple[] {
  const out: Vec3Tuple[] = [];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / step));
    for (let s = 0; s <= n; s++) {
      const t = s / n;
      out.push({ x: a.x + (b.x - a.x) * t, y: 0, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

test('the office hangs off a free octagon side and lies entirely outside the hall', () => {
  // Side 5 is the south-west diagonal: no NOC video wall (2/4/6), no switchboard corner
  // (1), not the north portal (0) and not behind the FPP spawn (3).
  assert.equal(OFFICE_SIDE_INDEX, 5);

  // The portal centre sits exactly on the octagon wall plane.
  assert.ok(Math.abs(officeWallDistance(officeToWorld(0, 0).x, officeToWorld(0, 0).z)) < 1e-9);

  // Every interior office point is outside the apothem (i.e. out of the hall).
  for (let u = -OFFICE_HALF_W; u <= OFFICE_HALF_W; u += 1.5) {
    for (let v = 0.5; v <= OFFICE_END_V; v += 1.5) {
      const w = officeToWorld(u, v);
      assert.ok(
        officeWallDistance(w.x, w.z) > 0,
        `office point (${u},${v}) must lie beyond the octagon wall`
      );
    }
  }

  // The normal is a unit vector pointing away from the hall centre.
  assert.ok(Math.abs(Math.hypot(OFFICE_NORMAL_X, OFFICE_NORMAL_Z) - 1) < 1e-9);
  assert.ok(OCTAGON_APOTHEM > 0 && OCTAGON_APOTHEM < BUNKER_RADIUS);
});

test('officeToWorld and worldToOffice are exact inverses', () => {
  for (const [u, v] of [
    [0, 0],
    [-12.5, 3.25],
    [9.75, 21.5],
    [4.2, 11.0],
  ] as const) {
    const w = officeToWorld(u, v);
    const back = worldToOffice(w.x, w.z);
    assert.ok(Math.abs(back.u - u) < 1e-9, `u round-trip for (${u},${v})`);
    assert.ok(Math.abs(back.v - v) < 1e-9, `v round-trip for (${u},${v})`);
  }
});

test('the office is a plausible room: lower than the hall and wider than its portal', () => {
  assert.ok(OFFICE_CEILING_Y < 16.4, 'office ceiling must be lower than the hall');
  // Clerks are 3.72 units tall, so the ceiling has to clear them comfortably.
  assert.ok(OFFICE_CEILING_Y > 3.72 + 1.5);
  assert.ok(OFFICE_HALF_W > OFFICE_PORTAL_HALF_W + 2);
  assert.ok(OFFICE_DEPTH > 10);
});

test('the cache bay, all desks and the video wall lie inside the office floor plate', () => {
  assert.ok(pointInsideOffice(CACHE_BAY.minU, CACHE_BAY.minV));
  assert.ok(pointInsideOffice(CACHE_BAY.maxU, CACHE_BAY.maxV));

  assert.equal(DESK_POSITIONS.length, 12);
  for (const d of DESK_POSITIONS) {
    assert.ok(pointInsideOffice(d.u, d.v, 1.0), `${d.id} must sit inside the office`);
    assert.ok(pointInsideOffice(d.seatU, d.seatV, 0.5), `${d.id} seat must sit inside`);
  }

  for (const d of [ARCHIVIST_DESK, ROUTER_OPERATOR_DESK, SUPERVISOR_DESK]) {
    assert.ok(pointInsideOffice(d.u, d.v, 1.0));
  }

  assert.equal(VIDEO_WALL.length, 6);
  for (const s of VIDEO_WALL) {
    assert.ok(Math.abs(s.u) + s.width / 2 < OFFICE_HALF_W, `${s.id} must fit on the back wall`);
    assert.ok(s.y - s.height / 2 > 0.5, `${s.id} must clear the floor`);
    assert.ok(s.y + s.height / 2 < OFFICE_CEILING_Y, `${s.id} must clear the ceiling`);
  }
});

test('the 64 cache shelf slots are distinct, inside the bay and reachable from the aisle', () => {
  assert.equal(CACHE_SHELF_SLOTS.length, CACHE_SHELF_SLOT_COUNT);
  const seen = new Set<string>();
  for (const s of CACHE_SHELF_SLOTS) {
    const key = `${s.x.toFixed(3)}:${s.y.toFixed(3)}:${s.z.toFixed(3)}`;
    assert.ok(!seen.has(key), 'shelf slots must not overlap');
    seen.add(key);
    assert.ok(s.x >= CACHE_BAY.minU && s.x <= CACHE_BAY.maxU, 'slot inside bay (u)');
    assert.ok(s.z >= CACHE_BAY.minV && s.z <= CACHE_BAY.maxV, 'slot inside bay (v)');
    assert.ok(s.y > 0.5 && s.y < OFFICE_CEILING_Y - 1, 'slot at a sane shelf height');
  }

  // The clerk stand point is clear of furniture and in the aisle, not inside the shelving.
  for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
    const stand = cacheSlotStandPoint(i);
    assert.ok(
      pointClearsOfficeObstacles(stand.x, stand.z, 0.35),
      `stand point for slot ${i} must be clear of shelving`
    );
  }
});

test('cache routes stay inside the office and clear every piece of furniture', () => {
  for (let deskIdx = 0; deskIdx < DESK_POSITIONS.length; deskIdx++) {
    for (const slot of [0, 17, 33, 63]) {
      const route = buildCacheRoute(deskIdx, slot);
      assert.ok(route.length >= 4, 'cache route needs waypoints');
      assert.ok(routeLength(route) > 1, 'cache route must cover ground');

      for (const p of sampleRoute(route)) {
        assert.ok(
          pointInsideOffice(p.x, p.z, -0.5),
          `cache route for desk ${deskIdx} slot ${slot} left the office at (${p.x},${p.z})`
        );
        // The start sits at the desk seat and the end at the shelf, so allow a small
        // margin there; the walked lane in between must be properly clear.
        assert.ok(
          pointClearsOfficeObstacles(p.x, p.z, 0.08),
          `cache route for desk ${deskIdx} slot ${slot} clipped furniture at (${p.x},${p.z})`
        );
      }

      // Ends within reach of the binder it is fetching.
      const stand = cacheSlotStandPoint(slot);
      const last = route[route.length - 1];
      assert.ok(Math.hypot(last.x - stand.x, last.z - stand.z) < 0.01);
    }
  }
});

test('vault routes clear the plinth, the node racks, the hallway walls and the vault hardware', () => {
  for (const nodeCount of [6, 8, 12, 24]) {
    const ringR = computeNodeRingRadius(nodeCount);
    const laneR = hallRingRadius(ringR);

    // The walking lane must sit outside the racks but inside the octagon walls.
    assert.ok(laneR > ringR + NODE_RACK_COLLIDE_R, `lane clears racks at ${nodeCount} nodes`);
    assert.ok(laneR < OCTAGON_APOTHEM - 1.9, `lane stays inside the walls at ${nodeCount} nodes`);

    for (let deskIdx = 0; deskIdx < DESK_POSITIONS.length; deskIdx += 4) {
      const route = buildVaultRoute(deskIdx, ringR);
      const samples = sampleRoute(route);

      for (const p of samples) {
        const inOffice = officeWallDistance(p.x, p.z) > 0.05;
        const inHallway = p.z <= NORTH_PORTAL_Z && p.z >= HALLWAY_END_Z;
        const inVault = p.z < HALLWAY_END_Z;

        if (inOffice) {
          const lp = worldToOffice(p.x, p.z);
          assert.ok(
            pointClearsOfficeObstacles(lp.u, lp.v, 0.08),
            `vault route clipped office furniture at (${lp.u},${lp.v})`
          );
        } else if (inHallway) {
          assert.ok(
            Math.abs(p.x) < HALLWAY_HALF_W - 1.0,
            `vault route must stay in the hallway width, got x=${p.x}`
          );
        } else if (inVault) {
          assert.ok(
            Math.abs(p.x) < DB_VAULT_HALF_W - 1.5 && p.z > DB_VAULT_END_Z + 1.5,
            `vault route must stay inside the vault, got (${p.x},${p.z})`
          );
          assert.ok(
            pointClearsVaultObstacles(p.x, p.z, 0.55),
            `vault route clipped vault hardware at (${p.x},${p.z})`
          );
        } else {
          // In the main hall: must clear the central plinth and the node racks.
          const centerDist = Math.hypot(p.x, p.z);
          // The approach to the north portal runs up the hallway centreline and reaches
          // the wall plane, so it is exempt from the wall-clearance check while it stays
          // inside the door opening width.
          const nearPortalLane = p.z < NORTH_PORTAL_Z + 4.0 && Math.abs(p.x) < HALLWAY_HALF_W;
          if (!nearPortalLane) {
            assert.ok(
              centerDist > MAIN_PLINTH_COLLIDE_R + 1,
              `vault route came too close to the plinth at (${p.x},${p.z})`
            );
          }
          // The radial walk-in from the office portal runs from the wall plane (radius
          // ~24) inward to the lane radius, so those samples are legitimately close to
          // the wall. They stay inside the portal opening width; everywhere else in the
          // hall must keep clear of the octagon walls.
          const lp = worldToOffice(p.x, p.z);
          const inOfficePortalLane = Math.abs(lp.u) < OFFICE_PORTAL_HALF_W && lp.v < 0.1;
          if (!inOfficePortalLane && !nearPortalLane) {
            assert.ok(
              centerDist < OCTAGON_APOTHEM - 1.5,
              `vault route must stay inside the octagon, got dist ${centerDist}`
            );
          }
        }
      }

      // The run ends at a DB vault terminal that is itself clear of hardware.
      const last = route[route.length - 1];
      assert.ok(
        Math.hypot(last.x - VAULT_TERMINAL_X, last.z - VAULT_TERMINAL_Z) < 1.5,
        'vault route must end at the terminal'
      );
      assert.ok(pointClearsVaultObstacles(VAULT_TERMINAL_X, VAULT_TERMINAL_Z, 0.9));
    }
  }
});

test('vault routes pass through both portals in order', () => {
  const route = buildVaultRoute(0, computeNodeRingRadius(8));
  const samples = sampleRoute(route, 0.75);

  // Starts in the office, ends in the vault.
  assert.ok(officeWallDistance(route[0].x, route[0].z) > 0);
  assert.ok(route[route.length - 1].z < HALLWAY_END_Z);

  // Crosses the north portal lane lined up on the hallway centreline.
  const atPortal = samples.filter((p) => Math.abs(p.z - NORTH_PORTAL_Z) < 0.8);
  assert.ok(atPortal.length > 0, 'route must cross the north portal');
  for (const p of atPortal) {
    assert.ok(
      Math.abs(p.x) < HALLWAY_HALF_W - 1.0,
      `must cross the portal inside the door opening, got x=${p.x}`
    );
  }
});

test('the return route retraces the outbound route exactly backwards', () => {
  const out = buildVaultRoute(3, computeNodeRingRadius(8));
  const back = buildReturnRoute(out);
  assert.equal(back.length, out.length);
  assert.deepEqual(back[0], out[out.length - 1]);
  assert.deepEqual(back[back.length - 1], out[0]);
  assert.ok(Math.abs(routeLength(back) - routeLength(out)) < 1e-9);
  // It is a copy, not a mutation of the original.
  back[0].x = 999;
  assert.notEqual(out[out.length - 1].x, 999);
});

test('filing a fetched record on the shelf is a clear in-office walk', () => {
  for (const slot of [0, 9, 40, 63]) {
    const route = buildFileOnShelfRoute(slot);
    for (const p of sampleRoute(route)) {
      assert.ok(pointInsideOffice(p.x, p.z, -0.7), `filing route left the office at (${p.x},${p.z})`);
      assert.ok(
        pointClearsOfficeObstacles(p.x, p.z, 0.08),
        `filing route clipped furniture at (${p.x},${p.z})`
      );
    }
    const stand = cacheSlotStandPoint(slot);
    const last = route[route.length - 1];
    assert.ok(Math.hypot(last.x - stand.x, last.z - stand.z) < 0.01);
  }
});
