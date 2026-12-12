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

/**
 * Conduit 1 (TOP / SWARM UPLINK):
 * Connects the towering 10.6m Key Master Server's crown collar gracefully downward through
 * the 7.0m portal header and up into the supporting Main Hall Swarm Router (0, y, 0).
 */
export function buildSwarmUplinkConduitPoints(uOffset = 0, yOffset = 0): Vec3Tuple[] {
  const c0 = officeToWorld(MAIN_SERVER_CORE.u + uOffset * 0.9, MAIN_SERVER_CORE.v);
  const c1 = officeToWorld(MAIN_SERVER_CORE.u * 0.5 + uOffset * 0.9, 10.4);
  const c2 = officeToWorld(uOffset, 2.2);
  const c3 = officeToWorld(uOffset, -3.2);
  const c4 = officeToWorld(uOffset * 0.7, -11.5);
  return [
    { x: c0.x, y: MAIN_SERVER_CORE.height - 0.35, z: c0.z },
    { x: c0.x, y: 11.4 + yOffset, z: c0.z },
    { x: c1.x, y: 8.6 + yOffset, z: c1.z },
    { x: c2.x, y: 6.55 + yOffset, z: c2.z },
    { x: c3.x, y: 7.45 + yOffset, z: c3.z },
    { x: c4.x, y: 9.2 + yOffset, z: c4.z },
    { x: uOffset * 0.45, y: 9.1 + yOffset * 0.4, z: uOffset * 0.45 },
  ];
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
