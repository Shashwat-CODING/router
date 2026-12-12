import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNKER_RADIUS } from './bunkerArchitecture';
import { HALLWAY_END_Z, NORTH_PORTAL_Z } from './databaseVaultLayout';
import {
  buildCacheBusConduitPoints,
  buildCacheSpurRoute,
  buildDbVaultConduitPoints,
  buildDeskTrenchRoute,
  buildSwarmUplinkConduitPoints,
  buildWallRiserRoute,
  CACHE_BAY,
  CACHE_SPUR_Y,
  nearestTrayCorner,
  TRAY_RING_CORNERS,
  TRAY_RING_HALF,
  TRAY_Y,
  trayRingPath,
  TRENCH_Y,
  WALL_RISERS,
  CACHE_SHELF_SLOT_COUNT,
  CACHE_SHELF_SLOTS,
  cacheSlotStandPoint,
  conduitLength,
  DESK_POSITIONS,
  MAIN_SERVER_CORE,
  OCTAGON_APOTHEM,
  OFFICE_CAMERA_LOOK,
  OFFICE_CAMERA_STAND,
  OFFICE_CEILING_Y,
  OFFICE_DEPTH,
  OFFICE_END_V,
  OFFICE_HALF_W,
  OFFICE_NORMAL_X,
  OFFICE_NORMAL_Z,
  OFFICE_OBSTACLES,
  OFFICE_PORTAL_HALF_W,
  OFFICE_SIDE_INDEX,
  officeToWorld,
  officeWallDistance,
  pointClearsOfficeObstacles,
  pointInsideOffice,
  VIDEO_WALL,
  worldToOffice,
} from './mainOfficeLayout';

test('the office hangs off a free octagon side and lies entirely outside the hall', () => {
  assert.equal(OFFICE_SIDE_INDEX, 5);

  // Portal centre sits exactly on the octagon wall plane.
  assert.ok(Math.abs(officeWallDistance(officeToWorld(0, 0).x, officeToWorld(0, 0).z)) < 1e-9);

  // Every interior office point lies beyond the octagon apothem.
  for (let u = -OFFICE_HALF_W; u <= OFFICE_HALF_W; u += 1.5) {
    for (let v = 0.5; v <= OFFICE_END_V; v += 1.5) {
      const w = officeToWorld(u, v);
      assert.ok(
        officeWallDistance(w.x, w.z) > 0,
        `office point (${u},${v}) must lie beyond the octagon wall`
      );
    }
  }

  assert.ok(Math.abs(Math.hypot(OFFICE_NORMAL_X, OFFICE_NORMAL_Z) - 1) < 1e-9);
  assert.ok(OCTAGON_APOTHEM > 0 && OCTAGON_APOTHEM < BUNKER_RADIUS);
});

test('officeToWorld and worldToOffice are exact inverses', () => {
  for (const [u, v] of [
    [0, 0],
    [-12.5, 3.25],
    [9.75, 21.5],
    [MAIN_SERVER_CORE.u, MAIN_SERVER_CORE.v],
  ] as const) {
    const w = officeToWorld(u, v);
    const back = worldToOffice(w.x, w.z);
    assert.ok(Math.abs(back.u - u) < 1e-9, `u round-trip for (${u},${v})`);
    assert.ok(Math.abs(back.v - v) < 1e-9, `v round-trip for (${u},${v})`);
  }
});

test('the office room dimensions comfortably enclose the Flagship Main Server', () => {
  assert.ok(OFFICE_CEILING_Y < 16.4, 'office ceiling must be lower than the hall');
  assert.ok(MAIN_SERVER_CORE.height < OFFICE_CEILING_Y, 'Flagship Main Server clears ceiling');
  assert.ok(OFFICE_HALF_W > OFFICE_PORTAL_HALF_W + 2);
  assert.ok(OFFICE_DEPTH > 18);
});

test('Flagship Main Server, Cache Storage bay, 4 ergonomic desks and 6 video wall panels fit cleanly', () => {
  // Flagship Main Server sits inside the floor plate and is registered as a solid obstacle.
  assert.ok(
    pointInsideOffice(MAIN_SERVER_CORE.u, MAIN_SERVER_CORE.v, MAIN_SERVER_CORE.halfU),
    'Flagship Main Server must sit comfortably inside the office'
  );
  assert.ok(
    OFFICE_OBSTACLES.some((b) => b.id === MAIN_SERVER_CORE.id),
    'Flagship Main Server must be included in OFFICE_OBSTACLES'
  );

  // Cache Storage bay fits inside the west wing and does not overlap Flagship Main Server.
  assert.ok(pointInsideOffice(CACHE_BAY.minU, CACHE_BAY.minV));
  assert.ok(pointInsideOffice(CACHE_BAY.maxU, CACHE_BAY.maxV));
  assert.ok(
    CACHE_BAY.maxU < MAIN_SERVER_CORE.u - MAIN_SERVER_CORE.halfU - 1.5,
    'clear walkway between Cache Storage bay and Flagship Main Server'
  );

  // 4 calm ergonomic desks, all inside the room and clear of the Flagship Server and Cache Bay.
  assert.equal(DESK_POSITIONS.length, 4);
  for (const d of DESK_POSITIONS) {
    assert.ok(pointInsideOffice(d.u, d.v, 1.0), `${d.id} must sit inside the office`);
    assert.ok(pointInsideOffice(d.seatU, d.seatV, 0.5), `${d.id} seat must sit inside`);
    assert.ok(d.u > CACHE_BAY.maxU + 1.0, `${d.id} must not overlap Cache Storage bay`);
  }

  // Camera stand point is inside the room and clear of all furniture and servers.
  assert.ok(pointInsideOffice(OFFICE_CAMERA_STAND.u, OFFICE_CAMERA_STAND.v, 1.0));
  assert.ok(pointClearsOfficeObstacles(OFFICE_CAMERA_STAND.u, OFFICE_CAMERA_STAND.v, 0.7));
  assert.ok(pointInsideOffice(OFFICE_CAMERA_LOOK.u, OFFICE_CAMERA_LOOK.v, 1.0));

  // 6 video wall panels fit inside the back wall & ceiling.
  assert.equal(VIDEO_WALL.length, 6);
  for (const s of VIDEO_WALL) {
    assert.ok(Math.abs(s.u) + s.width / 2 < OFFICE_HALF_W, `${s.id} must fit on the back wall`);
    assert.ok(s.y - s.height / 2 > 0.5, `${s.id} must clear the floor`);
    assert.ok(s.y + s.height / 2 < OFFICE_CEILING_Y, `${s.id} must clear the ceiling`);
  }
});

