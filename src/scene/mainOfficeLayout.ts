/**
 * MAIN OFFICE — pure geometry + structured optical conduit layout (no three.js, no DOM).
 *
 * The Main Office is the facility's grand executive sovereign compute hall (44m x 34m x 15.2m),
 * housing the single largest Key Master Server ("OMEGA-PRIME"), its dedicated glass-walled
 * L1 NVMe Cache Storage Vault, 4 executive command workstations with live dual monitors,
 * sweeping catenary overhead & cache-bus cables, and massive panoramic live-request cinema walls.
 *
 * All request routing & cache-aside logic flows cleanly over physical optical conduits:
 *   1. TOP / SWARM UPLINK   : Key Master Server -> Supporting Swarm Router (connected to all compute nodes)
 *   2. DIRECT CACHE BUS     : Key Master Server <-> L1 NVMe Cache Storage Array (fast L1 hit / write-back)
 *   3. DATABASE VAULT TRUNK : Key Master Server <-> Exascale Database Vault (authoritative fallback on miss)
 *
 * Everything is expressed in the local office frame (u sideways, v depth away from the hall)
 * and mapped to world space via {@link officeToWorld}.
 */

import { BUNKER_CEILING_Y, BUNKER_RADIUS } from './bunkerArchitecture';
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

/** Grand cathedral-scale Main Office floor plate & ceiling height, in local units. */
export const OFFICE_HALF_W = 22.0;
export const OFFICE_DEPTH = 34.0;
export const OFFICE_CEILING_Y = 16.0;

/** Local depth of the back wall. */
export const OFFICE_END_V = OFFICE_DEPTH;

/**
 * Signed distance from the office wall plane: positive means "inside the office".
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

/** A local-frame axis-aligned obstacle box. */
export interface OfficeObstacleBox {
  id: string;
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  maxY: number;
}

// ---------------------------------------------------------------------------
// SOVEREIGN KEY MASTER SERVER ("OMEGA-PRIME" — BIGGEST COMPUTER IN FACILITY)
// ---------------------------------------------------------------------------

/**
 * Towering octagonal Sovereign Key Server centerpiece (8.2m diameter x 10.6m tall —
 * substantially larger and taller than the supporting AEGIS-00 Swarm Router in the Main Hall).
 */
export const MAIN_SERVER_CORE = {
  id: 'office-main-server',
  u: 0.4,
  v: 18.8,
  halfU: 4.1,
  halfV: 4.1,
  height: 10.6,
} as const;

// ---------------------------------------------------------------------------
// DEDICATED L1 NVMe CACHE STORAGE VAULT (west wing, wired via loose catenary cables)
// ---------------------------------------------------------------------------

export const CACHE_BAY = {
  minU: -20.8,
  maxU: -11.4,
  minV: 7.4,
  maxV: 27.6,
} as const;

export const CACHE_SHELF_SLOT_COUNT = 64;
export const CACHE_SHELF_ROWS = 4;
export const CACHE_SHELF_COLS = 16;

export const CACHE_SHELF_TIER_Y = [1.45, 2.8, 4.15, 5.5] as const;

/** Clear inspection aisle in front of the NVMe Cache Storage Array. */
export const CACHE_AISLE_U = -13.6;

/** Doorway opening in the glass partition separating the Cache Storage bay from the floor. */
export const CACHE_DOOR_V = 17.5;

/**
 * 64 high-speed NVMe cache slots arranged across 4 tiers x 16 vertical bays inside the
 * Cache Storage enclosure.
 */
export const CACHE_SHELF_SLOTS: readonly Vec3Tuple[] = (() => {
  const slots: Vec3Tuple[] = [];
  const u = CACHE_BAY.minU + 1.4;
  const vStart = CACHE_BAY.minV + 1.4;
  const vEnd = CACHE_BAY.maxV - 1.4;
  const step = (vEnd - vStart) / (CACHE_SHELF_COLS - 1);
  for (let row = 0; row < CACHE_SHELF_ROWS; row++) {
    for (let col = 0; col < CACHE_SHELF_COLS; col++) {
      slots.push({ x: u, y: CACHE_SHELF_TIER_Y[row], z: vStart + col * step });
    }
  }
  return slots;
})();

