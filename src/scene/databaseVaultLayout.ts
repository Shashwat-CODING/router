import { BUNKER_RADIUS } from './bunkerArchitecture';

export const NORTH_PORTAL_Z = -BUNKER_RADIUS * Math.cos(Math.PI / 8); // ~ -24.0203m
export const HALLWAY_HALF_W = 3.55;
export const HALLWAY_END_Z = NORTH_PORTAL_Z - 14.0; // ~ -38.0203m
export const HALLWAY_CEILING_Y = 7.6;

export const DB_VAULT_HALF_W = 13.0;
export const DB_VAULT_DEPTH = 26.0;
export const DB_VAULT_END_Z = HALLWAY_END_Z - DB_VAULT_DEPTH; // ~ -64.0203m
// Soaring cathedral-height enterprise vault ceiling (13.6m) for overhead tech screens, turbines, and Master Fiber Hub
export const DB_VAULT_CEILING_Y = 13.6;

// Symmetrical Enterprise Cold-Aisle Corridor Geometry (matched to reference photo)
export const AISLE_RACK_CENTER_X = 4.35; // Front glass doors sit at x = ±3.05 -> 6.1m wide glossy cold aisle!
export const RACK_BANK_WIDTH_Z = 5.1; // 2 continuous 42U glass-door cabinets per shard bank
export const RACK_DEPTH_X = 2.6;
export const RACK_HEIGHT_Y = 5.85;
export const RACK_GLAND_Y = 5.95;

export const OVERHEAD_BRIDGE_Y = 7.65;
export const HALLWAY_TRAY_Y = 6.5;
export const VAULT_RACEWAY_Y = 6.38;

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface VaultObstacleBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface ShardBankConfig {
  id: string;
  code: string;
  x: number;
  z: number;
  facingSign: 1 | -1; // +1 = West row facing +X, -1 = East row facing -X
  aisleLabel: string;
  glandSocket: Vec3Tuple;
}

export const DB_SHARD_BANKS: readonly ShardBankConfig[] = [
  {
    id: 'db-exa-01',
    code: 'DB-EXA-01',
    x: -AISLE_RACK_CENTER_X,
    z: HALLWAY_END_Z - 5.15,
    facingSign: 1,
    aisleLabel: 'A1',
    glandSocket: { x: -AISLE_RACK_CENTER_X, y: RACK_GLAND_Y, z: HALLWAY_END_Z - 5.15 },
  },
  {
    id: 'db-exa-02',
    code: 'DB-EXA-02',
    x: -AISLE_RACK_CENTER_X,
    z: HALLWAY_END_Z - 10.3,
    facingSign: 1,
    aisleLabel: 'A2',
    glandSocket: { x: -AISLE_RACK_CENTER_X, y: RACK_GLAND_Y, z: HALLWAY_END_Z - 10.3 },
  },
  {
    id: 'db-exa-03',
    code: 'DB-EXA-03',
    x: -AISLE_RACK_CENTER_X,
    z: HALLWAY_END_Z - 15.45,
    facingSign: 1,
    aisleLabel: 'A3',
    glandSocket: { x: -AISLE_RACK_CENTER_X, y: RACK_GLAND_Y, z: HALLWAY_END_Z - 15.45 },
  },
  {
    id: 'db-exa-04',
    code: 'DB-EXA-04',
    x: AISLE_RACK_CENTER_X,
    z: HALLWAY_END_Z - 5.15,
    facingSign: -1,
    aisleLabel: 'B1',
    glandSocket: { x: AISLE_RACK_CENTER_X, y: RACK_GLAND_Y, z: HALLWAY_END_Z - 5.15 },
  },
  {
    id: 'db-exa-05',
    code: 'DB-EXA-05',
    x: AISLE_RACK_CENTER_X,
    z: HALLWAY_END_Z - 10.3,
    facingSign: -1,
    aisleLabel: 'B2',
    glandSocket: { x: AISLE_RACK_CENTER_X, y: RACK_GLAND_Y, z: HALLWAY_END_Z - 10.3 },
  },
  {
    id: 'db-exa-06',
    code: 'DB-EXA-06',
    x: AISLE_RACK_CENTER_X,
    z: HALLWAY_END_Z - 15.45,
    facingSign: -1,
    aisleLabel: 'B3',
    glandSocket: { x: AISLE_RACK_CENTER_X, y: RACK_GLAND_Y, z: HALLWAY_END_Z - 15.45 },
  },
];

