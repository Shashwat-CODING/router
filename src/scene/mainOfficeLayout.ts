/**
 * MAIN OFFICE — pure geometry + walking-route layout (no three.js, no DOM).
 *
 * The Main Office is the human floor of the bunker: clerks take every lookup here, read
 * the CACHE shelf bay first and, when a record is not on the shelf, walk the long way to
 * the Exascale DB Vault to pull it from the archive.
 *
 * ## Why octagon side 5
 * The hall is an octagon of 8 walls. Side `i` sits at world
 * `(apothem*sin(i*PI/4), -apothem*cos(i*PI/4))` (see the wall loop in bunkerArchitecture.ts,
 * which rotates each wall group by `-faceAngle` and builds geometry at local `z = -apothem`).
 *   - side 0 (north)  : existing security portal -> hallway -> DB vault
 *   - sides 2, 4, 6    : giant curved NOC video walls + desktop workstations
 *                        (`bigWallConfigs` / `buildDesktopWorkstation` in nocDisplaysAndDesks.ts)
 *   - side 1           : corner 0 (PI/8) carries the interactive lighting switchboard
 *   - side 3           : directly behind the FPP spawn point (14.2, 13.4)
 *   - side 5           : FREE  <-- the Main Office portal goes here
 *
 * So the office hangs off the south-west diagonal wall. Everything below is expressed in a
 * LOCAL office frame and mapped to world space by {@link officeToWorld}, so the geometry,
 * the containment solver and the walking routes all share one definition.
 *
 * ## Local office frame
 *   - `u` = sideways across the portal (local x), `v` = depth away from the hall (local z+)
 *   - `v = 0` is the portal threshold on the octagon wall; `v` grows away from the hall
 *   - world = portalCenter + u * tangent + v * outwardNormal
 *
 * ## Scale
 * This scene is NOT in metres: PLY technicians are 3.72 units tall and the FPP eye height
 * is 3.4 (see serverPersonnelAndRobots.ts / RouterSceneController.ts). The office is sized
 * to that scale — a 7.2 ceiling reads as a normal office storey next to the 16.4 hall.
 */

import { BUNKER_RADIUS } from './bunkerArchitecture';
import {
  DBA_DESK_Z,
  HALLWAY_END_Z,
  HALLWAY_HALF_W,
  NORTH_PORTAL_Z,
  Vec3Tuple,
  VaultObstacleBox,
} from './databaseVaultLayout';

/** Octagon apothem: perpendicular distance from the hall centre to any wall (~24.02). */
export const OCTAGON_APOTHEM = BUNKER_RADIUS * Math.cos(Math.PI / 8);

/** Which octagon wall the office is attached to (south-west diagonal). */
export const OFFICE_SIDE_INDEX = 5;

/** Face angle of that wall, matching the wall loop in bunkerArchitecture.ts. */
export const OFFICE_SIDE_ANGLE = (OFFICE_SIDE_INDEX / 8) * Math.PI * 2;

/** Outward unit normal of the office wall (points from the hall into the office). */
export const OFFICE_NORMAL_X = Math.sin(OFFICE_SIDE_ANGLE);
export const OFFICE_NORMAL_Z = -Math.cos(OFFICE_SIDE_ANGLE);

/** Unit tangent along the office wall (local +x / "u"). */
export const OFFICE_TANGENT_X = Math.cos(OFFICE_SIDE_ANGLE);
export const OFFICE_TANGENT_Z = Math.sin(OFFICE_SIDE_ANGLE);

/** World position of the portal centre on the octagon wall. */
export const OFFICE_PORTAL_WORLD_X = OFFICE_NORMAL_X * OCTAGON_APOTHEM;
export const OFFICE_PORTAL_WORLD_Z = OFFICE_NORMAL_Z * OCTAGON_APOTHEM;

/** Portal opening, matched to the north security portal (7.1 wide). */
export const OFFICE_PORTAL_HALF_W = 3.55;
export const OFFICE_PORTAL_HEIGHT = 7.0;

/** Office floor plate, in local units. */
export const OFFICE_HALF_W = 15.0;
export const OFFICE_DEPTH = 22.0;
export const OFFICE_CEILING_Y = 7.2;