/** Stand point in the clear inspection aisle in front of a given cache slot. */
export function cacheSlotStandPoint(slotIdx: number): Vec3Tuple {
  const slot = CACHE_SHELF_SLOTS[slotIdx % CACHE_SHELF_SLOT_COUNT];
  return { x: CACHE_AISLE_U, y: 0, z: slot.z };
}

// ---------------------------------------------------------------------------
// 4 EXECUTIVE COMMAND WORKSTATIONS (spaciously arranged around the grand floor)
// ---------------------------------------------------------------------------

export interface OfficeDesk {
  id: string;
  role: string;
  u: number;
  v: number;
  /** Local yaw: 0 faces the back wall (+v), -PI/2 faces west (-u) toward the Key Server. */
  yaw: number;
  seatU: number;
  seatV: number;
}

export const DESK_HALF_U = 1.65;
export const DESK_HALF_V = 0.88;

/** 4 spacious executive command desks facing the Key Master Server & live displays. */
export const DESK_POSITIONS: readonly OfficeDesk[] = [
  {
    id: 'desk-cache-ops',
    role: 'L1 Cache Ops',
    u: -6.8,
    v: 9.2,
    yaw: 0,
    seatU: -6.8,
    seatV: 7.7,
  },
  {
    id: 'desk-swarm-ops',
    role: 'Swarm Dispatch',
    u: 7.6,
    v: 9.2,
    yaw: 0,
    seatU: 7.6,
    seatV: 7.7,
  },
  {
    id: 'desk-db-ops',
    role: 'DB Vault Sync',
    u: 14.2,
    v: 15.0,
    yaw: -Math.PI / 2,
    seatU: 15.7,
    seatV: 15.0,
  },
  {
    id: 'desk-lead-arch',
    role: 'Core Architect',
    u: 14.2,
    v: 22.8,
    yaw: -Math.PI / 2,
    seatU: 15.7,
    seatV: 22.8,
  },
];

// ---------------------------------------------------------------------------
// GIANT PANORAMIC BACK VIDEO WALL (6 cinema-scale live panels framing OMEGA-PRIME)
// ---------------------------------------------------------------------------