test('the 64 NVMe cache storage slots are distinct, inside the bay and inspectable from the aisle', () => {
  assert.equal(CACHE_SHELF_SLOTS.length, CACHE_SHELF_SLOT_COUNT);
  const seen = new Set<string>();
  for (const s of CACHE_SHELF_SLOTS) {
    const key = `${s.x.toFixed(3)}:${s.y.toFixed(3)}:${s.z.toFixed(3)}`;
    assert.ok(!seen.has(key), 'cache slots must not overlap');
    seen.add(key);
    assert.ok(s.x >= CACHE_BAY.minU && s.x <= CACHE_BAY.maxU, 'slot inside bay (u)');
    assert.ok(s.z >= CACHE_BAY.minV && s.z <= CACHE_BAY.maxV, 'slot inside bay (v)');
    assert.ok(s.y > 0.5 && s.y < OFFICE_CEILING_Y - 1, 'slot at a valid rack tier height');
  }

  for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
    const stand = cacheSlotStandPoint(i);
    assert.ok(
      pointClearsOfficeObstacles(stand.x, stand.z, 0.35),
      `inspection stand point for slot ${i} must be clear of racks`
    );
  }
});

test('Swarm Uplink, Direct Cache Bus, and DB Vault Trunk optical conduits connect all three systems cleanly', () => {
  const serverTop = officeToWorld(MAIN_SERVER_CORE.u, MAIN_SERVER_CORE.v);

  // 1. Top / Swarm Uplink: Main Office Flagship Server -> Central Swarm Router (0, y, 0)
  const uplink = buildSwarmUplinkConduitPoints();
  assert.ok(uplink.length >= 4);
  assert.ok(conduitLength(uplink) > 30);
  assert.ok(
    Math.abs(Math.hypot(uplink[0].x - serverTop.x, uplink[0].z - serverTop.z) - 4.05) < 0.3,
    'uplink leaves the egress manifold on the server crown collar'
  );
  assert.ok(
    Math.abs(Math.hypot(uplink[uplink.length - 1].x, uplink[uplink.length - 1].z) - 3.25) < 0.05,
    'uplink ends in the termination box on the router crown collar'
  );
  for (const pt of uplink) {
    assert.ok(pt.y >= 5.5, `Swarm Uplink must stay safely overhead, got y=${pt.y}`);
  }

  // 2. Direct Cache Bus: Flagship Server <-> Cache Storage Array inside the Main Office
  const cacheBus = buildCacheBusConduitPoints(0);
  assert.equal(cacheBus.length, 3);
  assert.ok(conduitLength(cacheBus) > 5);
  for (const pt of cacheBus) {
    const local = worldToOffice(pt.x, pt.z);
    assert.ok(pointInsideOffice(local.u, local.v, 0.5), 'Cache Bus must stay inside Main Office');
    assert.ok(pt.y >= 5.0, 'Cache Bus must run overhead clear of personnel');
  }

  // 3. Database Vault Trunk: Flagship Server -> North Security Portal -> Exascale DB Vault
  const dbTrunk = buildDbVaultConduitPoints();
  assert.ok(dbTrunk.length >= 10);
  assert.ok(conduitLength(dbTrunk) > 65);
  assert.ok(officeWallDistance(dbTrunk[0].x, dbTrunk[0].z) > 0, 'DB trunk starts in Main Office');
  assert.ok(
    dbTrunk[dbTrunk.length - 1].z < HALLWAY_END_Z,
    'DB trunk terminates inside the Exascale DB Vault'
  );
  assert.ok(
    dbTrunk.some((pt) => Math.abs(pt.z - NORTH_PORTAL_Z) < 2.0),
    'DB trunk passes through the North Security Portal tray'
  );
  for (const pt of dbTrunk) {
    assert.ok(pt.y >= 5.5, `DB trunk must stay overhead clear of personnel, got y=${pt.y}`);
  }
});
