import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DbClusterSummary,
  DbQueryLogEntry,
  DbShardNodeState,
} from '../types/router';
import { computeLoadRgbColor } from './bunkerArchitecture';
import { BunkerTextureSet } from './bunkerTextures';
import {
  AISLE_RACK_CENTER_X,
  CDU_WORLD_X,
  CDU_WORLD_Z,
  DB_SHARD_BANKS,
  DB_VAULT_CEILING_Y,
  DB_VAULT_DEPTH,
  DB_VAULT_END_Z,
  DB_VAULT_HALF_W,
  DB_VAULT_OBSTACLES,
  DBA_DESK_X,
  DBA_DESK_Z,
  HALLWAY_CEILING_Y,
  HALLWAY_END_Z,
  HALLWAY_HALF_W,
  HALLWAY_TRAY_Y,
  NORTH_PORTAL_Z,
  OVERHEAD_BRIDGE_Y,
  RACK_BANK_WIDTH_Z,
  RACK_DEPTH_X,
  RACK_HEIGHT_Y,
  SECONDARY_RACK_ROWS,
  TRUNK_LATERAL_SLOTS,
  VAULT_RACEWAY_Y,
  VaultObstacleBox,
  buildStructuredCduTrunkPoints,
  buildStructuredShardTrunkPoints,
} from './databaseVaultLayout';
import {
  ArticulatedHumanParts,
  SculptedRobotParts,
  animateInspectingHumanPose,
  animateSeatedHumanPose,
  animateWalkingHumanPose,
  createPlyTechnicianKit,
  createSculptedRobotKit,
  dampRot,
  loadSharedSloydHumanRaw,
} from './serverPersonnelAndRobots';
import {
  ArmoredFiberCableSpec,
  buildArmoredFiberCableBatch,
} from './armoredFiberCables';

export {
  NORTH_PORTAL_Z,
  HALLWAY_HALF_W,
  HALLWAY_END_Z,
  HALLWAY_CEILING_Y,
  DB_VAULT_HALF_W,
  DB_VAULT_DEPTH,
  DB_VAULT_END_Z,
  DB_VAULT_CEILING_Y,
  DB_VAULT_OBSTACLES,
};
export type { VaultObstacleBox };

export interface DatabaseVaultRig {
  group: THREE.Group;
  hitProxies: THREE.Mesh[];
  screenPickables: THREE.Mesh[];
  getFocusTarget: (id: string) => { position: THREE.Vector3; target: THREE.Vector3 } | null;
  update: (
    dt: number,
    elapsed: number,
    summary: DbClusterSummary,
    shards: DbShardNodeState[],
    queries: DbQueryLogEntry[],
    roomLightLevel: number,
    fanRgbOn: boolean
  ) => void;
  updateScreens: (
    summary: DbClusterSummary,
    shards: DbShardNodeState[],
    queries: DbQueryLogEntry[]
  ) => void;
  dispose: () => void;
}

interface ExascaleBankHandle {
  shardId: string;
  worldPos: THREE.Vector3;
  facingSign: 1 | -1;
  statusBarMat: THREE.MeshStandardMaterial;
  rackGlowMat: THREE.MeshStandardMaterial;
  fanRingMat: THREE.MeshStandardMaterial;
  fanRotors: THREE.Group[];
  screenCtx: CanvasRenderingContext2D;
  screenTex: THREE.CanvasTexture;
  hitProxy: THREE.Mesh;
  screenMesh: THREE.Mesh;
}

interface DbTechWalker {
  parts: ArticulatedHumanParts;
  waypoints: Array<{ x: number; z: number; faceX: number; faceZ: number; shardIdx: number }>;
  wpIndex: number;
  x: number;
  z: number;
  facingY: number;
  walkCycle: number;
  state: 'walking' | 'inspecting';
  stateTimer: number;
  phase: number;
}

interface StorageBotActor {
  rig: SculptedRobotParts;
  waypoints: Array<{ x: number; z: number; faceX: number; faceZ: number; shardIdx: number }>;
  wpIndex: number;
  x: number;
  z: number;
  facingY: number;
  state: 'patrol' | 'service';
  stateTimer: number;
  phase: number;
}

interface InterRoomPulse {
  curveIdx: number;
  t: number;
  speed: number;
  dir: 1 | -1;
}

const _dummyObj = new THREE.Object3D();
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _zUnit = new THREE.Vector3(0, 0, 1);
const _tmpColor = new THREE.Color();

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAniso: number,
  repX = 1,
  repY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates crisp enterprise glossy white 600mm anti-static raised floor textures (albedo + roughness + bump)
 * matching the pristine reflective enterprise data-center floor in the reference image.
 */
function createEnterpriseWhiteFloorTextures(maxAniso: number, repX: number, repY: number) {
  const size = 1024;
  const cAlb = document.createElement('canvas');
  cAlb.width = size;
  cAlb.height = size;
  const ctxA = cAlb.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const ctxR = cRough.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const ctxB = cBump.getContext('2d')!;

  const tiles = 4;
  const step = size / tiles;

  // Base clean porcelain-white HPL raised tile surface
  ctxA.fillStyle = '#e7edf5';
  ctxA.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#282828'; // glossy low roughness
  ctxR.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#d4d4d4';
  ctxB.fillRect(0, 0, size, size);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const x0 = tx * step;
      const y0 = ty * step;
      const tone = 231 + Math.floor((rand() - 0.5) * 7);
      ctxA.fillStyle = `rgb(${tone}, ${tone + 4}, ${tone + 10})`;
      ctxA.fillRect(x0 + 2, y0 + 2, step - 4, step - 4);

      // Subtle glossy sheen variation per tile
      const rTone = 34 + Math.floor(rand() * 14);
      ctxR.fillStyle = `rgb(${rTone}, ${rTone}, ${rTone})`;
      ctxR.fillRect(x0 + 3, y0 + 3, step - 6, step - 6);

      // Ultra-fine anti-static micro-speckle
      ctxA.fillStyle = 'rgba(130, 145, 165, 0.14)';
      for (let s = 0; s < 55; s++) {
        ctxA.fillRect(x0 + 6 + rand() * (step - 12), y0 + 6 + rand() * (step - 12), 2, 2);
      }

      // Crisp chamfered raised-floor seam lines
      ctxA.strokeStyle = '#aeb9c7';
      ctxA.lineWidth = 3;
      ctxA.strokeRect(x0 + 1.5, y0 + 1.5, step - 3, step - 3);

      ctxR.strokeStyle = '#c8c8c8';
      ctxR.lineWidth = 4;
      ctxR.strokeRect(x0 + 1.5, y0 + 1.5, step - 3, step - 3);

      ctxB.strokeStyle = '#363636';
      ctxB.lineWidth = 4;
      ctxB.strokeRect(x0 + 1.5, y0 + 1.5, step - 3, step - 3);
    }
  }

  return {
    albedo: configureTexture(cAlb, true, maxAniso, repX, repY),
    roughness: configureTexture(cRough, false, maxAniso, repX, repY),
    bump: configureTexture(cBump, false, maxAniso, repX, repY),
  };
}

/**
 * Generates crisp enterprise white suspended acoustic T-bar grid ceiling texture (1024x1024 POT)
 * directly matching the clean white grid ceiling in the reference image.
 */
function createAcousticCeilingGridTextures(maxAniso: number, repX: number, repY: number) {
  const size = 1024;
  const cAlb = document.createElement('canvas');
  cAlb.width = size;
  cAlb.height = size;
  const ctxA = cAlb.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const ctxB = cBump.getContext('2d')!;

  ctxA.fillStyle = '#e6ebf2';
  ctxA.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#e0e0e0';
  ctxB.fillRect(0, 0, size, size);

  const cells = 4;
  const step = size / cells;

  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const x0 = x * step;
      const y0 = y * step;
      // Subtle acoustic bevel panel shading
      const grad = ctxA.createLinearGradient(x0, y0, x0 + step, y0 + step);
      grad.addColorStop(0, '#f0f4fa');
      grad.addColorStop(1, '#dce3ee');
      ctxA.fillStyle = grad;
      ctxA.fillRect(x0 + 7, y0 + 7, step - 14, step - 14);

      // Dark architectural T-bar mullion line
      ctxA.strokeStyle = '#2c3543';
      ctxA.lineWidth = 10;
      ctxA.strokeRect(x0 + 1, y0 + 1, step - 2, step - 2);

      // Inner crisp shadow edge
      ctxA.strokeStyle = '#9aa6b8';
      ctxA.lineWidth = 2;
      ctxA.strokeRect(x0 + 7, y0 + 7, step - 14, step - 14);

      ctxB.strokeStyle = '#202020';
      ctxB.lineWidth = 12;
      ctxB.strokeRect(x0 + 1, y0 + 1, step - 2, step - 2);
    }
  }

  return {
    albedo: configureTexture(cAlb, true, maxAniso, repX, repY),
    bump: configureTexture(cBump, false, maxAniso, repX, repY),
  };
}

/**
 * Generates high-DPI 42U enterprise server rack internal faceplate textures (1024x2048 POT Albedo + Emissive + Bump)
 * featuring dense 1U/2U NVMe drive bays, honeycomb perforations, chrome latches, rich cobalt-blue internal
 * blade backlighting, emerald/cyan drive LEDs, and a mid-rack brushed-silver switch/patch assembly.
 */
function createEnterprise42uRackTextures(maxAniso: number) {
  const w = 1024;
  const h = 2048;

  const cAlb = document.createElement('canvas');
  cAlb.width = w;
  cAlb.height = h;
  const ctxA = cAlb.getContext('2d')!;

  const cEmi = document.createElement('canvas');
  cEmi.width = w;
  cEmi.height = h;
  const ctxE = cEmi.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = w;
  cBump.height = h;
  const ctxB = cBump.getContext('2d')!;

  // Deep obsidian-charcoal rack cavity background
  ctxA.fillStyle = '#090d14';
  ctxA.fillRect(0, 0, w, h);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, w, h);
  ctxB.fillStyle = '#262626';
  ctxB.fillRect(0, 0, w, h);

  // Left & Right vertical brushed-steel mounting rails with 42U square cage-nut holes
  for (const rx of [0, w - 58]) {
    ctxA.fillStyle = '#1b2230';
    ctxA.fillRect(rx, 0, 58, h);
    ctxB.fillStyle = '#909090';
    ctxB.fillRect(rx, 0, 58, h);
    for (let u = 0; u < 42; u++) {
      const uy = 28 + u * 47.5;
      ctxA.fillStyle = '#070a10';
      ctxA.fillRect(rx + 22, uy, 14, 14);
      ctxA.fillRect(rx + 22, uy + 22, 14, 14);
    }
  }

  // Subtle vertical cobalt-blue internal airflow glow behind the server chassis (signature reference look!)
  const blueGlow = ctxE.createLinearGradient(0, 0, w, 0);
  blueGlow.addColorStop(0.0, 'rgba(0,0,0,0)');
  blueGlow.addColorStop(0.14, 'rgba(18, 72, 215, 0.35)');
  blueGlow.addColorStop(0.32, 'rgba(37, 118, 255, 0.72)');
  blueGlow.addColorStop(0.5, 'rgba(56, 152, 255, 0.42)');
  blueGlow.addColorStop(0.68, 'rgba(37, 118, 255, 0.72)');
  blueGlow.addColorStop(0.86, 'rgba(18, 72, 215, 0.35)');
  blueGlow.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctxE.fillStyle = blueGlow;
  ctxE.fillRect(58, 40, w - 116, h - 140);

  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Draw 22 dense 2U enterprise Exascale compute & NVMe storage sleds (leaving mid-rack row 10-11 for brushed-silver patch switch!)
  const unitRows = 22;
  const topPad = 42;
  const rowH = (h - 150) / unitRows;

  for (let r = 0; r < unitRows; r++) {
    const y = topPad + r * rowH;

    if (r === 10) {
      // Signature Mid-Rack Brushed-Silver Horizontal Cable Management & MPO Fiber Switch Bar!
      const barGrad = ctxA.createLinearGradient(58, y, w - 58, y + rowH * 1.15);
      barGrad.addColorStop(0, '#9ba6b5');
      barGrad.addColorStop(0.5, '#d7e0ec');
      barGrad.addColorStop(1, '#8c97a8');
      ctxA.fillStyle = barGrad;
      ctxA.fillRect(58, y + 4, w - 116, rowH * 1.05);
      ctxB.fillStyle = '#ebebeb';
      ctxB.fillRect(58, y + 4, w - 116, rowH * 1.05);

      // Dark recessed optical transceiver bank + 16 glowing cyan/blue SFP+ link LEDs
      ctxA.fillStyle = '#121822';
      ctxA.fillRect(88, y + 18, w - 176, rowH * 0.65);
      for (let p = 0; p < 16; p++) {
        const px = 104 + p * 51;
        ctxA.fillStyle = '#2d3748';
        ctxA.fillRect(px, y + 26, 36, 26);
        ctxA.fillStyle = '#cbd5e1';
        ctxA.fillRect(px + 6, y + 32, 24, 14);
        ctxE.fillStyle = p % 3 === 0 ? '#38bdf8' : '#2563eb';
        ctxE.fillRect(px + 8, y + 58, 18, 6);
      }
      continue;
    }

    // 2U Server Blade Chassis Housing
    ctxA.fillStyle = '#141a24';
    ctxA.fillRect(62, y + 4, w - 124, rowH - 8);
    ctxA.strokeStyle = '#2b3545';
    ctxA.lineWidth = 2;
    ctxA.strokeRect(62, y + 4, w - 124, rowH - 8);
    ctxB.fillStyle = '#b4b4b4';
    ctxB.fillRect(62, y + 4, w - 124, rowH - 8);

    // Recessed matte bezel interior
    ctxA.fillStyle = '#0c1018';
    ctxA.fillRect(80, y + 12, w - 160, rowH - 24);

    // 8 NVMe Hot-Swap Drive Caddies per 2U sled with perforated honeycomb grill & silver ejector latches
    const bayCount = 8;
    const bayAreaW = w - 250;
    const bayW = bayAreaW / bayCount;
    for (let b = 0; b < bayCount; b++) {
      const bx = 92 + b * bayW;
      ctxA.fillStyle = '#192130';
      ctxA.fillRect(bx + 3, y + 16, bayW - 6, rowH - 32);

      // Perforated cooling slots letting the deep cobalt-blue chassis light shine through!
      ctxA.fillStyle = '#091021';
      for (let slot = 0; slot < 4; slot++) {
        ctxA.fillRect(bx + 10, y + 22 + slot * 10, bayW - 32, 5);
      }
      if (rand() > 0.14) {
        ctxE.fillStyle = rand() > 0.25 ? '#2563eb' : '#38bdf8';
        ctxE.fillRect(bx + 12, y + 23, bayW - 36, rowH - 46);
      }

      // Chrome drive ejector latch on right edge of caddy
      ctxA.fillStyle = '#9aa8ba';
      ctxA.fillRect(bx + bayW - 18, y + 19, 9, rowH - 38);

      // Crisp micro activity LED (emerald / electric cyan / amber)
      const ledRoll = rand();
      ctxE.fillStyle = ledRoll > 0.9 ? '#f59e0b' : ledRoll > 0.45 ? '#38bdf8' : '#10b981';
      ctxE.fillRect(bx + bayW - 16, y + 24, 5, 6);
    }

    // Right-hand server management ear + rack pull handle + power/status LEDs
    const earX = w - 144;
    ctxA.fillStyle = '#1f2836';
    ctxA.fillRect(earX, y + 12, 66, rowH - 24);
    ctxA.fillStyle = '#8b99ab';
    ctxA.fillRect(earX + 46, y + 18, 10, rowH - 36);
    ctxE.fillStyle = '#38bdf8';
    ctxE.fillRect(earX + 12, y + 24, 14, 7);
    ctxE.fillStyle = r % 5 === 0 ? '#10b981' : '#2563eb';
    ctxE.fillRect(earX + 12, y + 38, 14, 7);
  }

  // Bottom perforated intake louver grille (matches bottom intake vents on the real cabinets)
  ctxA.fillStyle = '#141a24';
  ctxA.fillRect(62, h - 104, w - 124, 92);
  for (let gx = 84; gx < w - 84; gx += 22) {
    ctxA.fillStyle = '#070a10';
    ctxA.fillRect(gx, h - 92, 11, 66);
    ctxB.fillStyle = '#181818';
    ctxB.fillRect(gx, h - 92, 11, 66);
  }

  return {
    albedo: configureTexture(cAlb, true, maxAniso, 1, 1),
    emissive: configureTexture(cEmi, true, maxAniso, 1, 1),
    bump: configureTexture(cBump, false, maxAniso, 1, 1),
  };
}

/**
 * Generates clean brushed-aluminum ceiling aisle-marker plaque texture ('A1', 'B2', etc.).
 */
function createAisleSignTexture(label: string, maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#121822';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 116);

  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(18, 22, 10, 84);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 68px "Inter", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 142, 68);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates Kouzu Exascale DB Vault Architectural Header Sign (1024x256 POT).
 */
function createKouzuVaultSignTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 1024, 256);
  bg.addColorStop(0, '#0b1220');
  bg.addColorStop(0.5, '#111b2e');
  bg.addColorStop(1, '#0b1220');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, 996, 228);

  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(40, 44, 10, 168);
  ctx.fillRect(974, 44, 10, 168);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 66px "Inter", system-ui, sans-serif';
  ctx.fillText('KOUZU EXASCALE DB VAULT', 512, 128);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.fillText('TIER-IV LIQUID-COOLED DATABASE CORE  ·  6× SHARD CLUSTER  ·  READY TO WIRE', 512, 186);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws the panoramic North DB Cluster Telemetry Display (1024x512 POT).
 */