/** Local depth of the back (south) wall. */
export const OFFICE_END_V = OFFICE_DEPTH;

/**
 * Signed distance from the office wall plane: positive means "inside the office".
 * Used by the containment solver to pick the office zone.
 */
export function officeWallDistance(x: number, z: number): number {
  return x * OFFICE_NORMAL_X + z * OFFICE_NORMAL_Z - OCTAGON_APOTHEM;
}

/** Convert a local office point (u sideways, v depth) to world x/z. */
export function officeToWorld(u: number, v: number): { x: number; z: number } {
  return {
    x: OFFICE_PORTAL_WORLD_X + u * OFFICE_TANGENT_X + v * OFFICE_NORMAL_X,
    z: OFFICE_PORTAL_WORLD_Z + u * OFFICE_TANGENT_Z + v * OFFICE_NORMAL_Z,
  };
}

/** Convert a world x/z to local office coordinates (inverse of {@link officeToWorld}). */
export function worldToOffice(x: number, z: number): { u: number; v: number } {
  const dx = x - OFFICE_PORTAL_WORLD_X;
  const dz = z - OFFICE_PORTAL_WORLD_Z;
  return {
    u: dx * OFFICE_TANGENT_X + dz * OFFICE_TANGENT_Z,
    v: dx * OFFICE_NORMAL_X + dz * OFFICE_NORMAL_Z,
  };
}

/** A local-frame axis-aligned obstacle box (same shape as the vault boxes). */
export interface OfficeObstacleBox {
  id: string;
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  maxY: number;
}

// ---------------------------------------------------------------------------
// CACHE BAY (west third, behind glass partitions)
// ---------------------------------------------------------------------------

/** Glass-walled cache shelf bay, in local office coordinates. */
export const CACHE_BAY = {
  minU: -14.1,
  maxU: -6.4,
  minV: 2.0,
  maxV: 19.4,
} as const;

/** Cache shelf capacity mirrored in 3D (one binder per slot). */
export const CACHE_SHELF_SLOT_COUNT = 64;
export const CACHE_SHELF_ROWS = 4;
export const CACHE_SHELF_COLS = 16;

/** Shelf tier heights for the binder rows. */
export const CACHE_SHELF_TIER_Y = [1.15, 2.35, 3.55, 4.75] as const;

/** The aisle the cache clerk walks along to reach the shelves. */
export const CACHE_AISLE_U = -5.5;

/**
 * 64 binder slots, row-major (row 0 = bottom tier). Binders sit against the bay's outer
 * wall and are read from the aisle, so they share one u and spread along v.
 */
export const CACHE_SHELF_SLOTS: readonly Vec3Tuple[] = (() => {
  const slots: Vec3Tuple[] = [];
  const u = CACHE_BAY.minU + 1.25;
  const vStart = CACHE_BAY.minV + 0.9;
  const vEnd = CACHE_BAY.maxV - 0.9;
  const step = (vEnd - vStart) / (CACHE_SHELF_COLS - 1);
  for (let row = 0; row < CACHE_SHELF_ROWS; row++) {
    for (let col = 0; col < CACHE_SHELF_COLS; col++) {
      slots.push({ x: u, y: CACHE_SHELF_TIER_Y[row], z: vStart + col * step });
    }
  }
  return slots;
})();

/** Where a clerk stands to file or fetch the binder in `slotIdx`. */
export function cacheSlotStandPoint(slotIdx: number): Vec3Tuple {
  const slot = CACHE_SHELF_SLOTS[slotIdx % CACHE_SHELF_SLOT_COUNT];
  return { x: CACHE_AISLE_U, y: 0, z: slot.z };
}

// ---------------------------------------------------------------------------
// CLERK DESKS (centre floor)
// ---------------------------------------------------------------------------

export interface OfficeDesk {
  id: string;
  /** Local sideways position of the desk centre. */
  u: number;
  /** Local depth position of the desk centre. */
  v: number;
  /** Local yaw: 0 faces the back wall (+v), PI faces the portal. */
  yaw: number;
  /** Where the clerk's chair sits (they step from here when dispatched). */
  seatU: number;
  seatV: number;
}