// Secondary rear cold-storage rows flanking the far lavender wall beyond the cross-aisle
// (matches the iconic receding background rack rows in the reference photo!)
export const SECONDARY_RACK_ROWS: readonly { id: string; x: number; z: number; facingSign: 1 | -1 }[] = [
  { id: 'aux-west', x: -5.55, z: HALLWAY_END_Z - 22.4, facingSign: 1 },
  { id: 'aux-east', x: 5.55, z: HALLWAY_END_Z - 22.4, facingSign: -1 },
];

// CDU & Executive DBA Workstations tucked cleanly in outer service bays so the central corridor
// vanishing point stays 100% pure and symmetrical toward the cool-lavender cleanroom wall!
export const CDU_WORLD_X = -10.2;
export const CDU_WORLD_Z = HALLWAY_END_Z - 19.6;
export const DBA_DESK_X = 10.2;
export const DBA_DESK_Z = HALLWAY_END_Z - 11.2;

export const DB_VAULT_OBSTACLES: VaultObstacleBox[] = [
  // Continuous West Main 42U Corridor Bank (DB-EXA-01..03)
  {
    id: 'db-west-corridor',
    minX: -AISLE_RACK_CENTER_X - RACK_DEPTH_X * 0.5 - 0.15,
    maxX: -AISLE_RACK_CENTER_X + RACK_DEPTH_X * 0.5 + 0.15,
    minZ: HALLWAY_END_Z - 18.1,
    maxZ: HALLWAY_END_Z - 2.5,
    maxY: 6.25,
  },
  // Continuous East Main 42U Corridor Bank (DB-EXA-04..06)
  {
    id: 'db-east-corridor',
    minX: AISLE_RACK_CENTER_X - RACK_DEPTH_X * 0.5 - 0.15,
    maxX: AISLE_RACK_CENTER_X + RACK_DEPTH_X * 0.5 + 0.15,
    minZ: HALLWAY_END_Z - 18.1,
    maxZ: HALLWAY_END_Z - 2.5,
    maxY: 6.25,
  },
  // Secondary Rear Cold-Storage Rows beyond the cross-aisle
  {
    id: 'db-aux-west',
    minX: -6.95,
    maxX: -4.15,
    minZ: HALLWAY_END_Z - 25.5,
    maxZ: HALLWAY_END_Z - 19.3,
    maxY: 6.25,
  },
  {
    id: 'db-aux-east',
    minX: 4.15,
    maxX: 6.95,
    minZ: HALLWAY_END_Z - 25.5,
    maxZ: HALLWAY_END_Z - 19.3,
    maxY: 6.25,
  },
  // West Bay Liquid-Cooling CDU Manifold
  {
    id: 'db-cdu',
    minX: CDU_WORLD_X - 1.7,
    maxX: CDU_WORLD_X + 1.7,
    minZ: CDU_WORLD_Z - 1.25,
    maxZ: CDU_WORLD_Z + 1.25,
    maxY: 4.1,
  },
  // East Service Bay Dual DBA Executive Workstations
  {
    id: 'dba-desk-n',
    minX: DBA_DESK_X - 1.35,
    maxX: DBA_DESK_X + 1.35,
    minZ: DBA_DESK_Z - 3.6,
    maxZ: DBA_DESK_Z - 0.6,
    maxY: 2.8,
  },
  {
    id: 'dba-desk-s',
    minX: DBA_DESK_X - 1.35,
    maxX: DBA_DESK_X + 1.35,
    minZ: DBA_DESK_Z + 0.6,
    maxZ: DBA_DESK_Z + 3.6,
    maxY: 2.8,
  },
];

export const TRUNK_LATERAL_SLOTS = [-0.75, -0.45, -0.15, 0.15, 0.45, 0.75] as const;

/**
 * Generates an orthogonal, tray-supported 3D cable trunk polyline from the Main Server
 * North bridge header -> Hallway ladder tray -> DB Vault South entrance transverse plenum
 * busway -> Left/Right rack-top overhead ladder tray -> vertical waterfall drop into each
 * Exascale rack's bolted roof gland socket. Keeps the central white ceiling 100% uncluttered!
 */