function drawVaultWallScreen(
  ctx: CanvasRenderingContext2D,
  summary: DbClusterSummary,
  shards: DbShardNodeState[],
  queries: DbQueryLogEntry[]
) {
  const W = 1024;
  const H = 512;

  ctx.fillStyle = '#070c16';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#0e172a';
  ctx.fillRect(0, 0, W, 62);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 60, W, 2);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px "Inter", system-ui, sans-serif';
  ctx.fillText('EXASCALE DATABASE TELEMETRY', 28, 40);

  const modeBadge =
    summary.connectionStatus === 'live'
      ? `LIVE · ${summary.mode.toUpperCase()}`
      : summary.connectionStatus === 'connecting'
        ? 'CONNECTING...'
        : summary.connectionStatus === 'error'
          ? 'FALLBACK SIM'
          : 'SIMULATION MODE';
  const badgeColor =
    summary.connectionStatus === 'live'
      ? '#10b981'
      : summary.connectionStatus === 'error'
        ? '#f59e0b'
        : '#38bdf8';

  ctx.fillStyle = badgeColor;
  ctx.fillRect(W - 252, 14, 224, 34);
  ctx.fillStyle = '#040812';
  ctx.textAlign = 'center';
  ctx.font = '700 16px "JetBrains Mono", monospace';
  ctx.fillText(modeBadge, W - 140, 37);

  const kpis = [
    { label: 'TOTAL QPS', val: summary.qps.toLocaleString(), sub: `${summary.readsPerSec} R / ${summary.writesPerSec} W`, col: '#38bdf8' },
    { label: 'P99 LATENCY', val: `${summary.p99LatencyMs.toFixed(1)} ms`, sub: `Rep lag ${summary.replicationLagMs.toFixed(1)} ms`, col: summary.p99LatencyMs > 12 ? '#f59e0b' : '#10b981' },
    { label: 'CACHE HIT', val: `${summary.cacheHitPct.toFixed(1)}%`, sub: `${summary.activeConnections} active conns`, col: '#60a5fa' },
    { label: 'CDU COOLANT', val: `${summary.coolantTempC.toFixed(1)}°C`, sub: `${summary.storageUsedTb.toFixed(0)}/${summary.storageTotalTb} TB`, col: '#22d3ee' },
  ];

  kpis.forEach((k, i) => {
    const x = 24 + i * 246;
    const y = 78;
    ctx.fillStyle = '#0e1729';
    ctx.fillRect(x, y, 232, 114);
    ctx.fillStyle = k.col;
    ctx.fillRect(x, y, 232, 4);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(k.label, x + 16, y + 30);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 34px "JetBrains Mono", monospace';
    ctx.fillText(k.val, x + 16, y + 74);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillText(k.sub, x + 16, y + 100);
  });

  ctx.fillStyle = '#0e1729';
  ctx.fillRect(24, 208, 520, 280);
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'left';
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.fillText('SHARD CORRIDOR RACK HEALTH (DB-EXA-01..06)', 40, 236);

  shards.slice(0, 6).forEach((sh, i) => {
    const sy = 254 + i * 37;
    const pct = Math.min(100, Math.max(0, Math.round(sh.cpuLoad)));
    const barCol =
      sh.status === 'degraded'
        ? '#ef4444'
        : sh.status === 'busy'
          ? '#f59e0b'
          : sh.status === 'syncing'
            ? '#38bdf8'
            : '#10b981';

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText(sh.code, 40, sy + 18);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillText(sh.role, 146, sy + 18);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(236, sy + 6, 178, 14);
    ctx.fillStyle = barCol;
    ctx.fillRect(236, sy + 6, Math.round((pct / 100) * 178), 14);

    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'right';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(`${pct}% · ${sh.tempC.toFixed(0)}°C`, 526, sy + 18);
    ctx.textAlign = 'left';
  });

  ctx.fillStyle = '#0e1729';
  ctx.fillRect(560, 208, 440, 280);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.fillText('LIVE QUERY STREAM', 576, 236);

  queries.slice(0, 7).forEach((q, i) => {
    const qy = 256 + i * 32;
    ctx.fillStyle = i % 2 === 0 ? '#111d32' : '#0c1424';
    ctx.fillRect(574, qy, 412, 26);

    const opCol = !q.ok ? '#ef4444' : q.op === 'SELECT' ? '#38bdf8' : q.op === 'SYNC' ? '#10b981' : '#f59e0b';
    ctx.fillStyle = opCol;
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText(q.op, 584, qy + 18);

    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`${q.targetShard} · ${q.rowsAffected}r`, 654, qy + 18);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`${q.durationMs.toFixed(1)}ms`, 976, qy + 18);
    ctx.textAlign = 'left';
  });
}

/**
 * Draws the sleek flush upper-header OLED strip screen for each Exascale shard bank (512x256 POT).
 */
function drawRackHeaderOled(ctx: CanvasRenderingContext2D, shard: DbShardNodeState) {
  const W = 512;
  const H = 256;
  ctx.fillStyle = '#060b14';
  ctx.fillRect(0, 0, W, H);

  const accent =
    shard.status === 'degraded'
      ? '#ef4444'
      : shard.status === 'busy'
        ? '#f59e0b'
        : shard.status === 'syncing'
          ? '#38bdf8'
          : '#38bdf8';

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 8);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 44px "JetBrains Mono", monospace';
  ctx.fillText(shard.code, 24, 68);

  ctx.textAlign = 'right';
  ctx.fillStyle = accent;
  ctx.font = '700 26px "JetBrains Mono", monospace';
  ctx.fillText(shard.status.toUpperCase(), W - 24, 62);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px "Inter", system-ui, sans-serif';
  ctx.fillText(`${shard.name}  ·  ${shard.role}`, 24, 108);

  // Horizontal CPU load bar
  const pct = Math.min(100, Math.max(0, Math.round(shard.cpuLoad)));
  ctx.fillStyle = '#141f33';
  ctx.fillRect(24, 130, W - 48, 28);
  ctx.fillStyle = accent;
  ctx.fillRect(24, 130, Math.round(((W - 48) * pct) / 100), 28);

  // Crisp bottom telemetry readout strip
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillText(`CPU ${pct}%`, 24, 214);
  ctx.fillText(`${Math.round(shard.iops / 1000)}K IOPS`, 188, 214);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText(`${shard.tempC.toFixed(1)}°C`, W - 24, 214);
}

/**
 * Draws the live Coolant Distribution Unit (CDU) thermal & hydraulic flow monitor (512x256 POT).
 */
function drawCduTelemetryScreen(ctx: CanvasRenderingContext2D, summary: DbClusterSummary) {
  const W = 512;
  const H = 256;
  ctx.fillStyle = '#050b14';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#0c1a2e';
  ctx.fillRect(0, 0, W, 48);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 46, W, 3);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 22px "JetBrains Mono", monospace';
  ctx.fillText('CDU-01 LIQUID COOLING', 18, 31);

  const hotWarn = summary.coolantTempC > 28;
  ctx.fillStyle = hotWarn ? '#f59e0b' : '#10b981';
  ctx.fillRect(W - 122, 11, 106, 26);
  ctx.fillStyle = '#040812';
  ctx.textAlign = 'center';
  ctx.font = '800 15px "JetBrains Mono", monospace';
  ctx.fillText(hotWarn ? 'BOOST' : 'NOMINAL', W - 69, 29);

  const supplyC = Math.max(16.0, summary.coolantTempC - 4.2);
  const returnC = summary.coolantTempC + 2.8;
  const flowLpm = Math.round(285 + (summary.qps / 9000) * 145);
  const pressureBar = (2.35 + (flowLpm - 285) * 0.0025).toFixed(2);

  const cards = [
    { label: 'SUPPLY', value: `${supplyC.toFixed(1)}°C`, col: '#38bdf8' },
    { label: 'RETURN', value: `${returnC.toFixed(1)}°C`, col: '#f87171' },
    { label: 'FLOW RATE', value: `${flowLpm} L/m`, col: '#34d399' },
    { label: 'LOOP BAR', value: `${pressureBar} bar`, col: '#a78bfa' },
  ];

  cards.forEach((c, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 18 + col * 244;
    const y = 62 + row * 90;
    ctx.fillStyle = '#0d1729';
    ctx.fillRect(x, y, 232, 78);
    ctx.fillStyle = c.col;
    ctx.fillRect(x, y, 6, 78);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(c.label, x + 18, y + 26);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 30px "JetBrains Mono", monospace';
    ctx.fillText(c.value, x + 18, y + 63);
  });
}

/**
 * Creates a sculpted curved-arch brushed-silver trim bar matching the top/bottom glass-door
 * curved framing visible on every server rack in the reference image.
 */