/** 3 rows x 4 desks. Rows face the video wall at the back of the office. */
export const DESK_POSITIONS: readonly OfficeDesk[] = (() => {
  const desks: OfficeDesk[] = [];
  const us = [-3.0, 0.6, 4.2, 7.8];
  const vs = [6.4, 11.0, 15.6];
  for (let r = 0; r < vs.length; r++) {
    for (let c = 0; c < us.length; c++) {
      desks.push({
        id: `desk-${r + 1}-${c + 1}`,
        u: us[c],
        v: vs[r],
        yaw: 0,
        seatU: us[c],
        seatV: vs[r] - 1.6,
      });
    }
  }
  return desks;
})();

/** Desk footprint, used for obstacles and for the instanced desk meshes. */
export const DESK_HALF_U = 1.5;
export const DESK_HALF_V = 0.95;

/** The archivist desk by the portal, where vault runners are briefed. */
export const ARCHIVIST_DESK = { u: 10.9, v: 3.6, yaw: -Math.PI / 2 } as const;

/** Router operator desk (reads the live swarm feed). */
export const ROUTER_OPERATOR_DESK = { u: 11.4, v: 9.4, yaw: -Math.PI / 2 } as const;

/** Supervisor station. */
export const SUPERVISOR_DESK = { u: 11.4, v: 14.6, yaw: -Math.PI / 2 } as const;

// ---------------------------------------------------------------------------
// VIDEO WALL (back wall of the office)
// ---------------------------------------------------------------------------

export interface OfficeScreenConfig {
  id: string;
  /** Which metric this panel renders. */
  kind:
    | 'cache-hit-rate'
    | 'cache-entries'
    | 'db-reads'
    | 'not-found'
    | 'activity'
    | 'router';
  u: number;
  y: number;
  width: number;
  height: number;
}

/** 6 panels across the back wall: 4 KPI tiles, an activity ticker and the router feed. */
export const VIDEO_WALL_Y = 4.05;
export const VIDEO_WALL: readonly OfficeScreenConfig[] = [
  { id: 'scr-hit', kind: 'cache-hit-rate', u: -7.3, y: VIDEO_WALL_Y, width: 3.3, height: 1.95 },
  { id: 'scr-entries', kind: 'cache-entries', u: -3.7, y: VIDEO_WALL_Y, width: 3.3, height: 1.95 },
  { id: 'scr-reads', kind: 'db-reads', u: -0.1, y: VIDEO_WALL_Y, width: 3.3, height: 1.95 },
  { id: 'scr-nf', kind: 'not-found', u: 3.5, y: VIDEO_WALL_Y, width: 3.3, height: 1.95 },
  { id: 'scr-act', kind: 'activity', u: -5.5, y: VIDEO_WALL_Y - 2.2, width: 6.9, height: 2.2 },
  { id: 'scr-router', kind: 'router', u: 1.7, y: VIDEO_WALL_Y - 2.2, width: 6.9, height: 2.2 },
];

/** Local depth of the video wall surface (just in front of the back wall). */
export const VIDEO_WALL_V = OFFICE_END_V - 0.22;

/**
 * Where the 'main-office' camera preset stands: the clear central aisle in front of the
 * desk rows, looking at the video wall on the far (v = OFFICE_END_V) wall.
 */
export const OFFICE_CAMERA_STAND = { u: 2.4, v: 4.6 } as const;
export const OFFICE_CAMERA_LOOK = { u: -1.9, v: VIDEO_WALL_V } as const;

// ---------------------------------------------------------------------------
// OBSTACLES
// ---------------------------------------------------------------------------

/**
 * The doorway gap in the cache glass partition. It lines up with the clear east-west lane
 * between desk rows 1 and 2 (v = 8.7), so clerks can walk straight through.
 * Declared before OFFICE_OBSTACLES because the partition boxes are built around it.
 */
export const CACHE_DOOR_V = 8.7;

