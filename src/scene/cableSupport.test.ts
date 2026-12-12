/**
 * Every cable in the Main Office must be carried by real structure: a ceiling tray,
 * a wall riser conduit, a spur tray or a floor trench. These tests encode that rule
 * so a future edit cannot quietly reintroduce a cable floating in mid-air.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCacheSpurRoute,
  buildDeskTrenchRoute,
  buildSwarmUplinkConduitPoints,
  buildWallRiserRoute,
  OFFICE_PORTAL_HALF_W,
  OFFICE_PORTAL_HEIGHT,
  UPLINK_TERM_Y,
  CACHE_BAY,
  CACHE_SPUR_Y,
  DESK_POSITIONS,
  MAIN_SERVER_CORE,
  nearestTrayCorner,
  OFFICE_CEILING_Y,
  officeToWorld,
  pointInsideOffice,
  TRAY_RING_CORNERS,
  TRAY_RING_HALF,
  TRAY_Y,
  trayRingPath,
  TRENCH_Y,
  WALL_RISERS,
  worldToOffice,
} from './mainOfficeLayout';

/** Longest horizontal gap between consecutive waypoints, i.e. the longest unsupported span. */
function longestHorizontalSpan(pts: readonly { x: number; y: number; z: number }[]): number {
  let max = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (d > max) max = d;
  }
  return max;
}

test('the ceiling tray ring is a closed square loop around the server, below the roof', () => {
  assert.equal(TRAY_RING_CORNERS.length, 4);
  assert.ok(TRAY_Y < OFFICE_CEILING_Y - 1.0, 'tray must hang below the roof slab');
  assert.ok(TRAY_Y > MAIN_SERVER_CORE.height, 'tray must clear the top of the server');

  for (const c of TRAY_RING_CORNERS) {
    assert.ok(pointInsideOffice(c.u, c.v, 0.5), 'every tray corner must be inside the room');
    // Corners sit exactly TRAY_RING_HALF away from the server centre on both axes.
    assert.ok(Math.abs(Math.abs(c.u - MAIN_SERVER_CORE.u) - TRAY_RING_HALF) < 1e-9);
    assert.ok(Math.abs(Math.abs(c.v - MAIN_SERVER_CORE.v) - TRAY_RING_HALF) < 1e-9);
  }

  // Walking the ring always takes the short way round and starts/ends on the asked-for corners.
  for (let a = 0; a < 4; a++) {
    for (let b = 0; b < 4; b++) {
      const path = trayRingPath(a, b);
      assert.deepEqual(path[0], TRAY_RING_CORNERS[a]);
      assert.deepEqual(path[path.length - 1], TRAY_RING_CORNERS[b]);
      assert.ok(path.length <= 3, 'never go the long way round a 4-corner loop');
      // Consecutive corners are always adjacent (one side of the square apart).
      for (let i = 1; i < path.length; i++) {
        const du = Math.abs(path[i].u - path[i - 1].u);
        const dv = Math.abs(path[i].v - path[i - 1].v);
        assert.ok(
          Math.abs(du) < 1e-9 || Math.abs(dv) < 1e-9,
          'tray runs are straight along one axis'
        );
      }
    }
  }

  // nearestTrayCorner really returns the nearest corner.
  for (const c of TRAY_RING_CORNERS.entries()) {
    assert.equal(nearestTrayCorner(c[1].u, c[1].v), c[0]);
  }
});

test('all 4 wall risers stand against a wall and reach from bulkhead height down to the tray', () => {
  assert.equal(WALL_RISERS.length, 4);
  for (const r of WALL_RISERS) {
    assert.ok(pointInsideOffice(r.u, r.v, 0.4), `${r.id} must stand inside the room`);
    assert.ok(r.topY > TRAY_Y, `${r.id} must come down from above the tray`);
    assert.ok(r.topY < OFFICE_CEILING_Y, `${r.id} must stay under the roof`);
    assert.ok(r.corner >= 0 && r.corner < TRAY_RING_CORNERS.length);
  }
});

test('wall trunk routes run riser -> ceiling tray -> server collar with no floating span', () => {
  for (let i = 0; i < WALL_RISERS.length; i++) {
    for (const lane of [-0.6, 0, 0.6]) {
      const route = buildWallRiserRoute(i, lane);
      assert.ok(route.length >= 5, 'route needs riser, tray and drop waypoints');

      // Starts high on the wall riser and ends down on the server's crown collar.
      assert.ok(route[0].y > TRAY_Y, 'starts up at the wall bulkhead');
      const end = route[route.length - 1];
      assert.ok(end.y > 9.0 && end.y < 10.4, `ends on the crown collar, got y=${end.y}`);

      // Never sags below the tray/collar band: nothing droops into the room.
      for (const p of route) {
        assert.ok(p.y >= 9.0, `wall trunk must stay overhead, got y=${p.y}`);
        const local = worldToOffice(p.x, p.z);
        assert.ok(
          pointInsideOffice(local.u, local.v, 0.2),
          'wall trunk must stay inside the office'
        );
      }

      // Every horizontal leg runs along a tray axis, so it is carried by steel for its
      // whole length. A long straight leg is fine (that is what a tray on hangers is);
      // a long free *diagonal* is not, because nothing could hold it up.
      for (let k = 1; k < route.length; k++) {
        const prevP = route[k - 1];
        const curP = route[k];
        const horiz = Math.hypot(curP.x - prevP.x, curP.z - prevP.z);
        if (horiz < 0.9) continue; // short jog inside a fitting
        const a = worldToOffice(prevP.x, prevP.z);
        const b = worldToOffice(curP.x, curP.z);
        const du = Math.abs(b.u - a.u);
        const dv = Math.abs(b.v - a.v);
        assert.ok(
          du < 0.9 || dv < 0.9,
          `leg ${k} must follow a tray axis, got du=${du.toFixed(2)} dv=${dv.toFixed(2)}`
        );
      }

      // Unsupported diagonal hops are never longer than a single tray side.
      assert.ok(
        longestHorizontalSpan(route) <= TRAY_RING_HALF * 2 + 2.0,
        'no span longer than one tray run'
      );

      // The final approach is a vertical drop (same x/z, lower y).
      const last = route[route.length - 1];
      const prev = route[route.length - 2];
      assert.ok(
        Math.hypot(last.x - prev.x, last.z - prev.z) < 1e-6,
        'cables enter the collar as a straight vertical drop'
      );
      assert.ok(last.y < prev.y);
    }
  }
});