function createCurvedDoorArchGeometry(width: number, height: number, depth: number): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height);
  shape.quadraticCurveTo(0, height * 0.25, -hw, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 16,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Builds the 14m North Utility Hallway, Photorealistic Enterprise Exascale DB Vault
 * (matching the glossy white floor, suspended white T-bar ceiling, recessed square LED panels,
 * continuous symmetrical 42U cobalt-blue glass-door server rows, and structured clamped overhead
 * cable trays & cooling mains), dressed sloyd-human.ply crew, and sculpted aerospace storage robots.
 */
export function buildDatabaseVault(
  textures: BunkerTextureSet,
  maxAniso: number,
  isSoftwareGl: boolean
): DatabaseVaultRig {
  const group = new THREE.Group();
  group.name = 'kouzu_exascale_database_vault';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  // ============================================================================
  // 1. PHOTOREALISTIC ENTERPRISE DATA-CENTER MATERIALS (Reference Image Matched)
  // ============================================================================
  const hallFloorSet = createEnterpriseWhiteFloorTextures(maxAniso, 3, 6);
  trackTex(hallFloorSet.albedo);
  trackTex(hallFloorSet.roughness);
  trackTex(hallFloorSet.bump);

  const vaultFloorSet = createEnterpriseWhiteFloorTextures(maxAniso, 11, 12);
  trackTex(vaultFloorSet.albedo);
  trackTex(vaultFloorSet.roughness);
  trackTex(vaultFloorSet.bump);

  const hallCeilSet = createAcousticCeilingGridTextures(maxAniso, 3, 6);
  trackTex(hallCeilSet.albedo);
  trackTex(hallCeilSet.bump);

  const vaultCeilSet = createAcousticCeilingGridTextures(maxAniso, 10, 10);
  trackTex(vaultCeilSet.albedo);
  trackTex(vaultCeilSet.bump);

  const rackFaceSet = createEnterprise42uRackTextures(maxAniso);
  trackTex(rackFaceSet.albedo);
  trackTex(rackFaceSet.emissive);
  trackTex(rackFaceSet.bump);

  const hallFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd0d8e4,
      map: hallFloorSet.albedo,
      roughnessMap: hallFloorSet.roughness,
      bumpMap: hallFloorSet.bump,
      bumpScale: 0.015,
      roughness: 0.16,
      metalness: 0.1,
      envMapIntensity: 0.9,
    })
  );

  const vaultFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd0d8e4,
      map: vaultFloorSet.albedo,
      roughnessMap: vaultFloorSet.roughness,
      bumpMap: vaultFloorSet.bump,
      bumpScale: 0.015,
      roughness: 0.15,
      metalness: 0.1,
      envMapIntensity: 0.95,
    })
  );

  // Subtle floor specular sheen strips directly beneath ceiling square LED panels
  const floorSpecularMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe6eef9,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  const hallCeilMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd8e0ec,
      map: hallCeilSet.albedo,
      bumpMap: hallCeilSet.bump,
      bumpScale: 0.03,
      roughness: 0.82,
      metalness: 0.04,
    })
  );

  const vaultCeilMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd8e0ec,
      map: vaultCeilSet.albedo,
      bumpMap: vaultCeilSet.bump,
      bumpScale: 0.03,
      roughness: 0.82,
      metalness: 0.04,
    })
  );

  // Clean architectural cool-lavender/light-slate cleanroom walls (matching far wall in reference photo!)
  const cleanroomWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa6aec4,
      roughness: 0.76,
      metalness: 0.06,
    })
  );

  const hallwayWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbac2d4,
      roughness: 0.72,
      metalness: 0.08,
    })
  );

  const darkTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x151b24,
      roughness: 0.36,
      metalness: 0.76,
    })
  );

  const obsidianCabinetMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x11151d,
      roughness: 0.26,
      metalness: 0.74,
    })
  );

  const brushedSilverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc6d0dc,
      roughness: 0.24,
      metalness: 0.88,
    })
  );

  const galvanizedTrayMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7b8696,
      roughness: 0.34,
      metalness: 0.84,
    })
  );

  const floorGrateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4454,
      map: textures.grateAlbedo,
      bumpMap: textures.grateBump,
      bumpScale: 0.04,
      roughness: 0.52,
      metalness: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  const temperedGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x111e33,
      roughness: 0.08,
      metalness: 0.18,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      envMapIntensity: 1.1,
    })
  );

  const chaseGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a2a42,
      roughness: 0.1,
      metalness: 0.18,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    })
  );

  const coldPipeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.28,
      metalness: 0.48,
    })
  );

  const hotPipeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.28,
      metalness: 0.48,
    })
  );

  const valveYellowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.34,
      metalness: 0.42,
    })
  );

  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc8a44d,
      roughness: 0.28,
      metalness: 0.86,
    })
  );

  const fireRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.26,
      metalness: 0.42,
    })
  );

  const copperBusMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb87333,
      roughness: 0.28,
      metalness: 0.88,
    })
  );

  const deskMatLeather = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.72,
      metalness: 0.08,
    })
  );

  const mugCeramicMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.22,
      metalness: 0.05,
    })
  );

  const cableBlueMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.42, metalness: 0.22 })
  );
  const cableCyanMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.42, metalness: 0.22 })
  );
  const cableDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111722, roughness: 0.5, metalness: 0.26 })
  );

  const trofferLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xeaf1fa,
      emissive: 0xdbe8f8,
      emissiveIntensity: 0.72,
      roughness: 0.25,
    })
  );

  const floorGuideCyanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.15,
      roughness: 0.2,
    })
  );

  const hitProxyMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));

  // Helper: Builds a real multi-rung steel overhead cable ladder tray section with side rails, rungs & ceiling drop-rods
  const addCableLadderSegment = (
    x: number,
    y: number,
    zStart: number,
    zEnd: number,
    width: number,
    ceilingY: number,
    rungSpacing = 1.05
  ) => {
    const len = Math.abs(zEnd - zStart);
    const midZ = (zStart + zEnd) * 0.5;
    const hw = width * 0.5;

    // Twin steel C-channel side rails
    for (const sx of [-hw, hw]) {
      const rail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.14, len)),
        darkTrimMat
      );
      rail.position.set(x + sx, y, midZ);
      group.add(rail);
    }

    // Perforated cross-rungs supporting the fiber trunks
    const rungCount = Math.max(2, Math.floor(len / rungSpacing));
    for (let i = 0; i <= rungCount; i++) {
      const rz = zStart + (zEnd - zStart) * (i / rungCount);
      const rung = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(width, 0.045, 0.09)),
        galvanizedTrayMat
      );
      rung.position.set(x, y - 0.045, rz);
      group.add(rung);
    }

    // Threaded stainless ceiling hanger rods & Unistrut clamp crossbars every ~3.4m
    const rodCount = Math.max(2, Math.floor(len / 3.4));
    const rodH = Math.max(0.4, ceilingY - y);
    for (let i = 0; i <= rodCount; i++) {
      const rz = zStart + (zEnd - zStart) * ((i + 0.5) / (rodCount + 1));
      for (const sx of [-hw + 0.06, hw - 0.06]) {
        const rod = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.025, 0.025, rodH, 8)),
          brushedSilverMat
        );
        rod.position.set(x + sx, y + rodH * 0.5, rz);
        group.add(rod);
      }
      // Top cable tie-down clamp bar across the tray
      const clamp = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(width + 0.08, 0.05, 0.1)),
        brushedSilverMat
      );
      clamp.position.set(x, y + 0.14, rz);
      group.add(clamp);
    }
  };

  // Helper: Builds a horizontal X-axis T-junction ladder feeder tray over a rack bank + curved waterfall guide
  const addLateralBranchTray = (
    xStart: number,
    xEnd: number,
    y: number,
    z: number,
    ceilingY: number
  ) => {
    const len = Math.abs(xEnd - xStart);
    const midX = (xStart + xEnd) * 0.5;
    const widthZ = 0.56;
    const hz = widthZ * 0.5;

    for (const sz of [-hz, hz]) {
      const rail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(len, 0.12, 0.06)),
        darkTrimMat
      );
      rail.position.set(midX, y, z + sz);
      group.add(rail);
    }

    const rungs = Math.max(2, Math.floor(len / 0.75));
    for (let i = 0; i <= rungs; i++) {
      const rx = xStart + (xEnd - xStart) * (i / rungs);
      const rung = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.04, widthZ)),
        galvanizedTrayMat
      );
      rung.position.set(rx, y - 0.04, z);
      group.add(rung);
    }

    // Ceiling hanger rod at branch midpoint
    const rodH = Math.max(0.4, ceilingY - y);
    for (const sz of [-hz, hz]) {
      const rod = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.022, 0.022, rodH, 8)),
        brushedSilverMat
      );
      rod.position.set(midX, y + rodH * 0.5, z + sz);
      group.add(rod);
    }

    // Curved Brushed-Aluminum Waterfall Radius Guide at the rack drop end
    const waterfall = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.24, 0.24, widthZ + 0.06, 12, 1, false, 0, Math.PI * 0.5)),
      brushedSilverMat
    );
    waterfall.rotation.x = Math.PI / 2;
    waterfall.rotation.y = xEnd < 0 ? Math.PI : 0;
    waterfall.position.set(xEnd, y - 0.22, z);
    group.add(waterfall);
  };

  // ============================================================================
  // 2. MAIN-HALL TO NORTH-PORTAL OVERHEAD CABLE LADDER BRIDGE & BULKHEAD MANIFOLD
  //    Eliminates all floating wires between Main Server and North Blast Door!
  // ============================================================================
  // Bolted Steel Patch Collar attached right onto the Main Server North Crown
  const mainCrownHeader = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.15, 0.42, 0.55)),
    darkTrimMat
  );
  mainCrownHeader.position.set(0, OVERHEAD_BRIDGE_Y + 0.06, -2.55);
  group.add(mainCrownHeader);

  const mainCrownTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.24, 0.08, 0.62)),
    brushedSilverMat
  );
  mainCrownTrim.position.set(0, OVERHEAD_BRIDGE_Y + 0.28, -2.55);
  group.add(mainCrownTrim);

  // Full 21m Overhead Steel Cable Ladder Bridge spanning Main Server -> North Bulkhead!
  addCableLadderSegment(0, OVERHEAD_BRIDGE_Y - 0.04, -2.8, NORTH_PORTAL_Z + 1.5, 1.95, 16.0, 1.35);

  // Seamless Angled Aluminum Waterfall Chute connecting Main Hall Bridge into North Bulkhead Gland Manifold
  const rampLen = Math.hypot(1.55, OVERHEAD_BRIDGE_Y - HALLWAY_TRAY_Y);
  const rampPitch = Math.atan2(OVERHEAD_BRIDGE_Y - HALLWAY_TRAY_Y, 1.55);
  const rampGroup = new THREE.Group();
  rampGroup.position.set(0, (OVERHEAD_BRIDGE_Y + HALLWAY_TRAY_Y) * 0.5, NORTH_PORTAL_Z + 0.85);
  rampGroup.rotation.x = -rampPitch;
  const rampFloor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.95, 0.08, rampLen)),
    darkTrimMat
  );
  rampGroup.add(rampFloor);
  for (const rs of [-1, 1]) {
    const rail = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.24, rampLen)),
      brushedSilverMat
    );
    rail.position.set(rs * 0.98, 0.08, 0);
    rampGroup.add(rail);
  }
  group.add(rampGroup);

  // Main-Hall Overhead Flanged Liquid-Cooling Mains running alongside the bridge into the 4 Bulkhead Flanges!
  const mainPipeStartZ = -3.6;
  const mainPipeEndZ = NORTH_PORTAL_Z + 0.65;
  const mainPipeLen = mainPipeStartZ - mainPipeEndZ;
  const mainPipeMidZ = (mainPipeStartZ + mainPipeEndZ) * 0.5;
  for (const [px, pMat] of [
    [-2.42, coldPipeMat],
    [-2.02, hotPipeMat],
    [2.02, coldPipeMat],
    [2.42, hotPipeMat],
  ] as Array<[number, THREE.Material]>) {
    const mainPipe = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.115, 0.115, mainPipeLen, 10)),
      pMat
    );
    mainPipe.rotation.x = Math.PI / 2;
    mainPipe.position.set(px, 6.72, mainPipeMidZ);
    group.add(mainPipe);

    // Vertical riser dropping smoothly from Main Hall cooling pipe into Main Server North manifold collar
    const riserDrop = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.105, 0.105, 1.8, 10)),
      pMat
    );
    riserDrop.position.set(px, 6.72 - 0.9, mainPipeStartZ);
    group.add(riserDrop);

    // Flanged coupling collars & steel hanger rods every 4.5m along the Main Hall span
    for (let fz = mainPipeStartZ - 1.8; fz >= mainPipeEndZ + 1.0; fz -= 4.5) {
      const collar = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 10)),
        brushedSilverMat
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.set(px, 6.72, fz);
      group.add(collar);
    }
  }

  // Bolted Steel Bulkhead Pass-Through Gland Plate mounted flush above the North Blast Door
  const bulkheadPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.6, 0.92, 1.45)),
    darkTrimMat
  );
  bulkheadPlate.position.set(0, HALLWAY_TRAY_Y + 0.25, NORTH_PORTAL_Z - 0.15);
  group.add(bulkheadPlate);

  // Individual machined aluminum bulkhead pass-through cable glands for all 6 shard trunks
  TRUNK_LATERAL_SLOTS.forEach((slotX) => {
    const gland = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 1.62, 10)),
      brushedSilverMat
    );
    gland.rotation.x = Math.PI / 2;
    gland.position.set(slotX, HALLWAY_TRAY_Y + 0.06, NORTH_PORTAL_Z - 0.15);
    group.add(gland);
  });

  // ============================================================================
  // 3. NORTH UTILITY HALLWAY (z = -24.02 .. -38.02, Bright Enterprise Cleanroom)
  // ============================================================================
  const hallLen = NORTH_PORTAL_Z - HALLWAY_END_Z; // 14.0m
  const hallMidZ = (NORTH_PORTAL_Z + HALLWAY_END_Z) * 0.5;

  const hallFloor = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(HALLWAY_HALF_W * 2 + 0.4, hallLen + 0.02)),
    hallFloorMat
  );
  hallFloor.rotation.x = -Math.PI / 2;
  hallFloor.position.set(0, 0.025, hallMidZ + 0.01);
  hallFloor.receiveShadow = true;
  group.add(hallFloor);

  const hallCeiling = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(HALLWAY_HALF_W * 2 + 0.4, hallLen + 0.6)),
    hallCeilMat
  );
  hallCeiling.rotation.x = Math.PI / 2;
  hallCeiling.position.set(0, HALLWAY_CEILING_Y, hallMidZ);
  group.add(hallCeiling);

  // Solid upper plenum slab above hallway ceiling
  const hallRoofSlab = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(HALLWAY_HALF_W * 2 + 1.4, 0.45, hallLen + 0.8)),
    darkTrimMat
  );
  hallRoofSlab.position.set(0, HALLWAY_CEILING_Y + 0.26, hallMidZ);
  group.add(hallRoofSlab);

  // Clean Enterprise Hallway Walls + Illuminated Glass Fiber-Riser Chases (with real combed bundles inside!)
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.8, HALLWAY_CEILING_Y, hallLen + 0.4)),
      hallwayWallMat
    );
    wall.position.set(side * (HALLWAY_HALF_W + 0.4), HALLWAY_CEILING_Y * 0.5, hallMidZ);
    wall.receiveShadow = true;
    group.add(wall);

    // Brushed aluminum floor baseboard + subtle LED accent line
    const baseboard = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.18, 0.36, hallLen)),
      darkTrimMat
    );
    baseboard.position.set(side * (HALLWAY_HALF_W - 0.06), 0.18, hallMidZ);
    group.add(baseboard);

    const floorLed = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.04, 0.04, hallLen - 0.6)),
      floorGuideCyanMat
    );
    floorLed.position.set(side * (HALLWAY_HALF_W - 0.16), 0.08, hallMidZ);
    group.add(floorLed);

    // Recessed illuminated wall cable chase housing neatly combed horizontal fiber trunks
    const chaseBack = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.14, 2.35, hallLen - 2.6)),
      darkTrimMat
    );
    chaseBack.position.set(side * (HALLWAY_HALF_W - 0.04), 3.35, hallMidZ);
    group.add(chaseBack);

    // 4 neatly combed color-coded fiber bundles inside the glass wall chase + silver retention brackets
    const chaseMats = [cableBlueMat, cableCyanMat, cableBlueMat, cableDarkMat];
    for (let b = 0; b < 4; b++) {
      const by = 2.62 + b * 0.46;
      const bundle = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.055, 0.055, hallLen - 3.0, 8)),
        chaseMats[b]
      );
      bundle.rotation.x = Math.PI / 2;
      bundle.position.set(side * (HALLWAY_HALF_W - 0.13), by, hallMidZ);
      group.add(bundle);
    }

    // Brushed aluminum U-channel bezel + stainless retention clamps around the recessed fiber chase
    for (const cy of [2.16, 4.54]) {
      const bezel = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.19, 0.08, hallLen - 2.5)),
        brushedSilverMat
      );
      bezel.position.set(side * (HALLWAY_HALF_W - 0.12), cy, hallMidZ);
      group.add(bezel);
    }
    for (let cz = NORTH_PORTAL_Z - 2.2; cz >= HALLWAY_END_Z + 2.2; cz -= 2.2) {
      const clamp = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, 2.24, 0.08)),
        brushedSilverMat
      );
      clamp.position.set(side * (HALLWAY_HALF_W - 0.14), 3.35, cz);
      group.add(clamp);
    }

    const chaseGlass = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.04, 2.25, hallLen - 2.7)),
      chaseGlassMat
    );
    chaseGlass.position.set(side * (HALLWAY_HALF_W - 0.2), 3.35, hallMidZ);
    group.add(chaseGlass);
  }

  // Structural Aluminum Wall Pilasters + Recessed Square Ceiling LED Troffers + Matching Floor Reflections
  for (let hz = NORTH_PORTAL_Z - 2.3; hz >= HALLWAY_END_Z + 1.8; hz -= 3.2) {
    for (const side of [-1, 1]) {
      const pilaster = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.24, HALLWAY_CEILING_Y, 0.28)),
        darkTrimMat
      );
      pilaster.position.set(side * (HALLWAY_HALF_W - 0.08), HALLWAY_CEILING_Y * 0.5, hz);
      group.add(pilaster);
    }

    // Recessed square enterprise LED ceiling troffer + brushed frame (cleanly below ceiling -> zero Z-fighting)
    const trofferFrame = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.48, 0.06, 1.48)),
      brushedSilverMat
    );
    trofferFrame.position.set(0, HALLWAY_CEILING_Y - 0.045, hz);
    group.add(trofferFrame);

    const trofferFace = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.36, 1.36)),
      trofferLedMat
    );
    trofferFace.rotation.x = Math.PI / 2;
    trofferFace.position.set(0, HALLWAY_CEILING_Y - 0.082, hz);
    group.add(trofferFace);

    // Subtle crisp ceiling light reflection on glossy white hallway floor
    const floorRefl = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.22, 1.22)),
      floorSpecularMat
    );
    floorRefl.rotation.x = -Math.PI / 2;
    floorRefl.position.set(0, 0.036, hz);
    group.add(floorRefl);
  }

  // Hallway Overhead Multi-Rung Steel Cable Ladder Tray (physically holds all 8 fiber trunks!)
  addCableLadderSegment(0, HALLWAY_TRAY_Y, NORTH_PORTAL_Z - 0.4, HALLWAY_END_Z + 0.3, 1.9, HALLWAY_CEILING_Y, 0.95);

  // Hallway Flanged Twin Liquid-Cooling Mains (Blue Supply & Red Return) clamped neatly along ceiling flanks
  for (const [px, pMat] of [
    [-2.42, coldPipeMat],
    [-2.02, hotPipeMat],
    [2.02, coldPipeMat],
    [2.42, hotPipeMat],
  ] as Array<[number, THREE.Material]>) {
    const pipe = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.12, 0.12, hallLen + 1.6, 12)),
      pMat
    );
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(px, 6.72, hallMidZ - 0.2);
    group.add(pipe);

    // Machined flange coupling rings + ceiling U-hanger rods every 3.5m
    for (let fz = NORTH_PORTAL_Z - 1.6; fz >= HALLWAY_END_Z + 1.0; fz -= 3.5) {
      const flange = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 12)),
        brushedSilverMat
      );
      flange.rotation.x = Math.PI / 2;
      flange.position.set(px, 6.72, fz);
      group.add(flange);

      const rod = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.02, 0.02, HALLWAY_CEILING_Y - 6.72, 6)),
        brushedSilverMat
      );
      rod.position.set(px, 6.72 + (HALLWAY_CEILING_Y - 6.72) * 0.5, fz);
      group.add(rod);
    }
  }

  // Clean Brushed-Steel Portal Arch separating Hallway & DB Vault
  for (const side of [-1, 1]) {
    const archPost = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.36, HALLWAY_CEILING_Y, 0.52)),
      darkTrimMat
    );
    archPost.position.set(side * (HALLWAY_HALF_W - 0.05), HALLWAY_CEILING_Y * 0.5, HALLWAY_END_Z);
    group.add(archPost);
  }

  // ============================================================================
  // 4. PHOTOREALISTIC EXASCALE DB VAULT SHELL (26m W x 26m D x 9.4m H)
  //    Bright glossy white tiled floor, white T-bar acoustic ceiling, recessed square
  //    LED troffers, cool lavender-grey cleanroom end wall — matching the reference!
  // ============================================================================
  const vaultMidZ = (HALLWAY_END_Z + DB_VAULT_END_Z) * 0.5;

  const vaultFloor = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(DB_VAULT_HALF_W * 2, DB_VAULT_DEPTH)),
    vaultFloorMat
  );
  vaultFloor.rotation.x = -Math.PI / 2;
  vaultFloor.position.set(0, 0.025, vaultMidZ);
  vaultFloor.receiveShadow = true;
  group.add(vaultFloor);

  // Dark perforated cold-aisle floor vent grates lined along front base of main AND secondary rack rows!
  for (const side of [-1, 1]) {
    for (const bank of DB_SHARD_BANKS.slice(0, 3)) {
      const grate = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(1.08, RACK_BANK_WIDTH_Z - 0.2)),
        floorGrateMat
      );
      grate.rotation.x = -Math.PI / 2;
      grate.position.set(side * (AISLE_RACK_CENTER_X - RACK_DEPTH_X * 0.5 - 0.58), 0.038, bank.z);
      grate.receiveShadow = true;
      group.add(grate);
    }
    // Secondary rear-tier cold-aisle vent grates near the far lavender wall
    const rearGrate = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.05, 5.2)),
      floorGrateMat
    );
    rearGrate.rotation.x = -Math.PI / 2;
    rearGrate.position.set(side * (5.55 - RACK_DEPTH_X * 0.5 - 0.56), 0.038, HALLWAY_END_Z - 22.4);
    rearGrate.receiveShadow = true;
    group.add(rearGrate);
  }

  // Bright White Suspended T-Bar Acoustic Ceiling Grid (tight 7.05m height matching reference photo!)
  const vaultCeiling = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(DB_VAULT_HALF_W * 2, DB_VAULT_DEPTH)),
    vaultCeilMat
  );
  vaultCeiling.rotation.x = Math.PI / 2;
  vaultCeiling.position.set(0, DB_VAULT_CEILING_Y, vaultMidZ);
  group.add(vaultCeiling);

  const vaultRoofCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(DB_VAULT_HALF_W * 2 + 1.4, 0.5, DB_VAULT_DEPTH + 1.4)),
    darkTrimMat
  );
  vaultRoofCap.position.set(0, DB_VAULT_CEILING_Y + 0.28, vaultMidZ);
  group.add(vaultRoofCap);

  // Recessed Square Center-Aisle & Side-Aisle Luminous LED Troffer Panels + Crisp Mirrored Floor Reflections!
  const trofferZSteps = [
    HALLWAY_END_Z - 2.6,
    HALLWAY_END_Z - 6.6,
    HALLWAY_END_Z - 10.6,
    HALLWAY_END_Z - 14.6,
    HALLWAY_END_Z - 18.6,
    HALLWAY_END_Z - 22.6,
  ];
  trofferZSteps.forEach((tz) => {
    for (const tx of [-8.2, 0, 8.2]) {
      const frame = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.56, 0.06, 1.56)),
        brushedSilverMat
      );
      frame.position.set(tx, DB_VAULT_CEILING_Y - 0.045, tz);
      group.add(frame);

      const led = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(1.44, 1.44)),
        trofferLedMat
      );
      led.rotation.x = Math.PI / 2;
      led.position.set(tx, DB_VAULT_CEILING_Y - 0.082, tz);
      group.add(led);

      // Clean mirrored luminous square reflection on the glossy white center aisle floor (matches photo!)
      if (tx === 0) {
        const refl = new THREE.Mesh(
          trackGeo(new THREE.PlaneGeometry(1.22, 1.22)),
          floorSpecularMat
        );
        refl.rotation.x = -Math.PI / 2;
        refl.position.set(0, 0.036, tz);
        group.add(refl);
      }
    }
  });

  // Ceiling Security Dome Cameras (subtle realistic detail directly from reference image!)
  for (const [cx, cz] of [
    [-1.45, HALLWAY_END_Z - 4.2],
    [1.45, HALLWAY_END_Z - 16.8],
  ]) {
    const camBase = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.15, 0.17, 0.07, 14)),
      brushedSilverMat
    );
    camBase.position.set(cx, DB_VAULT_CEILING_Y - 0.04, cz);
    group.add(camBase);

    const camDome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.12, 14, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5)),
      darkTrimMat
    );
    camDome.position.set(cx, DB_VAULT_CEILING_Y - 0.07, cz);
    group.add(camDome);
  }

  // Cleanroom Perimeter Walls (Pristine Unobstructed Cool-Lavender Far Back Wall matching photo!)
  const northWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(DB_VAULT_HALF_W * 2 + 1.0, DB_VAULT_CEILING_Y, 1.0)),
    cleanroomWallMat
  );
  northWall.position.set(0, DB_VAULT_CEILING_Y * 0.5, DB_VAULT_END_Z - 0.5);
  northWall.receiveShadow = true;
  group.add(northWall);

  const northBaseboard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(DB_VAULT_HALF_W * 2, 0.24, 0.08)),
    brushedSilverMat
  );
  northBaseboard.position.set(0, 0.12, DB_VAULT_END_Z + 0.04);
  group.add(northBaseboard);

  for (const side of [-1, 1]) {
    const sideWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.0, DB_VAULT_CEILING_Y, DB_VAULT_DEPTH)),
      cleanroomWallMat
    );
    sideWall.position.set(side * (DB_VAULT_HALF_W + 0.5), DB_VAULT_CEILING_Y * 0.5, vaultMidZ);
    sideWall.receiveShadow = true;
    group.add(sideWall);

    const sideBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.16, 0.3, DB_VAULT_DEPTH)),
      darkTrimMat
    );
    sideBase.position.set(side * (DB_VAULT_HALF_W - 0.05), 0.15, vaultMidZ);
    group.add(sideBase);
  }

  // South Wall flanking the Hallway entry + sleek architectural drop-ceiling fascia soffit
  const southWingW = DB_VAULT_HALF_W - HALLWAY_HALF_W;
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(southWingW, DB_VAULT_CEILING_Y, 0.9)),
      cleanroomWallMat
    );
    wing.position.set(
      side * (HALLWAY_HALF_W + southWingW * 0.5),
      DB_VAULT_CEILING_Y * 0.5,
      HALLWAY_END_Z + 0.45
    );
    wing.receiveShadow = true;
    group.add(wing);
  }
  const soffitDropH = Math.max(0.45, Math.abs(HALLWAY_CEILING_Y - DB_VAULT_CEILING_Y));
  const southSoffit = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(HALLWAY_HALF_W * 2 + 0.6, soffitDropH, 0.72)),
    darkTrimMat
  );
  southSoffit.position.set(
    0,
    Math.min(HALLWAY_CEILING_Y, DB_VAULT_CEILING_Y) + soffitDropH * 0.5,
    HALLWAY_END_Z + 0.25
  );
  group.add(southSoffit);

  // Vault Roof Tech Gallery: Structural Steel Trusses, Illuminated Skyway Ribs, 4 Ceiling Turbines & 4 Suspended Roof Telemetry Screens
  const vaultRoofFans: Array<{ rotor: THREE.Group; ringMat: THREE.MeshStandardMaterial; dir: number }> = [];
  const vaultRoofTrussZ = [
    HALLWAY_END_Z - 3.0,
    HALLWAY_END_Z - 8.2,
    HALLWAY_END_Z - 13.4,
    HALLWAY_END_Z - 18.6,
    HALLWAY_END_Z - 23.6,
  ];
  const roofGlowAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.45,
      roughness: 0.2,
    })
  );
  vaultRoofTrussZ.forEach((tz) => {
    // Deep transverse roof truss beam + brushed aluminum flange
    const beam = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(DB_VAULT_HALF_W * 2 - 0.6, 0.56, 0.36)),
      darkTrimMat
    );
    beam.position.set(0, DB_VAULT_CEILING_Y - 0.32, tz);
    group.add(beam);

    const flange = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(DB_VAULT_HALF_W * 2 - 0.8, 0.08, 0.48)),
      brushedSilverMat
    );
    flange.position.set(0, DB_VAULT_CEILING_Y - 0.62, tz);
    group.add(flange);

    // Subtle illuminated cyan architectural beam strip
    const glowBar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(DB_VAULT_HALF_W * 2 - 2.4, 0.04, 0.06)),
      roofGlowAccentMat
    );
    glowBar.position.set(0, DB_VAULT_CEILING_Y - 0.67, tz);
    group.add(glowBar);
  });

  // Longitudinal upper skyway I-beams & illuminated upper wall pilasters (y = 6.2..13.5m)
  for (const lx of [-8.8, -3.4, 3.4, 8.8]) {
    const lBeam = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 0.44, DB_VAULT_DEPTH - 0.8)),
      darkTrimMat
    );
    lBeam.position.set(lx, DB_VAULT_CEILING_Y - 0.28, vaultMidZ);
    group.add(lBeam);
  }
  for (const side of [-1, 1]) {
    // Upper architectural gallery catwalk ledge & safety rail
    const ledge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.95, 0.14, DB_VAULT_DEPTH - 1.2)),
      darkTrimMat
    );
    ledge.position.set(side * (DB_VAULT_HALF_W - 0.52), 7.8, vaultMidZ);
    group.add(ledge);

    const rail = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.06, 0.08, DB_VAULT_DEPTH - 1.2)),
      brushedSilverMat
    );
    rail.position.set(side * (DB_VAULT_HALF_W - 0.94), 8.75, vaultMidZ);
    group.add(rail);

    for (const tz of vaultRoofTrussZ) {
      const pilaster = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.54, DB_VAULT_CEILING_Y - 0.4, 0.64)),
        darkTrimMat
      );
      pilaster.position.set(side * (DB_VAULT_HALF_W - 0.24), DB_VAULT_CEILING_Y * 0.5, tz);
      group.add(pilaster);
    }
  }

  // 4 Recessed Load-Reactive Ceiling Exhaust Turbines mounted in the 13.6m vaulted ceiling
  const turbineBladeGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.06, 1.05));
  const turbinePositions: Array<[number, number]> = [
    [-6.2, HALLWAY_END_Z - 5.6],
    [6.2, HALLWAY_END_Z - 5.6],
    [-6.2, HALLWAY_END_Z - 16.0],
    [6.2, HALLWAY_END_Z - 16.0],
  ];
  turbinePositions.forEach(([fx, fz], idx) => {
    const housing = new THREE.Group();
    housing.position.set(fx, DB_VAULT_CEILING_Y - 0.26, fz);

    const shroud = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.42, 1.42, 0.48, 24, 1, true)),
      darkTrimMat
    );
    housing.add(shroud);

    const flange = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.44, 0.08, 8, 28)),
      brushedSilverMat
    );
    flange.rotation.x = Math.PI / 2;
    flange.position.y = -0.22;
    housing.add(flange);

    const ringMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      })
    );
    const halo = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.32, 0.055, 8, 28)), ringMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = -0.18;
    halo.userData.noMerge = true;
    housing.add(halo);

    const rotor = new THREE.Group();
    rotor.userData.noMerge = true;
    const hub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.24, 14)), brushedSilverMat);
    hub.userData.noMerge = true;
    rotor.add(hub);
    for (let b = 0; b < 7; b++) {
      const a = (b / 7) * Math.PI * 2;
      const bp = new THREE.Group();
      bp.rotation.y = a;
      const bl = new THREE.Mesh(turbineBladeGeo, darkTrimMat);
      bl.position.set(0, 0, 0.72);
      bl.rotation.z = 0.42 * (idx % 2 === 0 ? 1 : -1);
      bl.userData.noMerge = true;
      bp.add(bl);
      rotor.add(bp);
    }
    housing.add(rotor);
    group.add(housing);
    vaultRoofFans.push({ rotor, ringMat, dir: idx % 2 === 0 ? 1 : -1 });
  });

  // 4 Giant Suspended Overhead Roof Telemetry Screens hanging cleanly in the soaring roof space!
  const vaultRoofScreens: Array<{
    title: string;
    ctx: CanvasRenderingContext2D;
    tex: THREE.CanvasTexture;
    mode: 'throughput' | 'queries' | 'shards' | 'optical';
  }> = [];
  const roofScreenSpecs: Array<{
    id: string;
    title: string;
    mode: 'throughput' | 'queries' | 'shards' | 'optical';
    x: number;
    y: number;
    z: number;
    rotY: number;
    rotX: number;
    w: number;
    h: number;
  }> = [
    {
      id: 'db-roof-scr-north',
      title: 'EXASCALE CLUSTER LIVE TELEMETRY',
      mode: 'throughput',
      x: 0,
      y: 10.6,
      z: DB_VAULT_END_Z + 2.2,
      rotY: 0,
      rotX: 0.18,
      w: 10.6,
      h: 3.4,
    },
    {
      id: 'db-roof-scr-south',
      title: 'OPTICAL INGRESS & HUB ROUTING',
      mode: 'optical',
      x: 0,
      y: 10.7,
      z: HALLWAY_END_Z - 1.9,
      rotY: Math.PI,
      rotX: 0.16,
      w: 9.8,
      h: 3.1,
    },
    {
      id: 'db-roof-scr-west',
      title: 'LIVE SQL / SHARD QUERY STREAM',
      mode: 'queries',
      x: -7.8,
      y: 10.5,
      z: HALLWAY_END_Z - 11.0,
      rotY: Math.PI / 2,
      rotX: 0.22,
      w: 9.2,
      h: 3.1,
    },
    {
      id: 'db-roof-scr-east',
      title: '6-SHARD EXASCALE STORAGE MATRIX',
      mode: 'shards',
      x: 7.8,
      y: 10.5,
      z: HALLWAY_END_Z - 11.0,
      rotY: -Math.PI / 2,
      rotX: 0.22,
      w: 9.2,
      h: 3.1,
    },
  ];
  // Collected here and merged into hitProxies/screenPickables once those are declared below.
  const roofScreenMeshes: THREE.Mesh[] = [];
  roofScreenSpecs.forEach((sc) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 340;
    const ctx = canvas.getContext('2d')!;
    const tex = trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;

    const rig = new THREE.Group();
    rig.position.set(sc.x, sc.y, sc.z);
    rig.rotation.y = sc.rotY;

    // Articulated steel hanger struts from the 13.6m roof down to the screen frame
    const hangH = DB_VAULT_CEILING_Y - sc.y - sc.h * 0.5;
    for (const sx of [-sc.w * 0.34, sc.w * 0.34]) {
      const strut = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.06, 0.06, hangH + 0.3, 8)),
        brushedSilverMat
      );
      strut.position.set(sx, sc.h * 0.5 + hangH * 0.5, -0.08);
      rig.add(strut);
    }

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.x = sc.rotX;

    const bezel = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(sc.w + 0.26, sc.h + 0.26, 0.18)),
      darkTrimMat
    );
    bezel.position.z = -0.1;
    tiltGroup.add(bezel);

    const accentTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(sc.w + 0.3, 0.07, 0.22)),
      roofGlowAccentMat
    );
    accentTop.position.set(0, sc.h * 0.5 + 0.14, -0.06);
    tiltGroup.add(accentTop);

    const scrMesh = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(sc.w, sc.h)),
      trackMat(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }))
    );
    scrMesh.position.z = 0.02;
    scrMesh.name = sc.id;
    scrMesh.userData.screenTarget = 'db-cluster';
    scrMesh.userData.entityId = 'db-cluster';
    tiltGroup.add(scrMesh);
    roofScreenMeshes.push(scrMesh);

    rig.add(tiltGroup);
    group.add(rig);
    vaultRoofScreens.push({ title: sc.title, ctx, tex, mode: sc.mode });
  });

  // ============================================================================
  // 4b. MONUMENTAL SUSPENDED OVERHEAD VAULT MASTER FIBER DISTRIBUTION HUB
  //     Hangs high at y = 8.4..11.4m (keeping center cold aisle floor 100% clear!):
  //       - TOP SECTION: Connected straight UP into the 13.6m roof + receives ALL
  //         external incoming wires from South, North, West & East wall bulkheads!
  //       - BOTTOM SECTION: Fans out Main-Room-style dual-layer armored fiber-optic
  //         cables directly into ALL 6 Exascale racks, 2 rear racks, CDU & DBA desks!
  // ============================================================================
  const HUB_X = 0;
  const HUB_Z = HALLWAY_END_Z - 10.6;
  const HUB_MID_Y = 9.85;
  const HUB_TOP_Y = 11.2;
  const HUB_BOT_Y = 8.5;

  const vaultHubGroup = new THREE.Group();
  vaultHubGroup.position.set(HUB_X, HUB_MID_Y, HUB_Z);
  group.add(vaultHubGroup);

  // 4 Heavy Steel Suspension Columns anchoring the Hub structurally to the 13.6m roof!
  const hubSuspendH = DB_VAULT_CEILING_Y - HUB_TOP_Y;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const col = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14, 0.16, hubSuspendH + 0.3, 10)),
      brushedSilverMat
    );
    col.position.set(Math.sin(a) * 1.95, 1.35 + hubSuspendH * 0.5, Math.cos(a) * 1.95);
    vaultHubGroup.add(col);
  }

  // Ceiling Roof Ingress Bulkhead Manifold Plate directly above the Hub (y = 13.3m)
  const roofBulkheadPlate = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.85, 2.65, 0.52, 8)),
    darkTrimMat
  );
  roofBulkheadPlate.position.set(HUB_X, DB_VAULT_CEILING_Y - 0.26, HUB_Z);
  group.add(roofBulkheadPlate);

  // TOP Octagonal Collector Manifold (receives all roof & external outside wires!)
  const hubTopCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.55, 2.35, 0.72, 8)),
    darkTrimMat
  );
  hubTopCap.position.y = 1.2;
  vaultHubGroup.add(hubTopCap);

  const hubTopCollar = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.48, 0.14, 10, 32)),
    brushedSilverMat
  );
  hubTopCollar.rotation.x = Math.PI / 2;
  hubTopCollar.position.y = 1.46;
  vaultHubGroup.add(hubTopCollar);

  // CENTER Windowed Optical Core Chamber + Spinning Rotor inside the Hub
  const hubGlassDrum = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.78, 1.78, 1.68, 24, 1, true)),
    temperedGlassMat
  );
  hubGlassDrum.renderOrder = 3;
  hubGlassDrum.userData.noMerge = true;
  vaultHubGroup.add(hubGlassDrum);

  const vaultHubRotor = new THREE.Group();
  vaultHubRotor.userData.noMerge = true;
  const hubCoreSpindle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 1.56, 16)),
    brushedSilverMat
  );
  hubCoreSpindle.userData.noMerge = true;
  vaultHubRotor.add(hubCoreSpindle);
  const hubCoreRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.85,
      roughness: 0.15,
    })
  );
  for (const ry of [-0.45, 0, 0.45]) {
    const rMesh = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.18, 0.065, 8, 28)),
      hubCoreRingMat
    );
    rMesh.rotation.x = Math.PI / 2;
    rMesh.position.y = ry;
    rMesh.userData.noMerge = true;
    vaultHubRotor.add(rMesh);
  }
  vaultHubGroup.add(vaultHubRotor);

  // 8 Vertical Steel Guard Ribs framing the optical switching drum
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 1.85, 0.18)), darkTrimMat);
    rib.position.set(Math.sin(a) * 1.92, 0, Math.cos(a) * 1.92);
    rib.rotation.y = a;
    vaultHubGroup.add(rib);
  }

  // BOTTOM Octagonal Fanout Distribution Manifold (sends armored cables down into EVERY rack & server!)
  const hubBotCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.35, 2.68, 0.78, 8)),
    darkTrimMat
  );
  hubBotCap.position.y = -1.2;
  vaultHubGroup.add(hubBotCap);

  const hubBotCollar = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.58, 0.16, 10, 32)),
    brushedSilverMat
  );
  hubBotCollar.rotation.x = Math.PI / 2;
  hubBotCollar.position.y = -1.46;
  vaultHubGroup.add(hubBotCollar);

  // 4 External Perimeter Wall Ingress Bulkhead Junction Boxes (where ALL outside wires enter cleanly!)
  const extBulkheads = [
    { x: 0, y: 11.4, z: HALLWAY_END_Z - 0.15, w: 5.2, h: 1.1, d: 0.55 }, // South Hallway/Main Room external entry
    { x: 0, y: 11.4, z: DB_VAULT_END_Z + 0.22, w: 5.2, h: 1.1, d: 0.55 }, // North external backbone entry
    { x: -DB_VAULT_HALF_W + 0.22, y: 11.4, z: HUB_Z, w: 0.55, h: 1.1, d: 5.2 }, // West external trunk entry
    { x: DB_VAULT_HALF_W - 0.22, y: 11.4, z: HUB_Z, w: 0.55, h: 1.1, d: 5.2 }, // East external trunk entry
  ];
  extBulkheads.forEach((bh) => {
    const box = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bh.w, bh.h, bh.d)), darkTrimMat);
    box.position.set(bh.x, bh.y, bh.z);
    group.add(box);
    const trim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(bh.w + 0.08, 0.1, bh.d + 0.08)),
      roofGlowAccentMat
    );
    trim.position.set(bh.x, bh.y - bh.h * 0.5, bh.z);
    group.add(trim);
  });

  // East DBA Workstation Conduit Riser Column (so cables into the DBA bay terminate cleanly into hardware!)
  const dbaConduitCol = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.44, 6.2, 1.35)),
    darkTrimMat
  );
  dbaConduitCol.position.set(DB_VAULT_HALF_W - 0.35, 3.1, DBA_DESK_Z);
  group.add(dbaConduitCol);
  const dbaConduitCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.56, 0.22, 1.48)),
    brushedSilverMat
  );
  dbaConduitCap.position.set(DB_VAULT_HALF_W - 0.35, 6.22, DBA_DESK_Z);
  group.add(dbaConduitCap);

  // ============================================================================
  // 5. CALM, BALANCED ENTERPRISE LIGHTING RIG (Scaled for the soaring 13.6m vault!)
  // ============================================================================
  const hallPointLight = new THREE.PointLight(0xe6effa, 4.6, 18, 1.85);
  hallPointLight.position.set(0, 5.8, hallMidZ);
  group.add(hallPointLight);

  const vaultPointLights: THREE.PointLight[] = [];
  for (const [vx, vz] of [
    [0, HALLWAY_END_Z - 7.8],
    [0, HALLWAY_END_Z - 18.8],
  ]) {
    const pt = new THREE.PointLight(0xe4edf8, 9.5, 30, 1.65);
    pt.position.set(vx, DB_VAULT_CEILING_Y - 1.8, vz);
    group.add(pt);
    vaultPointLights.push(pt);
  }

  // ============================================================================
  // 6. EAST SERVICE BAY KOUZU EXASCALE DB TELEMETRY WALL (Keeps Central Corridor Pure!)
  // ============================================================================
  const signTex = trackTex(createKouzuVaultSignTexture(maxAniso));
  const eastWallGroup = new THREE.Group();
  eastWallGroup.position.set(DB_VAULT_HALF_W - 0.16, 0, DBA_DESK_Z);
  eastWallGroup.rotation.y = -Math.PI / 2;

  const signFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(7.8, 1.15, 0.2)),
    darkTrimMat
  );
  signFrame.position.set(0, 6.1, 0);
  eastWallGroup.add(signFrame);

  const signFace = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(7.55, 0.98)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: 0xffffff,
        emissiveMap: signTex,
        emissiveIntensity: 0.9,
        roughness: 0.22,
      })
    )
  );
  signFace.position.set(0, 6.1, 0.12);
  eastWallGroup.add(signFace);

  const wallScreenCanvas = document.createElement('canvas');
  wallScreenCanvas.width = 1024;
  wallScreenCanvas.height = 512;
  const wallScreenCtx = wallScreenCanvas.getContext('2d')!;
  const wallScreenTex = trackTex(new THREE.CanvasTexture(wallScreenCanvas));
  wallScreenTex.colorSpace = THREE.SRGBColorSpace;
  wallScreenTex.generateMipmaps = true;
  wallScreenTex.minFilter = THREE.LinearMipmapLinearFilter;
  wallScreenTex.magFilter = THREE.LinearFilter;
  wallScreenTex.anisotropy = maxAniso;

  const wallBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(7.8, 3.75, 0.22)),
    darkTrimMat
  );
  wallBezel.position.set(0, 3.45, 0);
  eastWallGroup.add(wallBezel);

  const wallScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: wallScreenTex,
      emissive: 0xffffff,
      emissiveMap: wallScreenTex,
      emissiveIntensity: 0.82,
      roughness: 0.14,
      metalness: 0.1,
    })
  );
  const wallScreenMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(7.52, 3.48)),
    wallScreenMat
  );
  wallScreenMesh.position.set(0, 3.45, 0.13);
  wallScreenMesh.userData.screenTarget = 'db-cluster';
  eastWallGroup.add(wallScreenMesh);

  const wallScreenHit = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(7.8, 3.85, 0.6)),
    hitProxyMat
  );
  wallScreenHit.position.set(0, 3.45, 0.25);
  wallScreenHit.userData.entityId = 'db-cluster';
  eastWallGroup.add(wallScreenHit);
  group.add(eastWallGroup);

  // ============================================================================
  // 7. WEST BAY LIQUID-COOLING CDU MANIFOLD + CLEANROOM INFRASTRUCTURE +
  //    EAST BAY 2 EXECUTIVE DBA WORKSTATIONS
  // ============================================================================
  const cduGroup = new THREE.Group();
  cduGroup.position.set(CDU_WORLD_X, 0, CDU_WORLD_Z);
  cduGroup.rotation.y = Math.PI / 2;

  // Stainless containment drip-pan floor grating beneath CDU
  const cduDripGrate = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.4, 2.3)),
    floorGrateMat
  );
  cduDripGrate.rotation.x = -Math.PI / 2;
  cduDripGrate.position.set(0, 0.038, 0.15);
  cduGroup.add(cduDripGrate);

  const cduBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.0, 0.28, 1.8)),
    darkTrimMat
  );
  cduBase.position.y = 0.14;
  cduGroup.add(cduBase);

  const cduBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.75, 3.05, 1.52)),
    obsidianCabinetMat
  );
  cduBody.position.y = 1.8;
  cduBody.castShadow = !isSoftwareGl;
  cduBody.receiveShadow = true;
  cduGroup.add(cduBody);

  const cduHeader = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.92, 0.3, 1.68)),
    brushedSilverMat
  );
  cduHeader.position.y = 3.45;
  cduGroup.add(cduHeader);

  // Live CDU Thermal & Hydraulic Telemetry Monitor embedded in center front bay
  const cduScreenCanvas = document.createElement('canvas');
  cduScreenCanvas.width = 512;
  cduScreenCanvas.height = 256;
  const cduScreenCtx = cduScreenCanvas.getContext('2d')!;
  const cduScreenTex = trackTex(new THREE.CanvasTexture(cduScreenCanvas));
  cduScreenTex.colorSpace = THREE.SRGBColorSpace;
  cduScreenTex.anisotropy = maxAniso;

  const cduMonitorBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.06, 0.6, 0.08)),
    darkTrimMat
  );
  cduMonitorBezel.position.set(0, 2.48, 0.78);
  cduGroup.add(cduMonitorBezel);

  const cduMonitorFace = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.96, 0.5)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: cduScreenTex,
        emissive: 0xffffff,
        emissiveMap: cduScreenTex,
        emissiveIntensity: 0.9,
        roughness: 0.18,
      })
    )
  );
  cduMonitorFace.position.set(0, 2.48, 0.83);
  cduMonitorFace.userData.noMerge = true;
  cduGroup.add(cduMonitorFace);

  // Dual recessed spinning stainless pump impellers behind smoked sight-glass ports
  const cduPumpRotors: THREE.Group[] = [];
  for (const px of [-0.26, 0.26]) {
    const pumpRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.19, 0.032, 10, 20)),
      brushedSilverMat
    );
    pumpRing.position.set(px, 1.24, 0.78);
    cduGroup.add(pumpRing);

    const pumpWell = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 16)),
      darkTrimMat
    );
    pumpWell.rotation.x = Math.PI / 2;
    pumpWell.position.set(px, 1.24, 0.75);
    cduGroup.add(pumpWell);

    const impeller = new THREE.Group();
    impeller.position.set(px, 1.24, 0.79);
    const hub = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10)),
      brassMat
    );
    hub.rotation.x = Math.PI / 2;
    hub.userData.noMerge = true;
    impeller.add(hub);
    for (let b = 0; b < 5; b++) {
      const ang = (b / 5) * Math.PI * 2;
      const vane = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, 0.035, 0.025)),
        brushedSilverMat
      );
      vane.position.set(Math.cos(ang) * 0.08, Math.sin(ang) * 0.08, 0);
      vane.rotation.z = ang + 0.35;
      vane.userData.noMerge = true;
      impeller.add(vane);
    }
    cduGroup.add(impeller);
    cduPumpRotors.push(impeller);

    const sightGlass = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.18, 18)),
      temperedGlassMat
    );
    sightGlass.position.set(px, 1.24, 0.825);
    sightGlass.renderOrder = 2;
    cduGroup.add(sightGlass);
  }

  // Stainless top fiber-telemetry gland collar on CDU
  for (const gx of [-0.45, 0.45]) {
    const gland = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 12)),
      brushedSilverMat
    );
    gland.position.set(gx, 3.68, 0);
    cduGroup.add(gland);
  }

  for (const [vx, pMat] of [
    [-0.86, coldPipeMat],
    [0.86, hotPipeMat],
  ] as Array<[number, THREE.Material]>) {
    const vessel = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 2.38, 18)),
      brushedSilverMat
    );
    vessel.position.set(vx, 1.72, 0.56);
    cduGroup.add(vessel);

    const collar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.4, 0.4, 0.22, 18)),
      pMat
    );
    collar.position.set(vx, 2.6, 0.56);
    cduGroup.add(collar);

    // Yellow industrial shutoff handwheel valve + brass pressure gauge on each accumulator
    const valveStem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 8)),
      brassMat
    );
    valveStem.rotation.x = Math.PI / 2;
    valveStem.position.set(vx, 1.56, 0.96);
    cduGroup.add(valveStem);

    const valveWheel = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.14, 0.025, 8, 16)),
      valveYellowMat
    );
    valveWheel.position.set(vx, 1.56, 1.05);
    cduGroup.add(valveWheel);

    const gaugeDial = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 14)),
      brassMat
    );
    gaugeDial.rotation.x = Math.PI / 2;
    gaugeDial.position.set(vx, 2.18, 0.94);
    cduGroup.add(gaugeDial);

    const gaugeFace = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.082, 14)),
      mugCeramicMat
    );
    gaugeFace.position.set(vx, 2.18, 0.972);
    cduGroup.add(gaugeFace);
  }
  group.add(cduGroup);

  // West Wall Cleanroom Infrastructure #1: FM-200 Clean-Agent Fire Suppression Cylinder Manifold
  const fm200Group = new THREE.Group();
  fm200Group.position.set(-DB_VAULT_HALF_W + 0.56, 0, HALLWAY_END_Z - 7.8);
  fm200Group.rotation.y = Math.PI / 2;

  const fmPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.8, 0.18, 0.86)),
    darkTrimMat
  );
  fmPlinth.position.set(0, 0.09, 0);
  fm200Group.add(fmPlinth);

  const fmHeader = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 3.6, 12)),
    brassMat
  );
  fmHeader.rotation.z = Math.PI / 2;
  fmHeader.position.set(0, 2.72, -0.05);
  fm200Group.add(fmHeader);

  // Vertical clean-agent discharge riser rising to ceiling plenum
  const fmRiser = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.065, 0.065, DB_VAULT_CEILING_Y - 2.72, 10)),
    fireRedMat
  );
  fmRiser.position.set(1.75, 2.72 + (DB_VAULT_CEILING_Y - 2.72) * 0.5, -0.05);
  fm200Group.add(fmRiser);

  for (let c = 0; c < 6; c++) {
    const cx = -1.4 + c * 0.56;
    const tank = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.19, 0.19, 1.92, 14)),
      fireRedMat
    );
    tank.position.set(cx, 1.14, 0);
    fm200Group.add(tank);

    const dome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.19, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)),
      fireRedMat
    );
    dome.position.set(cx, 2.1, 0);
    fm200Group.add(dome);

    const valve = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.045, 0.06, 0.44, 10)),
      brassMat
    );
    valve.position.set(cx, 2.46, 0);
    fm200Group.add(valve);
  }
  for (const strapY of [0.85, 1.68]) {
    const strap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.65, 0.08, 0.06)),
      brushedSilverMat
    );
    strap.position.set(0, strapY, 0.21);
    fm200Group.add(strap);
  }
  group.add(fm200Group);

  // West Wall Cleanroom Infrastructure #2: Tier-IV Dual Redundant Power Distribution Unit (PDU) Cabinets
  const pduGroup = new THREE.Group();
  pduGroup.position.set(-DB_VAULT_HALF_W + 0.72, 0, HALLWAY_END_Z - 13.4);
  pduGroup.rotation.y = Math.PI / 2;

  for (const px of [-1.05, 1.05]) {
    const pduCab = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.85, 3.65, 1.15)),
      obsidianCabinetMat
    );
    pduCab.position.set(px, 1.825, 0);
    pduCab.castShadow = !isSoftwareGl;
    pduGroup.add(pduCab);

    const pduTrim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.9, 0.16, 1.2)),
      brushedSilverMat
    );
    pduTrim.position.set(px, 3.68, 0);
    pduGroup.add(pduTrim);

    // High-voltage breaker rotary switch + cyan telemetry bar
    const breakerPlate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.55, 0.72, 0.06)),
      brushedSilverMat
    );
    breakerPlate.position.set(px - 0.42, 2.15, 0.59);
    pduGroup.add(breakerPlate);

    const rotaryKnob = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.24, 0.08)),
      fireRedMat
    );
    rotaryKnob.position.set(px - 0.42, 2.15, 0.64);
    rotaryKnob.rotation.z = Math.PI / 4;
    pduGroup.add(rotaryKnob);

    const pduLed = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.4, 0.06, 0.04)),
      floorGuideCyanMat
    );
    pduLed.position.set(px, 3.35, 0.59);
    pduGroup.add(pduLed);

    // Twin copper busway power risers climbing cleanly into ceiling plenum
    for (const bx of [-0.32, 0.32]) {
      const busRiser = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, DB_VAULT_CEILING_Y - 3.72, 0.12)),
        copperBusMat
      );
      busRiser.position.set(px + bx, 3.72 + (DB_VAULT_CEILING_Y - 3.72) * 0.5, -0.15);
      pduGroup.add(busRiser);
    }
  }
  group.add(pduGroup);

  const dbaSeatAnchors: Array<{ x: number; z: number; facingY: number; gender: 'male' | 'female' }> = [];
  const deskPcRgbMats: THREE.MeshStandardMaterial[] = [];

  [-2.1, 2.1].forEach((dz, idx) => {
    const deskGroup = new THREE.Group();
    deskGroup.position.set(DBA_DESK_X, 0, DBA_DESK_Z + dz);
    deskGroup.rotation.y = -Math.PI / 2;

    const deskTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.8, 0.1, 1.35)),
      obsidianCabinetMat
    );
    deskTop.position.y = 1.52;
    deskTop.castShadow = !isSoftwareGl;
    deskGroup.add(deskTop);

    const deskEdgeTrim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.84, 0.04, 1.39)),
      brushedSilverMat
    );
    deskEdgeTrim.position.y = 1.48;
    deskGroup.add(deskEdgeTrim);

    for (const lx of [-1.2, 1.2]) {
      const leg = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.12, 1.48, 1.05)),
        brushedSilverMat
      );
      leg.position.set(lx, 0.74, 0);
      deskGroup.add(leg);
    }

    // Dark leather desk mat, backlit mechanical keyboard, wireless mouse & coffee mug
    const deskPad = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.36, 0.015, 0.52)),
      deskMatLeather
    );
    deskPad.position.set(0, 1.578, 0.24);
    deskGroup.add(deskPad);

    const kbBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.76, 0.032, 0.24)),
      darkTrimMat
    );
    kbBase.position.set(-0.08, 1.598, 0.24);
    deskGroup.add(kbBase);

    const kbGlow = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.68, 0.012, 0.16)),
      floorGuideCyanMat
    );
    kbGlow.position.set(-0.08, 1.616, 0.24);
    deskGroup.add(kbGlow);

    const mouse = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.11, 0.03, 0.16)),
      brushedSilverMat
    );
    mouse.position.set(0.46, 1.596, 0.26);
    deskGroup.add(mouse);

    const mug = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.055, 0.05, 0.13, 12)),
      mugCeramicMat
    );
    mug.position.set(idx === 0 ? 0.86 : -0.86, 1.635, 0.34);
    deskGroup.add(mug);

    for (let m = -1; m <= 1; m++) {
      const monStand = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.38, 0.06)),
        brushedSilverMat
      );
      monStand.position.set(m * 0.84, 1.74, -0.37 + Math.abs(m) * 0.08);
      deskGroup.add(monStand);

      const mon = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.82, 0.52, 0.045)),
        darkTrimMat
      );
      mon.position.set(m * 0.84, 2.02, -0.34 + Math.abs(m) * 0.08);
      mon.rotation.y = m * -0.25;
      deskGroup.add(mon);

      const scr = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(0.76, 0.45)),
        wallScreenMat
      );
      scr.position.set(m * 0.84, 2.02, -0.31 + Math.abs(m) * 0.08);
      scr.rotation.y = m * -0.25;
      scr.userData.screenTarget = 'db-cluster';
      deskGroup.add(scr);
    }

    const pcTower = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.4, 0.94, 0.8)),
      obsidianCabinetMat
    );
    pcTower.position.set(idx === 0 ? -1.16 : 1.16, 2.02, 0.04);
    deskGroup.add(pcTower);

    const pcRgbMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.7,
        roughness: 0.2,
      })
    );
    deskPcRgbMats.push(pcRgbMat);
    const pcStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.05, 0.8, 0.05)),
      pcRgbMat
    );
    pcStrip.position.set(idx === 0 ? -1.16 : 1.16, 2.02, 0.45);
    deskGroup.add(pcStrip);

    // Ergonomic executive task chair with 5-star base & armrests positioned properly in front of desk
    const chair = new THREE.Group();
    chair.position.set(0, 0, 1.24);
    const seat = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.92, 0.14, 0.9)),
      darkTrimMat
    );
    seat.position.y = 0.98;
    chair.add(seat);
    const stem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.07, 0.11, 0.86, 10)),
      brushedSilverMat
    );
    stem.position.y = 0.5;
    chair.add(stem);
    for (let legIdx = 0; legIdx < 5; legIdx++) {
      const ang = (legIdx / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.06, 0.5)),
        brushedSilverMat
      );
      spoke.position.set(Math.sin(ang) * 0.25, 0.1, Math.cos(ang) * 0.25);
      spoke.rotation.y = ang;
      chair.add(spoke);
    }
    for (const ax of [-0.48, 0.48]) {
      const arm = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.06, 0.52)),
        darkTrimMat
      );
      arm.position.set(ax, 1.32, 0.05);
      chair.add(arm);
    }
    const back = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.86, 1.24, 0.12)),
      darkTrimMat
    );
    back.position.set(0, 1.64, 0.4);
    chair.add(back);
    deskGroup.add(chair);

    dbaSeatAnchors.push({
      x: DBA_DESK_X - 1.24,
      z: DBA_DESK_Z + dz,
      facingY: Math.PI / 2,
      gender: idx === 0 ? 'female' : 'male',
    });

    group.add(deskGroup);
  });

  // ============================================================================
  // 8. PHOTOREALISTIC 42U GLASS-DOOR ENTERPRISE EXASCALE SERVER CORRIDOR
  //    Continuous sleek black glass-door cabinets with curved silver top/bottom
  //    door arches, recessed 42U cobalt-blue internal blades, silver mid-rack
  //    patch bars, chrome swing handles, and bolted roof cable glands!
  // ============================================================================
  const singleBayW = RACK_BANK_WIDTH_Z * 0.5 - 0.03; // ~2.52m wide per 42U cabinet
  const curvedArchGeo = trackGeo(createCurvedDoorArchGeometry(singleBayW - 0.34, 0.24, 0.04));
  const handleBarGeo = trackGeo(new THREE.BoxGeometry(0.065, 0.42, 0.075));
  const patchBarGeo = trackGeo(new THREE.BoxGeometry(singleBayW - 0.42, 0.22, 0.14));
  const dRingGeo = trackGeo(new THREE.TorusGeometry(0.065, 0.016, 6, 12));
  const doorRailVertGeo = trackGeo(new THREE.BoxGeometry(0.16, RACK_HEIGHT_Y - 0.34, 0.08));
  const doorRailHorizGeo = trackGeo(new THREE.BoxGeometry(singleBayW - 0.08, 0.18, 0.095));
  const glassPaneGeo = trackGeo(new THREE.PlaneGeometry(singleBayW - 0.36, RACK_HEIGHT_Y - 0.68));
  const bladeFaceGeo = trackGeo(new THREE.PlaneGeometry(singleBayW - 0.32, RACK_HEIGHT_Y - 0.62));
  const cabBodyGeo = trackGeo(new THREE.BoxGeometry(singleBayW - 0.02, RACK_HEIGHT_Y - 0.24, RACK_DEPTH_X - 0.26));
  const cabPlinthGeo = trackGeo(new THREE.BoxGeometry(singleBayW, 0.22, RACK_DEPTH_X));
  const cabTopCapGeo = trackGeo(new THREE.BoxGeometry(singleBayW, 0.22, RACK_DEPTH_X));

  const buildSingle42uCabinet = (
    rackGlowMat: THREE.MeshStandardMaterial,
    includeHandlesOnRight: boolean
  ): THREE.Group => {
    const cab = new THREE.Group();

    // Floor plinth + main anodized matte-black steel enclosure
    const plinth = new THREE.Mesh(cabPlinthGeo, darkTrimMat);
    plinth.position.y = 0.11;
    cab.add(plinth);

    const body = new THREE.Mesh(cabBodyGeo, obsidianCabinetMat);
    body.position.set(0, 0.22 + (RACK_HEIGHT_Y - 0.24) * 0.5, -0.16);
    body.castShadow = !isSoftwareGl;
    body.receiveShadow = true;
    cab.add(body);

    const topCap = new THREE.Mesh(cabTopCapGeo, obsidianCabinetMat);
    topCap.position.set(0, RACK_HEIGHT_Y - 0.11, 0);
    cab.add(topCap);

    // Recessed High-DPI 42U Server Blade & Cobalt-Blue Glow Faceplate (cleanly clear of body -> zero Z-fighting!)
    const faceZ = RACK_DEPTH_X * 0.5 - 0.21;
    const bladeFace = new THREE.Mesh(bladeFaceGeo, rackGlowMat);
    bladeFace.position.set(0, RACK_HEIGHT_Y * 0.5, faceZ);
    cab.add(bladeFace);

    // Physical 3D Brushed-Silver Mid-Rack Horizontal Switch & Cable Management Bar (Signature Reference Detail!)
    const midPatchY = RACK_HEIGHT_Y * 0.48;
    const patchBar = new THREE.Mesh(patchBarGeo, brushedSilverMat);
    patchBar.position.set(0, midPatchY, faceZ + 0.07);
    cab.add(patchBar);

    for (let d = -2; d <= 2; d++) {
      const ring = new THREE.Mesh(dRingGeo, brushedSilverMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(d * 0.42, midPatchY, faceZ + 0.15);
      cab.add(ring);
    }

    // Beveled Obsidian Door Frame enclosing Smoked Tempered Glass (distinct Z depths -> zero corner Z-fighting!)
    const doorZ = RACK_DEPTH_X * 0.5 - 0.02;
    const halfDoorW = singleBayW * 0.5 - 0.1;
    for (const sx of [-halfDoorW, halfDoorW]) {
      const vRail = new THREE.Mesh(doorRailVertGeo, obsidianCabinetMat);
      vRail.position.set(sx, RACK_HEIGHT_Y * 0.5, doorZ);
      cab.add(vRail);
    }
    for (const sy of [0.24, RACK_HEIGHT_Y - 0.24]) {
      const hRail = new THREE.Mesh(doorRailHorizGeo, obsidianCabinetMat);
      hRail.position.set(0, sy, doorZ);
      cab.add(hRail);
    }

    // Signature Curved Brushed-Silver Arch Trim at Top & Bottom of Glass Door!
    const topArch = new THREE.Mesh(curvedArchGeo, brushedSilverMat);
    topArch.rotation.z = Math.PI;
    topArch.position.set(0, RACK_HEIGHT_Y - 0.34, doorZ + 0.05);
    cab.add(topArch);

    const botArch = new THREE.Mesh(curvedArchGeo, brushedSilverMat);
    botArch.position.set(0, 0.34, doorZ + 0.05);
    cab.add(botArch);

    // Smoked Reflective Tempered Glass Front Door Pane
    const glass = new THREE.Mesh(glassPaneGeo, temperedGlassMat);
    glass.position.set(0, RACK_HEIGHT_Y * 0.5, doorZ + 0.02);
    glass.renderOrder = 2;
    cab.add(glass);

    // Machined Chrome Vertical Locking Swing-Handle on door edge
    const handleX = includeHandlesOnRight ? halfDoorW : -halfDoorW;
    const handleRecess = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.11, 0.5, 0.05)),
      darkTrimMat
    );
    handleRecess.position.set(handleX, RACK_HEIGHT_Y * 0.5, doorZ + 0.06);
    cab.add(handleRecess);

    const handle = new THREE.Mesh(handleBarGeo, brushedSilverMat);
    handle.position.set(handleX, RACK_HEIGHT_Y * 0.5, doorZ + 0.1);
    cab.add(handle);

    // Rear Liquid-Cooling Quick-Disconnect Vertical Manifold Pipes (Blue Supply + Red Return)
    for (const [rx, pMat] of [
      [-0.62, coldPipeMat],
      [0.62, hotPipeMat],
    ] as Array<[number, THREE.Material]>) {
      const riser = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.065, 0.065, RACK_HEIGHT_Y + 0.38, 10)),
        pMat
      );
      riser.position.set(rx, (RACK_HEIGHT_Y + 0.38) * 0.5, -RACK_DEPTH_X * 0.5 + 0.06);
      cab.add(riser);

      const qdCoupler = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.14, 10)),
        brushedSilverMat
      );
      qdCoupler.position.set(rx, RACK_HEIGHT_Y + 0.06, -RACK_DEPTH_X * 0.5 + 0.06);
      cab.add(qdCoupler);
    }

    return cab;
  };

  const banks: ExascaleBankHandle[] = [];
  const hitProxies: THREE.Mesh[] = [wallScreenHit, ...roofScreenMeshes];
  const screenPickables: THREE.Mesh[] = [wallScreenMesh, ...roofScreenMeshes];

  DB_SHARD_BANKS.forEach((cfg) => {
    const bankGroup = new THREE.Group();
    bankGroup.position.set(cfg.x, 0, cfg.z);
    // Local +Z faces inward toward central glossy cold aisle
    bankGroup.rotation.y = cfg.facingSign === 1 ? Math.PI / 2 : -Math.PI / 2;

    // Grounded soft contact shadow under entire paired 42U bank
    const shadow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(RACK_BANK_WIDTH_Z + 0.8, RACK_DEPTH_X + 1.0)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.contactShadow,
          transparent: true,
          depthWrite: false,
          opacity: 0.42,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      )
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.034;
    bankGroup.add(shadow);

    // Per-shard emissive material so high-load or degraded shards subtly shift glow intensity
    const rackGlowMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: rackFaceSet.albedo,
        emissive: 0xffffff,
        emissiveMap: rackFaceSet.emissive,
        emissiveIntensity: 1.25,
        bumpMap: rackFaceSet.bump,
        bumpScale: 0.04,
        roughness: 0.35,
        metalness: 0.58,
      })
    );

    // Mount 2 continuous side-by-side 42U Glass-Door Cabinets forming a seamless wall of enterprise servers!
    for (let sub = 0; sub < 2; sub++) {
      const subX = (sub === 0 ? -0.5 : 0.5) * (singleBayW + 0.03);
      const cab = buildSingle42uCabinet(rackGlowMat, sub === 1);
      cab.position.x = subX;
      bankGroup.add(cab);
    }

    // Bolted Top Roof Chimney Cable Gland centered on top of the bank (exact fiber trunk termination socket!)
    const roofCollar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.76, 0.24, 0.72)),
      darkTrimMat
    );
    roofCollar.position.set(0, RACK_HEIGHT_Y + 0.1, 0);
    bankGroup.add(roofCollar);

    const glandSleeve = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 0.22, 12)),
      brushedSilverMat
    );
    glandSleeve.position.set(0, RACK_HEIGHT_Y + 0.2, 0);
    bankGroup.add(glandSleeve);

    // 4 Combed vertical fiber patch bundles dropping from the overhead ladder tray into each 42U roof manifold
    const dropSpanH = Math.max(0.35, VAULT_RACEWAY_Y - (RACK_HEIGHT_Y + 0.14));
    for (const [dx, dz, cMat] of [
      [-0.24, -0.18, cableBlueMat],
      [-0.08, -0.18, cableCyanMat],
      [0.08, -0.18, cableBlueMat],
      [0.24, -0.18, cableDarkMat],
    ] as Array<[number, number, THREE.Material]>) {
      const dropBundle = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.036, 0.036, dropSpanH, 8)),
        cMat
      );
      dropBundle.position.set(dx, RACK_HEIGHT_Y + 0.14 + dropSpanH * 0.5, dz);
      bankGroup.add(dropBundle);

      const ferrule = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.052, 0.058, 0.1, 8)),
        brushedSilverMat
      );
      ferrule.position.set(dx, RACK_HEIGHT_Y + 0.19, dz);
      bankGroup.add(ferrule);
    }

    // Dual Recessed Top-Mounted Load-Reactive RGB Exhaust Fans flanking the central cable gland
    const fanRingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 1.65,
        roughness: 0.22,
      })
    );
    const fanRotors: THREE.Group[] = [];
    for (const fx of [-1.28, 1.28]) {
      const fanHousing = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.56, 0.6, 0.18, 20)),
        darkTrimMat
      );
      fanHousing.position.set(fx, RACK_HEIGHT_Y + 0.09, -0.05);
      bankGroup.add(fanHousing);

      const fanRing = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.52, 0.045, 10, 24)),
        fanRingMat
      );
      fanRing.rotation.x = Math.PI / 2;
      fanRing.position.set(fx, RACK_HEIGHT_Y + 0.18, -0.05);
      fanRing.userData.noMerge = true;
      bankGroup.add(fanRing);

      const rotor = new THREE.Group();
      rotor.position.set(fx, RACK_HEIGHT_Y + 0.14, -0.05);
      const hub = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12)),
        brushedSilverMat
      );
      hub.userData.noMerge = true;
      rotor.add(hub);
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2;
        const blade = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.38, 0.025, 0.12)),
          obsidianCabinetMat
        );
        blade.position.set(Math.cos(ang) * 0.24, 0, Math.sin(ang) * 0.24);
        blade.rotation.y = -ang;
        blade.rotation.x = 0.28;
        blade.userData.noMerge = true;
        rotor.add(blade);
      }
      bankGroup.add(rotor);
      fanRotors.push(rotor);
    }

    // Sleek Flush Upper-Header OLED Diagnostic Strip (512x256 POT -> click opens shard monitor without blocking glass doors!)
    const oledCanvas = document.createElement('canvas');
    oledCanvas.width = 512;
    oledCanvas.height = 256;
    const oledCtx = oledCanvas.getContext('2d')!;
    const oledTex = trackTex(new THREE.CanvasTexture(oledCanvas));
    oledTex.colorSpace = THREE.SRGBColorSpace;
    oledTex.generateMipmaps = true;
    oledTex.minFilter = THREE.LinearMipmapLinearFilter;
    oledTex.magFilter = THREE.LinearFilter;
    oledTex.anisotropy = maxAniso;

    const headerPod = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.96, 0.94, 0.24)),
      darkTrimMat
    );
    headerPod.position.set(0, RACK_HEIGHT_Y + 0.44, RACK_DEPTH_X * 0.5 - 0.1);
    bankGroup.add(headerPod);

    const oledMesh = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.82, 0.84)),
      trackMat(
        new THREE.MeshStandardMaterial({
          map: oledTex,
          emissive: 0xffffff,
          emissiveMap: oledTex,
          emissiveIntensity: 0.95,
          roughness: 0.14,
        })
      )
    );
    oledMesh.position.set(0, RACK_HEIGHT_Y + 0.44, RACK_DEPTH_X * 0.5 + 0.03);
    oledMesh.userData.screenTarget = cfg.id;
    bankGroup.add(oledMesh);
    screenPickables.push(oledMesh);

    // Subtle thin vertical status LED strip tucked between the twin 42U doors
    const statusBarMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.85,
        roughness: 0.2,
      })
    );
    const centerLedStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.035, RACK_HEIGHT_Y - 0.5, 0.05)),
      statusBarMat
    );
    centerLedStrip.position.set(0, RACK_HEIGHT_Y * 0.5, RACK_DEPTH_X * 0.5 + 0.01);
    bankGroup.add(centerLedStrip);

    // Suspended Ceiling Aisle Plaque ('A1', 'A2', 'A3', 'B1', 'B2', 'B3') hanging cleanly above the aisle edge!
    const signTexAisle = trackTex(createAisleSignTexture(cfg.aisleLabel, maxAniso));
    const plaqueMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: signTexAisle,
        emissive: 0xffffff,
        emissiveMap: signTexAisle,
        emissiveIntensity: 0.4,
        roughness: 0.3,
      })
    );
    const plaqueGroup = new THREE.Group();
    plaqueGroup.position.set(
      cfg.x + cfg.facingSign * (RACK_DEPTH_X * 0.5 + 0.58),
      DB_VAULT_CEILING_Y - 0.62,
      cfg.z
    );
    const plaqueBox = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.56, 0.26, 0.05)),
      darkTrimMat
    );
    plaqueGroup.add(plaqueBox);
    for (const faceDir of [1, -1]) {
      const pFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.5, 0.22)), plaqueMat);
      pFace.position.z = faceDir * 0.03;
      if (faceDir < 0) pFace.rotation.y = Math.PI;
      plaqueGroup.add(pFace);
    }
    for (const sx of [-0.18, 0.18]) {
      const stem = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.52, 6)),
        brushedSilverMat
      );
      stem.position.set(sx, 0.36, 0);
      plaqueGroup.add(stem);
    }
    group.add(plaqueGroup);

    // Clickable hit proxy covering the entire 2-cabinet shard bank
    const hitProxy = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(RACK_BANK_WIDTH_Z, RACK_HEIGHT_Y + 0.9, RACK_DEPTH_X + 0.2)),
      hitProxyMat
    );
    hitProxy.position.set(0, (RACK_HEIGHT_Y + 0.9) * 0.5, 0);
    hitProxy.userData.entityId = cfg.id;
    bankGroup.add(hitProxy);
    hitProxies.push(hitProxy);

    group.add(bankGroup);

    banks.push({
      shardId: cfg.id,
      worldPos: new THREE.Vector3(cfg.x, 0, cfg.z),
      facingSign: cfg.facingSign,
      statusBarMat,
      rackGlowMat,
      fanRingMat,
      fanRotors,
      screenCtx: oledCtx,
      screenTex: oledTex,
      hitProxy,
      screenMesh: oledMesh,
    });
  });

  // Secondary Outer Cold-Storage Rows (visible down the side corridors like the background server banks in the photo!)
  const auxRackMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rackFaceSet.albedo,
      emissive: 0xffffff,
      emissiveMap: rackFaceSet.emissive,
      emissiveIntensity: 0.95,
      bumpMap: rackFaceSet.bump,
      bumpScale: 0.04,
      roughness: 0.36,
      metalness: 0.56,
    })
  );
  SECONDARY_RACK_ROWS.forEach((row) => {
    for (const zOff of [-1.28, 1.28]) {
      const auxCab = buildSingle42uCabinet(auxRackMat, zOff > 0);
      auxCab.position.set(row.x, 0, row.z + zOff);
      auxCab.rotation.y = row.facingSign === 1 ? Math.PI / 2 : -Math.PI / 2;
      group.add(auxCab);
    }
    // Bolted roof gland chimney on each secondary rear rack row to receive hub armored cables cleanly!
    const auxCollar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.15, 0.24, 2.2)),
      darkTrimMat
    );
    auxCollar.position.set(row.x, RACK_HEIGHT_Y + 0.12, row.z);
    group.add(auxCollar);
    const auxSleeve = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.32, 0.38, 0.24, 14)),
      brushedSilverMat
    );
    auxSleeve.position.set(row.x, RACK_HEIGHT_Y + 0.28, row.z);
    group.add(auxSleeve);
  });

  // ============================================================================
  // 9. DB VAULT RACK-TOP OVERHEAD LADDER TRAYS & REAR LIQUID-COOLING HEADERS
  //    Keeps the central white acoustic ceiling 100% pure & uncluttered while
  //    clamping every single fiber trunk & cooling pipe physically in place!
  // ============================================================================
  // South Entrance Transverse Plenum Busway splitting left & right over the rack tops
  addLateralBranchTray(
    -AISLE_RACK_CENTER_X - 0.55,
    AISLE_RACK_CENTER_X + 0.55,
    VAULT_RACEWAY_Y - 0.04,
    HALLWAY_END_Z - 0.72,
    DB_VAULT_CEILING_Y
  );

  // Twin Left & Right Rack-Top Overhead Steel Cable Ladder Trays running straight over the 42U roofs!
  for (const side of [-1, 1]) {
    addCableLadderSegment(
      side * AISLE_RACK_CENTER_X,
      VAULT_RACEWAY_Y - 0.04,
      HALLWAY_END_Z - 0.7,
      HALLWAY_END_Z - 17.8,
      1.35,
      DB_VAULT_CEILING_Y,
      1.05
    );
  }
  // West Bay CDU Feeder Tray branching cleanly from the West Rack-Top Tray into the CDU
  addLateralBranchTray(
    -AISLE_RACK_CENTER_X - 0.5,
    CDU_WORLD_X,
    VAULT_RACEWAY_Y + 0.1,
    CDU_WORLD_Z,
    DB_VAULT_CEILING_Y
  );

  // Rear Overhead Chilled Supply (Blue) & Warm Return (Red) Coolant Headers behind the rack rows!
  for (const side of [-1, 1]) {
    const pipeBackX = side * (AISLE_RACK_CENTER_X + RACK_DEPTH_X * 0.5 - 0.06);
    for (const [yOff, pMat] of [
      [RACK_HEIGHT_Y + 0.34, coldPipeMat],
      [RACK_HEIGHT_Y + 0.64, hotPipeMat],
    ] as Array<[number, THREE.Material]>) {
      // Main longitudinal header pipe running along the rear hot aisle of the rack row
      const headerLen = 19.2;
      const headerMidZ = HALLWAY_END_Z - 10.6;
      const headerPipe = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.11, 0.11, headerLen, 12)),
        pMat
      );
      headerPipe.rotation.x = Math.PI / 2;
      headerPipe.position.set(pipeBackX, yOff, headerMidZ);
      group.add(headerPipe);

      // Transverse South Header pipe tying Hallway cooling mains seamlessly to West & East rack rear headers
      const bridgeLen = Math.abs(pipeBackX) - 2.02;
      const bridgePipe = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.11, 0.11, bridgeLen, 10)),
        pMat
      );
      bridgePipe.rotation.z = Math.PI / 2;
      bridgePipe.position.set(side * (2.02 + bridgeLen * 0.5), yOff, HALLWAY_END_Z - 0.95);
      group.add(bridgePipe);
    }
  }

  // West Bay CDU Supply & Return Manifold Drop connecting directly from West Rear Header into CDU vessels
  for (const [yOff, zOff, pMat] of [
    [RACK_HEIGHT_Y + 0.34, -0.74, coldPipeMat],
    [RACK_HEIGHT_Y + 0.64, 0.74, hotPipeMat],
  ] as Array<[number, number, THREE.Material]>) {
    const westBackX = -(AISLE_RACK_CENTER_X + RACK_DEPTH_X * 0.5 - 0.06);
    const spanX = Math.abs(CDU_WORLD_X - westBackX);
    const cduRun = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.11, spanX, 10)),
      pMat
    );
    cduRun.rotation.z = Math.PI / 2;
    cduRun.position.set((westBackX + CDU_WORLD_X) * 0.5, yOff, CDU_WORLD_Z + zOff);
    group.add(cduRun);

    const cduDropH = yOff - 3.45;
    const cduDrop = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.1, 0.1, cduDropH, 10)),
      pMat
    );
    cduDrop.position.set(CDU_WORLD_X, 3.45 + cduDropH * 0.5, CDU_WORLD_Z + zOff);
    group.add(cduDrop);
  }

  // ============================================================================
  // 10. MAIN-ROOM-GRADE DUAL-LAYER ARMORED FIBER-OPTIC CABLE NETWORK
  //     Every wire in the Vault uses the Main Room's braided armor + 3 glowing
  //     inner fiber cores!
  //       (A) 24 Roof-to-Hub Top Drops (connecting the top part to the 13.6m roof)
  //       (B) 24 External Outside-to-Hub Top Feeders (from all 4 outer bulkheads INTO the hub)
  //       (C) 56 Hub-Bottom-to-Racks/Servers Catenary Drops (from bottom collar into EVERY rack!)
  //       (D) 8 Inter-Room Structured Hallway-to-Vault Trunks (upgraded to armored fiber!)
  // ============================================================================
  const interRoomCurves: THREE.CatmullRomCurve3[] = [];
  const vaultArmoredSpecs: ArmoredFiberCableSpec[] = [];

  // (D) Structured Inter-Room Shard & CDU Trunks (also drives optical pulses!)
  DB_SHARD_BANKS.forEach((bank, idx) => {
    const rawPts = buildStructuredShardTrunkPoints(bank, TRUNK_LATERAL_SLOTS[idx]);
    const vecPts = rawPts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(vecPts, false, 'centripetal', 0.12);
    interRoomCurves.push(curve);
    vaultArmoredSpecs.push({
      curve,
      radius: 0.064,
      fiberColor: idx % 2 === 0 ? 0x38bdf8 : 0x22d3ee,
      segments: 52,
      twistTurns: 6.5,
      pulseSpeed: 0.95 + (idx % 3) * 0.15,
      dir: 1,
      phase: idx * 0.31,
    });
  });

  for (const [ci, slotX] of ([-0.32, 0.32] as const).entries()) {
    const rawPts = buildStructuredCduTrunkPoints(slotX);
    const vecPts = rawPts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const cduCurve = new THREE.CatmullRomCurve3(vecPts, false, 'centripetal', 0.12);
    interRoomCurves.push(cduCurve);
    vaultArmoredSpecs.push({
      curve: cduCurve,
      radius: 0.056,
      fiberColor: 0x10b981,
      segments: 46,
      twistTurns: 6.0,
      pulseSpeed: 0.85,
      dir: ci === 0 ? 1 : -1,
      phase: ci * 0.5,
    });
  }

  // (A) 24 TOP-TO-ROOF Armored Ingress Trunks connecting Roof Bulkhead (y = 13.35) -> Hub Top Collar (y = 11.25)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const rRoof = 2.55 + (i % 3) * 0.45;
    const rHub = 2.25;
    const bulge = 0.45 + (i % 4) * 0.18;
    const p0 = new THREE.Vector3(HUB_X + Math.sin(a) * rRoof, DB_VAULT_CEILING_Y - 0.32, HUB_Z + Math.cos(a) * rRoof);
    const p1 = new THREE.Vector3(
      HUB_X + Math.sin(a + 0.08) * (rRoof + bulge),
      (DB_VAULT_CEILING_Y + HUB_TOP_Y) * 0.5,
      HUB_Z + Math.cos(a + 0.08) * (rRoof + bulge)
    );
    const p2 = new THREE.Vector3(HUB_X + Math.sin(a) * rHub, HUB_TOP_Y + 0.05, HUB_Z + Math.cos(a) * rHub);
    vaultArmoredSpecs.push({
      curve: new THREE.CatmullRomCurve3([p0, p1, p2]),
      radius: i % 3 === 0 ? 0.072 : 0.058,
      fiberColor: i % 4 === 0 ? 0xa78bfa : 0x38bdf8,
      segments: 20,
      twistTurns: 3.5,
      pulseSpeed: 1.15,
      dir: 1,
      phase: i * 0.23,
    });
  }

  // (B) 24 EXTERNAL OUTSIDE-TO-HUB Armored Feeder Trunks from ALL 4 Outer Perimeter Bulkheads INTO Hub Top!
  //     (6 from South Hallway entry, 6 from North external wall, 6 from West wall, 6 from East wall)
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < 6; k++) {
      const spread = (k - 2.5) * 0.68;
      let start: THREE.Vector3;
      let endAngle: number;
      if (side === 0) {
        // South Hallway / Main Hall incoming
        start = new THREE.Vector3(spread, 11.35, HALLWAY_END_Z - 0.25);
        endAngle = spread * 0.18;
      } else if (side === 1) {
        // North exterior bulkhead incoming
        start = new THREE.Vector3(spread, 11.35, DB_VAULT_END_Z + 0.35);
        endAngle = Math.PI - spread * 0.18;
      } else if (side === 2) {
        // West exterior bulkhead incoming
        start = new THREE.Vector3(-DB_VAULT_HALF_W + 0.35, 11.35, HUB_Z + spread);
        endAngle = -Math.PI / 2 - spread * 0.16;
      } else {
        // East exterior bulkhead incoming
        start = new THREE.Vector3(DB_VAULT_HALF_W - 0.35, 11.35, HUB_Z + spread);
        endAngle = Math.PI / 2 + spread * 0.16;
      }
      const end = new THREE.Vector3(
        HUB_X + Math.sin(endAngle) * 2.42,
        HUB_TOP_Y + 0.12,
        HUB_Z + Math.cos(endAngle) * 2.42
      );
      const mid = start.clone().lerp(end, 0.5);
      mid.y -= 0.72 + (k % 3) * 0.28; // Natural heavy armored cable catenary sag!
      vaultArmoredSpecs.push({
        curve: new THREE.CatmullRomCurve3([start, mid, end]),
        radius: k % 2 === 0 ? 0.072 : 0.06,
        fiberColor: side === 0 ? 0x38bdf8 : side === 1 ? 0xa78bfa : 0x22d3ee,
        segments: 28,
        twistTurns: 5.0,
        pulseSpeed: 1.05 + (k % 3) * 0.14,
        dir: 1,
        phase: side * 0.7 + k * 0.27,
      });
    }
  }

  // (C) 56 HUB-BOTTOM-TO-RACKS & SERVERS Sweeping Armored Fiber-Optic Waterfalls!
  //     Every wire leaves the BOTTOM collar of the Hub (y = 8.45) and terminates in a real rack/server gland!
  DB_SHARD_BANKS.forEach((bank, bIdx) => {
    for (let w = 0; w < 6; w++) {
      const zOff = (w - 2.5) * 0.34;
      const xOff = (w % 2 === 0 ? -0.18 : 0.18);
      const dst = new THREE.Vector3(bank.x + xOff, RACK_HEIGHT_Y + 0.16, bank.z + zOff);
      const dirAngle = Math.atan2(dst.x - HUB_X, dst.z - HUB_Z) + (w - 2.5) * 0.055;
      const src = new THREE.Vector3(
        HUB_X + Math.sin(dirAngle) * 2.48,
        HUB_BOT_Y - 0.06,
        HUB_Z + Math.cos(dirAngle) * 2.48
      );
      const midA = src.clone().lerp(dst, 0.36);
      midA.y = HUB_BOT_Y - 0.95 - (w % 3) * 0.24;
      const midB = src.clone().lerp(dst, 0.78);
      midB.y = RACK_HEIGHT_Y + 0.92 + (w % 2) * 0.24;

      vaultArmoredSpecs.push({
        curve: new THREE.CatmullRomCurve3([src, midA, midB, dst]),
        radius: w % 3 === 0 ? 0.068 : 0.054,
        fiberColor: bIdx % 2 === 0 ? 0x38bdf8 : 0x22d3ee,
        segments: 26,
        twistTurns: 4.8,
        pulseSpeed: 1.1 + (w % 3) * 0.16,
        dir: w % 2 === 0 ? 1 : -1,
        phase: bIdx * 0.4 + w * 0.19,
      });
    }
  });

  // 12 Hub-Bottom Armored Cables -> BOTH Secondary Rear Cold-Storage Rack Rows (aux-west & aux-east)
  SECONDARY_RACK_ROWS.forEach((row, rIdx) => {
    for (let w = 0; w < 6; w++) {
      const dst = new THREE.Vector3(row.x + (w % 2 === 0 ? -0.16 : 0.16), RACK_HEIGHT_Y + 0.24, row.z + (w - 2.5) * 0.24);
      const dirAngle = Math.atan2(dst.x - HUB_X, dst.z - HUB_Z) + (w - 2.5) * 0.05;
      const src = new THREE.Vector3(
        HUB_X + Math.sin(dirAngle) * 2.5,
        HUB_BOT_Y - 0.06,
        HUB_Z + Math.cos(dirAngle) * 2.5
      );
      const mid = src.clone().lerp(dst, 0.52);
      mid.y -= 0.85 + (w % 3) * 0.22;
      vaultArmoredSpecs.push({
        curve: new THREE.CatmullRomCurve3([src, mid, dst]),
        radius: 0.058,
        fiberColor: 0xa78bfa,
        segments: 28,
        twistTurns: 5.5,
        pulseSpeed: 0.95,
        dir: 1,
        phase: rIdx * 0.8 + w * 0.22,
      });
    }
  });

  // 4 Hub-Bottom Armored Cables -> West Bay Liquid-Cooling CDU Manifold Top Flange
  for (let w = 0; w < 4; w++) {
    const dst = new THREE.Vector3(CDU_WORLD_X + (w - 1.5) * 0.35, 3.68, CDU_WORLD_Z);
    const dirAngle = Math.atan2(dst.x - HUB_X, dst.z - HUB_Z) + (w - 1.5) * 0.06;
    const src = new THREE.Vector3(
      HUB_X + Math.sin(dirAngle) * 2.5,
      HUB_BOT_Y - 0.06,
      HUB_Z + Math.cos(dirAngle) * 2.5
    );
    const midA = new THREE.Vector3((src.x + dst.x) * 0.52, 7.2 - w * 0.14, (src.z + dst.z) * 0.5);
    const midB = new THREE.Vector3(dst.x + 0.6, 5.4, dst.z);
    vaultArmoredSpecs.push({
      curve: new THREE.CatmullRomCurve3([src, midA, midB, dst]),
      radius: 0.056,
      fiberColor: 0x10b981,
      segments: 28,
      twistTurns: 5.0,
      pulseSpeed: 0.9,
      dir: 1,
      phase: w * 0.4,
    });
  }

  // 4 Hub-Bottom Armored Cables -> East Bay Dual DBA Workstation Conduit Column
  for (let w = 0; w < 4; w++) {
    const dst = new THREE.Vector3(DB_VAULT_HALF_W - 0.35, 6.22, DBA_DESK_Z + (w - 1.5) * 0.26);
    const dirAngle = Math.atan2(dst.x - HUB_X, dst.z - HUB_Z) + (w - 1.5) * 0.06;
    const src = new THREE.Vector3(
      HUB_X + Math.sin(dirAngle) * 2.5,
      HUB_BOT_Y - 0.06,
      HUB_Z + Math.cos(dirAngle) * 2.5
    );
    const mid = src.clone().lerp(dst, 0.5);
    mid.y -= 0.75 + (w % 2) * 0.25;
    vaultArmoredSpecs.push({
      curve: new THREE.CatmullRomCurve3([src, mid, dst]),
      radius: 0.056,
      fiberColor: 0xf59e0b,
      segments: 26,
      twistTurns: 4.5,
      pulseSpeed: 1.0,
      dir: 1,
      phase: w * 0.35,
    });
  }

  const PULSE_COUNT = 64;
  const pulseGeo = trackGeo(new THREE.CapsuleGeometry(0.072, 0.38, 4, 8));
  pulseGeo.rotateX(Math.PI / 2);
  const pulseMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const pulseInst = new THREE.InstancedMesh(pulseGeo, pulseMat, PULSE_COUNT);
  pulseInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pulseInst.frustumCulled = false;
  group.add(pulseInst);

  const pulses: InterRoomPulse[] = Array.from({ length: PULSE_COUNT }, (_, i) => ({
    curveIdx: i % interRoomCurves.length,
    t: (i / PULSE_COUNT) % 1,
    speed: 0.12 + (i % 5) * 0.022,
    dir: i % 2 === 0 ? 1 : -1,
  }));

  // ============================================================================
  // 10b. STATIC GEOMETRY BATCH MERGER (~600 static meshes -> ~20 GPU draw calls!)
  //      Preserves all clickable screens, hit proxies, instanced pulses & lights.
  // ============================================================================
  group.updateMatrixWorld(true);
  const mergeBuckets = new Map<
    string,
    {
      mat: THREE.Material;
      castShadow: boolean;
      receiveShadow: boolean;
      meshes: THREE.Mesh[];
    }
  >();
  group.traverse((obj) => {
    if (
      !(obj instanceof THREE.Mesh) ||
      obj instanceof THREE.InstancedMesh ||
      obj.userData.screenTarget ||
      obj.userData.entityId ||
      obj.userData.noMerge ||
      Array.isArray(obj.material)
    ) {
      return;
    }
    const geo = obj.geometry;
    if (!geo || !geo.attributes.position || !geo.attributes.normal || !geo.attributes.uv) {
      return;
    }
    const mat = obj.material as THREE.Material;
    const key = `${mat.uuid}_${obj.castShadow ? 1 : 0}_${obj.receiveShadow ? 1 : 0}`;
    let bucket = mergeBuckets.get(key);
    if (!bucket) {
      bucket = {
        mat,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        meshes: [],
      };
      mergeBuckets.set(key, bucket);
    }
    bucket.meshes.push(obj);
  });

  mergeBuckets.forEach((bucket) => {
    if (bucket.meshes.length < 2) return;
    const preparedGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < bucket.meshes.length; i++) {
      const m = bucket.meshes[i];
      const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const attrName of Object.keys(src.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
          src.deleteAttribute(attrName);
        }
      }
      src.applyMatrix4(m.matrixWorld);
      preparedGeos.push(src);
    }
    const merged = mergeGeometries(preparedGeos, false);
    preparedGeos.forEach((g) => g.dispose());
    if (!merged) return;

    for (let i = 0; i < bucket.meshes.length; i++) {
      const m = bucket.meshes[i];
      m.parent?.remove(m);
    }
    const mergedMesh = new THREE.Mesh(trackGeo(merged), bucket.mat);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    if (bucket.mat === temperedGlassMat || bucket.mat === chaseGlassMat) {
      mergedMesh.renderOrder = 2;
    } else if (bucket.mat === floorSpecularMat) {
      mergedMesh.renderOrder = 1;
    }
    group.add(mergedMesh);
  });

  // Mount the batched Main-Room-style Dual-Layer Armored Fiber-Optic Cables AFTER static merge!
  const vaultArmoredCables = buildArmoredFiberCableBatch(
    vaultArmoredSpecs,
    textures.cableBraidAlbedo,
    0x141b26
  );
  group.add(vaultArmoredCables.group);

  // ============================================================================
  // 11. DB VAULT CREW: 2 SEATED DBAs + 1 PATROLLING TECHNICIAN + 1 TRACKED ROVER
  // ============================================================================
  const {
    createHumanActorSlot,
    prepareSkinnedPlyBase,
    attachPlyTechnicianToSlot,
  } = createPlyTechnicianKit(trackGeo, trackMat, textures.contactShadow, isSoftwareGl);

  const dummyHumanGeo = trackGeo(prepareSkinnedPlyBase(new THREE.BufferGeometry()));

  // Staff BOTH DBA workstations cleanly at ergonomic seat height
  const dbaOperators = dbaSeatAnchors.map((anchor, idx) => {
    const parts = createHumanActorSlot();
    parts.root.position.set(anchor.x, 0, anchor.z);
    parts.root.rotation.y = anchor.facingY;
    attachPlyTechnicianToSlot(parts, dummyHumanGeo, {
      gender: anchor.gender,
      variantIdx: idx + 1,
      withHiVisVest: false,
      withTools: false,
      isSeated: true,
      seatHeight: 1.0,
    });
    group.add(parts.root);
    return { parts, phase: idx * 2.1, gender: anchor.gender };
  });

  // 1 calm patrolling DB technician dedicated to the East rack aisle
  const dbWalkers: DbTechWalker[] = [
    {
      parts: createHumanActorSlot(),
      waypoints: [
        { x: 1.85, z: DB_SHARD_BANKS[5].z, faceX: AISLE_RACK_CENTER_X, faceZ: DB_SHARD_BANKS[5].z, shardIdx: 5 },
        { x: 1.85, z: DB_SHARD_BANKS[4].z, faceX: AISLE_RACK_CENTER_X, faceZ: DB_SHARD_BANKS[4].z, shardIdx: 4 },
        { x: 1.85, z: DB_SHARD_BANKS[3].z, faceX: AISLE_RACK_CENTER_X, faceZ: DB_SHARD_BANKS[3].z, shardIdx: 3 },
      ],
      wpIndex: 1,
      x: 1.85,
      z: DB_SHARD_BANKS[5].z,
      facingY: Math.PI / 2,
      walkCycle: 1.2,
      state: 'inspecting',
      stateTimer: 5.0,
      phase: 1.4,
    },
  ];
  dbWalkers.forEach((w, idx) => {
    w.parts.root.position.set(w.x, 0, w.z);
    attachPlyTechnicianToSlot(w.parts, dummyHumanGeo, {
      gender: 'female',
      variantIdx: idx + 4,
      withHiVisVest: true,
      withTools: true,
      isSeated: false,
    });
    group.add(w.parts.root);
  });

  let disposed = false;
  void loadSharedSloydHumanRaw().catch(() => {
    // Sculpted human rigs are already populated synchronously.
  });

  // 1 Precision Sculpted Aerospace Storage Robot dedicated to the West aisle (zero crossing collisions!)
  const { createRobotRig } = createSculptedRobotKit(
    trackGeo,
    trackMat,
    textures.contactShadow,
    isSoftwareGl,
    0x0284c7
  );

  const spawnDbRobot = (
    name: string,
    startX: number,
    startZ: number,
    waypoints: StorageBotActor['waypoints'],
    phase: number
  ): StorageBotActor => {
    const rig = createRobotRig(name, 0.82);
    rig.root.position.set(startX, 0, startZ);
    group.add(rig.root);

    return {
      rig,
      waypoints,
      wpIndex: 0,
      x: startX,
      z: startZ,
      facingY: 0,
      state: 'patrol',
      stateTimer: 3.5 + phase,
      phase,
    };
  };

  const storageBots: StorageBotActor[] = [
    spawnDbRobot(
      'db_storage_bot_01',
      -1.35,
      DB_SHARD_BANKS[1].z,
      [
        { x: -1.35, z: DB_SHARD_BANKS[0].z, faceX: -AISLE_RACK_CENTER_X, faceZ: DB_SHARD_BANKS[0].z, shardIdx: 0 },
        { x: -1.35, z: DB_SHARD_BANKS[1].z, faceX: -AISLE_RACK_CENTER_X, faceZ: DB_SHARD_BANKS[1].z, shardIdx: 1 },
        { x: -1.35, z: DB_SHARD_BANKS[2].z, faceX: -AISLE_RACK_CENTER_X, faceZ: DB_SHARD_BANKS[2].z, shardIdx: 2 },
      ],
      0.7
    ),
  ];

  // ============================================================================
  // 12. SCREEN UPDATER, FOCUS HELPER & FRAME ANIMATION UPDATE
  // ============================================================================
  let oledUpdateCursor = 0;
  let screensInitialized = false;
  const updateScreens = (
    summary: DbClusterSummary,
    shards: DbShardNodeState[],
    queries: DbQueryLogEntry[]
  ) => {
    drawVaultWallScreen(wallScreenCtx, summary, shards, queries);
    wallScreenTex.needsUpdate = true;

    drawCduTelemetryScreen(cduScreenCtx, summary);
    cduScreenTex.needsUpdate = true;

    const batchCount = screensInitialized ? Math.min(2, banks.length) : banks.length;
    for (let b = 0; b < batchCount; b++) {
      const idx = (oledUpdateCursor + b) % banks.length;
      const st = shards[idx];
      if (!st) continue;
      drawRackHeaderOled(banks[idx].screenCtx, st);
      banks[idx].screenTex.needsUpdate = true;
    }
    oledUpdateCursor = (oledUpdateCursor + batchCount) % Math.max(1, banks.length);
    screensInitialized = true;

    // Render all 4 Giant Suspended Roof Telemetry Screens
    for (const rs of vaultRoofScreens) {
      const ctx = rs.ctx;
      const W = ctx.canvas.width;
      const H = ctx.canvas.height;
      ctx.fillStyle = '#070e1a';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, 0, W, 6);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '700 28px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(rs.title, 24, 18);

      if (rs.mode === 'throughput') {
        const tiles = [
          { lbl: 'CLUSTER QPS', val: `${Math.round(summary.qps).toLocaleString()}`, col: '#38bdf8' },
          { lbl: 'P99 LATENCY', val: `${summary.p99LatencyMs.toFixed(1)} ms`, col: '#34d399' },
          { lbl: 'CACHE HIT', val: `${summary.cacheHitPct.toFixed(1)}%`, col: '#22d3ee' },
          { lbl: 'REPL LAG', val: `${summary.replicationLagMs.toFixed(1)} ms`, col: '#a78bfa' },
        ];
        tiles.forEach((t, idx) => {
          const tx = 24 + idx * 246;
          ctx.fillStyle = 'rgba(255,255,255,0.05)';
          ctx.fillRect(tx, 74, 232, 234);
          ctx.fillStyle = t.col;
          ctx.fillRect(tx, 74, 232, 5);
          ctx.font = '600 18px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#94a3b8';
          ctx.fillText(t.lbl, tx + 16, 98);
          ctx.font = '700 46px "IBM Plex Mono", monospace';
          ctx.fillStyle = t.col;
          ctx.fillText(t.val, tx + 16, 152);
        });
      } else if (rs.mode === 'queries') {
        const rows = queries.slice(0, 6);
        rows.forEach((q, idx) => {
          const y = 72 + idx * 42;
          ctx.fillStyle = idx % 2 === 0 ? 'rgba(56,189,248,0.08)' : 'rgba(255,255,255,0.02)';
          ctx.fillRect(22, y - 4, W - 44, 36);
          ctx.font = '600 20px "IBM Plex Mono", monospace';
          ctx.fillStyle = q.op === 'SELECT' ? '#38bdf8' : q.op === 'INSERT' ? '#34d399' : '#f59e0b';
          ctx.fillText(q.op.padEnd(7), 32, y + 2);
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(`${q.targetShard}  ${q.clientId ?? 'core-svc'}  ${q.rowsAffected} rows`, 148, y + 2);
          ctx.fillStyle = '#22d3ee';
          ctx.fillText(`${q.durationMs.toFixed(1)}ms`, W - 132, y + 2);
        });
      } else if (rs.mode === 'shards') {
        shards.slice(0, 6).forEach((sh, idx) => {
          const sx = 24 + idx * 164;
          const up = sh.status !== 'degraded';
          ctx.fillStyle = up ? 'rgba(52,211,153,0.12)' : 'rgba(248,113,113,0.16)';
          ctx.fillRect(sx, 74, 152, 234);
          ctx.fillStyle = up ? '#34d399' : '#f87171';
          ctx.fillRect(sx, 74, 152, 5);
          ctx.font = '700 22px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#f1f5f9';
          ctx.fillText(sh.code.slice(-6), sx + 12, 96);
          ctx.font = '700 38px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#38bdf8';
          ctx.fillText(`${Math.round(sh.cpuLoad)}%`, sx + 12, 146);
          ctx.font = '500 17px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText(`${Math.round(sh.iops / 1000)}k IOPS`, sx + 12, 212);
          ctx.fillText(`${sh.tempC.toFixed(0)}°C`, sx + 12, 246);
        });
      } else {
        const totalIops = shards.reduce((acc, s) => acc + s.iops, 0);
        const onlineCount = shards.filter((s) => s.status !== 'degraded').length;
        ctx.font = '600 24px "IBM Plex Mono", monospace';
        ctx.fillStyle = '#22d3ee';
        ctx.fillText('ROOF INGRESS: 24x400G + 24 EXTERNAL FEEDERS -> HUB TOP', 24, 88);
        ctx.fillStyle = '#34d399';
        ctx.fillText('HUB BOTTOM FANOUT: 56 ARMORED FIBERS -> ALL 8 RACK BANKS + CDU', 24, 142);
        ctx.fillStyle = '#a78bfa';
        ctx.fillText(`TOTAL CONNECTIONS: ${summary.activeConnections}   ·   CLUSTER IOPS: ${Math.round(totalIops).toLocaleString()}`, 24, 198);
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`SHARDS ONLINE: ${onlineCount}/${shards.length}   ·   STORAGE: ${summary.storageUsedTb.toFixed(1)} TB`, 24, 254);
      }
      rs.tex.needsUpdate = true;
    }
  };

  const getFocusTarget = (
    id: string
  ): { position: THREE.Vector3; target: THREE.Vector3 } | null => {
    if (id === 'db-cluster') {
      return {
        position: new THREE.Vector3(7.4, 3.4, DBA_DESK_Z),
        target: new THREE.Vector3(DB_VAULT_HALF_W - 0.2, 3.5, DBA_DESK_Z),
      };
    }
    const b = banks.find((item) => item.shardId === id);
    if (!b) return null;
    return {
      position: new THREE.Vector3(b.worldPos.x + b.facingSign * 4.5, 3.2, b.worldPos.z),
      target: new THREE.Vector3(b.worldPos.x, 3.0, b.worldPos.z),
    };
  };

  const update = (
    dt: number,
    elapsed: number,
    summary: DbClusterSummary,
    shards: DbShardNodeState[],
    _queries: DbQueryLogEntry[],
    roomLightLevel: number,
    fanRgbOn: boolean
  ) => {
    trofferLedMat.emissiveIntensity = THREE.MathUtils.lerp(0.12, 0.72, roomLightLevel);
    floorSpecularMat.opacity = THREE.MathUtils.lerp(0.03, 0.16, roomLightLevel);
    hallPointLight.intensity = THREE.MathUtils.lerp(1.4, 4.6, roomLightLevel);
    const vIntensity = THREE.MathUtils.lerp(1.8, 5.8, roomLightLevel);
    for (let i = 0; i < vaultPointLights.length; i++) {
      vaultPointLights[i].intensity = vIntensity;
    }

    // Live load-reactive tint on 42U rack center status bars, top exhaust fans & rotor RPM
    let avgShardLoad = 0;
    for (let i = 0; i < banks.length; i++) {
      const b = banks[i];
      const st = shards[i];
      const load = st ? st.cpuLoad : 42;
      const online = st ? st.status !== 'degraded' : true;
      avgShardLoad += load;

      computeLoadRgbColor(load, online, _tmpColor);
      b.statusBarMat.color.lerp(_tmpColor, Math.min(1, dt * 8));
      b.statusBarMat.emissive.lerp(_tmpColor, Math.min(1, dt * 8));
      b.rackGlowMat.emissiveIntensity = online
        ? 0.92 + (load / 100) * 0.28 + Math.sin(elapsed * 2.2 + i) * 0.05
        : 0.22;

      if (fanRgbOn && online) {
        b.fanRingMat.color.lerp(_tmpColor, Math.min(1, dt * 8));
        b.fanRingMat.emissive.lerp(_tmpColor, Math.min(1, dt * 8));
        b.fanRingMat.emissiveIntensity = 1.35 + (load / 100) * 0.75;
      } else {
        b.fanRingMat.emissiveIntensity = 0.04;
      }

      const fanSpinSpeed = online ? 3.2 + (load / 100) * 9.5 : 0.4;
      for (let f = 0; f < b.fanRotors.length; f++) {
        b.fanRotors[f].rotation.y += dt * fanSpinSpeed * (f === 0 ? 1 : -1);
      }
    }
    avgShardLoad = banks.length > 0 ? avgShardLoad / banks.length : 42;

    // Spin CDU liquid-cooling pump impellers proportionally to thermal load
    const cduSpin = 3.6 + Math.min(8.0, (summary.qps / 6000) * 4.5);
    for (let p = 0; p < cduPumpRotors.length; p++) {
      cduPumpRotors[p].rotation.z -= dt * cduSpin * (p === 0 ? 1 : -1);
    }

    // Animate Vault Ceiling Turbines, Overhead Distribution Hub Optical Rotor & Armored Fiber Cables!
    computeLoadRgbColor(summary.p99LatencyMs > 12 ? 90 : avgShardLoad, true, _tmpColor);
    vaultHubRotor.rotation.y += dt * (0.65 + (avgShardLoad / 100) * 1.4);
    hubCoreRingMat.color.lerp(_tmpColor, Math.min(1, dt * 6));
    hubCoreRingMat.emissive.lerp(_tmpColor, Math.min(1, dt * 6));
    vaultArmoredCables.update(elapsed, avgShardLoad / 100, roomLightLevel);

    const roofFanRpm = 2.8 + (avgShardLoad / 100) * 7.2;
    for (let i = 0; i < vaultRoofFans.length; i++) {
      const rf = vaultRoofFans[i];
      rf.rotor.rotation.y += dt * roofFanRpm * rf.dir;
      if (fanRgbOn) {
        rf.ringMat.color.lerp(_tmpColor, Math.min(1, dt * 7));
        rf.ringMat.emissive.lerp(_tmpColor, Math.min(1, dt * 7));
        rf.ringMat.emissiveIntensity = 1.4 + (avgShardLoad / 100) * 0.7;
      } else {
        rf.ringMat.emissiveIntensity = 0.04;
      }
    }

    // DBA workstation PC RGB strictly reflects live cluster load (no rainbow cycling)
    for (let i = 0; i < deskPcRgbMats.length; i++) {
      const mat = deskPcRgbMats[i];
      if (fanRgbOn) {
        mat.color.lerp(_tmpColor, Math.min(1, dt * 8));
        mat.emissive.lerp(_tmpColor, Math.min(1, dt * 8));
        mat.emissiveIntensity = 1.6;
      } else {
        mat.emissiveIntensity = 0;
      }
    }

    // Animate Bidirectional Instanced Optical Data Pulses strictly inside the clamped cable trays
    const qpsScale = 0.8 + Math.min(1.6, summary.qps / 6000);
    for (let i = 0; i < pulses.length; i++) {
      const p = pulses[i];
      p.t += dt * p.speed * qpsScale * p.dir;
      if (p.t > 1) p.t -= 1;
      if (p.t < 0) p.t += 1;

      const curve = interRoomCurves[p.curveIdx];
      curve.getPointAt(p.t, _pA);
      curve.getTangentAt(p.t, _pB);
      if (p.dir < 0) _pB.negate();

      _dummyObj.position.copy(_pA);
      _dummyObj.quaternion.setFromUnitVectors(_zUnit, _pB.normalize());
      _dummyObj.scale.set(1, 1, 1);
      _dummyObj.updateMatrix();
      pulseInst.setMatrixAt(i, _dummyObj.matrix);

      if (summary.p99LatencyMs > 12) {
        _tmpColor.setHex(0xf59e0b);
      } else if (p.dir > 0) {
        _tmpColor.setHex(0x38bdf8);
      } else {
        _tmpColor.setHex(0x10b981);
      }
      pulseInst.setColorAt(i, _tmpColor);
    }
    pulseInst.instanceMatrix.needsUpdate = true;
    if (pulseInst.instanceColor) pulseInst.instanceColor.needsUpdate = true;

    // Animate 2 Seated DBA Operators
    for (let i = 0; i < dbaOperators.length; i++) {
      animateSeatedHumanPose(
        dbaOperators[i].parts,
        dt,
        elapsed,
        dbaOperators[i].phase,
        summary.p99LatencyMs > 12
      );
    }

    // Animate 2 Walking DB Technicians along the glossy cold aisle
    for (let i = 0; i < dbWalkers.length; i++) {
      const w = dbWalkers[i];
      const wp = w.waypoints[w.wpIndex];
      if (!w.parts.ready) continue;

      if (w.state === 'walking') {
        const dx = wp.x - w.x;
        const dz = wp.z - w.z;
        const dist = Math.hypot(dx, dz);
        const speed = 1.85;
        if (dist > 0.14) {
          const slow = THREE.MathUtils.clamp(dist / 1.2, 0.35, 1.0);
          const step = Math.min(dist, speed * slow * dt);
          w.x += (dx / dist) * step;
          w.z += (dz / dist) * step;
          w.walkCycle += step * 1.48;
          w.facingY = dampAngle(w.facingY, Math.atan2(dx, dz), 6.0, dt);
          w.parts.root.position.set(w.x, 0, w.z);
          w.parts.root.rotation.y = w.facingY;
          animateWalkingHumanPose(w.parts, dt, w.walkCycle);
        } else {
          w.state = 'inspecting';
          w.stateTimer = 6.5 + i * 1.4;
        }
      } else {
        const targetFace = Math.atan2(wp.faceX - w.x, wp.faceZ - w.z);
        w.facingY = dampAngle(w.facingY, targetFace, 5.5, dt);
        w.parts.root.rotation.y = w.facingY;
        const sh = shards[wp.shardIdx];
        const warn = sh && (sh.status === 'busy' || sh.status === 'degraded');
        animateInspectingHumanPose(
          w.parts,
          dt,
          elapsed,
          w.phase,
          warn ? 0xf59e0b : 0x38bdf8
        );
        w.stateTimer -= dt;
        if (w.stateTimer <= 0) {
          w.wpIndex = (w.wpIndex + 1) % w.waypoints.length;
          w.state = 'walking';
        }
      }
    }

    // Animate Precision Sculpted Aerospace Storage Robot (fully damped joints, zero snap!)
    for (let i = 0; i < storageBots.length; i++) {
      const bot = storageBots[i];
      const rig = bot.rig;
      const wp = bot.waypoints[bot.wpIndex];
      const t = elapsed + bot.phase;
      rig.lidar.rotation.y += dt * 3.4;

      if (bot.state === 'patrol') {
        const dx = wp.x - bot.x;
        const dz = wp.z - bot.z;
        const dist = Math.hypot(dx, dz);
        const speed = 1.95;
        if (dist > 0.18) {
          const slow = THREE.MathUtils.clamp(dist / 1.4, 0.3, 1.0);
          const step = Math.min(dist, speed * slow * dt);
          bot.x += (dx / dist) * step;
          bot.z += (dz / dist) * step;
          bot.facingY = dampAngle(bot.facingY, Math.atan2(dx, dz), 5.5, dt);
          rig.root.position.set(bot.x, 0, bot.z);
          rig.root.rotation.y = bot.facingY;
          for (let w = 0; w < rig.wheels.length; w++) {
            rig.wheels[w].rotation.x += step / 0.22;
          }
          rig.mast.position.y = THREE.MathUtils.damp(rig.mast.position.y, 0.94, 4.2, dt);
          dampRot(rig.upperBody, 0.02, 0, 0, 5.0, dt);
          dampRot(rig.head, 0, Math.sin(t * 1.1) * 0.22, 0, 5.0, dt);
          dampRot(rig.armL, 0.52, 0, 0.08, 6.0, dt);
          dampRot(rig.forearmL, -1.35, 0, 0, 6.0, dt);
          dampRot(rig.armR, 0.52, 0, -0.08, 6.0, dt);
          dampRot(rig.forearmR, -1.35, 0, 0, 6.0, dt);
          rig.eyeMat.color.setHex(0x38bdf8);
          rig.eyeMat.emissive.setHex(0x38bdf8);
          rig.scanFanMat.opacity = THREE.MathUtils.damp(rig.scanFanMat.opacity, 0, 7, dt);
        } else {
          bot.state = 'service';
          bot.stateTimer = 5.5 + i * 1.4;
        }
      } else {
        const face = Math.atan2(wp.faceX - bot.x, wp.faceZ - bot.z);
        bot.facingY = dampAngle(bot.facingY, face, 5.2, dt);
        rig.root.rotation.y = bot.facingY;

        const targetMastY = 1.12 + (Math.sin(t * 0.85) * 0.5 + 0.5) * 0.3;
        rig.mast.position.y = THREE.MathUtils.damp(rig.mast.position.y, targetMastY, 3.8, dt);
        dampRot(rig.upperBody, 0, Math.sin(t * 0.95) * 0.14, 0, 4.5, dt);
        dampRot(rig.head, -0.08 + Math.sin(t * 1.0) * 0.1, Math.sin(t * 1.6) * 0.16, 0, 5.0, dt);

        dampRot(rig.armL, -1.08 + Math.sin(t * 2.0) * 0.14, 0.12, 0.1, 5.5, dt);
        dampRot(rig.forearmL, -0.4 + Math.cos(t * 2.8) * 0.14, 0, 0, 5.5, dt);
        dampRot(rig.armR, -1.08 + Math.cos(t * 1.9) * 0.14, -0.12, -0.1, 5.5, dt);
        dampRot(rig.forearmR, -0.4 + Math.sin(t * 3.0) * 0.14, 0, 0, 5.5, dt);

        const sh = shards[wp.shardIdx];
        const colHex = sh && sh.status !== 'online' ? 0xf59e0b : 0x10b981;
        rig.eyeMat.color.setHex(colHex);
        rig.eyeMat.emissive.setHex(colHex);
        rig.scanFanMat.color.setHex(colHex);
        rig.scanFanMat.opacity = THREE.MathUtils.damp(
          rig.scanFanMat.opacity,
          0.16 + Math.sin(t * 5.2) * 0.03,
          6.5,
          dt
        );
        rig.scanFan.rotation.x = THREE.MathUtils.damp(
          rig.scanFan.rotation.x,
          -Math.PI / 2 + Math.sin(t * 2.0) * 0.22,
          6.0,
          dt
        );

        bot.stateTimer -= dt;
        if (bot.stateTimer <= 0) {
          bot.wpIndex = (bot.wpIndex + 1) % bot.waypoints.length;
          bot.state = 'patrol';
        }
      }
    }
  };

  const dispose = () => {
    disposed = true;
    vaultArmoredCables.dispose();
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    texs.forEach((t) => t.dispose());
  };

  return {
    group,
    hitProxies,
    screenPickables,
    getFocusTarget,
    updateScreens,
    update,
    dispose,
  };
}