/** Solid office furniture the player and the walkers must not pass through. */
export const OFFICE_OBSTACLES: readonly OfficeObstacleBox[] = (() => {
  const boxes: OfficeObstacleBox[] = [];

  // Clerk desks
  for (const d of DESK_POSITIONS) {
    boxes.push({
      id: d.id,
      minU: d.u - DESK_HALF_U,
      maxU: d.u + DESK_HALF_U,
      minV: d.v - DESK_HALF_V,
      maxV: d.v + DESK_HALF_V,
      maxY: 2.6,
    });
  }

  // Cache shelving runs (3 shelf blocks against the bay's outer wall)
  boxes.push({
    id: 'cache-shelves',
    minU: CACHE_BAY.minU,
    maxU: CACHE_BAY.minU + 2.3,
    minV: CACHE_BAY.minV,
    maxV: CACHE_BAY.maxV,
    maxY: 5.4,
  });

  // Glass partition separating the cache bay from the floor, with a doorway gap lined up
  // on the clear cross lane between desk rows 1 and 2 (see CACHE_DOOR_V).
  boxes.push({
    id: 'cache-glass-n',
    minU: CACHE_BAY.maxU - 0.18,
    maxU: CACHE_BAY.maxU + 0.18,
    minV: CACHE_BAY.minV,
    maxV: CACHE_DOOR_V - 1.5,
    maxY: 4.3,
  });
  boxes.push({
    id: 'cache-glass-s',
    minU: CACHE_BAY.maxU - 0.18,
    maxU: CACHE_BAY.maxU + 0.18,
    minV: CACHE_DOOR_V + 1.5,
    maxV: CACHE_BAY.maxV,
    maxY: 4.3,
  });

  // East desks
  for (const [id, d] of [
    ['archivist-desk', ARCHIVIST_DESK],
    ['router-desk', ROUTER_OPERATOR_DESK],
    ['supervisor-desk', SUPERVISOR_DESK],
  ] as const) {
    boxes.push({
      id,
      minU: d.u - 0.95,
      maxU: d.u + 0.95,
      minV: d.v - 1.5,
      maxV: d.v + 1.5,
      maxY: 2.6,
    });
  }

  return boxes;
})();

/** True when a local office point is clear of all office furniture. */
export function pointClearsOfficeObstacles(u: number, v: number, margin = 0.65): boolean {
  for (let i = 0; i < OFFICE_OBSTACLES.length; i++) {
    const b = OFFICE_OBSTACLES[i];
    if (
      u > b.minU - margin &&
      u < b.maxU + margin &&
      v > b.minV - margin &&
      v < b.maxV + margin
    ) {
      return false;
    }
  }
  return true;
}

/** True when a local office point lies inside the office floor plate. */
export function pointInsideOffice(u: number, v: number, margin = 0): boolean {
  return (
    Math.abs(u) <= OFFICE_HALF_W - margin && v >= margin && v <= OFFICE_END_V - margin
  );
}

// ---------------------------------------------------------------------------
// WALKING ROUTES
// ---------------------------------------------------------------------------

/** Walking speeds (scene units per second), matched to the 3.72-unit tall crew. */
export const CLERK_WALK_SPEED = 2.6;
export const RUNNER_WALK_SPEED = 4.3;

/**
 * The open cross-lane between the portal and the first desk row (row 1 sits at v = 6.4
 * with a half-depth of 0.95, so this lane clears it with room for the 0.65 margin).
 */
export const OFFICE_SPINE_V = 2.6;

/**
 * Clear north-south walking column. The desk columns are at u = -3.0, 0.6, 4.2, 7.8 with
 * a half-width of 1.5, so u = 2.4 is the gap between columns 2 and 3 and is walkable for
 * the full depth of the office.
 */
export const OFFICE_PORTAL_LANE_U = 2.4;

/**
 * Clear east-west walking lane between desk row 1 and row 2 (rows at v = 6.4 and 11.0,
 * half-depth 0.95), used to cross towards the cache bay doorway. Matches CACHE_DOOR_V so
 * the lane runs straight through the glass partition's doorway.
 */
export const OFFICE_CROSS_LANE_V = CACHE_DOOR_V;

/**
 * HIT route: a clerk leaves their desk, walks into the cache bay through the glass
 * doorway, reads the binder slot and comes back. Stays entirely inside the office.
 */