export function buildStructuredShardTrunkPoints(
  bank: ShardBankConfig,
  lateralSlotX: number
): Vec3Tuple[] {
  const target = bank.glandSocket;
  const sideSign = target.x < 0 ? -1 : 1;
  const rackTopSlotOffset =
    bank.aisleLabel.endsWith('1') ? -0.32 : bank.aisleLabel.endsWith('2') ? 0 : 0.32;
  const rackTrayX = target.x + rackTopSlotOffset * sideSign;
  const headerZ = HALLWAY_END_Z - 0.65;

  return [
    // 1. Bolted Main Server North Crown Bridge Gland
    { x: lateralSlotX, y: OVERHEAD_BRIDGE_Y, z: -2.65 },
    // 2. Straight level run resting on Main Hall Overhead Steel Cable Ladder Bridge
    { x: lateralSlotX, y: OVERHEAD_BRIDGE_Y, z: NORTH_PORTAL_Z + 1.8 },
    // 3. Smooth 45° waterfall chute into North Bulkhead Pass-Through Collar
    { x: lateralSlotX, y: HALLWAY_TRAY_Y + 0.08, z: NORTH_PORTAL_Z + 0.4 },
    { x: lateralSlotX, y: HALLWAY_TRAY_Y + 0.06, z: NORTH_PORTAL_Z - 0.5 },
    // 4. Straight level run resting inside Hallway Overhead Ladder Tray
    { x: lateralSlotX, y: HALLWAY_TRAY_Y + 0.06, z: HALLWAY_END_Z + 0.55 },
    // 5. Enter DB Vault South Wall Transverse Plenum Busway (cleanly tucked at ceiling edge)
    { x: lateralSlotX, y: VAULT_RACEWAY_Y, z: headerZ },
    // 6. Clean 90° lateral run along South Plenum Busway directly over West or East rack row!
    { x: rackTrayX, y: VAULT_RACEWAY_Y, z: headerZ - 0.18 },
    // 7. Straight level run North along the Rack-Top Overhead Ladder Tray above the cabinets
    { x: rackTrayX, y: VAULT_RACEWAY_Y, z: target.z + 0.42 },
    // 8. Curved aluminum waterfall drop straight vertically into the bolted Roof Chimney Gland!
    { x: target.x, y: VAULT_RACEWAY_Y - 0.18, z: target.z },
    { x: target.x, y: target.y, z: target.z },
  ];
}

/**
 * Generates an orthogonal, tray-supported fiber telemetry trunk from Main Server crown
 * along the West Rack-Top Tray directly into the West Bay CDU Manifold top flange.
 */
export function buildStructuredCduTrunkPoints(lateralSlotX: number): Vec3Tuple[] {
  const headerZ = HALLWAY_END_Z - 0.65;
  const westTrayX = -AISLE_RACK_CENTER_X - 0.62 + lateralSlotX * 0.35;
  const cduPortX = CDU_WORLD_X + lateralSlotX * 1.35;

  return [
    { x: lateralSlotX, y: OVERHEAD_BRIDGE_Y + 0.24, z: -2.65 },
    { x: lateralSlotX, y: OVERHEAD_BRIDGE_Y + 0.24, z: NORTH_PORTAL_Z + 1.8 },
    { x: lateralSlotX, y: HALLWAY_TRAY_Y + 0.34, z: NORTH_PORTAL_Z + 0.4 },
    { x: lateralSlotX, y: HALLWAY_TRAY_Y + 0.34, z: NORTH_PORTAL_Z - 0.5 },
    { x: lateralSlotX, y: HALLWAY_TRAY_Y + 0.34, z: HALLWAY_END_Z + 0.55 },
    { x: lateralSlotX, y: VAULT_RACEWAY_Y + 0.14, z: headerZ },
    { x: westTrayX, y: VAULT_RACEWAY_Y + 0.14, z: headerZ - 0.22 },
    { x: westTrayX, y: VAULT_RACEWAY_Y + 0.14, z: CDU_WORLD_Z + 0.3 },
    { x: cduPortX, y: VAULT_RACEWAY_Y + 0.14, z: CDU_WORLD_Z },
    { x: cduPortX, y: 3.65, z: CDU_WORLD_Z },
  ];
}

export function pointClearsVaultObstacles(
  x: number,
  z: number,
  margin = 0.65
): boolean {
  for (let i = 0; i < DB_VAULT_OBSTACLES.length; i++) {
    const b = DB_VAULT_OBSTACLES[i];
    if (
      x > b.minX - margin &&
      x < b.maxX + margin &&
      z > b.minZ - margin &&
      z < b.maxZ + margin
    ) {
      return false;
    }
  }
  return true;
}