test('cache spur routes stay on the spur tray and drop into a cabinet gland', () => {
  for (const vOff of [-4.2, 0, 4.2]) {
    const route = buildCacheSpurRoute(vOff, 0.4, CACHE_BAY.minV + 6);
    assert.ok(route.length >= 5);

    for (const p of route) {
      assert.ok(p.y >= 6.0, `cache spur must run overhead, got y=${p.y}`);
      assert.ok(p.y <= CACHE_SPUR_Y + 1.2, 'cache spur must not rise above its tray');
      const local = worldToOffice(p.x, p.z);
      assert.ok(pointInsideOffice(local.u, local.v, 0.2), 'cache spur stays inside the office');
    }

    // Terminates as a vertical drop onto the cabinet top.
    const last = route[route.length - 1];
    const prev = route[route.length - 2];
    assert.ok(Math.hypot(last.x - prev.x, last.z - prev.z) < 1e-6, 'vertical drop into the gland');
    assert.ok(last.y < prev.y);

    // Ends over the cache cabinets, not in open floor.
    const endLocal = worldToOffice(last.x, last.z);
    assert.ok(
      endLocal.u > CACHE_BAY.minU && endLocal.u < CACHE_BAY.maxU,
      'cache spur ends above the cache bay'
    );
  }
});

test('desk feeds run through the floor trench and land on a fitting at both ends', () => {
  for (let d = 0; d < DESK_POSITIONS.length; d++) {
    for (const lane of [-1, 1]) {
      const route = buildDeskTrenchRoute(d, lane);
      assert.ok(route.length >= 6);

      // Starts on the server's lower distribution collar.
      const serverW = officeToWorld(MAIN_SERVER_CORE.u, MAIN_SERVER_CORE.v);
      const startR = Math.hypot(route[0].x - serverW.x, route[0].z - serverW.z);
      assert.ok(startR > 3.0 && startR < 4.6, `desk feed starts on the collar, r=${startR}`);
      assert.ok(Math.abs(route[0].y - 1.02) < 1e-6, 'starts at collar height');

      // Ends under its own desk, at the termination plate.
      const desk = DESK_POSITIONS[d];
      const endLocal = worldToOffice(route[route.length - 1].x, route[route.length - 1].z);
      assert.ok(
        Math.hypot(endLocal.u - desk.u, endLocal.v - desk.v) < 0.5,
        `desk feed must terminate at ${desk.id}`
      );

      // Nothing is ever airborne between the plinth and the desk: the middle of the
      // run lies in the trench, and the only lift is the final rise at the desk.
      const trenchPts = route.filter((p) => Math.abs(p.y - TRENCH_Y) < 1e-6);
      assert.ok(trenchPts.length >= 3, 'the run must spend its length in the trench');
      for (const p of route) {
        assert.ok(p.y <= 1.3, `desk feed must stay low, got y=${p.y}`);
        assert.ok(p.y >= 0, 'desk feed never goes under the slab');
      }

      // Trench legs are orthogonal ducts, not diagonals across the floor.
      const a = route[3];
      const b = route[4];
      assert.ok(
        Math.abs(a.y - TRENCH_Y) < 1e-6 && Math.abs(b.y - TRENCH_Y) < 1e-6,
        'the duct legs sit at trench level'
      );
    }
  }
});

test('office -> server-room uplink trunks run on trays and end in the router crown termination box', () => {
  for (const lane of [-0.27, 0, 0.27]) {
    const route = buildSwarmUplinkConduitPoints(lane);
    for (let k = 1; k < route.length; k++) {
      const a = worldToOffice(route[k - 1].x, route[k - 1].z);
      const b = worldToOffice(route[k].x, route[k].z);
      const du = Math.abs(b.u - a.u);
      const dv = Math.abs(b.v - a.v);
      const dy = Math.abs(route[k].y - route[k - 1].y);
      assert.ok(du < 0.05 || dv < 0.05, `uplink leg ${k} must follow a tray axis`);
      if (Math.hypot(du, dv) > 0.05) {
        assert.ok(dy < 0.01, `horizontal uplink leg ${k} must lie flat on its tray`);
      }
      // Where it crosses the portal plane it must be inside the opening, under the header.
      if (a.v > 0 && b.v <= 0) {
        assert.ok(route[k].y < OFFICE_PORTAL_HEIGHT - 0.2, 'uplink passes under the portal header');
        assert.ok(Math.abs(b.u) < OFFICE_PORTAL_HALF_W - 0.5, 'uplink stays inside the portal opening');
      }
    }
    for (const p of route) assert.ok(p.y >= 5.5, `uplink stays overhead, got y=${p.y}`);
    const end = route[route.length - 1];
    const r = Math.hypot(end.x, end.z);
    assert.ok(r > 2.95 && r < 3.6, `uplink ends at the router crown collar, r=${r.toFixed(2)}`);
    assert.ok(end.y > UPLINK_TERM_Y - 0.17 && end.y < UPLINK_TERM_Y + 0.16, 'uplink ends inside the termination box');
  }
});