export function buildCacheRoute(deskIdx: number, shelfSlotIdx: number): Vec3Tuple[] {
  const desk = DESK_POSITIONS[deskIdx % DESK_POSITIONS.length];
  const stand = cacheSlotStandPoint(shelfSlotIdx);
  return [
    { x: desk.seatU, y: 0, z: desk.seatV },
    // Step sideways out of the chair into the clear walking column first.
    ...deskExitPoints(desk, exitLaneForDesk(desk)),
    { x: OFFICE_PORTAL_LANE_U, y: 0, z: CACHE_DOOR_V },
    { x: CACHE_AISLE_U + 1.2, y: 0, z: CACHE_DOOR_V },
    { x: CACHE_AISLE_U, y: 0, z: CACHE_DOOR_V },
    { x: stand.x, y: 0, z: stand.z },
  ];
}

/**
 * Getting out of a seat: the clerk steps into the aisle beside their desk column, then
 * into the clear north-south walking column. Desk columns sit at u = -3.0, 0.6, 4.2, 7.8
 * (half-width 1.5), so the mid-gaps at -1.2, 2.4 and 6.0 are the walkable aisles.
 */
function deskExitPoints(desk: OfficeDesk, laneV: number): Vec3Tuple[] {
  // Nearest clear aisle to this desk column.
  const aisles = [-1.2, 2.4, 6.0, 9.6];
  let aisleU = aisles[0];
  for (const a of aisles) {
    if (Math.abs(a - desk.u) < Math.abs(aisleU - desk.u)) aisleU = a;
  }
  return [
    { x: aisleU, y: 0, z: desk.seatV },
    { x: aisleU, y: 0, z: laneV },
    { x: OFFICE_PORTAL_LANE_U, y: 0, z: laneV },
  ];
}

/**
 * Which clear east-west lane a desk should use to leave its row. Row 1 (seat v = 4.8) is
 * nearest the portal, so it uses the spine lane in front of it; the deeper rows use the
 * cross lane between rows 1 and 2. This stops a clerk walking deeper into the office
 * before heading out of the portal.
 */
function exitLaneForDesk(desk: OfficeDesk): number {
  return desk.seatV < OFFICE_CROSS_LANE_V ? OFFICE_SPINE_V : OFFICE_CROSS_LANE_V;
}

/**
 * World-space ring radius the hall leg uses to walk around the central plinth and the
 * node racks. `nodeRingRadius` comes from computeNodeRingRadius(nodeCount), which caps at
 * 13.6, so the lane sits outside the racks but inside the octagon walls.
 */
export function hallRingRadius(nodeRingRadius: number): number {
  return Math.min(OCTAGON_APOTHEM - 3.4, nodeRingRadius + 4.2);
}

/**
 * Where a vault runner ends up: the glossy cold aisle between the two 42U rack banks.
 * The banks occupy x = 2.90..5.80 and x = -5.80..-2.90 (db-east/west-corridor), and the
 * DBA desks sit at x = 8.85..11.55, so the clear lane is the centre aisle at |x| < 2.9.
 * The runner stops at the aisle-end terminal in front of the archive banks.
 */
export const VAULT_TERMINAL_X = 1.6;
export const VAULT_TERMINAL_Z = DBA_DESK_Z;

/**
 * MISS_DB_HIT / NOT_FOUND route: the runner crosses the office, exits through the portal,
 * swings around the hall on an arc outside the node ring, enters the north security
 * portal, follows the hallway centreline and stops at a DB vault terminal.
 *
 * Returned points are WORLD coordinates (y = 0) because the route leaves the office frame.
 */