export interface OfficeScreenConfig {
  id: string;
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

export const VIDEO_WALL_Y = 9.4;
export const VIDEO_WALL: readonly OfficeScreenConfig[] = [
  { id: 'scr-hit', kind: 'cache-hit-rate', u: -16.8, y: VIDEO_WALL_Y, width: 5.4, height: 3.1 },
  { id: 'scr-entries', kind: 'cache-entries', u: -10.8, y: VIDEO_WALL_Y, width: 5.4, height: 3.1 },
  { id: 'scr-reads', kind: 'db-reads', u: 10.8, y: VIDEO_WALL_Y, width: 5.4, height: 3.1 },
  { id: 'scr-nf', kind: 'not-found', u: 16.8, y: VIDEO_WALL_Y, width: 5.4, height: 3.1 },
  { id: 'scr-act', kind: 'activity', u: -13.8, y: 4.9, width: 11.4, height: 4.5 },
  { id: 'scr-router', kind: 'router', u: 13.8, y: 4.9, width: 11.4, height: 4.5 },
];

/** Local depth of the video wall surface (just in front of the back wall). */
export const VIDEO_WALL_V = OFFICE_END_V - 0.34;

/**
 * Where the 'main-office' camera preset stands: inside the grand entrance plaza looking squarely
 * at the monumental 10.6m OMEGA-PRIME Key Server, loose ceiling/cache cables, live desks,
 * and towering panoramic live-request cinema screens.
 */
export const OFFICE_CAMERA_STAND = { u: 0.4, v: 3.8 } as const;
export const OFFICE_CAMERA_LOOK = { u: 0.4, v: MAIN_SERVER_CORE.v } as const;

// ---------------------------------------------------------------------------
// OBSTACLES
// ---------------------------------------------------------------------------

/** Solid office structures the player must not walk through. */
export const OFFICE_OBSTACLES: readonly OfficeObstacleBox[] = (() => {
  const boxes: OfficeObstacleBox[] = [];

  // Monumental Sovereign Key Server plinth & monolith
  boxes.push({
    id: MAIN_SERVER_CORE.id,
    minU: MAIN_SERVER_CORE.u - MAIN_SERVER_CORE.halfU - 0.35,
    maxU: MAIN_SERVER_CORE.u + MAIN_SERVER_CORE.halfU + 0.35,
    minV: MAIN_SERVER_CORE.v - MAIN_SERVER_CORE.halfV - 0.35,
    maxV: MAIN_SERVER_CORE.v + MAIN_SERVER_CORE.halfV + 0.35,
    maxY: MAIN_SERVER_CORE.height,
  });

  // 4 Executive command desks
  for (const d of DESK_POSITIONS) {
    const rotated = Math.abs(d.yaw) > 0.5;
    const hu = rotated ? DESK_HALF_V : DESK_HALF_U;
    const hv = rotated ? DESK_HALF_U : DESK_HALF_V;
    boxes.push({
      id: d.id,
      minU: d.u - hu,
      maxU: d.u + hu,
      minV: d.v - hv,
      maxV: d.v + hv,
      maxY: 2.6,
    });
  }

  // L1 NVMe Cache Storage Array enclosure along the west wall
  boxes.push({
    id: 'cache-storage-racks',
    minU: CACHE_BAY.minU,
    maxU: CACHE_BAY.minU + 2.8,
    minV: CACHE_BAY.minV,
    maxV: CACHE_BAY.maxV,
    maxY: 6.8,
  });

  // Frameless glass partition separating Cache Storage bay from the central floor
  boxes.push({
    id: 'cache-glass-n',
    minU: CACHE_BAY.maxU - 0.18,
    maxU: CACHE_BAY.maxU + 0.18,
    minV: CACHE_BAY.minV,
    maxV: CACHE_DOOR_V - 2.0,
    maxY: 6.4,
  });
  boxes.push({
    id: 'cache-glass-s',
    minU: CACHE_BAY.maxU - 0.18,
    maxU: CACHE_BAY.maxU + 0.18,
    minV: CACHE_DOOR_V + 2.0,
    maxV: CACHE_BAY.maxV,
    maxY: 6.4,
  });

  return boxes;
})();

/** True when a local office point is clear of all office furniture & servers. */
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
// STRUCTURED PHYSICAL OPTICAL DATA CONDUITS (world coordinates)
// ---------------------------------------------------------------------------

/** Office-local u of the uplink tray (portal centreline, clear of the south wall riser). */
export const UPLINK_TRAY_U = 0;
/** Height of the high uplink tray leaving the server crown collar. */
export const UPLINK_HIGH_Y = 9.6;
/** Height of the low uplink tray: passes under the 7.0m portal header into the Main Hall. */
export const UPLINK_LOW_Y = 6.55;
/** Office-local v of the vertical riser trunking just inside the portal. */
export const UPLINK_RISER_V = 2.2;
/** Office-local v of the egress manifold on the server's crown collar (south side). */
export const UPLINK_EGRESS_V = MAIN_SERVER_CORE.v - 4.05;
/** The Main Hall router stands at the world origin, which is this office-local v (u = 0). */
export const ROUTER_OFFICE_V = -OCTAGON_APOTHEM;
/** Termination box on the router crown collar, 3.25m from the router axis, facing the office. */
export const UPLINK_TERM_V = ROUTER_OFFICE_V + 3.25;
export const UPLINK_TERM_Y = 6.98;
/** Main Hall ceiling height, for the uplink tray hanger rods on the hall side. */
export const HALL_CEILING_Y = BUNKER_CEILING_Y;

/**
 * Conduit 1 (TOP / SWARM UPLINK):
 * Fully supported: crown egress manifold -> high tray -> riser trunking -> low tray under
 * the portal header -> termination box on the Main Hall router's crown collar.
 * Connects the towering 10.6m Key Master Server's crown collar gracefully downward through
 * the 7.0m portal header and up into the supporting Main Hall Swarm Router (0, y, 0).
 */
export function buildSwarmUplinkConduitPoints(lane = 0): Vec3Tuple[] {
  const u = UPLINK_TRAY_U + lane;
  const pts: Vec3Tuple[] = [];
  const push = (pu: number, y: number, pv: number) => {
    const w = officeToWorld(pu, pv);
    pts.push({ x: w.x, y, z: w.z });
  };
  // 1. Out of the egress manifold on the server's crown collar, south along the high tray.
  push(u, UPLINK_HIGH_Y, UPLINK_EGRESS_V);
  push(u, UPLINK_HIGH_Y, UPLINK_RISER_V);
  // 2. Down inside the riser trunking to just under the portal header.
  push(u, UPLINK_LOW_Y, UPLINK_RISER_V);
  // 3. Through the portal opening and across the Main Hall on the hung uplink tray.
  push(u, UPLINK_LOW_Y, UPLINK_TERM_V);
  // 4. Short vertical rise into the termination box bolted to the router's crown collar.
  push(u, UPLINK_TERM_Y - 0.12, UPLINK_TERM_V);
  return pts;
}

/**
 * Conduit 2 (DIRECT L1 CACHE BUS — loose catenary drape!):
 * Sweeping high-bandwidth catenary optical bus draping naturally from the Key Master Server's
 * west collar directly into the L1 NVMe Cache Storage Array inside the Main Office.
 */
export function buildCacheBusConduitPoints(vOffset = 0, yOffset = 0, sag = 1.15): Vec3Tuple[] {
  const v = MAIN_SERVER_CORE.v + vOffset;
  const pServer = officeToWorld(MAIN_SERVER_CORE.u - MAIN_SERVER_CORE.halfU + 0.2, v);
  const pMid = officeToWorld((MAIN_SERVER_CORE.u - MAIN_SERVER_CORE.halfU + CACHE_BAY.minU + 2.4) * 0.5, v);
  const pCache = officeToWorld(CACHE_BAY.minU + 2.4, v);
  return [
    { x: pServer.x, y: 8.45 + yOffset, z: pServer.z },
    { x: pMid.x, y: Math.max(5.2, 7.25 - sag + yOffset), z: pMid.z },
    { x: pCache.x, y: 6.75 + yOffset, z: pCache.z },
  ];
}

/**
 * Conduit 3 (DATABASE VAULT TRUNK):
 * Dedicated overhead optical trunk routing from the Key Master Server out through the upper
 * portal header, along the Main Hall high perimeter raceway, and into the Exascale DB Vault.
 */
export function buildDbVaultConduitPoints(uOffset = 0, yOffset = 0): Vec3Tuple[] {
  const pts: Vec3Tuple[] = [];
  const p0 = officeToWorld(MAIN_SERVER_CORE.u + 1.6 + uOffset * 0.65, MAIN_SERVER_CORE.v);
  const p1 = officeToWorld(1.75 + uOffset * 0.7, 9.8);
  const p2 = officeToWorld(1.55 + uOffset * 0.7, 1.4);
  const p3 = officeToWorld(1.55 + uOffset * 0.7, -2.2);

  pts.push(
    { x: p0.x, y: MAIN_SERVER_CORE.height - 0.35, z: p0.z },
    { x: p0.x, y: 11.45 + yOffset, z: p0.z },
    { x: p1.x, y: 8.65 + yOffset, z: p1.z },
    { x: p2.x, y: 6.55 + yOffset, z: p2.z },
    { x: p3.x, y: 7.45 + yOffset, z: p3.z }
  );

  // Sweep high along the west perimeter of the Main Hall (r = 21.2, y = 9.4) toward North Portal
  const r = OCTAGON_APOTHEM - 2.8 + uOffset * 0.4;
  const startAngle = Math.atan2(OFFICE_NORMAL_X, -OFFICE_NORMAL_Z); // -3*PI/4 (SW)
  const endAngle = -0.14; // Just west of North portal centreline
  let delta = endAngle - startAngle;
  while (delta <= -Math.PI) delta += Math.PI * 2;
  while (delta > Math.PI) delta -= Math.PI * 2;

  const arcSteps = 6;
  for (let s = 1; s <= arcSteps; s++) {
    const t = s / arcSteps;
    const a = startAngle + delta * t;
    const y = 7.45 + Math.sin(t * Math.PI) * 2.15 + yOffset;
    pts.push({ x: Math.sin(a) * r, y, z: -Math.cos(a) * r });
  }

  // Enter North Security Portal ceiling tray & continue directly into the Exascale DB Vault
  const xPortal = -2.05 + uOffset * 0.45;
  pts.push(
    { x: xPortal, y: 6.62 + yOffset, z: NORTH_PORTAL_Z + 1.2 },
    { x: xPortal, y: 6.55 + yOffset, z: NORTH_PORTAL_Z - 4.0 },
    { x: xPortal, y: 6.55 + yOffset, z: HALLWAY_END_Z - 3.5 }
  );

  return pts;
}

// ---------------------------------------------------------------------------
// PHYSICAL CABLE SUPPORT INFRASTRUCTURE
//
// Nothing in this room is allowed to float: every cable run is carried by a real
// steel structure and only ever leaves it as a short vertical drop at its ends.
//
//   * CEILING TRAY RING  : a square ladder-tray loop at TRAY_Y circling the server,
//                          carried by vertical drop rods from the roof girders.
//   * WALL RISER CONDUITS: vertical trunking columns on the outer walls that take the
//                          incoming wall trunks from the high bulkheads down to tray level.
//   * SPUR TRAYS         : straight branch trays from the tray ring out to the cache bay,
//                          the video wall controllers and above each desk column.
//   * FLOOR TRENCHES     : covered floor ducts from the server plinth to each desk's
//                          junction box, so desk wiring is never a loose span.
// ---------------------------------------------------------------------------

/** Height of the main overhead cable-tray ring (below the 16m roof, above all walkways). */
export const TRAY_Y = 11.6;

/** Half-width of the square ceiling tray loop around the Key Master Server, in local units. */
export const TRAY_RING_HALF = 9.2;

/** Structural width of the ladder tray itself. */
export const TRAY_WIDTH = 0.72;

/** Height of the covered floor trench that carries desk wiring. */
export const TRENCH_Y = 0.09;

/**
 * The 4 corners of the square overhead tray ring that circles the Key Master Server,
 * in local office (u, v) coordinates, ordered south-west -> south-east -> north-east -> north-west.
 */
export const TRAY_RING_CORNERS: readonly { u: number; v: number }[] = [
  { u: MAIN_SERVER_CORE.u - TRAY_RING_HALF, v: MAIN_SERVER_CORE.v - TRAY_RING_HALF },
  { u: MAIN_SERVER_CORE.u + TRAY_RING_HALF, v: MAIN_SERVER_CORE.v - TRAY_RING_HALF },
  { u: MAIN_SERVER_CORE.u + TRAY_RING_HALF, v: MAIN_SERVER_CORE.v + TRAY_RING_HALF },
  { u: MAIN_SERVER_CORE.u - TRAY_RING_HALF, v: MAIN_SERVER_CORE.v + TRAY_RING_HALF },
];

/**
 * Walks the tray ring from one corner to another the short way round, returning the
 * local (u, v) waypoints to follow. Cables routed with this always stay on the steel.
 */
export function trayRingPath(
  fromCorner: number,
  toCorner: number
): { u: number; v: number }[] {
  const n = TRAY_RING_CORNERS.length;
  const from = ((fromCorner % n) + n) % n;
  const to = ((toCorner % n) + n) % n;
  const fwd = (to - from + n) % n;
  const step = fwd <= n - fwd ? 1 : -1;
  const steps = fwd <= n - fwd ? fwd : n - fwd;
  const pts: { u: number; v: number }[] = [];
  for (let s = 0; s <= steps; s++) {
    pts.push(TRAY_RING_CORNERS[((from + step * s) % n + n) % n]);
  }
  return pts;
}

/** Index of the tray-ring corner nearest a local point. */
export function nearestTrayCorner(u: number, v: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < TRAY_RING_CORNERS.length; i++) {
    const c = TRAY_RING_CORNERS[i];
    const d = (c.u - u) ** 2 + (c.v - v) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * The 4 wall riser conduit columns: each sits against an outer wall directly under one of
 * the high ingress bulkheads, and carries trunks from bulkhead height down to tray height.
 */
export const WALL_RISERS: readonly {
  id: string;
  u: number;
  v: number;
  topY: number;
  /** Tray-ring corner this riser feeds into. */
  corner: number;
}[] = [
  { id: 'riser-south', u: MAIN_SERVER_CORE.u, v: 1.15, topY: 13.6, corner: 0 },
  { id: 'riser-north', u: MAIN_SERVER_CORE.u, v: OFFICE_END_V - 1.15, topY: 13.6, corner: 3 },
  { id: 'riser-west', u: -OFFICE_HALF_W + 1.15, v: MAIN_SERVER_CORE.v, topY: 13.6, corner: 3 },
  { id: 'riser-east', u: OFFICE_HALF_W - 1.15, v: MAIN_SERVER_CORE.v, topY: 13.6, corner: 1 },
];

/**
 * Route for one incoming wall trunk: down the face of a wall riser conduit, along the
 * ceiling tray ring, and into the server's crown collar. Pure polyline in local units
 * plus a y for each point, so a cable built on it can never hang in free air.
 *
 * @param riserIdx which of the 4 {@link WALL_RISERS} this trunk enters by
 * @param lane sideways offset within the tray (so parallel trunks don't intersect)
 */
export function buildWallRiserRoute(
  riserIdx: number,
  lane = 0
): Vec3Tuple[] {
  const riser = WALL_RISERS[((riserIdx % WALL_RISERS.length) + WALL_RISERS.length) % WALL_RISERS.length];
  const onWallU = Math.abs(riser.u) > Math.abs(riser.v - MAIN_SERVER_CORE.v);
  // Lane spreads along the wall face for a south/north riser, in depth for a west/east one.
  const rU = riser.u + (onWallU ? 0 : lane);
  const rV = riser.v + (onWallU ? lane : 0);

  const pts: Vec3Tuple[] = [];
  const push = (u: number, y: number, v: number) => {
    const w = officeToWorld(u, v);
    pts.push({ x: w.x, y, z: w.z });
  };

  // 1. Leaves the high wall bulkhead and runs down the riser conduit face.
  push(rU, riser.topY, rV);
  push(rU, TRAY_Y + 0.46, rV);

  // 2. Turns onto the ceiling tray ring at the nearest corner. The approach is an
  //    L-shape along the tray axes (never a long free diagonal across the room):
  //    first square off on one axis, then run in on the other, supported throughout.
  const entry = TRAY_RING_CORNERS[riser.corner];
  push(rU, TRAY_Y, rV);
  if (onWallU) {
    // South/north riser: run in depth first, then sideways along the tray.
    push(rU, TRAY_Y, entry.v + lane * 0.5);
  } else {
    // West/east riser: run sideways first, then along the tray in depth.
    push(entry.u + lane * 0.5, TRAY_Y, rV);
  }
  push(entry.u + lane * 0.5, TRAY_Y, entry.v + lane * 0.5);

  // 3. Branches off the ring onto a cross-tray spur that reaches in over the server.
  //    The spur runs along one axis only, so it is carried by steel the whole way, and
  //    it stops directly above the collar gland the cable terminates in.
  const sideU = Math.sign(entry.u - MAIN_SERVER_CORE.u) || 1;
  const sideV = Math.sign(entry.v - MAIN_SERVER_CORE.v) || 1;
  const collarR = 3.6;
  // Drop point: on the server's collar, on the same side as the entry corner.
  const cu = MAIN_SERVER_CORE.u + sideU * collarR * (onWallU ? 0.34 : 1) + lane * 0.22;
  const cv = MAIN_SERVER_CORE.v + sideV * collarR * (onWallU ? 1 : 0.34) + lane * 0.22;

  if (onWallU) {
    // Spur runs sideways (constant v) in from the ring side to above the gland.
    push(entry.u + lane * 0.5, TRAY_Y - 0.12, cv);
    push(cu, TRAY_Y - 0.12, cv);
  } else {
    // Spur runs in depth (constant u) in from the ring side to above the gland.
    push(cu, TRAY_Y - 0.12, entry.v + lane * 0.5);
    push(cu, TRAY_Y - 0.12, cv);
  }

  // 4. Drops vertically into the crown cable collar (y = 9.35 ring on the server).
  push(cu, 10.6, cv);
  push(cu, 9.62, cv);

  return pts;
}

/** Height of the dedicated west spur tray feeding the L1 cache cabinets. */
export const CACHE_SPUR_Y = 8.6;

/**
 * Route for one server-to-cache trunk: out of the server collar, along the dedicated
 * west spur tray, then straight down into the top gland rail of a cache cabinet.
 */
export function buildCacheSpurRoute(vOffset = 0, lane = 0, cabinetV?: number): Vec3Tuple[] {
  const pts: Vec3Tuple[] = [];
  const push = (u: number, y: number, v: number) => {
    const w = officeToWorld(u, v);
    pts.push({ x: w.x, y, z: w.z });
  };
  const spurV = MAIN_SERVER_CORE.v + vOffset;
  const endV = cabinetV ?? spurV;
  const cabU = CACHE_BAY.minU + 2.4;

  // Up out of the server's west collar onto the spur tray.
  push(MAIN_SERVER_CORE.u - MAIN_SERVER_CORE.halfU + 0.25, 9.62, spurV);
  push(MAIN_SERVER_CORE.u - MAIN_SERVER_CORE.halfU - 0.3, CACHE_SPUR_Y, spurV);
  // Along the spur tray westward (tray carries it the whole way).
  push(-6.0 + lane * 0.3, CACHE_SPUR_Y, spurV);
  push(cabU + 1.4, CACHE_SPUR_Y, endV);
  // Short vertical drop into the cabinet's top gland manifold.
  push(cabU, CACHE_SPUR_Y - 0.5, endV);
  push(cabU, 6.42, endV);
  return pts;
}

/**
 * Route for a desk feed: from the server's lower distribution ring, down into the floor
 * trench, along the trench to the desk's own junction box, then up the desk leg to the
 * under-desk termination plate. Both ends land on a real fitting.
 */
export function buildDeskTrenchRoute(deskIdx: number, lane = 0): Vec3Tuple[] {
  const desk = DESK_POSITIONS[((deskIdx % DESK_POSITIONS.length) + DESK_POSITIONS.length) % DESK_POSITIONS.length];
  const pts: Vec3Tuple[] = [];
  const push = (u: number, y: number, v: number) => {
    const w = officeToWorld(u, v);
    pts.push({ x: w.x, y, z: w.z });
  };

  // Leaves the server's lower armored distribution collar (y = 1.02).
  const ang = Math.atan2(desk.u - MAIN_SERVER_CORE.u, desk.v - MAIN_SERVER_CORE.v);
  const exitR = 3.9;
  const exU = MAIN_SERVER_CORE.u + Math.sin(ang) * exitR;
  const exV = MAIN_SERVER_CORE.v + Math.cos(ang) * exitR;
  push(exU, 1.02, exV);

  // Down the plinth kerb into the covered floor trench.
  const kerbR = 4.5;
  const kU = MAIN_SERVER_CORE.u + Math.sin(ang) * kerbR;
  const kV = MAIN_SERVER_CORE.v + Math.cos(ang) * kerbR;
  push(kU, 0.42, kV);
  push(kU, TRENCH_Y, kV);

  // Along the trench: first square off in v, then run in u (orthogonal duct, like real trunking).
  const trenchLane = lane * 0.16;
  push(kU + trenchLane, TRENCH_Y, desk.v + trenchLane);
  push(desk.u + trenchLane, TRENCH_Y, desk.v + trenchLane);

  // Rise through the desk's floor junction box to the under-desk termination plate.
  push(desk.u + lane * 0.12, 0.3, desk.v + lane * 0.12);
  push(desk.u + lane * 0.12, 1.24, desk.v + lane * 0.12);
  return pts;
}

/** Total 3D path length of a conduit polyline. */
export function conduitLength(pts: readonly Vec3Tuple[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(
      pts[i].x - pts[i - 1].x,
      pts[i].y - pts[i - 1].y,
      pts[i].z - pts[i - 1].z
    );
  }
  return total;
}

/** Re-export shared constants for symmetry & tests. */
export { DBA_DESK_Z, HALLWAY_END_Z, HALLWAY_HALF_W, NORTH_PORTAL_Z };
export type { Vec3Tuple, VaultObstacleBox };