export function buildVaultRoute(deskIdx: number, nodeRingRadius: number): Vec3Tuple[] {
  const desk = DESK_POSITIONS[deskIdx % DESK_POSITIONS.length];
  const pts: Vec3Tuple[] = [];

  // 1. Office leg (local -> world): seat, aisle, cross lane, portal column, threshold.
  const localLegs: Array<[number, number]> = [
    [desk.seatU, desk.seatV],
    ...deskExitPoints(desk, exitLaneForDesk(desk)).map((p) => [p.x, p.z] as [number, number]),
    [OFFICE_PORTAL_LANE_U, OFFICE_SPINE_V],
    [0, 1.2],
    [0, -0.8],
  ];
  for (const [u, v] of localLegs) {
    const w = officeToWorld(u, v);
    pts.push({ x: w.x, y: 0, z: w.z });
  }

  // 2. Hall leg. The office portal mouth sits on the octagon wall (radius ~24) while the
  //    walking lane is at `r` (~13.6 max), so the runner first steps straight INWARD along
  //    the office bearing, then sweeps round on a constant radius, then steps back OUTWARD
  //    along the north bearing. Every segment is either radial or circular, so no chord
  //    ever cuts across the central plinth.
  const r = hallRingRadius(nodeRingRadius);
  // Bearings use the same convention as the geometry: x = sin(a), z = -cos(a).
  // So a direction (dx, dz) has bearing atan2(dx, -dz).
  const startAngle = Math.atan2(OFFICE_NORMAL_X, -OFFICE_NORMAL_Z);
  const endAngle = 0; // north portal bearing: (0, -1) -> atan2(0, 1) = 0

  // Radial approach: from the portal mouth inward to the lane radius, on the office bearing.
  pts.push({ x: Math.sin(startAngle) * r, y: 0, z: -Math.cos(startAngle) * r });

  // Walk the short way round; normalise the delta into (-PI, PI].
  let delta = endAngle - startAngle;
  while (delta <= -Math.PI) delta += Math.PI * 2;
  while (delta > Math.PI) delta -= Math.PI * 2;
  const arcSteps = 8;
  for (let s = 1; s <= arcSteps; s++) {
    const a = startAngle + (delta * s) / arcSteps;
    pts.push({ x: Math.sin(a) * r, y: 0, z: -Math.cos(a) * r });
  }

  // 3. Radial departure outward along the north bearing, lined up on the hallway
  //    centreline, then through the blast door. The arc ended at (0, -r), so this is a
  //    pure -z move that never approaches the origin.
  pts.push({ x: 0, y: 0, z: NORTH_PORTAL_Z + 2.2 });
  pts.push({ x: 0, y: 0, z: NORTH_PORTAL_Z - 1.6 });

  // 4. Hallway centreline, then straight down the vault's cold aisle to the terminal.
  //    The aisle (|x| < 2.9) is the only clear path between the two 42U rack banks, so
  //    the runner stays near x = 0 until it is level with the terminal.
  pts.push({ x: 0, y: 0, z: NORTH_PORTAL_Z - 11.0 });
  pts.push({ x: 0, y: 0, z: HALLWAY_END_Z - 2.0 });
  pts.push({ x: VAULT_TERMINAL_X, y: 0, z: VAULT_TERMINAL_Z });

  return pts;
}

/** The same route walked backwards (the runner returns the way they came). */
export function buildReturnRoute(route: readonly Vec3Tuple[]): Vec3Tuple[] {
  return route.map((p) => ({ ...p })).reverse();
}

/**
 * After a vault run the runner files the record on the cache shelf, so the tail of the
 * return trip ends at the shelf stand point instead of the desk.
 */
export function buildFileOnShelfRoute(shelfSlotIdx: number): Vec3Tuple[] {
  const stand = cacheSlotStandPoint(shelfSlotIdx);
  return [
    { x: 0, y: 0, z: 1.2 },
    { x: OFFICE_PORTAL_LANE_U, y: 0, z: OFFICE_SPINE_V },
    { x: OFFICE_PORTAL_LANE_U, y: 0, z: CACHE_DOOR_V },
    { x: CACHE_AISLE_U + 1.2, y: 0, z: CACHE_DOOR_V },
    { x: CACHE_AISLE_U, y: 0, z: CACHE_DOOR_V },
    { x: stand.x, y: 0, z: stand.z },
  ];
}

/** Total walking length of a route, for travel-time estimates. */
export function routeLength(route: readonly Vec3Tuple[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i++) {
    total += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
  }
  return total;
}

/** Re-export so tests and the rig can reason about the hallway without a second import. */
export { HALLWAY_HALF_W, NORTH_PORTAL_Z };
export type { Vec3Tuple, VaultObstacleBox };
