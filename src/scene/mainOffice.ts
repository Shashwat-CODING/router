/**
 * MAIN OFFICE — Grand Sovereign Executive Compute Hall (44m x 34m x 15.2m) on octagon side 5.
 *
 * Architectural Hierarchy & Live Data Flow:
 *   - Centerpiece: Sovereign Key Master Server ("OMEGA-PRIME", 8.2m dia x 10.6m tall) —
 *     larger, taller, and more luxurious than the supporting AEGIS-00 Swarm Router in the
 *     Main Hall. Built with obsidian anodized armor, brushed champagne-gold & titanium
 *     machining, 4 corner buttress towers with liquid-cooling accumulators, a 3.0m windowed
 *     quantum optical core chamber with 3 counter-rotating gimbal rings & 420 core particles,
 *     4 recessed load-reactive intake fans, 4 embedded 360° live telemetry screens with SFP+
 *     jumper banks, a giant 2.45m 11-blade crown exhaust turbine, and a 3.95m armored cable
 *     collar receiving 64 loose sweeping ceiling cables & 24 loose hanging cache-bus cables.
 *   - West Wing: Glass-walled L1 NVMe Cache Storage Vault (4 linked 42U flash cabinets,
 *     64 illuminated hot-swap NVMe bays, 4 load-reactive exhaust fans, chilled manifold,
 *     and 24 loose hanging catenary optical cables draped directly into OMEGA-PRIME).
 *   - Panoramic Cinema Walls + Live Desk Monitors: Back 6-panel cinema wall, giant curved
 *     East-Wall Live API Request Master Wall (18.4m x 6.2m), giant West-Wall Over-Cache
 *     Routing & Heatmap Mega-Screen (16.8m x 4.5m), South Portal Mezzanine Mega-Screen
 *     (13.8m x 3.8m), and 8 live dual-monitor workstation displays powered by a clean
 *     live dummy API request feed (ready to swap to a real API endpoint).
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { computeLoadRgbColor } from './bunkerArchitecture';
import { BunkerTextureSet } from './bunkerTextures';
import {
  TextureBuffers,
  acousticCeilingTile,
  chooseTextureSize,
  woodGrain,
} from './textureRecipes';
import {
  animateSeatedHumanPose,
  ArticulatedHumanParts,
  createPlyTechnicianKit,
} from './serverPersonnelAndRobots';
import {
  CACHE_AISLE_U,
  buildCacheSpurRoute,
  buildDeskTrenchRoute,
  buildWallRiserRoute,
  CACHE_BAY,
  CACHE_DOOR_V,
  CACHE_SPUR_Y,
  HALL_CEILING_Y,
  UPLINK_EGRESS_V,
  UPLINK_HIGH_Y,
  UPLINK_LOW_Y,
  UPLINK_RISER_V,
  UPLINK_TERM_V,
  UPLINK_TERM_Y,
  UPLINK_TRAY_U,
  ROUTER_OFFICE_V,
  TRAY_RING_CORNERS,
  TRAY_WIDTH,
  TRAY_Y,
  TRENCH_Y,
  WALL_RISERS,
  CACHE_SHELF_COLS,
  CACHE_SHELF_SLOT_COUNT,
  CACHE_SHELF_SLOTS,
  CACHE_SHELF_TIER_Y,
  DESK_HALF_U,
  DESK_HALF_V,
  DESK_POSITIONS,
  MAIN_SERVER_CORE,
  OFFICE_CEILING_Y,
  OFFICE_END_V,
  OFFICE_HALF_W,
  OFFICE_PORTAL_HALF_W,
  OFFICE_PORTAL_HEIGHT,
  OFFICE_SIDE_ANGLE,
  VIDEO_WALL,
  VIDEO_WALL_V,
  buildCacheBusConduitPoints,
  buildDbVaultConduitPoints,
  buildSwarmUplinkConduitPoints,
  officeToWorld,
} from './mainOfficeLayout';
import {
  ArmoredFiberCableSpec,
  buildArmoredFiberCableBatch,
} from './armoredFiberCables';
import { OfficeSnapshot } from '../engine/data/MainOffice';
import { LookupResult, OfficeRecord, RouterSummary } from '../types/router';

const SCREEN_REDRAW_INTERVAL = 0.25;
const LOD_DISTANCE = 72;

const COL_CACHE = 0x22d3ee;
const COL_DB = 0xa78bfa;
const COL_ROUTER = 0x38bdf8;
const COL_GOLD = 0xd6b06b;
const COL_HIT = 0x34d399;
const COL_FALLBACK = 0xf59e0b;
const COL_NOTFOUND = 0xf87171;

// Module-level scratch objects (zero per-frame GC allocations)
const _m4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);
const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _col = new THREE.Color();
const _fanLoadCol = new THREE.Color();
const _fanOffCol = new THREE.Color(0x1f2630);
const _up = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);

export interface MainOfficeRig {
  group: THREE.Group;
  /** Clickable proxies registered with the scene controller's raycaster. */
  hitProxies: THREE.Mesh[];
  /** Clickable 3D screens that open the Main Office console. */
  screenPickables: THREE.Mesh[];
  /** Push fresh office & router telemetry onto the screens and NVMe cache bank. */
  setSnapshot: (snapshot: OfficeSnapshot, routerSummary: RouterSummary) => void;
  /** Trigger live optical data pulses across Cache Bus / DB Vault Trunk for a lookup. */
  triggerLookupPulse: (recordId: string, result: LookupResult<OfficeRecord>) => void;
  /** Camera focus helper for clicking the Sovereign Server or Cache Storage. */
  getFocusTarget: (id: string) => { position: THREE.Vector3; target: THREE.Vector3 } | null;
  update: (
    dt: number,
    elapsed: number,
    cameraPos: THREE.Vector3,
    paused: boolean,
    fanRgbOn?: boolean
  ) => void;
  setRoomLightLevel: (level: number) => void;
  setNodeRingRadius: (r: number) => void;
  dispose: () => void;
}

type ConduitKind = 'swarm' | 'cache' | 'db';

interface ActivePulse {
  active: boolean;
  kind: ConduitKind;
  curveIdx: number;
  t: number;
  dir: 1 | -1;
  speed: number;
  delay: number;
  colorHex: number;
  scaleLen: number;
}

interface OfficeHardwareFan {
  rotor: THREE.Group;
  rgbRingMat: THREE.MeshStandardMaterial;
  currentSpeed: number;
  dir: number;
  axis: 'y' | 'z';
  speedScale: number;
}

/**
 * Structured live incoming API request record (dummy generator today;
 * designed to map 1:1 to an external real server API stream when connected).
 */
interface LiveApiRequestEntry {
  seq: number;
  reqId: string;
  timeStr: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  endpoint: string;
  status: number;
  route: 'L1 CACHE' | 'SWARM' | 'DB->CACHE';
  targetNode: string;
  latencyMs: number;
  payloadKb: number;
  region: string;
}

const DUMMY_ENDPOINTS: ReadonlyArray<{
  method: LiveApiRequestEntry['method'];
  path: string;
  cacheable: boolean;
}> = [
  { method: 'GET', path: '/api/v2/accounts/profile', cacheable: true },
  { method: 'POST', path: '/api/v2/payments/authorize', cacheable: false },
  { method: 'GET', path: '/api/v2/catalog/sku-index', cacheable: true },
  { method: 'GET', path: '/api/v2/sessions/validate', cacheable: true },
  { method: 'PUT', path: '/api/v2/ledger/settlement', cacheable: false },
  { method: 'GET', path: '/api/v2/orders/live-status', cacheable: true },
  { method: 'POST', path: '/api/v2/inference/dispatch', cacheable: false },
  { method: 'GET', path: '/api/v2/telemetry/shard-map', cacheable: true },
  { method: 'PATCH', path: '/api/v2/inventory/reserve', cacheable: false },
  { method: 'GET', path: '/api/v2/routing/edge-weights', cacheable: true },
  { method: 'POST', path: '/api/v2/webhooks/fanout', cacheable: false },
  { method: 'GET', path: '/api/v2/metrics/realtime', cacheable: true },
];

const DUMMY_REGIONS = ['US-EAST', 'EU-WEST', 'AP-SOUTH', 'US-WEST', 'JP-EAST', 'UK-LON'] as const;

function hashSlotIndex(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % CACHE_SHELF_SLOT_COUNT;
}

/**
 * Generates a luxury dark veined obsidian-slate tile floor texture (albedo + roughness/bump)
 * with subtle warm architectural stone micro-variation and fine recessed tile joints.
 */
function createLuxuryObsidianFloorTextures(
  maxAniso: number,
  trackTex: <T extends THREE.Texture>(t: T) => T
): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const albC = document.createElement('canvas');
  albC.width = size;
  albC.height = size;
  const aCtx = albC.getContext('2d')!;

  const bmpC = document.createElement('canvas');
  bmpC.width = size;
  bmpC.height = size;
  const bCtx = bmpC.getContext('2d')!;

  aCtx.fillStyle = '#111622';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;
  let seed = 91421;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const shade = 15 + Math.floor(rand() * 8);
      aCtx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 11})`;
      aCtx.fillRect(tx * step + 2, ty * step + 2, step - 4, step - 4);

      // Subtle mineral veining across each large obsidian slab
      aCtx.strokeStyle = `rgba(182, 162, 120, ${0.03 + rand() * 0.04})`;
      aCtx.lineWidth = 1.2;
      aCtx.beginPath();
      const vx = tx * step + rand() * step;
      const vy = ty * step;
      aCtx.moveTo(vx, vy);
      aCtx.bezierCurveTo(
        tx * step + rand() * step,
        ty * step + step * 0.35,
        tx * step + rand() * step,
        ty * step + step * 0.7,
        tx * step + rand() * step,
        ty * step + step
      );
      aCtx.stroke();

      // Subtle dark grout bevels
      aCtx.strokeStyle = '#090c14';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(tx * step + 1.5, ty * step + 1.5, step - 3, step - 3);

      bCtx.strokeStyle = '#383838';
      bCtx.lineWidth = 3;
      bCtx.strokeRect(tx * step + 1.5, ty * step + 1.5, step - 3, step - 3);
    }
  }

  const albedo = trackTex(new THREE.CanvasTexture(albC));
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(11, 9);
  albedo.anisotropy = maxAniso;

  const bump = trackTex(new THREE.CanvasTexture(bmpC));
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(11, 9);

  return { albedo, bump };
}

/**
 * Generates a high-DPI procedural NVMe/SRAM Cache Flash Cabinet texture set
 * (albedo + emissive + bump) with dense U.2 hot-swap flash sleds, honeycomb
 * airflow perforations, activity LED matrices, and redundant PSU bays.
 */
function createNvmeCacheRackTextures(
  maxAniso: number,
  trackTex: <T extends THREE.Texture>(t: T) => T
): {
  albedo: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 1024;

  const albC = document.createElement('canvas');
  albC.width = w;
  albC.height = h;
  const aCtx = albC.getContext('2d')!;

  const emiC = document.createElement('canvas');
  emiC.width = w;
  emiC.height = h;
  const eCtx = emiC.getContext('2d')!;

  const bmpC = document.createElement('canvas');
  bmpC.width = w;
  bmpC.height = h;
  const bCtx = bmpC.getContext('2d')!;

  aCtx.fillStyle = '#0f1622';
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Side champagne-anodized mounting rails with rack-U notches
  aCtx.fillStyle = '#1f2937';
  aCtx.fillRect(0, 0, 26, h);
  aCtx.fillRect(w - 26, 0, 26, h);
  aCtx.fillStyle = '#6f5c39';
  aCtx.fillRect(24, 0, 3, h);
  aCtx.fillRect(w - 27, 0, 3, h);

  for (let y = 14; y < h; y += 22) {
    aCtx.fillStyle = '#070a10';
    aCtx.fillRect(9, y, 8, 8);
    aCtx.fillRect(w - 17, y, 8, 8);
    bCtx.fillStyle = '#202020';
    bCtx.fillRect(9, y, 8, 8);
    bCtx.fillRect(w - 17, y, 8, 8);
  }

  // 22 high-density 2U NVMe flash drawer chassis
  const units = 22;
  const unitH = Math.floor((h - 44) / units);
  for (let u = 0; u < units; u++) {
    const uy = 22 + u * unitH;
    const isSwitch = u === 0 || u === 10 || u === 21;

    aCtx.fillStyle = isSwitch ? '#172030' : '#141c29';
    aCtx.fillRect(32, uy + 2, w - 64, unitH - 4);
    bCtx.fillStyle = '#a8a8a8';
    bCtx.fillRect(32, uy + 2, w - 64, unitH - 4);

    aCtx.fillStyle = '#080b12';
    aCtx.fillRect(32, uy + unitH - 2, w - 64, 2);
    bCtx.fillStyle = '#242424';
    bCtx.fillRect(32, uy + unitH - 2, w - 64, 2);

    if (isSwitch) {
      // Top-of-rack optical switch QSFP-DD port banks
      for (let p = 0; p < 16; p++) {
        const px = 46 + p * 26;
        aCtx.fillStyle = '#090d14';
        aCtx.fillRect(px, uy + 8, 20, unitH - 18);
        aCtx.strokeStyle = '#64748b';
        aCtx.lineWidth = 1;
        aCtx.strokeRect(px, uy + 8, 20, unitH - 18);
        const ledCol = p % 4 === 0 ? '#34d399' : '#22d3ee';
        eCtx.fillStyle = ledCol;
        eCtx.fillRect(px + 3, uy + 5, 6, 3);
        aCtx.fillStyle = ledCol;
        aCtx.fillRect(px + 3, uy + 5, 6, 3);
      }
    } else {
      // 8 vertical U.2 NVMe hot-swap drive caddies per drawer
      const bays = 8;
      const bayW = Math.floor((w - 86) / bays);
      for (let b = 0; b < bays; b++) {
        const bx = 42 + b * bayW;
        aCtx.fillStyle = '#0c121d';
        aCtx.fillRect(bx + 2, uy + 6, bayW - 5, unitH - 12);
        bCtx.fillStyle = '#525252';
        bCtx.fillRect(bx + 2, uy + 6, bayW - 5, unitH - 12);

        // Perforated vent slots
        aCtx.fillStyle = '#05080f';
        for (let vx = bx + 6; vx < bx + bayW - 14; vx += 6) {
          aCtx.fillRect(vx, uy + 10, 3, unitH - 20);
        }

        // Brushed latch tab
        aCtx.fillStyle = '#d6b06b';
        aCtx.fillRect(bx + bayW - 10, uy + 9, 4, unitH - 18);

        // Activity & health micro-LEDs
        const active = (u * 7 + b * 3) % 5 !== 0;
        const ledColor = active ? ((u + b) % 6 === 0 ? '#34d399' : '#22d3ee') : '#1e3a5f';
        eCtx.fillStyle = ledColor;
        eCtx.fillRect(bx + 4, uy + 7, 4, 4);
        aCtx.fillStyle = ledColor;
        aCtx.fillRect(bx + 4, uy + 7, 4, 4);
      }
    }
  }

  const albedo = trackTex(new THREE.CanvasTexture(albC));
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = maxAniso;

  const emissive = trackTex(new THREE.CanvasTexture(emiC));
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;

  const bump = trackTex(new THREE.CanvasTexture(bmpC));
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;

  return { albedo, emissive, bump };
}

export function buildMainOffice(
  textures: BunkerTextureSet,
  maxAniso: number,
  isSoftwareGl: boolean,
  _nodeRingRadius: number
): MainOfficeRig {
  const group = new THREE.Group();
  group.name = 'kouzu_main_office';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const canvases: Array<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> = [];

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

  // ==========================================================================
  // 1. LUXURY EXECUTIVE ARCHITECTURE & SOVEREIGN HARDWARE MATERIALS
  // ==========================================================================
  const officeTexSize = chooseTextureSize(isSoftwareGl ? 'software' : 'compact', 512);
  const recipeTex = (
    data: Uint8ClampedArray,
    size: number,
    isColor: boolean,
    rx: number,
    ry: number
  ): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    img.data.set(data);
    ctx.putImageData(img, 0, 0);
    const tex = trackTex(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAniso;
    return tex;
  };

  const luxuryFloorTex = createLuxuryObsidianFloorTextures(maxAniso, trackTex);
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: luxuryFloorTex.albedo,
      bumpMap: luxuryFloorTex.bump,
      bumpScale: 0.015,
      roughness: 0.28,
      metalness: 0.32,
    })
  );

  const woodBuf: TextureBuffers = woodGrain(officeTexSize, officeTexSize, 0x1055a2);
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: recipeTex(woodBuf.albedo, officeTexSize, true, 3, 2),
      bumpMap: recipeTex(woodBuf.bump, officeTexSize, false, 3, 2),
      bumpScale: 0.018,
      color: 0x73523b,
      roughness: 0.44,
      metalness: 0.08,
    })
  );

  const ceilBuf: TextureBuffers = acousticCeilingTile(officeTexSize, officeTexSize, 0x30c3a1);
  const ceilingMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: recipeTex(ceilBuf.albedo, officeTexSize, true, 16, 12),
      bumpMap: recipeTex(ceilBuf.bump, officeTexSize, false, 16, 12),
      bumpScale: 0.016,
      color: 0x181f2c,
      roughness: 0.82,
      metalness: 0.14,
    })
  );

  const upperWallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x161d2b, roughness: 0.72, metalness: 0.18 })
  );
  const obsidianMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x141a24, roughness: 0.36, metalness: 0.78 })
  );
  const darkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1c2534, roughness: 0.42, metalness: 0.76 })
  );
  const titaniumMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9aa8bc, roughness: 0.24, metalness: 0.88 })
  );
  const brushedGoldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd6b06b, roughness: 0.26, metalness: 0.9 })
  );
  const satinBrassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb68d4c, roughness: 0.34, metalness: 0.84 })
  );
  const goldGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: new THREE.Color(0xd99b38),
      emissiveIntensity: 1.15,
      roughness: 0.24,
      metalness: 0.4,
    })
  );
  const serverArmorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.mainServerAlbedo,
      bumpMap: textures.mainServerBump,
      bumpScale: 0.055,
      emissiveMap: textures.mainServerEmissive,
      emissive: new THREE.Color(0x52c8ff),
      emissiveIntensity: 0.95,
      color: 0x93a8c4,
      roughness: 0.32,
      metalness: 0.82,
    })
  );
  const hazardBandMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.hazardAlbedo,
      roughness: 0.56,
      metalness: 0.28,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const cableBraidDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cableBraidAlbedo,
      bumpMap: textures.cableBraidBump,
      bumpScale: 0.045,
      color: 0x1b2330,
      roughness: 0.48,
      metalness: 0.42,
    })
  );
  const cableBraidCyanMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cableBraidAlbedo,
      bumpMap: textures.cableBraidBump,
      bumpScale: 0.04,
      color: 0x164e63,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.42,
      roughness: 0.36,
      metalness: 0.45,
    })
  );
  const cableBraidGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cableBraidAlbedo,
      bumpMap: textures.cableBraidBump,
      bumpScale: 0.04,
      color: 0x5c4827,
      emissive: new THREE.Color(0xb68d4c),
      emissiveIntensity: 0.22,
      roughness: 0.34,
      metalness: 0.68,
    })
  );
  const cableBraidVioletMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cableBraidAlbedo,
      bumpMap: textures.cableBraidBump,
      bumpScale: 0.04,
      color: 0x2e1f4d,
      emissive: new THREE.Color(0x7c3aed),
      emissiveIntensity: 0.36,
      roughness: 0.38,
      metalness: 0.42,
    })
  );
  const pipeColdMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e6091,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.26,
      roughness: 0.26,
      metalness: 0.78,
    })
  );
  const pipeHotMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: new THREE.Color(0xe11d48),
      emissiveIntensity: 0.24,
      roughness: 0.26,
      metalness: 0.78,
    })
  );
  const coolantSightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x22d3ee),
      emissiveIntensity: 1.35,
      roughness: 0.12,
      metalness: 0.1,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.16,
      roughness: 0.06,
      metalness: 0.12,
      depthWrite: false,
    })
  );
  const smokedGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0e1c2e,
      transparent: true,
      opacity: 0.24,
      roughness: 0.05,
      metalness: 0.18,
      depthWrite: false,
    })
  );
  const grateFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.grateAlbedo,
      bumpMap: textures.grateBump,
      bumpScale: 0.03,
      color: 0x64748b,
      roughness: 0.44,
      metalness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const chairFabricMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.86, metalness: 0.06 })
  );
  const panelLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff8eb,
      emissive: new THREE.Color(0xfef3dc),
      emissiveIntensity: 1.0,
      roughness: 0.2,
    })
  );
  const coreCyanGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: new THREE.Color(0x22d3ee),
      emissiveIntensity: 1.45,
      roughness: 0.2,
    })
  );
  const deskGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: new THREE.Color(0xd6b06b),
      emissiveIntensity: 0.85,
      roughness: 0.25,
    })
  );
  const fanBladeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x263142, roughness: 0.32, metalness: 0.84 })
  );
  const fanWireMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x526175, roughness: 0.4, metalness: 0.82 })
  );

  const nvmeTex = createNvmeCacheRackTextures(maxAniso, trackTex);
  const nvmeRackFrontMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: nvmeTex.albedo,
      emissiveMap: nvmeTex.emissive,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.15,
      bumpMap: nvmeTex.bump,
      bumpScale: 0.04,
      roughness: 0.34,
      metalness: 0.74,
    })
  );

  const officeFans: OfficeHardwareFan[] = [];

  // Helper: place an office-local box into world space with static matrix
  const placeBox = (
    w: number,
    h: number,
    d: number,
    u: number,
    y: number,
    v: number,
    mat: THREE.Material,
    extraYaw = 0,
    castShadow = false,
    receiveShadow = true
  ): THREE.Mesh => {
    const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    const p = officeToWorld(u, v);
    m.position.set(p.x, y, p.z);
    m.rotation.y = -OFFICE_SIDE_ANGLE + extraYaw;
    m.castShadow = castShadow && !isSoftwareGl;
    m.receiveShadow = receiveShadow;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
    return m;
  };

  /**
   * Builds a high-detail load-reactive RGB cooling fan assembly (deep shroud, pitched
   * blades, chrome hub, concentric protective wire grille, and dual load-reactive halo rings).
   */
  const createHardwareFan = (
    radius: number,
    depth: number,
    bladeCount: number,
    axis: 'y' | 'z',
    dir: number,
    speedScale = 1.0
  ): THREE.Group => {
    const fanGroup = new THREE.Group();

    const shroud = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(radius, radius, depth, 28, 1, true)),
      obsidianMat
    );
    if (axis === 'z') shroud.rotation.x = Math.PI / 2;
    fanGroup.add(shroud);

    const backing = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(radius * 0.96, 24)),
      darkSteelMat
    );
    if (axis === 'y') {
      backing.rotation.x = -Math.PI / 2;
      backing.position.y = -depth * 0.44;
    } else {
      backing.position.z = -depth * 0.44;
    }
    fanGroup.add(backing);

    const rgbRingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: new THREE.Color(0x22d3ee),
        emissiveIntensity: 1.5,
        roughness: 0.16,
        metalness: 0.25,
      })
    );

    const outerHalo = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(radius * 0.96, Math.max(0.024, radius * 0.048), 10, 32)),
      rgbRingMat
    );
    const innerHalo = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(radius * 0.34, Math.max(0.016, radius * 0.032), 8, 22)),
      rgbRingMat
    );
    if (axis === 'y') {
      outerHalo.rotation.x = Math.PI / 2;
      outerHalo.position.y = depth * 0.46;
      innerHalo.rotation.x = Math.PI / 2;
      innerHalo.position.y = depth * 0.48;
    } else {
      outerHalo.position.z = depth * 0.46;
      innerHalo.position.z = depth * 0.48;
    }
    fanGroup.add(outerHalo, innerHalo);

    const rotor = new THREE.Group();
    const hub = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(radius * 0.25, radius * 0.28, depth * 0.64, 18)),
      brushedGoldMat
    );
    if (axis === 'z') hub.rotation.x = Math.PI / 2;
    rotor.add(hub);

    const bladeGeo = trackGeo(new THREE.BoxGeometry(radius * 0.28, depth * 0.14, radius * 0.68));
    for (let b = 0; b < bladeCount; b++) {
      const a = (b / bladeCount) * Math.PI * 2;
      const bladePivot = new THREE.Group();
      const blade = new THREE.Mesh(bladeGeo, fanBladeMat);
      if (axis === 'y') {
        bladePivot.rotation.y = a;
        blade.position.set(0, 0, radius * 0.54);
        blade.rotation.z = 0.44 * dir;
      } else {
        bladePivot.rotation.z = a;
        blade.rotation.x = Math.PI / 2;
        blade.position.set(0, radius * 0.54, 0);
        blade.rotation.y = 0.44 * dir;
      }
      bladePivot.add(blade);
      rotor.add(bladePivot);
    }
    fanGroup.add(rotor);

    // Concentric wire grille + cross guard
    for (const frac of [0.56, 0.78]) {
      const guard = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(radius * frac, Math.max(0.01, radius * 0.016), 6, 26)),
        fanWireMat
      );
      if (axis === 'y') {
        guard.rotation.x = Math.PI / 2;
        guard.position.y = depth * 0.5;
      } else {
        guard.position.z = depth * 0.5;
      }
      fanGroup.add(guard);
    }
    for (let g = 0; g < 2; g++) {
      const bar = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(radius * 1.9, Math.max(0.016, radius * 0.025), 0.022)),
        fanWireMat
      );
      if (axis === 'y') {
        bar.rotation.x = Math.PI / 2;
        bar.rotation.z = (g * Math.PI) / 2;
        bar.position.y = depth * 0.51;
      } else {
        bar.rotation.z = (g * Math.PI) / 2;
        bar.position.z = depth * 0.51;
      }
      fanGroup.add(bar);
    }

    officeFans.push({ rotor, rgbRingMat, currentSpeed: 5.0, dir, axis, speedScale });
    return fanGroup;
  };

  // ==========================================================================
  // 2. GRAND LUXURY CATHEDRAL SHELL (44m x 34m x 15.2m — ZERO Z-FIGHTING!)
  // ==========================================================================
  const roomW = OFFICE_HALF_W * 2;
  const floorStartV = 0.72; // Clear of the Main Hall octagon floor edge
  const floorLen = OFFICE_END_V - floorStartV;

  // Polished dark veined obsidian-slate floor
  const floorMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(roomW, floorLen)), floorMat);
  const fCenter = officeToWorld(0, floorStartV + floorLen / 2);
  floorMesh.position.set(fCenter.x, 0.024, fCenter.z);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.rotation.z = -OFFICE_SIDE_ANGLE;
  floorMesh.receiveShadow = true;
  floorMesh.matrixAutoUpdate = false;
  floorMesh.updateMatrix();
  group.add(floorMesh);

  // Luxury inlaid champagne-gold circular plaza rings around OMEGA-PRIME (polygonOffset prevents flicker!)
  const goldInlayMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd6b06b,
      emissive: new THREE.Color(0x70511e),
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const serverFloorPos = officeToWorld(MAIN_SERVER_CORE.u, MAIN_SERVER_CORE.v);
  for (const [innerR, outerR] of [
    [4.65, 4.86],
    [5.6, 5.72],
    [7.8, 7.98],
  ] as const) {
    const ring = new THREE.Mesh(trackGeo(new THREE.RingGeometry(innerR, outerR, 64)), goldInlayMat);
    ring.position.set(serverFloorPos.x, 0.03, serverFloorPos.z);
    ring.rotation.x = -Math.PI / 2;
    ring.matrixAutoUpdate = false;
    ring.updateMatrix();
    group.add(ring);
  }
  // 8 radial gold compass spokes inlaid in the plaza floor
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.14, 2.9)), goldInlayMat);
    spoke.position.set(
      serverFloorPos.x + Math.sin(a) * 6.3,
      0.03,
      serverFloorPos.z + Math.cos(a) * 6.3
    );
    spoke.rotation.x = -Math.PI / 2;
    spoke.rotation.z = a;
    spoke.matrixAutoUpdate = false;
    spoke.updateMatrix();
    group.add(spoke);
  }

  // Soaring 15.2m acoustic ceiling slab
  const ceilMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(roomW, OFFICE_END_V)), ceilingMat);
  const cCenter = officeToWorld(0, OFFICE_END_V / 2);
  ceilMesh.position.set(cCenter.x, OFFICE_CEILING_Y, cCenter.z);
  ceilMesh.rotation.x = Math.PI / 2;
  ceilMesh.rotation.z = OFFICE_SIDE_ANGLE;
  ceilMesh.matrixAutoUpdate = false;
  ceilMesh.updateMatrix();
  group.add(ceilMesh);

  // Structural coffered ceiling I-beams (obsidian web + brushed champagne-gold bottom flange)
  const beamY = OFFICE_CEILING_Y - 0.36;
  for (let v = 4.5; v <= OFFICE_END_V - 3.5; v += 6.2) {
    placeBox(roomW - 0.8, 0.62, 0.44, 0, beamY, v, obsidianMat);
    placeBox(roomW - 0.8, 0.08, 0.56, 0, beamY - 0.34, v, satinBrassMat);
  }
  for (const u of [-15.2, -7.8, 7.8, 15.2]) {
    placeBox(0.42, 0.56, OFFICE_END_V - 1.2, u, beamY + 0.04, OFFICE_END_V / 2, obsidianMat);
    placeBox(0.52, 0.07, OFFICE_END_V - 1.2, u, beamY - 0.26, OFFICE_END_V / 2, satinBrassMat);
  }

  // Recessed warm luxury architectural skylight LED coffers across the 15.2m ceiling
  for (const u of [-11.5, 0.4, 11.5]) {
    for (const v of [6.6, 13.0, 24.8, 30.6]) {
      // Skip directly above OMEGA-PRIME where the giant cable rotunda sits
      if (Math.abs(u - MAIN_SERVER_CORE.u) < 4.0 && v > 12.5 && v < 25.0) continue;
      placeBox(4.8, 0.08, 2.2, u, OFFICE_CEILING_Y - 0.06, v, panelLightMat);
      placeBox(5.1, 0.12, 0.12, u, OFFICE_CEILING_Y - 0.09, v - 1.15, satinBrassMat);
      placeBox(5.1, 0.12, 0.12, u, OFFICE_CEILING_Y - 0.09, v + 1.15, satinBrassMat);
    }
  }

  // Perimeter walls: dark walnut lower wainscoting (0..4.2m) + gold dado rail + obsidian slate upper (4.2..15.2m)
  const dadoH = 4.2;
  const upperH = OFFICE_CEILING_Y - dadoH;
  const upperMidY = dadoH + upperH / 2;

  // Back wall (v = OFFICE_END_V)
  placeBox(roomW, dadoH, 0.44, 0, dadoH / 2, OFFICE_END_V + 0.18, woodMat);
  placeBox(roomW, 0.14, 0.52, 0, dadoH, OFFICE_END_V + 0.14, brushedGoldMat);
  placeBox(roomW, upperH, 0.44, 0, upperMidY, OFFICE_END_V + 0.18, upperWallMat);
  placeBox(roomW, 0.24, 0.5, 0, 0.12, OFFICE_END_V + 0.12, obsidianMat);
  placeBox(roomW, 0.36, 0.58, 0, OFFICE_CEILING_Y - 0.22, OFFICE_END_V + 0.1, obsidianMat);

  // West & East side walls (u = ±OFFICE_HALF_W)
  for (const side of [-1, 1]) {
    const uw = side * (OFFICE_HALF_W + 0.18);
    const uTrim = side * (OFFICE_HALF_W + 0.12);
    placeBox(0.44, dadoH, OFFICE_END_V, uw, dadoH / 2, OFFICE_END_V / 2, woodMat);
    placeBox(0.52, 0.14, OFFICE_END_V, uTrim, dadoH, OFFICE_END_V / 2, brushedGoldMat);
    placeBox(0.44, upperH, OFFICE_END_V, uw, upperMidY, OFFICE_END_V / 2, upperWallMat);
    placeBox(0.5, 0.24, OFFICE_END_V, uTrim, 0.12, OFFICE_END_V / 2, obsidianMat);
    placeBox(0.58, 0.36, OFFICE_END_V, uTrim, OFFICE_CEILING_Y - 0.22, OFFICE_END_V / 2, obsidianMat);

    // Monumental fluted obsidian pilasters with vertical champagne-gold fins & warm cove glow
    for (let v = 3.5; v <= OFFICE_END_V - 3.0; v += 6.6) {
      placeBox(0.74, OFFICE_CEILING_Y - 0.4, 0.96, side * (OFFICE_HALF_W - 0.28), OFFICE_CEILING_Y / 2, v, obsidianMat);
      placeBox(0.14, OFFICE_CEILING_Y - 1.2, 0.22, side * (OFFICE_HALF_W - 0.66), OFFICE_CEILING_Y / 2, v, brushedGoldMat);
      placeBox(0.06, OFFICE_CEILING_Y - 2.4, 0.08, side * (OFFICE_HALF_W - 0.62), OFFICE_CEILING_Y / 2, v - 0.52, goldGlowMat);
      placeBox(0.06, OFFICE_CEILING_Y - 2.4, 0.08, side * (OFFICE_HALF_W - 0.62), OFFICE_CEILING_Y / 2, v + 0.52, goldGlowMat);
    }
  }

  // Front wall (v = 0) flanking the 7.1m x 7.0m portal & monumental header up to 15.2m
  const wingW = OFFICE_HALF_W - OFFICE_PORTAL_HALF_W;
  for (const side of [-1, 1]) {
    const wu = side * (OFFICE_PORTAL_HALF_W + wingW / 2);
    placeBox(wingW, dadoH, 0.44, wu, dadoH / 2, 0.26, woodMat);
    placeBox(wingW, 0.14, 0.52, wu, dadoH, 0.3, brushedGoldMat);
    placeBox(wingW, upperH, 0.44, wu, upperMidY, 0.26, upperWallMat);
    // Monumental portal flanking columns rising to ceiling
    placeBox(0.95, OFFICE_CEILING_Y - 0.2, 1.15, side * (OFFICE_PORTAL_HALF_W + 0.52), OFFICE_CEILING_Y / 2, 0.52, obsidianMat);
    placeBox(0.18, OFFICE_CEILING_Y - 0.8, 0.26, side * (OFFICE_PORTAL_HALF_W + 0.52), OFFICE_CEILING_Y / 2, 1.12, brushedGoldMat);
  }
  const hdrH = OFFICE_CEILING_Y - OFFICE_PORTAL_HEIGHT;
  placeBox(OFFICE_PORTAL_HALF_W * 2 + 1.2, hdrH, 0.52, 0, OFFICE_PORTAL_HEIGHT + hdrH / 2, 0.26, upperWallMat);
  // Portal bronze/gold architrave lintel
  placeBox(OFFICE_PORTAL_HALF_W * 2 + 1.6, 0.46, 0.92, 0, OFFICE_PORTAL_HEIGHT + 0.22, 0.58, obsidianMat);
  placeBox(OFFICE_PORTAL_HALF_W * 2 + 1.4, 0.14, 0.98, 0, OFFICE_PORTAL_HEIGHT + 0.02, 0.62, brushedGoldMat);

  // Back wall flanking monumental pilasters
  for (const u of [-21.5, -7.2, 7.6, 21.5]) {
    placeBox(0.96, OFFICE_CEILING_Y - 0.4, 0.74, u, OFFICE_CEILING_Y / 2, OFFICE_END_V - 0.28, obsidianMat);
    placeBox(0.22, OFFICE_CEILING_Y - 1.2, 0.14, u, OFFICE_CEILING_Y / 2, OFFICE_END_V - 0.66, brushedGoldMat);
  }

  // Warm luxury architectural lighting scaled for the 44m x 34m x 15.2m cathedral hall
  const fillA = new THREE.PointLight(0xfff1dc, 34, 48, 1.45);
  const lA = officeToWorld(-7.5, 11.5);
  fillA.position.set(lA.x, 12.8, lA.z);
  group.add(fillA);

  const fillB = new THREE.PointLight(0xd8eeff, 38, 52, 1.45);
  const lB = officeToWorld(7.5, 22.5);
  fillB.position.set(lB.x, 12.8, lB.z);
  group.add(fillB);

  const coreAccentLight = new THREE.PointLight(0x4fd1ff, 26, 28, 1.6);
  const lCore = officeToWorld(MAIN_SERVER_CORE.u, MAIN_SERVER_CORE.v);
  coreAccentLight.position.set(lCore.x, 5.2, lCore.z);
  group.add(coreAccentLight);

  // ==========================================================================
  // 3. SOVEREIGN KEY MASTER SERVER ("OMEGA-PRIME" — 8.2m DIA x 10.6m TALL!)
  //    Monumental octagonal obsidian & champagne-gold flagship monolith,
  //    deliberately larger and grander than the supporting AEGIS-00 Swarm Router.
  // ==========================================================================
  const serverCenter = officeToWorld(MAIN_SERVER_CORE.u, MAIN_SERVER_CORE.v);
  const heroGroup = new THREE.Group();
  heroGroup.name = 'office_sovereign_key_server';
  heroGroup.position.set(serverCenter.x, 0.024, serverCenter.z);
  heroGroup.rotation.y = -OFFICE_SIDE_ANGLE + Math.PI; // Local +Z faces entrance portal (-v)
  group.add(heroGroup);

  const hitProxies: THREE.Mesh[] = [];
  const screenPickables: THREE.Mesh[] = [];

  // Clickable proxy wrapping OMEGA-PRIME
  const heroProxy = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(4.2, 4.35, MAIN_SERVER_CORE.height, 8)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  heroProxy.position.y = MAIN_SERVER_CORE.height / 2;
  heroProxy.userData.entityId = MAIN_SERVER_CORE.id;
  heroProxy.name = 'proxy_office_main_server';
  heroGroup.add(heroProxy);
  hitProxies.push(heroProxy);

  // --- 3A. Two-Tier Octagonal Obsidian & Champagne-Gold Foundation Plinth (y = 0..0.78) ---
  const plinthLower = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.96, 4.24, 0.44, 8)),
    obsidianMat
  );
  plinthLower.position.y = 0.22;
  plinthLower.castShadow = !isSoftwareGl;
  plinthLower.receiveShadow = true;
  heroGroup.add(plinthLower);

  const plinthGoldRing = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.99, 4.02, 0.08, 8)),
    brushedGoldMat
  );
  plinthGoldRing.position.y = 0.46;
  heroGroup.add(plinthGoldRing);

  const plinthUpper = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.52, 3.88, 0.34, 8)),
    darkSteelMat
  );
  plinthUpper.position.y = 0.65;
  plinthUpper.castShadow = !isSoftwareGl;
  heroGroup.add(plinthUpper);

  const hazardCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(4.12, 4.26, 0.14, 8, 1, true)),
    hazardBandMat
  );
  hazardCollar.position.y = 0.12;
  heroGroup.add(hazardCollar);

  // Subtle ambient gold/cyan under-plinth glow ring
  const plinthHalo = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(4.28, 0.045, 8, 48)),
    coreCyanGlowMat
  );
  plinthHalo.rotation.x = Math.PI / 2;
  plinthHalo.position.y = 0.05;
  heroGroup.add(plinthHalo);

  // 8 Heavy Hydraulic Titanium & Gold Leveling Struts anchoring each octagonal corner
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const strutPivot = new THREE.Group();
    strutPivot.rotation.y = a;

    const footPad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.14, 0.72)), obsidianMat);
    footPad.position.set(0, 0.07, 4.18);
    strutPivot.add(footPad);

    const piston = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 1.08, 12)),
      titaniumMat
    );
    piston.position.set(0, 0.56, 3.82);
    piston.rotation.x = -0.58;
    strutPivot.add(piston);

    const goldClamp = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.18, 12)),
      brushedGoldMat
    );
    goldClamp.position.set(0, 0.52, 3.84);
    goldClamp.rotation.x = -0.58;
    strutPivot.add(goldClamp);

    heroGroup.add(strutPivot);
  }

  // --- 3B. Lower Octagonal Armored Compute Hull + 4 Giant Recessed RGB Intake Fans (y = 0.82..3.45) ---
  // Same half-segment yaw as the upper hull (see 3D): puts a FLAT octagon face behind each
  // cardinal intake bay instead of a corner edge poking through its housing.
  const lowerHull = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.16, 3.36, 2.62, 8)),
    serverArmorMat
  );
  lowerHull.position.y = 2.13;
  lowerHull.rotation.y = Math.PI / 8;
  lowerHull.castShadow = !isSoftwareGl;
  lowerHull.receiveShadow = true;
  heroGroup.add(lowerHull);

  // Machined champagne-gold lower & upper trim collars framing the lower hull
  const lowerBelt = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.24, 3.24, 0.16, 8)),
    brushedGoldMat
  );
  lowerBelt.position.y = 3.44;
  lowerBelt.rotation.y = Math.PI / 8;
  heroGroup.add(lowerBelt);

  // 4 Massive Cardinal Intake Fan Bays (one on each main face: N/S/E/W)
  for (let side = 0; side < 4; side++) {
    const bayPivot = new THREE.Group();
    bayPivot.rotation.y = (side * Math.PI) / 2;

    const bayHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.45, 2.18, 0.48)), obsidianMat);
    bayHousing.position.set(0, 2.12, 2.98);
    bayPivot.add(bayHousing);

    // Champagne-gold chamfered bezel around each intake bay
    const bezelTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.54, 0.1, 0.54)), brushedGoldMat);
    bezelTop.position.set(0, 3.22, 2.98);
    const bezelBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.54, 0.1, 0.54)), brushedGoldMat);
    bezelBot.position.set(0, 1.02, 2.98);
    bayPivot.add(bezelTop, bezelBot);

    const intakeFan = createHardwareFan(0.84, 0.28, 7, 'z', side % 2 === 0 ? 1 : -1, 1.0);
    intakeFan.position.set(0, 2.12, 3.16);
    bayPivot.add(intakeFan);

    // Side twin vertical status light bars flanking the intake fan
    for (const sx of [-1.08, 1.08]) {
      const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 1.64, 0.08)), coreCyanGlowMat);
      strip.position.set(sx, 2.12, 3.24);
      bayPivot.add(strip);
    }

    heroGroup.add(bayPivot);
  }

  // --- 3C. Towering 3.0m Windowed Quantum Optical Core Chamber (y = 3.45..6.45) ---
  const chamberBotY = 3.5;
  const chamberTopY = 6.45;
  const chamberMidY = (chamberBotY + chamberTopY) / 2;
  const chamberH = chamberTopY - chamberBotY;

  // Heavy bolted pressure flanges top & bottom
  for (const fy of [chamberBotY + 0.08, chamberTopY - 0.08]) {
    const flange = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(2.64, 2.64, 0.22, 24)),
      obsidianMat
    );
    flange.position.y = fy;
    heroGroup.add(flange);

    const goldRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(2.62, 0.055, 10, 48)),
      brushedGoldMat
    );
    goldRing.rotation.x = Math.PI / 2;
    goldRing.position.y = fy;
    heroGroup.add(goldRing);
  }

  // 24 Instanced Titanium Flange Bolts (top + bottom = 48 bolts)
  const boltInst = new THREE.InstancedMesh(
    trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 6)),
    titaniumMat,
    48
  );
  let bIdx = 0;
  for (const fy of [chamberBotY + 0.16, chamberTopY - 0.16]) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      _pos.set(Math.sin(a) * 2.48, fy, Math.cos(a) * 2.48);
      boltInst.setMatrixAt(bIdx++, _m4.compose(_pos, _quat.identity(), _scale.set(1, 1, 1)));
    }
  }
  boltInst.instanceMatrix.needsUpdate = true;
  heroGroup.add(boltInst);

  // Rotating superconducting central spindle + 9 glowing coaxial induction coils + Quantum Crystal
  const coreSpindleGroup = new THREE.Group();
  coreSpindleGroup.position.y = chamberMidY;
  heroGroup.add(coreSpindleGroup);

  const spindleShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.28, 0.28, chamberH - 0.18, 20)),
    titaniumMat
  );
  coreSpindleGroup.add(spindleShaft);

  const coreCrystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x22d3ee),
      emissiveIntensity: 1.85,
      roughness: 0.1,
      metalness: 0.25,
    })
  );
  const coreHeart = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(0.76, 1)), coreCrystalMat);
  coreSpindleGroup.add(coreHeart);

  const coreCageWire = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.98, 0)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfde68a,
        wireframe: true,
        transparent: true,
        opacity: 0.55,
      })
    )
  );
  coreSpindleGroup.add(coreCageWire);

  for (let c = 0; c < 9; c++) {
    const cy = -1.16 + c * 0.29;
    const isCenter = Math.abs(c - 4) <= 1;
    const rCoil = isCenter ? 0.94 : 0.62;
    const coil = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(rCoil, 0.036, 8, 28)),
      c % 2 === 0 ? coreCyanGlowMat : brushedGoldMat
    );
    coil.rotation.x = Math.PI / 2;
    coil.position.y = cy;
    coreSpindleGroup.add(coil);
  }

  // 3 Counter-Rotating Precision Machined Gimbal Rings with Optical Emitter Pods
  const gimbalOuter = new THREE.Group();
  gimbalOuter.position.y = chamberMidY;
  const gimbalOuterRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.74, 0.068, 12, 48)),
    brushedGoldMat
  );
  gimbalOuter.add(gimbalOuterRing);
  for (let p = 0; p < 8; p++) {
    const a = (p / 8) * Math.PI * 2;
    const pod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.18, 0.26)), obsidianMat);
    pod.position.set(Math.cos(a) * 1.74, Math.sin(a) * 1.74, 0);
    pod.rotation.z = a;
    const tip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.055, 8, 8)), coreCyanGlowMat);
    tip.position.set(Math.cos(a) * 1.56, Math.sin(a) * 1.56, 0);
    gimbalOuter.add(pod, tip);
  }
  heroGroup.add(gimbalOuter);

  const gimbalMid = new THREE.Group();
  gimbalMid.position.y = chamberMidY;
  const gimbalMidRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.42, 0.052, 10, 40)),
    titaniumMat
  );
  gimbalMidRing.rotation.y = Math.PI / 2;
  gimbalMid.add(gimbalMidRing);
  for (let p = 0; p < 6; p++) {
    const a = (p / 6) * Math.PI * 2;
    const pod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.18)), brushedGoldMat);
    pod.position.set(0, Math.sin(a) * 1.42, Math.cos(a) * 1.42);
    gimbalMid.add(pod);
  }
  heroGroup.add(gimbalMid);

  const gimbalInner = new THREE.Group();
  gimbalInner.position.y = chamberMidY;
  const gimbalInnerRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.14, 0.036, 8, 36)),
    coreCyanGlowMat
  );
  gimbalInnerRing.rotation.x = Math.PI / 3;
  gimbalInner.add(gimbalInnerRing);
  heroGroup.add(gimbalInner);

  // 420 Additive Floating Quantum Core Particles swirling inside the chamber
  const coreParticleCount = 420;
  const pPosArr = new Float32Array(coreParticleCount * 3);
  const pColArr = new Float32Array(coreParticleCount * 3);
  const pAngles = new Float32Array(coreParticleCount);
  const pRadii = new Float32Array(coreParticleCount);
  const pHeights = new Float32Array(coreParticleCount);
  const pSpeeds = new Float32Array(coreParticleCount);
  let pSeed = 42077;
  const pRand = () => {
    pSeed = (pSeed * 1664525 + 1013904223) >>> 0;
    return pSeed / 4294967296;
  };
  for (let i = 0; i < coreParticleCount; i++) {
    pAngles[i] = pRand() * Math.PI * 2;
    pRadii[i] = 0.68 + pRand() * 1.25;
    pHeights[i] = (pRand() - 0.5) * (chamberH - 0.45);
    pSpeeds[i] = (0.45 + pRand() * 1.15) * (i % 2 === 0 ? 1 : -1);
    pPosArr[i * 3] = Math.cos(pAngles[i]) * pRadii[i];
    pPosArr[i * 3 + 1] = pHeights[i];
    pPosArr[i * 3 + 2] = Math.sin(pAngles[i]) * pRadii[i];
    const isGold = i % 5 === 0;
    pColArr[i * 3] = isGold ? 0.98 : 0.22;
    pColArr[i * 3 + 1] = isGold ? 0.84 : 0.86;
    pColArr[i * 3 + 2] = isGold ? 0.45 : 0.98;
  }
  const coreParticleGeo = trackGeo(new THREE.BufferGeometry());
  coreParticleGeo.setAttribute('position', new THREE.BufferAttribute(pPosArr, 3));
  coreParticleGeo.setAttribute('color', new THREE.BufferAttribute(pColArr, 3));
  const coreParticles = new THREE.Points(
    coreParticleGeo,
    trackMat(
      new THREE.PointsMaterial({
        size: 0.085,
        vertexColors: true,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    )
  );
  coreParticles.position.y = chamberMidY;
  heroGroup.add(coreParticles);

  // Smoked Glass Optical Cylinder (depthWrite: false, renderOrder: 4 — zero flicker!)
  const chamberGlass = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.26, 2.26, chamberH - 0.16, 36, 1, true)),
    smokedGlassMat
  );
  chamberGlass.position.y = chamberMidY;
  chamberGlass.renderOrder = 4;
  heroGroup.add(chamberGlass);

  // 8 Vertical Champagne-Gold Inner Cage Bars + 8 Outer Guard Struts around the glass chamber
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.055, 0.055, chamberH - 0.1, 10)),
      brushedGoldMat
    );
    bar.position.set(Math.sin(a) * 2.36, chamberMidY, Math.cos(a) * 2.36);
    heroGroup.add(bar);
  }

  // --- 3D. Upper Octagonal Command Hull + 4 LARGE 360° Embedded Live Screens (y = 6.45..9.05) ---
  //
  // The hull is an 8-sided cylinder. three.js puts a *corner* of that octagon on the +Z
  // axis, which is exactly where the 4 cardinal hull screens are mounted — so the corner
  // edge stood proud of the glass and sliced every screen down the middle. Rotating the
  // hull (and its trim bands) by half a segment, PI/8, turns a FLAT FACE toward each
  // screen instead, and that face lies at the apothem (3.32 * cos(PI/8) = 3.07), safely
  // behind the screen plane. Result: one continuous, uncut display per side.
  const HULL_FACE_YAW = Math.PI / 8;
  const upperHull = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.32, 3.08, 2.58, 8)),
    serverArmorMat
  );
  upperHull.position.y = 7.74;
  upperHull.rotation.y = HULL_FACE_YAW;
  upperHull.castShadow = !isSoftwareGl;
  upperHull.receiveShadow = true;
  heroGroup.add(upperHull);

  const upperGoldBandBot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.16, 3.16, 0.12, 8)),
    brushedGoldMat
  );
  upperGoldBandBot.position.y = 6.48;
  upperGoldBandBot.rotation.y = HULL_FACE_YAW;
  const upperGoldBandTop = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.42, 3.42, 0.16, 8)),
    brushedGoldMat
  );
  upperGoldBandTop.position.y = 9.04;
  upperGoldBandTop.rotation.y = HULL_FACE_YAW;
  heroGroup.add(upperGoldBandBot, upperGoldBandTop);

  // Shared high-DPI canvas texture for all 4 embedded 360° Sovereign Hull Screens
  const heroCanvas = document.createElement('canvas');
  heroCanvas.width = 768;
  heroCanvas.height = 480;
  const heroCtx = heroCanvas.getContext('2d')!;
  canvases.push({ canvas: heroCanvas, ctx: heroCtx });
  const heroTex = trackTex(new THREE.CanvasTexture(heroCanvas));
  heroTex.colorSpace = THREE.SRGBColorSpace;
  heroTex.anisotropy = maxAniso;
  heroTex.generateMipmaps = false;
  heroTex.minFilter = THREE.LinearFilter;
  heroTex.magFilter = THREE.LinearFilter;
  const heroScreenMat = trackMat(new THREE.MeshBasicMaterial({ map: heroTex, toneMapped: false }));

  // Mount an embedded live screen + SFP+ cage bank + twin looped fiber jumpers on ALL 4 cardinal sides!
  const jumperGeoList: THREE.BufferGeometry[] = [];
  for (let side = 0; side < 4; side++) {
    const faceGroup = new THREE.Group();
    faceGroup.rotation.y = (side * Math.PI) / 2;

    // Deep obsidian screen tub, seated flat against the (now flat) hull face at z = 3.07.
    // One continuous bezel surround + one unbroken screen plane in front of it.
    const scrBezel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.86, 1.84, 0.26)), obsidianMat);
    scrBezel.position.set(0, 7.98, 3.0);
    faceGroup.add(scrBezel);

    // Champagne-gold inner frame rails around each hull screen (clear of the glass)
    const topRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.92, 0.07, 0.3)), brushedGoldMat);
    topRail.position.set(0, 8.93, 3.02);
    const botRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.92, 0.07, 0.3)), brushedGoldMat);
    botRail.position.set(0, 7.03, 3.02);
    faceGroup.add(topRail, botRail);

    // Slim gold side posts completing the frame on all 4 edges
    for (const px of [-1.46, 1.46]) {
      const sidePost = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.07, 1.98, 0.3)),
        brushedGoldMat
      );
      sidePost.position.set(px, 7.98, 3.02);
      faceGroup.add(sidePost);
    }

    const scrMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.58, 1.56)), heroScreenMat);
    scrMesh.position.set(0, 7.98, 3.17);
    scrMesh.name = `office_hero_screen_${side}`;
    scrMesh.userData.screenTarget = 'main-office';
    scrMesh.userData.entityId = MAIN_SERVER_CORE.id;
    faceGroup.add(scrMesh);
    hitProxies.push(scrMesh);
    screenPickables.push(scrMesh);

    // SFP+ optical transceiver patch panel beneath each screen
    const patchPanel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.48, 0.36, 0.2)), darkSteelMat);
    patchPanel.position.set(0, 6.84, 3.0);
    faceGroup.add(patchPanel);

    // 6 looped twin fiber jumper wires beneath each screen
    for (let j = 0; j < 6; j++) {
      const xA = -1.04 + j * 0.38;
      const xB = xA + 0.24;
      const rotY = (side * Math.PI) / 2;
      const rotPt = (lx: number, ly: number, lz: number) =>
        new THREE.Vector3(
          lx * Math.cos(rotY) + lz * Math.sin(rotY),
          ly,
          -lx * Math.sin(rotY) + lz * Math.cos(rotY)
        );
      const curve = new THREE.CatmullRomCurve3([
        rotPt(xA, 6.84, 3.12),
        rotPt((xA + xB) * 0.5, 6.62 - (j % 2) * 0.08, 3.32),
        rotPt(xB, 6.84, 3.12),
      ]);
      jumperGeoList.push(new THREE.TubeGeometry(curve, 10, 0.018, 6, false));
    }

    heroGroup.add(faceGroup);
  }
  if (jumperGeoList.length > 0) {
    const mergedJumpers = mergeGeometries(jumperGeoList, false);
    jumperGeoList.forEach((g) => g.dispose());
    if (mergedJumpers) {
      heroGroup.add(new THREE.Mesh(trackGeo(mergedJumpers), cableBraidCyanMat));
    }
  }

  // --- 3D-bis. SOPHISTICATED HARDWARE DETAIL ON THE 4 DIAGONAL HULL FACES ---
  //
  // The 4 cardinal faces carry the big screens; the 4 diagonal faces were bare armour.
  // They now carry real, readable machine detail: hot-swap blade bays with chrome pull
  // handles and per-blade activity LEDs, stacked extraction louvre grilles, a recessed
  // engineering status panel, and horizontal service rails with bolt rows.
  const bladeLedMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x7ff0d0, toneMapped: false })
  );
  const bladeAmberMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xf5b64a, toneMapped: false })
  );
  const louvreMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0d131d, roughness: 0.62, metalness: 0.68 })
  );

  // Instanced so all this extra detail stays cheap: 4 faces x (18 blades, 36 LEDs, 30 louvres).
  const BLADE_FACES = 4;
  const BLADES_PER_FACE = 18;
  const LOUVRES_PER_FACE = 10;

  const bladeInst = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(0.52, 0.17, 0.1)),
    darkSteelMat,
    BLADE_FACES * BLADES_PER_FACE
  );
  const bladeHandleInst = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(0.075, 0.12, 0.055)),
    titaniumMat,
    BLADE_FACES * BLADES_PER_FACE
  );
  const bladeLedInst = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(0.035, 0.035, 0.03)),
    bladeLedMat,
    BLADE_FACES * BLADES_PER_FACE
  );
  const louvreInst = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(1.52, 0.055, 0.09)),
    louvreMat,
    BLADE_FACES * LOUVRES_PER_FACE
  );

  let bI = 0;
  let lI = 0;
  for (let f = 0; f < BLADE_FACES; f++) {
    // Diagonal faces sit between the cardinal screen faces.
    const faceAng = (f / 4) * Math.PI * 2 + Math.PI / 4;
    const faceQuat = new THREE.Quaternion().setFromAxisAngle(_up, faceAng);
    // Local-to-world helper for a point on this face (lx across, ly up, lz outward).
    const onFace = (lx: number, ly: number, lz: number) =>
      _pos.set(
        lx * Math.cos(faceAng) + lz * Math.sin(faceAng),
        ly,
        -lx * Math.sin(faceAng) + lz * Math.cos(faceAng)
      );

    // 18 hot-swap blade bays in 2 columns of 9, on the upper command hull.
    for (let b = 0; b < BLADES_PER_FACE; b++) {
      const col = b < 9 ? -0.42 : 0.42;
      const row = b % 9;
      const by = 7.08 + row * 0.195;
      const faceZ = 2.92;

      bladeInst.setMatrixAt(
        bI,
        _m4.compose(onFace(col, by, faceZ), faceQuat, _scale.set(1, 1, 1))
      );
      bladeHandleInst.setMatrixAt(
        bI,
        _m4.compose(onFace(col - 0.2, by, faceZ + 0.07), faceQuat, _scale.set(1, 1, 1))
      );
      bladeLedInst.setMatrixAt(
        bI,
        _m4.compose(onFace(col + 0.2, by, faceZ + 0.07), faceQuat, _scale.set(1, 1, 1))
      );
      bI++;
    }

    // 10 stacked extraction louvres on the lower compute hull.
    for (let l = 0; l < LOUVRES_PER_FACE; l++) {
      const ly = 1.28 + l * 0.165;
      louvreInst.setMatrixAt(
        lI++,
        _m4.compose(onFace(0, ly, 2.98), faceQuat, _scale.set(1, 1, 1))
      );
    }

    // Per-face solid detail: bay surround, engineering status panel, service rails.
    const faceDetail = new THREE.Group();
    faceDetail.rotation.y = faceAng;

    // Recessed obsidian tub the blade bays are set into + gold surround.
    const bayTub = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.42, 1.98, 0.14)), obsidianMat);
    bayTub.position.set(0, 7.86, 2.9);
    faceDetail.add(bayTub);
    for (const ry of [6.84, 8.88]) {
      const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.56, 0.07, 0.2)), brushedGoldMat);
      rail.position.set(0, ry, 2.95);
      faceDetail.add(rail);
    }

    // Machined vertical service rails flanking the bay stack, with bolt rows.
    for (const sx of [-0.82, 0.82]) {
      const vRail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.1, 2.02, 0.16)),
        titaniumMat
      );
      vRail.position.set(sx, 7.86, 2.95);
      faceDetail.add(vRail);
    }

    // Recessed engineering status panel under the bays (amber readout strip + label block).
    const statusPanel = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.34, 0.3, 0.12)),
      darkSteelMat
    );
    statusPanel.position.set(0, 6.62, 2.94);
    faceDetail.add(statusPanel);
    const statusStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.12, 0.1, 0.04)),
      bladeAmberMat
    );
    statusStrip.position.set(0, 6.62, 3.02);
    faceDetail.add(statusStrip);

    // Lower hull louvre frame + hazard-marked maintenance hatch with twin latches.
    const louvreFrame = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.64, 1.82, 0.1)),
      obsidianMat
    );
    louvreFrame.position.set(0, 2.1, 2.92);
    faceDetail.add(louvreFrame);

    const hatch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.62, 0.1)), darkSteelMat);
    hatch.position.set(0, 0.74, 2.98);
    faceDetail.add(hatch);
    for (const hx of [-0.4, 0.4]) {
      const latch = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 10)),
        brushedGoldMat
      );
      latch.rotation.x = Math.PI / 2;
      latch.position.set(hx, 0.74, 3.06);
      faceDetail.add(latch);
    }

    heroGroup.add(faceDetail);
  }
  bladeInst.instanceMatrix.needsUpdate = true;
  bladeHandleInst.instanceMatrix.needsUpdate = true;
  bladeLedInst.instanceMatrix.needsUpdate = true;
  louvreInst.instanceMatrix.needsUpdate = true;
  heroGroup.add(bladeInst, bladeHandleInst, bladeLedInst, louvreInst);

  // --- 3E. 4 Towering Full-Height Corner Buttress Towers + Coolant Accumulators (y = 0.78..9.15) ---
  const coolantTubeGeosCold: THREE.BufferGeometry[] = [];
  const coolantTubeGeosHot: THREE.BufferGeometry[] = [];

  for (let c = 0; c < 4; c++) {
    const a = (c / 4) * Math.PI * 2 + Math.PI / 4;
    const buttress = new THREE.Group();
    buttress.rotation.y = a;

    // Main vertical obsidian structural column
    const colMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 8.38, 1.05)), obsidianMat);
    colMesh.position.set(0, 4.97, 3.32);
    colMesh.castShadow = !isSoftwareGl;
    buttress.add(colMesh);

    // Outer vertical chamfered brushed-gold armor spine
    const goldSpine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 8.1, 0.14)), brushedGoldMat);
    goldSpine.position.set(0, 4.97, 3.88);
    buttress.add(goldSpine);

    // Ribbed structural collar bands along the column
    for (const cy of [1.4, 3.45, 5.0, 6.5, 8.6]) {
      const collar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.06, 0.22, 1.18)), darkSteelMat);
      collar.position.set(0, cy, 3.32);
      buttress.add(collar);

      const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.06, 1.22)), brushedGoldMat);
      trim.position.set(0, cy + 0.12, 3.32);
      buttress.add(trim);
    }

    // Pressurized glowing Coolant Sight-Glass Accumulator Cylinder mounted cleanly on the middle tier
    const tankGlass = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 2.15, 16)),
      coolantSightMat
    );
    tankGlass.position.set(0, 4.98, 4.02);
    buttress.add(tankGlass);

    for (const ty of [3.88, 6.08]) {
      const cap = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 16)),
        brushedGoldMat
      );
      cap.position.set(0, ty, 4.02);
      buttress.add(cap);
    }

    // S-curved cold (left) & hot (right) insulated coolant tubes feeding the buttress column
    const toLocal = (lx: number, ly: number, lz: number) =>
      new THREE.Vector3(
        lx * Math.cos(a) + lz * Math.sin(a),
        ly,
        -lx * Math.sin(a) + lz * Math.cos(a)
      );
    const coldCurve = new THREE.CatmullRomCurve3([
      toLocal(-0.48, 0.9, 3.68),
      toLocal(-0.62, 2.4, 3.92),
      toLocal(-0.52, 4.98, 4.06),
      toLocal(-0.62, 7.4, 3.92),
      toLocal(-0.42, 8.9, 3.56),
    ]);
    const hotCurve = new THREE.CatmullRomCurve3([
      toLocal(0.48, 0.9, 3.68),
      toLocal(0.62, 2.4, 3.92),
      toLocal(0.52, 4.98, 4.06),
      toLocal(0.62, 7.4, 3.92),
      toLocal(0.42, 8.9, 3.56),
    ]);
    coolantTubeGeosCold.push(new THREE.TubeGeometry(coldCurve, 24, 0.068, 8, false));
    coolantTubeGeosHot.push(new THREE.TubeGeometry(hotCurve, 24, 0.068, 8, false));

    heroGroup.add(buttress);
  }

  const mergedCold = mergeGeometries(coolantTubeGeosCold, false);
  coolantTubeGeosCold.forEach((g) => g.dispose());
  if (mergedCold) heroGroup.add(new THREE.Mesh(trackGeo(mergedCold), pipeColdMat));

  const mergedHot = mergeGeometries(coolantTubeGeosHot, false);
  coolantTubeGeosHot.forEach((g) => g.dispose());
  if (mergedHot) heroGroup.add(new THREE.Mesh(trackGeo(mergedHot), pipeHotMat));

  // --- 3F. Colossal Crown Deck, 2.45m 11-Blade RGB Turbine & 3.95m Cable Collar Ring (y = 9.05..10.6) ---
  const crownDeck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.15, 3.45, 0.72, 8)),
    obsidianMat
  );
  crownDeck.position.y = 9.42;
  crownDeck.castShadow = !isSoftwareGl;
  heroGroup.add(crownDeck);

  const crownShroud = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.68, 2.92, 0.56, 16)),
    darkSteelMat
  );
  crownShroud.position.y = 10.02;
  heroGroup.add(crownShroud);

  const crownGoldRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.66, 0.075, 10, 48)),
    brushedGoldMat
  );
  crownGoldRim.rotation.x = Math.PI / 2;
  crownGoldRim.position.y = 10.3;
  heroGroup.add(crownGoldRim);

  // Giant 2.45m 11-blade Load-Reactive RGB Crown Exhaust Turbine
  const crownTurbine = createHardwareFan(2.45, 0.44, 11, 'y', 1, 0.85);
  crownTurbine.position.y = 10.12;
  heroGroup.add(crownTurbine);

  // 4 Tubular Brushed-Titanium Roll-Cage Grab Arches flanking the crown turbine
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.sin(a - 0.24) * 2.95, 9.74, Math.cos(a - 0.24) * 2.95),
      new THREE.Vector3(Math.sin(a - 0.14) * 2.86, 10.56, Math.cos(a - 0.14) * 2.86),
      new THREE.Vector3(Math.sin(a + 0.14) * 2.86, 10.56, Math.cos(a + 0.14) * 2.86),
      new THREE.Vector3(Math.sin(a + 0.24) * 2.95, 9.74, Math.cos(a + 0.24) * 2.95),
    ]);
    const arch = new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(archCurve, 18, 0.085, 8, false)),
      titaniumMat
    );
    heroGroup.add(arch);
  }

  // Massive 3.95m-Radius Armored Cable-Termination Collar Ring + 8 Diagonal Gusset Struts
  const collarY = 9.35;
  const collarRadius = 3.95;
  const collarRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(collarRadius, 0.2, 12, 48)),
    obsidianMat
  );
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = collarY;
  heroGroup.add(collarRing);

  const collarGoldTrim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(collarRadius + 0.18, 0.048, 8, 48)),
    brushedGoldMat
  );
  collarGoldTrim.rotation.x = Math.PI / 2;
  collarGoldTrim.position.y = collarY;
  heroGroup.add(collarGoldTrim);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const gusset = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 1.38, 0.24)), darkSteelMat);
    gusset.position.set(Math.sin(a) * 3.55, collarY - 0.44, Math.cos(a) * 3.55);
    gusset.rotation.y = a;
    gusset.rotation.x = 0.56;
    heroGroup.add(gusset);
  }

  // 64 Instanced Compression Glands around the Crown Collar receiving all loose cables
  const glandInst = new THREE.InstancedMesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 0.34, 10)),
    brushedGoldMat,
    64
  );
  for (let i = 0; i < 64; i++) {
    const isOuter = i >= 32;
    const idx = i % 32;
    const a = (idx / 32) * Math.PI * 2 + (isOuter ? Math.PI / 32 : 0);
    const r = isOuter ? collarRadius + 0.08 : 3.22;
    _pos.set(Math.sin(a) * r, isOuter ? collarY + 0.16 : 9.72, Math.cos(a) * r);
    _quat.setFromAxisAngle(_up, a);
    glandInst.setMatrixAt(i, _m4.compose(_pos, _quat, _scale.set(1, 1, 1)));
  }
  glandInst.instanceMatrix.needsUpdate = true;
  heroGroup.add(glandInst);

  // ==========================================================================
  // 4. INCREDIBLE 16.0m TECH ROOF: OVERHEAD ROTUNDA HUB + 4 CEILING TURBINES
  //    + 4 SUSPENDED ROOF TELEMETRY SCREENS + 4 EXTERNAL INGRESS BULKHEADS
  //    + 158 MAIN-ROOM-GRADE DUAL-LAYER ARMORED FIBER-OPTIC CABLES!
  // ==========================================================================
  const hubY = OFFICE_CEILING_Y - 0.82;
  const hubGroup = new THREE.Group();
  hubGroup.position.set(serverCenter.x, hubY, serverCenter.z);
  hubGroup.rotation.y = -OFFICE_SIDE_ANGLE;
  group.add(hubGroup);

  const hubCore = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(5.35, 4.85, 0.82, 8)),
    obsidianMat
  );
  hubGroup.add(hubCore);

  const hubGoldRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(5.05, 0.11, 10, 48)),
    brushedGoldMat
  );
  hubGoldRing.rotation.x = Math.PI / 2;
  hubGoldRing.position.y = -0.38;
  hubGroup.add(hubGoldRing);

  const hubGlowRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(4.3, 0.065, 8, 48)),
    coreCyanGlowMat
  );
  hubGlowRing.rotation.x = Math.PI / 2;
  hubGlowRing.position.y = -0.42;
  hubGroup.add(hubGlowRing);

  // 8 Radiating Roof Girders extending from the Octagonal Rotunda Hub across the 16.0m ceiling
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const girder = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.48, 0.56, 8.2)), obsidianMat);
    girder.position.set(Math.sin(a) * 8.6, 0.14, Math.cos(a) * 8.6);
    girder.rotation.y = a;
    hubGroup.add(girder);

    const flange = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 0.08, 8.1)), satinBrassMat);
    flange.position.set(Math.sin(a) * 8.6, -0.16, Math.cos(a) * 8.6);
    flange.rotation.y = a;
    hubGroup.add(flange);
  }

  // 4 Recessed Load-Reactive Ceiling Exhaust Turbines mounted in the 16.0m roof coffers!
  for (const [tu, tv, idx] of [
    [-11.5, 8.8, 0],
    [11.5, 8.8, 1],
    [-11.5, 26.8, 2],
    [11.5, 26.8, 3],
  ] as const) {
    const cFan = createHardwareFan(1.65, 0.42, 7, 'y', idx % 2 === 0 ? 1 : -1, 0.72);
    const fPos = officeToWorld(tu, tv);
    cFan.position.set(fPos.x, OFFICE_CEILING_Y - 0.24, fPos.z);
    group.add(cFan);
  }

  // 4 Giant Angled Suspended Roof Telemetry Screens hanging around the Overhead Rotunda Hub!
  // Reuses the live high-DPI heroTex canvas so all 4 roof screens pulse with real-time metrics!
  for (let side = 0; side < 4; side++) {
    const a = (side * Math.PI) / 2;
    const scrMount = new THREE.Group();
    scrMount.rotation.y = a;

    const rDist = 7.4;
    const sY = -2.35; // y ~ 12.8m world height, clearly above OMEGA-PRIME crown!
    const sW = 5.4;
    const sH = 2.4;

    // Dual brushed-gold ceiling suspension rods connecting screen to roof girder
    for (const sx of [-1.9, 1.9]) {
      const rod = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 1.45, 8)),
        brushedGoldMat
      );
      rod.position.set(sx, sY + sH * 0.5 + 0.65, rDist);
      scrMount.add(rod);
    }

    const tilt = new THREE.Group();
    tilt.position.set(0, sY, rDist);
    tilt.rotation.x = 0.36; // Angled downward so visitors on the floor read the roof displays effortlessly!

    const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sW + 0.24, sH + 0.24, 0.16)), obsidianMat);
    housing.position.z = -0.1;
    tilt.add(housing);

    const goldBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sW + 0.28, 0.08, 0.2)), brushedGoldMat);
    goldBar.position.set(0, sH * 0.5 + 0.12, -0.06);
    tilt.add(goldBar);

    const scrPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(sW, sH)), heroScreenMat);
    scrPlane.position.z = 0.02;
    scrPlane.name = `office_roof_screen_${side}`;
    scrPlane.userData.screenTarget = 'main-office';
    scrPlane.userData.entityId = MAIN_SERVER_CORE.id;
    tilt.add(scrPlane);
    hitProxies.push(scrPlane);
    screenPickables.push(scrPlane);

    scrMount.add(tilt);
    hubGroup.add(scrMount);
  }

  // 4 External Perimeter Wall Ingress Bulkhead Junction Boxes (high at y = 14.3m on all 4 outer walls!)
  const wallBulkheads = [
    { u: 0.4, v: 0.65, w: 6.4, h: 1.25, d: 0.62 }, // South portal upper ingress
    { u: 0.4, v: OFFICE_END_V - 0.35, w: 6.4, h: 1.25, d: 0.62 }, // North back-wall external ingress
    { u: -OFFICE_HALF_W + 0.35, v: MAIN_SERVER_CORE.v, w: 0.62, h: 1.25, d: 6.4 }, // West external ingress
    { u: OFFICE_HALF_W - 0.35, v: MAIN_SERVER_CORE.v, w: 0.62, h: 1.25, d: 6.4 }, // East external ingress
  ];
  for (const bh of wallBulkheads) {
    placeBox(bh.w, bh.h, bh.d, bh.u, 14.3, bh.v, obsidianMat);
    placeBox(bh.w + 0.08, 0.1, bh.d + 0.08, bh.u, 13.66, bh.v, brushedGoldMat);
  }

  // Bottom Armored Cable Distribution Collar Ring around OMEGA-PRIME's Lower Plinth (y = 1.05m)
  const lowerDistCollar = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(3.88, 0.14, 10, 48)),
    obsidianMat
  );
  lowerDistCollar.rotation.x = Math.PI / 2;
  lowerDistCollar.position.y = 1.02;
  heroGroup.add(lowerDistCollar);
  const lowerDistGold = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(4.02, 0.045, 8, 48)),
    brushedGoldMat
  );
  lowerDistGold.rotation.x = Math.PI / 2;
  lowerDistGold.position.y = 1.02;
  heroGroup.add(lowerDistGold);

  // Twin Back-Wall Media Controller Rack Enclosures (cleanly receive lower display fiber trunks!)
  for (const cu of [-13.8, 13.8]) {
    placeBox(2.4, 2.1, 1.05, cu, 1.08, OFFICE_END_V - 0.78, obsidianMat, 0, true, true);
    placeBox(2.48, 0.08, 1.12, cu, 2.15, OFFICE_END_V - 0.78, brushedGoldMat);
  }

  // ==========================================================================
  // 4-PRE. PHYSICAL CABLE SUPPORT STRUCTURE (so NOTHING hangs in free air!)
  //
  //   a) A welded ladder-tray ring at TRAY_Y circling the server, hung from the roof
  //      girders on threaded drop rods with real hanger brackets.
  //   b) 4 vertical wall riser conduit columns taking the incoming wall trunks from the
  //      high ingress bulkheads down to tray level.
  //   c) Cross spur trays reaching in over the server crown, plus a west spur tray to
  //      the L1 cache cabinets.
  //   d) Covered floor trench ducts from the server plinth to every workstation.
  // ==========================================================================

  /** Lays one straight run of ladder tray between two local points at height y. */
  const buildTrayRun = (
    uA: number,
    vA: number,
    uB: number,
    vB: number,
    y: number,
    width = TRAY_WIDTH,
    withHangers = true,
    ceilingY = OFFICE_CEILING_Y
  ) => {
    const du = uB - uA;
    const dv = vB - vA;
    const len = Math.hypot(du, dv);
    if (len < 0.01) return;
    const midU = (uA + uB) / 2;
    const midV = (vA + vB) / 2;
    // Local yaw of the run inside office space, applied on top of the room yaw.
    const runYaw = Math.atan2(du, dv);

    // Tray side rails + perforated base pan.
    const base = placeBox(width, 0.05, len, midU, y, midV, darkSteelMat, runYaw);
    base.receiveShadow = true;
    for (const sx of [-1, 1]) {
      const railU = midU + Math.cos(runYaw) * sx * (width / 2);
      const railV = midV - Math.sin(runYaw) * sx * (width / 2);
      placeBox(0.055, 0.17, len, railU, y + 0.08, railV, titaniumMat, runYaw);
    }
    // Gold edge trim so the tray reads as finished architecture, not raw steel.
    placeBox(width + 0.06, 0.03, len, midU, y - 0.04, midV, satinBrassMat, runYaw);

    if (!withHangers) return;
    // Threaded drop rods + hanger brackets up to the roof slab, every ~2.6m.
    const steps = Math.max(2, Math.round(len / 2.6));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const hu = uA + du * t;
      const hv = vA + dv * t;
      const rodH = ceilingY - 0.3 - y;
      if (rodH <= 0.1) continue;
      for (const sx of [-1, 1]) {
        const rodU = hu + Math.cos(runYaw) * sx * (width / 2 - 0.04);
        const rodV = hv - Math.sin(runYaw) * sx * (width / 2 - 0.04);
        const rod = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.028, 0.028, rodH, 6)),
          titaniumMat
        );
        const rw = officeToWorld(rodU, rodV);
        rod.position.set(rw.x, y + 0.08 + rodH / 2, rw.z);
        rod.matrixAutoUpdate = false;
        rod.updateMatrix();
        group.add(rod);
      }
      // Cross hanger bracket under the tray.
      placeBox(width + 0.14, 0.05, 0.07, hu, y - 0.06, hv, titaniumMat, runYaw);
    }
  };

  // (a) The ceiling tray ring: 4 straight runs between the 4 corners.
  for (let i = 0; i < TRAY_RING_CORNERS.length; i++) {
    const a = TRAY_RING_CORNERS[i];
    const b = TRAY_RING_CORNERS[(i + 1) % TRAY_RING_CORNERS.length];
    buildTrayRun(a.u, a.v, b.u, b.v, TRAY_Y);
    // Corner junction box where two runs meet.
    placeBox(0.95, 0.26, 0.95, a.u, TRAY_Y + 0.04, a.v, obsidianMat);
    placeBox(1.02, 0.05, 1.02, a.u, TRAY_Y + 0.19, a.v, brushedGoldMat);
  }

  // (b) 4 wall riser conduit columns under the high ingress bulkheads.
  for (const riser of WALL_RISERS) {
    const onWallU = Math.abs(riser.u) > Math.abs(riser.v - MAIN_SERVER_CORE.v);
    const colW = onWallU ? 1.3 : 0.56;
    const colD = onWallU ? 0.56 : 1.3;
    const h = riser.topY - TRAY_Y + 0.8;
    const cy = TRAY_Y - 0.4 + h / 2;

    // Trunking column body + gold front cover plate.
    placeBox(colW, h, colD, riser.u, cy, riser.v, obsidianMat, 0, true, true);
    placeBox(
      onWallU ? colW - 0.24 : 0.08,
      h - 0.3,
      onWallU ? 0.08 : colD - 0.24,
      riser.u + (onWallU ? 0 : (riser.u > 0 ? -colW / 2 : colW / 2)),
      cy,
      riser.v + (onWallU ? (riser.v > MAIN_SERVER_CORE.v ? -colD / 2 : colD / 2) : 0),
      brushedGoldMat
    );
    // Bolted cover bands down the column.
    for (let s = 0; s < 4; s++) {
      const by = TRAY_Y - 0.2 + (s + 0.5) * (h / 4.4);
      placeBox(colW + 0.08, 0.1, colD + 0.08, riser.u, by, riser.v, satinBrassMat);
    }
    // Top transition box into the wall bulkhead, bottom sweeping elbow onto the tray.
    placeBox(colW + 0.18, 0.4, colD + 0.18, riser.u, riser.topY + 0.1, riser.v, darkSteelMat);
    placeBox(colW + 0.1, 0.34, colD + 0.1, riser.u, TRAY_Y - 0.3, riser.v, darkSteelMat);
  }

  // (c) Cross spur trays: from the ring in over the server crown collar, on both axes.
  const spurReach = 3.6;
  for (const corner of TRAY_RING_CORNERS) {
    const sideU = Math.sign(corner.u - MAIN_SERVER_CORE.u) || 1;
    const sideV = Math.sign(corner.v - MAIN_SERVER_CORE.v) || 1;
    // Sideways spur (constant v) and depth spur (constant u), matching buildWallRiserRoute.
    buildTrayRun(
      corner.u,
      MAIN_SERVER_CORE.v + sideV * spurReach,
      MAIN_SERVER_CORE.u + sideU * spurReach * 0.34,
      MAIN_SERVER_CORE.v + sideV * spurReach,
      TRAY_Y - 0.12,
      0.52
    );
    buildTrayRun(
      MAIN_SERVER_CORE.u + sideU * spurReach,
      corner.v,
      MAIN_SERVER_CORE.u + sideU * spurReach,
      MAIN_SERVER_CORE.v + sideV * spurReach * 0.34,
      TRAY_Y - 0.12,
      0.52
    );
  }

  // West spur tray carrying the cache bus from the server to the L1 cabinets.
  buildTrayRun(
    MAIN_SERVER_CORE.u - MAIN_SERVER_CORE.halfU - 0.3,
    MAIN_SERVER_CORE.v,
    CACHE_BAY.minU + 3.8,
    MAIN_SERVER_CORE.v,
    CACHE_SPUR_Y,
    0.86
  );
  // Distribution header tray running along the top of the cache cabinets.
  buildTrayRun(
    CACHE_BAY.minU + 3.8,
    CACHE_BAY.minV + 1.4,
    CACHE_BAY.minU + 3.8,
    CACHE_BAY.maxV - 1.4,
    CACHE_SPUR_Y,
    0.68
  );

  // (d) Covered floor trench ducts from the server plinth kerb out to every desk.
  DESK_POSITIONS.forEach((d) => {
    const ang = Math.atan2(d.u - MAIN_SERVER_CORE.u, d.v - MAIN_SERVER_CORE.v);
    const kerbR = 4.5;
    const kU = MAIN_SERVER_CORE.u + Math.sin(ang) * kerbR;
    const kV = MAIN_SERVER_CORE.v + Math.cos(ang) * kerbR;

    /** One straight leg of covered floor duct: recessed channel + slotted cover plate. */
    const trenchLeg = (uA: number, vA: number, uB: number, vB: number) => {
      const du = uB - uA;
      const dv = vB - vA;
      const len = Math.hypot(du, dv);
      if (len < 0.2) return;
      const yaw = Math.atan2(du, dv);
      const mu = (uA + uB) / 2;
      const mv = (vA + vB) / 2;
      // Duct body sunk into the slab, with brushed-gold kerb lips either side.
      placeBox(0.56, 0.16, len, mu, 0.055, mv, obsidianMat, yaw);
      for (const sx of [-1, 1]) {
        const lu = mu + Math.cos(yaw) * sx * 0.3;
        const lv = mv - Math.sin(yaw) * sx * 0.3;
        placeBox(0.07, 0.07, len, lu, 0.12, lv, satinBrassMat, yaw);
      }
      // Slotted cover plates along the run.
      const plates = Math.max(1, Math.round(len / 1.1));
      for (let p = 0; p < plates; p++) {
        const t = (p + 0.5) / plates;
        placeBox(0.5, 0.045, len / plates - 0.06, uA + du * t, 0.15, vA + dv * t, darkSteelMat, yaw);
      }
    };

    // Orthogonal duct: square off in v, then run in u (matches buildDeskTrenchRoute).
    trenchLeg(kU, kV, kU, d.v);
    trenchLeg(kU, d.v, d.u, d.v);

    // Plinth kerb transition box where cables leave the server and enter the trench.
    placeBox(0.72, 0.46, 0.72, kU, 0.23, kV, obsidianMat);
    placeBox(0.78, 0.07, 0.78, kU, 0.48, kV, brushedGoldMat);
  });

  // Collect ALL the Main-Room-Style Dual-Layer Armored Fiber-Optic Cables into 1 batched build!
  const officeArmoredSpecs: ArmoredFiberCableSpec[] = [];

  /** Builds a cable spec that follows a supported polyline route (no free-air sag). */
  const routeCurve = (pts: { x: number; y: number; z: number }[]) =>
    new THREE.CatmullRomCurve3(
      pts.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
      false,
      'catmullrom',
      0.08 // low tension: hugs the tray corners instead of ballooning off them
    );

  // --- 4A. 32 WALL-INGRESS TRUNKS: high wall bulkhead -> riser conduit -> ceiling tray
  //         ring -> cross spur -> vertical drop into the server's crown collar.
  //         Every metre of these is carried by the steel built above; none hangs free.
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < 8; k++) {
      const lane = (k - 3.5) * 0.17;
      const route = buildWallRiserRoute(side, lane);
      officeArmoredSpecs.push({
        curve: routeCurve(route),
        radius: k % 3 === 0 ? 0.07 : 0.055,
        fiberColor:
          side === 0 ? COL_ROUTER : side === 1 ? COL_DB : side === 2 ? COL_CACHE : COL_GOLD,
        segments: 44,
        twistTurns: 5.0,
        pulseSpeed: 1.05 + (k % 3) * 0.14,
        dir: 1,
        phase: side * 0.65 + k * 0.21,
      });
    }
  }

  // --- 4B. 32 ROOF-HUB-TO-CROWN-COLLAR DROPS.
  //     The rotunda hub sits directly above the server, so these are honest short
  //     VERTICAL drops from the hub underside into the collar glands below: out of the
  //     hub gland, straight down, into the collar. No sweeping free-air arcs.
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    // Drop line radius: hub gland ring tapers in slightly to the collar gland ring.
    const rTop = 3.42;
    const rBot = 3.22;
    const xTop = serverCenter.x + sinA * rTop;
    const zTop = serverCenter.z + cosA * rTop;
    const xBot = serverCenter.x + sinA * rBot;
    const zBot = serverCenter.z + cosA * rBot;

    officeArmoredSpecs.push({
      curve: routeCurve([
        { x: xTop, y: hubY - 0.3, z: zTop },
        { x: xTop, y: hubY - 1.1, z: zTop },
        // Gentle transition over the last metre into the collar gland.
        { x: xBot, y: 10.5, z: zBot },
        { x: xBot, y: 9.72, z: zBot },
      ]),
      radius: i % 4 === 0 ? 0.072 : 0.056,
      fiberColor: i % 5 === 0 ? COL_GOLD : i % 3 === 0 ? COL_CACHE : COL_ROUTER,
      segments: 22,
      twistTurns: 4.2,
      pulseSpeed: 1.0 + (i % 4) * 0.14,
      dir: 1,
      phase: i * 0.19,
    });
  }

  // A gland ring on the hub underside so every drop above terminates in real hardware.
  const hubGlandInst = new THREE.InstancedMesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.115, 0.3, 10)),
    brushedGoldMat,
    32
  );
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    _pos.set(Math.sin(a) * 3.42, -0.42, Math.cos(a) * 3.42);
    hubGlandInst.setMatrixAt(i, _m4.compose(_pos, _quat.identity(), _scale.set(1, 1, 1)));
  }
  hubGlandInst.instanceMatrix.needsUpdate = true;
  hubGroup.add(hubGlandInst);

  // 32 more collar feeds, these ones arriving along the ceiling TRAY RING and dropping in
  //    on the cross spurs: ring run -> spur -> vertical drop into the outer collar gland.
  for (let i = 0; i < 32; i++) {
    const cornerIdx = Math.floor(i / 8) % TRAY_RING_CORNERS.length;
    const subIdx = i % 8;
    const lane = (subIdx - 3.5) * 0.15;
    const corner = TRAY_RING_CORNERS[cornerIdx];
    const sideU = Math.sign(corner.u - MAIN_SERVER_CORE.u) || 1;
    const sideV = Math.sign(corner.v - MAIN_SERVER_CORE.v) || 1;
    const spurReachLocal = 3.6;

    // Alternate between the sideways spur and the depth spur on this corner.
    const useUAxis = subIdx % 2 === 0;
    const dropU =
      MAIN_SERVER_CORE.u + sideU * spurReachLocal * (useUAxis ? 1 : 0.34) + lane * 0.2;
    const dropV =
      MAIN_SERVER_CORE.v + sideV * spurReachLocal * (useUAxis ? 0.34 : 1) + lane * 0.2;

    const toW = (u: number, v: number) => officeToWorld(u, v);
    const cW = toW(corner.u + lane * 0.4, corner.v + lane * 0.4);
    const turnW = useUAxis
      ? toW(corner.u + lane * 0.4, dropV)
      : toW(dropU, corner.v + lane * 0.4);
    const dropW = toW(dropU, dropV);

    officeArmoredSpecs.push({
      curve: routeCurve([
        { x: cW.x, y: TRAY_Y, z: cW.z },
        { x: turnW.x, y: TRAY_Y - 0.12, z: turnW.z },
        { x: dropW.x, y: TRAY_Y - 0.12, z: dropW.z },
        { x: dropW.x, y: collarY + 0.9, z: dropW.z },
        { x: dropW.x, y: collarY + 0.12, z: dropW.z },
      ]),
      radius: subIdx === 1 ? 0.074 : 0.056,
      fiberColor: subIdx === 0 ? COL_CACHE : subIdx === 3 ? COL_GOLD : COL_ROUTER,
      segments: 34,
      twistTurns: 5.0,
      pulseSpeed: 0.95 + (subIdx % 4) * 0.15,
      dir: 1,
      phase: i * 0.23,
    });
  }

  // --- 4C. 24 L1 CACHE BUS TRUNKS, CARRIED ON THE WEST SPUR TRAY.
  //     Server collar -> west spur tray -> cabinet header tray -> short vertical drop into
  //     the top gland manifold of one of the 4 NVMe cabinets. 6 trunks per cabinet.
  const cacheCurves: THREE.CatmullRomCurve3[] = [];
  const cacheCabSpanV = CACHE_BAY.maxV - CACHE_BAY.minV - 1.4;
  for (let i = 0; i < 24; i++) {
    const cabIdx = Math.floor(i / 6); // 4 cabinets, 6 trunks each
    const sub = i % 6;
    const cabV = CACHE_BAY.minV + 0.7 + (cabIdx + 0.5) * (cacheCabSpanV / 4);
    const lane = (sub - 2.5) * 0.16;
    const route = buildCacheSpurRoute((sub - 2.5) * 0.5, lane, cabV + lane);
    const curve = routeCurve(route);
    cacheCurves.push(curve);
    officeArmoredSpecs.push({
      curve,
      radius: i % 4 === 0 ? 0.068 : 0.052,
      fiberColor: i % 5 === 0 ? COL_GOLD : COL_CACHE,
      segments: 38,
      twistTurns: 5.2,
      pulseSpeed: 1.2 + (i % 4) * 0.15,
      dir: i % 2 === 0 ? 1 : -1,
      phase: i * 0.27,
    });
  }

  // Twin chilled liquid-cooling overhead bridge pipes linking OMEGA-PRIME <-> L1 Cache Bay
  for (const [vo, mat] of [
    [-2.4, pipeColdMat],
    [2.4, pipeHotMat],
  ] as const) {
    const pS = officeToWorld(MAIN_SERVER_CORE.u - 3.6, MAIN_SERVER_CORE.v + vo);
    const pC = officeToWorld(CACHE_BAY.minU + 2.1, MAIN_SERVER_CORE.v + vo);
    const pM = officeToWorld(-9.8, MAIN_SERVER_CORE.v + vo);
    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(pS.x, 8.95, pS.z),
      new THREE.Vector3(pM.x, 8.2, pM.z),
      new THREE.Vector3(pC.x, 6.3, pC.z),
    ]);
    const pipeMesh = new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(pipeCurve, 22, 0.11, 10, false)),
      mat
    );
    pipeMesh.matrixAutoUpdate = false;
    pipeMesh.updateMatrix();
    group.add(pipeMesh);
  }

  // --- 4D. MAIN COMPUTER -> WORKER COMPUTER FEEDS, RUN IN THE FLOOR TRENCH DUCTS.
  // (i) 3 armored feeds per workstation (data + storage + management), each leaving the
  //     server's lower distribution collar, dropping into the covered floor duct built
  //     above, running it orthogonally to the desk, then rising through the desk's floor
  //     junction box into an under-desk termination plate wired to the worker's tower.
  DESK_POSITIONS.forEach((d, dIdx) => {
    // Floor junction box under every desk + its gold cover plate (the desk-end fitting).
    placeBox(0.62, 0.3, 0.62, d.u, 0.16, d.v, obsidianMat);
    placeBox(0.68, 0.06, 0.68, d.u, 0.33, d.v, brushedGoldMat);

    // Short vertical riser sleeve from the junction box up to the under-desk plate,
    // so the last stretch of cable is inside real trunking rather than open air.
    placeBox(0.17, 0.95, 0.17, d.u, 0.82, d.v, darkSteelMat);
    // Under-desk termination plate with 3 lit ports, facing the worker's tower.
    placeBox(0.56, 0.2, 0.12, d.u, 1.3, d.v, darkSteelMat);
    for (let p = 0; p < 3; p++) {
      placeBox(0.07, 0.05, 0.03, d.u - 0.16 + p * 0.16, 1.3, d.v - 0.08, coreCyanGlowMat);
    }

    for (let lane = -1; lane <= 1; lane++) {
      const route = buildDeskTrenchRoute(dIdx, lane);
      officeArmoredSpecs.push({
        curve: routeCurve(route),
        radius: lane === 0 ? 0.055 : 0.046,
        fiberColor: lane === 0 ? COL_ROUTER : dIdx % 2 === 0 ? COL_CACHE : COL_GOLD,
        segments: 40,
        twistTurns: 4.5,
        pulseSpeed: 1.15 + Math.abs(lane) * 0.1,
        dir: lane < 0 ? -1 : 1,
        phase: dIdx * 0.5 + lane * 0.3,
      });
    }
  });

  /**
   * Builds an orthogonal floor-duct run (server collar -> kerb box -> trench legs -> target
   * base manifold) plus the physical covered duct that carries it, for any ground-level
   * destination in the room. Keeps every low-level cable inside real trunking.
   */
  const groundDuctRoute = (
    targetU: number,
    targetV: number,
    lane: number,
    endY: number
  ): { x: number; y: number; z: number }[] => {
    const ang = Math.atan2(targetU - MAIN_SERVER_CORE.u, targetV - MAIN_SERVER_CORE.v);
    const exU = MAIN_SERVER_CORE.u + Math.sin(ang) * 3.9;
    const exV = MAIN_SERVER_CORE.v + Math.cos(ang) * 3.9;
    const kU = MAIN_SERVER_CORE.u + Math.sin(ang) * 4.5;
    const kV = MAIN_SERVER_CORE.v + Math.cos(ang) * 4.5;
    const o = lane * 0.16;
    const pts: { x: number; y: number; z: number }[] = [];
    const push = (u: number, y: number, v: number) => {
      const w = officeToWorld(u, v);
      pts.push({ x: w.x, y, z: w.z });
    };
    push(exU, 1.02, exV);
    push(kU, 0.42, kV);
    push(kU, TRENCH_Y, kV);
    push(kU + o, TRENCH_Y, targetV + o);
    push(targetU + o, TRENCH_Y, targetV + o);
    push(targetU + o, endY, targetV + o);
    return pts;
  };

  /** Lays the covered floor duct for a groundDuctRoute (orthogonal legs, kerb box). */
  const buildGroundDuct = (targetU: number, targetV: number) => {
    const ang = Math.atan2(targetU - MAIN_SERVER_CORE.u, targetV - MAIN_SERVER_CORE.v);
    const kU = MAIN_SERVER_CORE.u + Math.sin(ang) * 4.5;
    const kV = MAIN_SERVER_CORE.v + Math.cos(ang) * 4.5;
    const leg = (uA: number, vA: number, uB: number, vB: number) => {
      const du = uB - uA;
      const dv = vB - vA;
      const len = Math.hypot(du, dv);
      if (len < 0.2) return;
      const yaw = Math.atan2(du, dv);
      const mu = (uA + uB) / 2;
      const mv = (vA + vB) / 2;
      placeBox(0.5, 0.16, len, mu, 0.055, mv, obsidianMat, yaw);
      for (const sx of [-1, 1]) {
        placeBox(
          0.065,
          0.07,
          len,
          mu + Math.cos(yaw) * sx * 0.27,
          0.12,
          mv - Math.sin(yaw) * sx * 0.27,
          satinBrassMat,
          yaw
        );
      }
      const plates = Math.max(1, Math.round(len / 1.1));
      for (let p = 0; p < plates; p++) {
        const t = (p + 0.5) / plates;
        placeBox(
          0.44,
          0.045,
          len / plates - 0.06,
          uA + du * t,
          0.15,
          vA + dv * t,
          darkSteelMat,
          yaw
        );
      }
    };
    leg(kU, kV, kU, targetV);
    leg(kU, targetV, targetU, targetV);
    placeBox(0.7, 0.44, 0.7, kU, 0.22, kV, obsidianMat);
    placeBox(0.76, 0.07, 0.76, kU, 0.46, kV, brushedGoldMat);
  };

  // (ii) 8 cache-cabinet base feeds, run in floor ducts to each cabinet's base manifold.
  for (let c = 0; c < 4; c++) {
    const cv = CACHE_BAY.minV + 0.7 + (c + 0.5) * ((CACHE_BAY.maxV - CACHE_BAY.minV - 1.4) / 4);
    const targetU = CACHE_BAY.minU + 2.55;
    buildGroundDuct(targetU, cv);
    for (const lane of [-1, 1]) {
      officeArmoredSpecs.push({
        curve: routeCurve(groundDuctRoute(targetU, cv, lane, 0.26)),
        radius: 0.056,
        fiberColor: COL_CACHE,
        segments: 36,
        twistTurns: 5.0,
        pulseSpeed: 1.25,
        dir: lane > 0 ? 1 : -1,
        phase: c * 0.4 + lane * 0.2,
      });
    }
  }

  // (iii) 4 display trunks to the twin back-wall media controller racks, also in ducts.
  for (const [ri, cu] of ([-13.8, 13.8] as const).entries()) {
    const targetV = OFFICE_END_V - 1.25;
    buildGroundDuct(cu, targetV);
    for (const lane of [-1, 1]) {
      officeArmoredSpecs.push({
        curve: routeCurve(groundDuctRoute(cu, targetV, lane, 0.34)),
        radius: 0.056,
        fiberColor: COL_GOLD,
        segments: 36,
        twistTurns: 5.2,
        pulseSpeed: 1.1,
        dir: 1,
        phase: ri * 0.7 + lane * 0.2,
      });
    }
  }

  // --- 4E. 10 Swarm Uplink Armored Trunks (OMEGA-PRIME -> Main Hall AEGIS-00 Router crown box) ---
  //     Fully contained: crown egress manifold -> high tray -> riser trunking -> low tray under
  //     the portal header and across the hall -> termination box on the router's crown collar.
  {
    const U = UPLINK_TRAY_U;
    // Egress manifold bolted to the outer face of the server's crown collar ring.
    placeBox(1.0, 0.36, 0.5, U, UPLINK_HIGH_Y, UPLINK_EGRESS_V - 0.1, obsidianMat);
    placeBox(1.06, 0.05, 0.56, U, UPLINK_HIGH_Y + 0.2, UPLINK_EGRESS_V - 0.1, brushedGoldMat);
    // High tray inside the office.
    buildTrayRun(U, UPLINK_EGRESS_V - 0.3, U, UPLINK_RISER_V, UPLINK_HIGH_Y - 0.09, 0.8);
    // Riser trunking enclosing the drop from the high tray to the low tray.
    const riserH = UPLINK_HIGH_Y - UPLINK_LOW_Y + 0.5;
    const riserY = (UPLINK_HIGH_Y + UPLINK_LOW_Y) / 2;
    placeBox(1.0, riserH, 0.56, U, riserY, UPLINK_RISER_V, obsidianMat, 0, true, true);
    placeBox(0.76, riserH - 0.3, 0.06, U, riserY, UPLINK_RISER_V - 0.3, brushedGoldMat);
    for (let s = 0; s < 3; s++) {
      placeBox(1.08, 0.1, 0.64, U, UPLINK_LOW_Y + 0.2 + (s + 0.5) * ((riserH - 0.4) / 3), UPLINK_RISER_V, satinBrassMat);
    }
    // Low tray: office side (office ceiling) and hall side (hall ceiling hangers).
    buildTrayRun(U, UPLINK_RISER_V, U, 0, UPLINK_LOW_Y - 0.09, 0.8);
    buildTrayRun(U, -0.6, U, UPLINK_TERM_V, UPLINK_LOW_Y - 0.09, 0.8, true, HALL_CEILING_Y);
    // Portal sleeve where the tray passes under the header.
    placeBox(1.1, 0.36, 1.2, U, UPLINK_LOW_Y + 0.06, -0.1, darkSteelMat);
    // Termination box on the router's crown collar + mounting plate + lit gland row.
    placeBox(1.0, 0.32, 0.6, U, UPLINK_TERM_Y, UPLINK_TERM_V, obsidianMat, 0, true);
    placeBox(1.08, 0.05, 0.66, U, UPLINK_TERM_Y + 0.18, UPLINK_TERM_V, brushedGoldMat);
    placeBox(1.1, 0.5, 0.08, U, UPLINK_TERM_Y, ROUTER_OFFICE_V + 2.95, darkSteelMat);
    for (let g = 0; g < 5; g++) {
      placeBox(0.08, 0.06, 0.03, U - 0.32 + g * 0.16, UPLINK_TERM_Y + 0.04, UPLINK_TERM_V + 0.31, coreCyanGlowMat);
    }
  }
  const swarmCurves: THREE.CatmullRomCurve3[] = [];
  for (let i = 0; i < 10; i++) {
    const curve = routeCurve(buildSwarmUplinkConduitPoints((i - 4.5) * 0.06));
    swarmCurves.push(curve);
    officeArmoredSpecs.push({
      curve,
      radius: i % 3 === 0 ? 0.072 : 0.056,
      fiberColor: i % 2 === 0 ? COL_ROUTER : COL_CACHE,
      segments: 40,
      twistTurns: 6.5,
      pulseSpeed: 1.05 + (i % 3) * 0.15,
      dir: 1,
      phase: i * 0.24,
    });
  }

  // --- 4F. 8 Parallel Exascale DB Vault Armored Trunks (OMEGA-PRIME -> DB Vault) ---
  const dbCurves: THREE.CatmullRomCurve3[] = [];
  for (let i = 0; i < 8; i++) {
    const uOff = (i - 3.5) * 0.24;
    const yOff = (i % 2 === 0 ? 1 : -1) * 0.12;
    const raw = buildDbVaultConduitPoints(uOff, yOff);
    const curve = new THREE.CatmullRomCurve3(raw.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
    dbCurves.push(curve);
    officeArmoredSpecs.push({
      curve,
      radius: i % 3 === 0 ? 0.068 : 0.054,
      fiberColor: COL_DB,
      segments: 48,
      twistTurns: 7.5,
      pulseSpeed: 0.9 + (i % 3) * 0.12,
      dir: 1,
      phase: i * 0.31,
    });
  }

  // Build all 158 Main-Room-style Dual-Layer Armored Fiber-Optic Cables in just 2 GPU draw calls!
  const officeArmoredCables = buildArmoredFiberCableBatch(
    officeArmoredSpecs,
    textures.cableBraidAlbedo,
    0x111722
  );
  group.add(officeArmoredCables.group);

  // --- 4E. 80 Instanced Glowing Optical Pulses Racing Along Cache, Swarm & DB Conduits ---
  const MAX_PULSES = 80;
  const AMBIENT_COUNT = 44;
  const pulseInst = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(0.16, 0.16, 0.92)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })),
    MAX_PULSES
  );
  pulseInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pulseInst.frustumCulled = false;
  group.add(pulseInst);

  const pulses: ActivePulse[] = [];
  for (let i = 0; i < MAX_PULSES; i++) {
    if (i < AMBIENT_COUNT) {
      const kind: ConduitKind = i < 20 ? 'cache' : i < 34 ? 'swarm' : 'db';
      const curveIdx =
        kind === 'cache' ? i % cacheCurves.length : kind === 'swarm' ? i % swarmCurves.length : i % dbCurves.length;
      pulses.push({
        active: true,
        kind,
        curveIdx,
        t: (i * 0.213) % 1,
        dir: i % 2 === 0 ? 1 : -1,
        speed: kind === 'cache' ? 0.55 + (i % 4) * 0.14 : kind === 'swarm' ? 0.34 + (i % 3) * 0.08 : 0.24 + (i % 3) * 0.06,
        delay: 0,
        colorHex: kind === 'cache' ? (i % 5 === 0 ? COL_GOLD : COL_CACHE) : kind === 'swarm' ? COL_ROUTER : COL_DB,
        scaleLen: kind === 'cache' ? 0.95 : 1.35,
      });
    } else {
      pulses.push({
        active: false,
        kind: 'cache',
        curveIdx: 0,
        t: 0,
        dir: 1,
        speed: 1,
        delay: 0,
        colorHex: COL_CACHE,
        scaleLen: 1,
      });
    }
  }

  let nextBurstCursor = AMBIENT_COUNT;
  const enqueuePulse = (
    kind: ConduitKind,
    curveIdx: number,
    dir: 1 | -1,
    speed: number,
    delay: number,
    colorHex: number,
    scaleLen: number
  ) => {
    const p = pulses[nextBurstCursor];
    nextBurstCursor = AMBIENT_COUNT + ((nextBurstCursor - AMBIENT_COUNT + 1) % (MAX_PULSES - AMBIENT_COUNT));
    p.active = true;
    p.kind = kind;
    p.curveIdx = curveIdx;
    p.t = dir === 1 ? 0 : 1;
    p.dir = dir;
    p.speed = speed;
    p.delay = delay;
    p.colorHex = colorHex;
    p.scaleLen = scaleLen;
  };

  // ==========================================================================
  // 5. DEDICATED L1 NVMe CACHE STORAGE VAULT (WEST WING — LUXURY INDUSTRIAL)
  // ==========================================================================
  const cacheW = CACHE_BAY.maxU - CACHE_BAY.minU;
  const cacheLen = CACHE_BAY.maxV - CACHE_BAY.minV;
  const cacheMidU = (CACHE_BAY.minU + CACHE_BAY.maxU) / 2;
  const cacheMidV = (CACHE_BAY.minV + CACHE_BAY.maxV) / 2;

  // Recessed cold-aisle grates (polygonOffset avoids any floor flicker)
  const grateMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.2, cacheLen - 1.2)),
    grateFloorMat
  );
  const gPos = officeToWorld(CACHE_AISLE_U, cacheMidV);
  grateMesh.position.set(gPos.x, 0.032, gPos.z);
  grateMesh.rotation.x = -Math.PI / 2;
  grateMesh.rotation.z = -OFFICE_SIDE_ANGLE;
  grateMesh.matrixAutoUpdate = false;
  grateMesh.updateMatrix();
  group.add(grateMesh);

  // 4 Tall Linked 42U NVMe Cache Cabinets along the west wall
  const cabCount = 4;
  const cabSpanV = cacheLen - 1.4;
  const cabDepthV = cabSpanV / cabCount - 0.24;
  const cabH = 6.2;
  const cabU = CACHE_BAY.minU + 1.3;

  for (let c = 0; c < cabCount; c++) {
    const cv = CACHE_BAY.minV + 0.7 + (c + 0.5) * (cabSpanV / cabCount);
    placeBox(2.4, cabH, cabDepthV, cabU, cabH / 2 + 0.04, cv, obsidianMat, 0, true, true);
    // High-DPI NVMe front panel facing east (+u) toward the aisle & OMEGA-PRIME
    placeBox(0.08, cabH - 0.32, cabDepthV - 0.18, cabU + 1.22, cabH / 2 + 0.04, cv, nvmeRackFrontMat);
    // Champagne-gold crown cap + vertical rail accents
    placeBox(2.5, 0.12, cabDepthV + 0.08, cabU, cabH + 0.1, cv, brushedGoldMat);
    placeBox(0.08, cabH, 0.08, cabU + 1.24, cabH / 2 + 0.04, cv - cabDepthV / 2 + 0.04, satinBrassMat);
    placeBox(0.08, cabH, 0.08, cabU + 1.24, cabH / 2 + 0.04, cv + cabDepthV / 2 - 0.04, satinBrassMat);

    // Top load-reactive RGB exhaust fan + machined brushed-gold cable-entry gland manifold on each NVMe cabinet!
    const cabFan = createHardwareFan(0.72, 0.22, 7, 'y', c % 2 === 0 ? 1 : -1, 0.92);
    const fanWorld = officeToWorld(cabU, cv);
    cabFan.position.set(fanWorld.x, cabH + 0.24, fanWorld.z);
    group.add(cabFan);
    placeBox(0.36, 0.24, cabDepthV - 0.5, cabU + 1.0, cabH + 0.22, cv, obsidianMat);
    placeBox(0.4, 0.06, cabDepthV - 0.46, cabU + 1.0, cabH + 0.35, cv, brushedGoldMat);
    // Base cable-entry junction box for lower-manifold armored fibers
    placeBox(0.32, 0.42, 0.96, cabU + 1.24, 0.24, cv, obsidianMat);
  }

  // Clickable proxy covering the entire L1 Cache Storage Array
  const cacheProxy = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.8, cabH + 0.4, cacheLen)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  const cacheProxyPos = officeToWorld(cabU, cacheMidV);
  cacheProxy.position.set(cacheProxyPos.x, cabH / 2, cacheProxyPos.z);
  cacheProxy.rotation.y = -OFFICE_SIDE_ANGLE;
  cacheProxy.userData.entityId = 'office-cache-storage';
  cacheProxy.name = 'proxy_office_cache_storage';
  group.add(cacheProxy);
  hitProxies.push(cacheProxy);

  // 64 Illuminated Hot-Swap NVMe Drive Bays (InstancedMesh) + Chrome Latch Handles
  const cacheSlots = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.24, 0.86)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })),
    CACHE_SHELF_SLOT_COUNT
  );
  const latchInst = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.18, 0.12)),
    brushedGoldMat,
    CACHE_SHELF_SLOT_COUNT
  );
  const slotFilled = new Uint8Array(CACHE_SHELF_SLOT_COUNT);
  const slotGlow = new Float32Array(CACHE_SHELF_SLOT_COUNT);
  const slotFlashHex = new Uint32Array(CACHE_SHELF_SLOT_COUNT);
  const EMPTY_SLOT_COL = new THREE.Color(0x162436);
  let slotColorsDirty = true;

  const slotRot = new THREE.Quaternion().setFromAxisAngle(_up, -OFFICE_SIDE_ANGLE);
  for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
    const s = CACHE_SHELF_SLOTS[i];
    const w = officeToWorld(cabU + 1.32, s.z);
    _pos.set(w.x, s.y, w.z);
    cacheSlots.setMatrixAt(i, _m4.compose(_pos, slotRot, _scale.set(1, 1, 1)));
    cacheSlots.setColorAt(i, EMPTY_SLOT_COL);

    const wl = officeToWorld(cabU + 1.4, s.z - 0.34);
    _pos.set(wl.x, s.y, wl.z);
    latchInst.setMatrixAt(i, _m4.compose(_pos, slotRot, _scale.set(1, 1, 1)));
  }
  cacheSlots.instanceMatrix.needsUpdate = true;
  if (cacheSlots.instanceColor) cacheSlots.instanceColor.needsUpdate = true;
  latchInst.instanceMatrix.needsUpdate = true;
  group.add(cacheSlots, latchInst);

  // Frameless Tempered Glass Partition + Brushed Champagne-Gold Framing & Doorway Handles
  const glassH = 6.2;
  const glassPanels: Array<[number, number]> = [
    [CACHE_BAY.minV, CACHE_DOOR_V - 2.0],
    [CACHE_DOOR_V + 2.0, CACHE_BAY.maxV],
  ];
  for (const [v0, v1] of glassPanels) {
    const len = v1 - v0;
    const vm = (v0 + v1) / 2;
    const gMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, glassH - 0.24, len - 0.12)), glassMat);
    const wp = officeToWorld(CACHE_BAY.maxU, vm);
    gMesh.position.set(wp.x, glassH / 2 + 0.04, wp.z);
    gMesh.rotation.y = -OFFICE_SIDE_ANGLE;
    gMesh.renderOrder = 2;
    gMesh.matrixAutoUpdate = false;
    gMesh.updateMatrix();
    group.add(gMesh);

    // Top & bottom champagne-gold glass tracks + end mullions
    placeBox(0.16, 0.14, len, CACHE_BAY.maxU, 0.09, vm, brushedGoldMat);
    placeBox(0.16, 0.18, len, CACHE_BAY.maxU, glassH + 0.04, vm, obsidianMat);
    placeBox(0.18, glassH, 0.16, CACHE_BAY.maxU, glassH / 2 + 0.04, v0, obsidianMat);
    placeBox(0.18, glassH, 0.16, CACHE_BAY.maxU, glassH / 2 + 0.04, v1, obsidianMat);
  }
  // North & South end glass returns + header lintel over the Cache Vault doorway
  for (const vEnd of [CACHE_BAY.minV, CACHE_BAY.maxV]) {
    const gEnd = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(cacheW, glassH - 0.24, 0.07)), glassMat);
    const wp = officeToWorld(cacheMidU, vEnd);
    gEnd.position.set(wp.x, glassH / 2 + 0.04, wp.z);
    gEnd.rotation.y = -OFFICE_SIDE_ANGLE;
    gEnd.renderOrder = 2;
    gEnd.matrixAutoUpdate = false;
    gEnd.updateMatrix();
    group.add(gEnd);
    placeBox(cacheW, 0.18, 0.16, cacheMidU, glassH + 0.04, vEnd, obsidianMat);
  }
  placeBox(0.28, 0.44, cacheLen + 0.2, CACHE_BAY.maxU, glassH + 0.3, cacheMidV, obsidianMat);
  placeBox(0.32, 0.08, cacheLen + 0.24, CACHE_BAY.maxU, glassH + 0.08, cacheMidV, brushedGoldMat);

  // Live L1 Cache Telemetry Header Display mounted directly over the Cache Vault doorway
  const cacheHeaderCanvas = document.createElement('canvas');
  cacheHeaderCanvas.width = 768;
  cacheHeaderCanvas.height = 192;
  const cacheHeaderCtx = cacheHeaderCanvas.getContext('2d')!;
  canvases.push({ canvas: cacheHeaderCanvas, ctx: cacheHeaderCtx });
  const cacheHeaderTex = trackTex(new THREE.CanvasTexture(cacheHeaderCanvas));
  cacheHeaderTex.colorSpace = THREE.SRGBColorSpace;
  cacheHeaderTex.anisotropy = maxAniso;
  cacheHeaderTex.generateMipmaps = false;
  cacheHeaderTex.minFilter = THREE.LinearFilter;

  const cacheHeaderMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(5.6, 1.4)),
    trackMat(new THREE.MeshBasicMaterial({ map: cacheHeaderTex, toneMapped: false }))
  );
  const chPos = officeToWorld(CACHE_BAY.maxU + 0.19, CACHE_DOOR_V);
  cacheHeaderMesh.position.set(chPos.x, glassH + 0.42, chPos.z);
  cacheHeaderMesh.rotation.y = -OFFICE_SIDE_ANGLE + Math.PI / 2;
  cacheHeaderMesh.name = 'office_cache_header_screen';
  cacheHeaderMesh.userData.screenTarget = 'main-office';
  cacheHeaderMesh.userData.entityId = 'office-cache-storage';
  cacheHeaderMesh.matrixAutoUpdate = false;
  cacheHeaderMesh.updateMatrix();
  group.add(cacheHeaderMesh);
  hitProxies.push(cacheHeaderMesh);
  screenPickables.push(cacheHeaderMesh);

  let lastLookupLabel = 'AWAITING REQUEST STREAM';
  let lastLookupAccent = '#22d3ee';

  const triggerLookupPulse = (recordId: string, result: LookupResult<OfficeRecord>) => {
    const slotIdx = hashSlotIndex(recordId);
    const laneA = slotIdx % cacheCurves.length;
    const laneB = (slotIdx + 5) % cacheCurves.length;
    const swarmLane = slotIdx % swarmCurves.length;
    const dbLane = slotIdx % dbCurves.length;

    if (result.status === 'HIT') {
      lastLookupLabel = `L1 CACHE HIT · ${recordId}`;
      lastLookupAccent = '#34d399';
      enqueuePulse('cache', laneA, 1, 2.4, 0, COL_CACHE, 1.05);
      enqueuePulse('cache', laneB, -1, 2.6, 0.25, COL_HIT, 1.35);
      enqueuePulse('swarm', swarmLane, 1, 0.78, 0.55, COL_HIT, 1.35);
      slotGlow[slotIdx] = 1.0;
      slotFlashHex[slotIdx] = COL_HIT;
      slotColorsDirty = true;
    } else if (result.status === 'MISS_DB_HIT') {
      lastLookupLabel = `DB VAULT -> CACHE · ${recordId}`;
      lastLookupAccent = '#f59e0b';
      enqueuePulse('cache', laneA, 1, 2.5, 0, COL_FALLBACK, 0.95);
      enqueuePulse('db', dbLane, 1, 0.65, 0.2, COL_FALLBACK, 1.45);
      enqueuePulse('db', (dbLane + 1) % dbCurves.length, -1, 0.66, 1.65, COL_DB, 1.5);
      enqueuePulse('cache', laneB, 1, 2.2, 3.1, COL_CACHE, 1.35);
      slotFilled[slotIdx] = 1;
      slotGlow[slotIdx] = 1.0;
      slotFlashHex[slotIdx] = COL_FALLBACK;
      slotColorsDirty = true;
    } else {
      lastLookupLabel = `NOT FOUND · ${recordId}`;
      lastLookupAccent = '#f87171';
      enqueuePulse('cache', laneA, 1, 2.6, 0, COL_FALLBACK, 0.9);
      enqueuePulse('db', dbLane, 1, 0.68, 0.2, COL_NOTFOUND, 1.25);
      enqueuePulse('db', dbLane, -1, 0.7, 1.55, COL_NOTFOUND, 1.25);
    }
    screensDirty = true;
  };

  // ==========================================================================
  // 6. 4 EXECUTIVE COMMAND WORKSTATIONS + LIVE DATA ON ALL 8 DESK MONITORS
  //    + 4 PROPERLY SEATED ENGINEERS (EXACT WORLD-SPACE ALIGNMENT)
  // ==========================================================================
  interface DeskMonitorHandle {
    role: string;
    stationIdx: number;
    leftCtx: CanvasRenderingContext2D;
    leftTex: THREE.CanvasTexture;
    rightCtx: CanvasRenderingContext2D;
    rightTex: THREE.CanvasTexture;
  }
  const deskMonitors: DeskMonitorHandle[] = [];

  const deskPadMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0f1520, roughness: 0.9, metalness: 0.05 })
  );
  const kbGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.35,
      roughness: 0.24,
    })
  );

  const createDeskMonitorTexture = (): {
    ctx: CanvasRenderingContext2D;
    tex: THREE.CanvasTexture;
  } => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 288;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    canvases.push({ canvas, ctx });

    const tex = trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return { ctx, tex };
  };

  const buildErgonomicWorkstation = (d: (typeof DESK_POSITIONS)[number], stationIdx: number) => {
    const deskW = officeToWorld(d.u, d.v);
    const seatW = officeToWorld(d.seatU, d.seatV);
    const seatToDeskYaw = Math.atan2(deskW.x - seatW.x, deskW.z - seatW.z);
    const seatDist = Math.hypot(deskW.x - seatW.x, deskW.z - seatW.z);

    const station = new THREE.Group();
    station.name = `office_workstation_${d.id}`;
    station.position.set(deskW.x, 0.024, deskW.z);
    station.rotation.y = seatToDeskYaw;
    group.add(station);

    const wDesk = DESK_HALF_U * 2;
    const dDesk = DESK_HALF_V * 2;
    const deskY = 1.56;

    // Beveled executive walnut desktop with brushed champagne-gold front trim
    const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(wDesk, 0.1, dDesk)), woodMat);
    top.position.y = deskY;
    top.castShadow = !isSoftwareGl;
    top.receiveShadow = true;
    station.add(top);

    const goldEdge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(wDesk + 0.02, 0.035, 0.03)),
      brushedGoldMat
    );
    goldEdge.position.set(0, deskY + 0.02, -dDesk * 0.5);
    station.add(goldEdge);

    const underStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(wDesk - 0.36, 0.032, 0.045)),
      deskGlowMat
    );
    underStrip.position.set(0, deskY - 0.07, -dDesk * 0.44);
    station.add(underStrip);

    // Matte-obsidian C-frame legs + modesty panel
    for (const sx of [-1, 1]) {
      const lx = sx * (DESK_HALF_U - 0.16);
      const col = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.11, deskY - 0.06, 0.16)),
        obsidianMat
      );
      col.position.set(lx, (deskY - 0.06) / 2, 0.24);
      station.add(col);

      const foot = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, 0.07, dDesk - 0.18)),
        obsidianMat
      );
      foot.position.set(lx, 0.035, 0);
      station.add(foot);
    }
    const modesty = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(wDesk - 0.34, 0.64, 0.055)),
      obsidianMat
    );
    modesty.position.set(0, deskY - 0.42, dDesk * 0.44);
    station.add(modesty);

    // Desk mat + backlit mechanical keyboard + mouse + espresso cup
    const deskPad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.66, 0.015, 0.64)), deskPadMat);
    deskPad.position.set(-0.08, deskY + 0.058, -0.34);
    station.add(deskPad);

    const kb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 0.032, 0.28)), obsidianMat);
    kb.position.set(-0.18, deskY + 0.076, -0.36);
    station.add(kb);

    const kbGlow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.76, 0.2)), kbGlowMat);
    kbGlow.rotation.x = -Math.PI / 2;
    kbGlow.position.set(-0.18, deskY + 0.096, -0.36);
    station.add(kbGlow);

    const mouse = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.04, 0.18)), titaniumMat);
    mouse.position.set(0.46, deskY + 0.078, -0.34);
    station.add(mouse);

    const mug = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.068, 0.058, 0.16, 12)),
      brushedGoldMat
    );
    mug.position.set(-1.18, deskY + 0.13, -0.26);
    station.add(mug);

    // Compact workstation tower tucked under right side
    const pcTower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.78, 0.72)), obsidianMat);
    pcTower.position.set(DESK_HALF_U - 0.42, 0.44, 0.18);
    station.add(pcTower);
    const pcStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.035, 0.62, 0.035)),
      coreCyanGlowMat
    );
    pcStrip.position.set(DESK_HALF_U - 0.58, 0.46, -0.18);
    station.add(pcStrip);

    // Dual slim angled monitors WITH LIVE DATA CANVAS TEXTURES (zero blank screens!)
    const leftScreen = createDeskMonitorTexture();
    const rightScreen = createDeskMonitorTexture();
    deskMonitors.push({
      role: d.role,
      stationIdx,
      leftCtx: leftScreen.ctx,
      leftTex: leftScreen.tex,
      rightCtx: rightScreen.ctx,
      rightTex: rightScreen.tex,
    });

    const monConfigs = [
      { mx: -0.68, rotY: 0.16, tex: leftScreen.tex },
      { mx: 0.68, rotY: -0.16, tex: rightScreen.tex },
    ];
    for (const mc of monConfigs) {
      const stand = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.034, 0.046, 0.5, 10)),
        titaniumMat
      );
      stand.position.set(mc.mx * 0.88, deskY + 0.29, 0.48);
      station.add(stand);

      const monGroup = new THREE.Group();
      monGroup.position.set(mc.mx, deskY + 0.66, 0.36);
      monGroup.rotation.y = mc.rotY;

      const shell = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.26, 0.74, 0.05)), obsidianMat);
      monGroup.add(shell);

      const chin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.26, 0.025, 0.055)), brushedGoldMat);
      chin.position.y = -0.36;
      monGroup.add(chin);

      const screenFace = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(1.18, 0.66)),
        trackMat(new THREE.MeshBasicMaterial({ map: mc.tex, toneMapped: false }))
      );
      screenFace.rotation.y = Math.PI; // Faces -Z directly toward seated engineer!
      screenFace.position.z = -0.029;
      screenFace.userData.screenTarget = 'main-office';
      screenFace.userData.entityId = MAIN_SERVER_CORE.id;
      monGroup.add(screenFace);
      screenPickables.push(screenFace);

      station.add(monGroup);
    }

    // Sculpted ergonomic executive chair at EXACT seat position (0, 0, -seatDist) facing +Z!
    const chair = new THREE.Group();
    chair.position.set(0, 0, -seatDist);
    station.add(chair);

    const piston = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.055, 0.068, 0.82, 12)),
      brushedGoldMat
    );
    piston.position.y = 0.48;
    chair.add(piston);

    for (let s = 0; s < 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.085, 0.055, 0.52)), obsidianMat);
      spoke.position.set(Math.sin(a) * 0.24, 0.08, Math.cos(a) * 0.24);
      spoke.rotation.y = a;
      chair.add(spoke);
    }

    const seatPad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.98, 0.13, 0.94)), chairFabricMat);
    seatPad.position.set(0, 0.94, 0);
    seatPad.castShadow = !isSoftwareGl;
    chair.add(seatPad);

    const backRest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 1.18, 0.12)), chairFabricMat);
    backRest.position.set(0, 1.62, -0.44);
    backRest.rotation.x = -0.08;
    backRest.castShadow = !isSoftwareGl;
    chair.add(backRest);

    const headRest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.24, 0.1)), obsidianMat);
    headRest.position.set(0, 2.34, -0.5);
    chair.add(headRest);

    for (const ax of [-0.52, 0.52]) {
      const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.075, 0.065, 0.56)), obsidianMat);
      arm.position.set(ax, 1.34, -0.04);
      chair.add(arm);
    }

    return { seatW, seatToDeskYaw };
  };

  const seatBindings = DESK_POSITIONS.map((d, i) => buildErgonomicWorkstation(d, i));

  // Spawn 4 studio-sculpted seated engineers aligned 1:1 with their chairs & live monitors
  const { createHumanActorSlot, attachPlyTechnicianToSlot } = createPlyTechnicianKit(
    trackGeo,
    trackMat,
    textures.contactShadow,
    isSoftwareGl
  );
  const dummyHumanGeo = trackGeo(new THREE.BufferGeometry());

  interface SeatedEngineer {
    parts: ArticulatedHumanParts;
    phase: number;
  }
  const seated: SeatedEngineer[] = seatBindings.map(({ seatW, seatToDeskYaw }, i) => {
    const parts = createHumanActorSlot();
    parts.root.position.set(seatW.x, 0.024, seatW.z);
    parts.root.rotation.y = seatToDeskYaw;
    attachPlyTechnicianToSlot(parts, dummyHumanGeo, {
      gender: i % 2 === 0 ? 'female' : 'male',
      variantIdx: i + 1,
      withHiVisVest: false,
      withTools: false,
      isSeated: true,
      seatHeight: 1.0,
    });
    group.add(parts.root);
    return { parts, phase: i * 1.37 };
  });

  // ==========================================================================
  // 7. MANY HUGE CINEMA MEGA-SCREENS (BACK WALL + CURVED EAST MASTER WALL
  //    + WEST OVER-CACHE MEGA-SCREEN + SOUTH PORTAL MEZZANINE BANNER)
  // ==========================================================================
  interface ScreenHandle {
    kind: (typeof VIDEO_WALL)[number]['kind'];
    ctx: CanvasRenderingContext2D;
    tex: THREE.CanvasTexture;
  }
  const screens: ScreenHandle[] = [];

  // 7A. 6 Giant Back-Wall Cinema Panels (VIDEO_WALL) with obsidian & gold bezels
  for (const cfg of VIDEO_WALL) {
    const canvas = document.createElement('canvas');
    canvas.width = cfg.width > 8 ? 1024 : 512;
    canvas.height = Math.round((canvas.width * cfg.height) / cfg.width);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    canvases.push({ canvas, ctx });

    const tex = trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;

    const scr = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(cfg.width, cfg.height)),
      trackMat(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }))
    );
    const w = officeToWorld(cfg.u, VIDEO_WALL_V - 0.04);
    scr.position.set(w.x, cfg.y, w.z);
    scr.rotation.y = -OFFICE_SIDE_ANGLE + Math.PI;
    scr.matrixAutoUpdate = false;
    scr.updateMatrix();
    scr.name = `office_screen_${cfg.id}`;
    scr.userData.screenTarget = 'main-office';
    scr.userData.entityId = MAIN_SERVER_CORE.id;
    group.add(scr);
    hitProxies.push(scr);
    screenPickables.push(scr);

    // Luxury obsidian bezel + champagne-gold crown & sill trim
    placeBox(cfg.width + 0.24, cfg.height + 0.24, 0.14, cfg.u, cfg.y, VIDEO_WALL_V + 0.06, obsidianMat);
    placeBox(cfg.width + 0.28, 0.07, 0.18, cfg.u, cfg.y + cfg.height / 2 + 0.13, VIDEO_WALL_V + 0.04, brushedGoldMat);
    placeBox(cfg.width + 0.28, 0.07, 0.18, cfg.u, cfg.y - cfg.height / 2 - 0.13, VIDEO_WALL_V + 0.04, brushedGoldMat);

    screens.push({ kind: cfg.kind, ctx, tex });
  }

  // Helper to build a large framed wall mega-screen facing inward
  const createCinemaMegaScreen = (
    name: string,
    u: number,
    v: number,
    y: number,
    width: number,
    height: number,
    localYaw: number,
    canvasW: number,
    canvasH: number,
    curvedRadius = 0
  ): { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } => {
    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#060c16';
    ctx.fillRect(0, 0, canvasW, canvasH);
    canvases.push({ canvas, ctx });

    const tex = trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;

    const screenGroup = new THREE.Group();
    const wp = officeToWorld(u, v);
    screenGroup.position.set(wp.x, y, wp.z);
    screenGroup.rotation.y = -OFFICE_SIDE_ANGLE + localYaw;
    group.add(screenGroup);

    let scrMesh: THREE.Mesh;
    if (curvedRadius > 0) {
      const arcAngle = width / curvedRadius;
      const geo = trackGeo(
        new THREE.CylinderGeometry(
          curvedRadius,
          curvedRadius,
          height,
          40,
          1,
          true,
          Math.PI - arcAngle / 2,
          arcAngle
        )
      );
      // Flip X scale inside-out so the concave inner side renders cleanly toward the room!
      geo.scale(-1, 1, 1);
      scrMesh = new THREE.Mesh(
        geo,
        trackMat(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.FrontSide }))
      );
      scrMesh.position.z = curvedRadius - 0.35;
      screenGroup.add(scrMesh);

      // Curved obsidian housing + top & bottom champagne-gold arch rails
      const backGeo = trackGeo(
        new THREE.CylinderGeometry(
          curvedRadius + 0.14,
          curvedRadius + 0.14,
          height + 0.32,
          40,
          1,
          true,
          Math.PI - arcAngle / 2 - 0.015,
          arcAngle + 0.03
        )
      );
      const backMesh = new THREE.Mesh(backGeo, obsidianMat);
      backMesh.position.z = curvedRadius - 0.35;
      screenGroup.add(backMesh);

      for (const ty of [-height / 2 - 0.14, height / 2 + 0.14]) {
        const railGeo = trackGeo(
          new THREE.CylinderGeometry(
            curvedRadius - 0.04,
            curvedRadius - 0.04,
            0.12,
            40,
            1,
            true,
            Math.PI - arcAngle / 2 - 0.01,
            arcAngle + 0.02
          )
        );
        railGeo.scale(-1, 1, 1);
        const rail = new THREE.Mesh(railGeo, brushedGoldMat);
        rail.position.set(0, ty, curvedRadius - 0.35);
        screenGroup.add(rail);
      }
    } else {
      const housing = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(width + 0.34, height + 0.34, 0.2)),
        obsidianMat
      );
      housing.position.z = -0.14;
      screenGroup.add(housing);

      const topGold = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(width + 0.4, 0.1, 0.26)),
        brushedGoldMat
      );
      topGold.position.set(0, height / 2 + 0.18, -0.1);
      const botGold = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(width + 0.4, 0.1, 0.26)),
        brushedGoldMat
      );
      botGold.position.set(0, -height / 2 - 0.18, -0.1);
      screenGroup.add(topGold, botGold);

      scrMesh = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(width, height)),
        trackMat(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }))
      );
      scrMesh.position.z = 0.01;
      screenGroup.add(scrMesh);
    }

    scrMesh.name = name;
    scrMesh.userData.screenTarget = 'main-office';
    scrMesh.userData.entityId = MAIN_SERVER_CORE.id;
    hitProxies.push(scrMesh);
    screenPickables.push(scrMesh);

    return { ctx, tex };
  };

  // 7B. GIANT CURVED EAST-WALL MASTER LIVE API REQUEST WALL (18.4m x 6.2m, facing West into the room!)
  const eastMasterWall = createCinemaMegaScreen(
    'office_mega_east_live_api',
    OFFICE_HALF_W - 0.85,
    18.8,
    7.8,
    18.4,
    6.2,
    -Math.PI / 2,
    1536,
    544,
    36
  );

  // 7C. GIANT WEST-WALL OVER-CACHE TOPOLOGY & HEATMAP MEGA-SCREEN (16.8m x 4.5m, above Cache Vault!)
  const westTopologyWall = createCinemaMegaScreen(
    'office_mega_west_topology',
    CACHE_BAY.maxU + 0.08,
    17.5,
    10.45,
    16.8,
    4.5,
    Math.PI / 2,
    1280,
    360,
    0
  );

  // 7D. GRAND SOUTH PORTAL MEZZANINE GLOBAL LIVE STATUS MEGA-SCREEN (13.8m x 3.8m, facing +v into room!)
  const southBannerWall = createCinemaMegaScreen(
    'office_mega_south_banner',
    0.2,
    1.65,
    11.1,
    13.8,
    3.8,
    0,
    1280,
    360,
    0
  );

  // Architectural sovereign crest sign above the back center bay
  const crestCanvas = document.createElement('canvas');
  crestCanvas.width = 1024;
  crestCanvas.height = 160;
  const crestCtx = crestCanvas.getContext('2d')!;
  crestCtx.fillStyle = '#090e19';
  crestCtx.fillRect(0, 0, 1024, 160);
  crestCtx.fillStyle = '#d6b06b';
  crestCtx.fillRect(0, 0, 1024, 6);
  crestCtx.fillRect(0, 154, 1024, 6);
  crestCtx.font = '700 46px "IBM Plex Sans", system-ui, sans-serif';
  crestCtx.fillStyle = '#f8e6be';
  crestCtx.textAlign = 'center';
  crestCtx.textBaseline = 'middle';
  crestCtx.fillText('OMEGA-PRIME · SOVEREIGN KEY MASTER', 512, 66);
  crestCtx.font = '600 22px "IBM Plex Mono", monospace';
  crestCtx.fillStyle = '#38bdf8';
  crestCtx.fillText('EXECUTIVE REQUEST ORCHESTRATION HALL  ·  L1 NVMe CACHE  ·  SWARM DISPATCH', 512, 118);
  canvases.push({ canvas: crestCanvas, ctx: crestCtx });
  const crestTex = trackTex(new THREE.CanvasTexture(crestCanvas));
  crestTex.colorSpace = THREE.SRGBColorSpace;
  crestTex.anisotropy = maxAniso;
  const crestMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(13.2, 2.05)),
    trackMat(new THREE.MeshBasicMaterial({ map: crestTex, toneMapped: false }))
  );
  const crestPos = officeToWorld(0.4, VIDEO_WALL_V - 0.08);
  crestMesh.position.set(crestPos.x, 12.6, crestPos.z);
  crestMesh.rotation.y = -OFFICE_SIDE_ANGLE + Math.PI;
  crestMesh.matrixAutoUpdate = false;
  crestMesh.updateMatrix();
  group.add(crestMesh);

  // Subtle glowing floor guide paths (polygonOffset prevents Z-fighting)
  const addFloorInlay = (fromU: number, fromV: number, toU: number, toV: number, hex: number) => {
    const len = Math.hypot(toU - fromU, toV - fromV);
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0.44,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const mesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.22, len)), mat);
    const w = officeToWorld((fromU + toU) / 2, (fromV + toV) / 2);
    mesh.position.set(w.x, 0.036, w.z);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = -OFFICE_SIDE_ANGLE - Math.atan2(toU - fromU, toV - fromV);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  };
  addFloorInlay(0.4, 1.4, 0.4, MAIN_SERVER_CORE.v - 4.7, COL_ROUTER);
  addFloorInlay(MAIN_SERVER_CORE.u - 4.7, MAIN_SERVER_CORE.v, CACHE_BAY.maxU + 0.2, MAIN_SERVER_CORE.v, COL_CACHE);

  // ==========================================================================
  // 8. LIVE DUMMY API REQUEST STREAM ENGINE (READY FOR REAL API SWAP)
  // ==========================================================================
  let snapshot: OfficeSnapshot | null = null;
  let routerSummary: RouterSummary | null = null;
  let screensDirty = true;
  let screenTimer = 0;
  let lastSnapshotKey = '';

  const liveRequests: LiveApiRequestEntry[] = [];
  const rpsHistory: number[] = Array.from({ length: 48 }, (_, i) => 1180 + Math.round(Math.sin(i * 0.35) * 260));
  let dummySeq = 48100;
  let dummyReqTimer = 0;
  let dummyRps = 1340;
  let dummySeed = 13379;
  const dummyRand = () => {
    dummySeed = (dummySeed * 1664525 + 1013904223) >>> 0;
    return dummySeed / 4294967296;
  };

  const pushDummyRequest = () => {
    dummySeq++;
    const ep = DUMMY_ENDPOINTS[Math.floor(dummyRand() * DUMMY_ENDPOINTS.length)];
    const r = dummyRand();
    const route: LiveApiRequestEntry['route'] =
      ep.cacheable && r < 0.62 ? 'L1 CACHE' : r < 0.88 ? 'SWARM' : 'DB->CACHE';
    const nodeNum = 1 + Math.floor(dummyRand() * Math.max(1, routerSummary?.totalNodes ?? 8));
    const status = r > 0.985 ? 404 : ep.method === 'POST' ? 201 : route === 'L1 CACHE' && r < 0.14 ? 304 : 200;
    const latencyMs =
      route === 'L1 CACHE'
        ? +(0.8 + dummyRand() * 2.4).toFixed(1)
        : route === 'SWARM'
          ? +(4.5 + dummyRand() * 14.5).toFixed(1)
          : +(13.0 + dummyRand() * 22.0).toFixed(1);
    const now = new Date();
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const timeStr = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;

    liveRequests.unshift({
      seq: dummySeq,
      reqId: `REQ-${dummySeq.toString(16).toUpperCase().slice(-5)}`,
      timeStr,
      method: ep.method,
      endpoint: ep.path,
      status,
      route,
      targetNode: route === 'L1 CACHE' ? `NVMe-S${(dummySeq % 64).toString().padStart(2, '0')}` : route === 'SWARM' ? `AEGIS->N${nodeNum.toString().padStart(2, '0')}` : 'DB-VAULT',
      latencyMs,
      payloadKb: +(1.2 + dummyRand() * 38.4).toFixed(1),
      region: DUMMY_REGIONS[dummySeq % DUMMY_REGIONS.length],
    });
    if (liveRequests.length > 24) liveRequests.pop();

    const loadBoost = routerSummary ? routerSummary.coreLoad * 12 : 420;
    dummyRps = Math.max(480, Math.round(920 + loadBoost + (dummyRand() - 0.48) * 320));
    rpsHistory.push(dummyRps);
    if (rpsHistory.length > 48) rpsHistory.shift();
  };

  // Seed initial 16 dummy live requests so every screen & desk monitor is rich on frame 1!
  for (let i = 0; i < 16; i++) pushDummyRequest();

  // ==========================================================================
  // 9. HIGH-DPI CANVAS TELEMETRY RENDERERS (THROTTLED TO 4 HZ)
  // ==========================================================================
  const drawKpi = (
    ctx: CanvasRenderingContext2D,
    label: string,
    value: string,
    sub: string,
    accent: string
  ) => {
    const { width: W, height: H } = ctx.canvas;
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 6);
    ctx.fillStyle = 'rgba(214, 176, 107, 0.22)';
    ctx.fillRect(0, H - 3, W, 3);
    ctx.font = '600 22px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label.toUpperCase(), 20, 24);
    ctx.font = '700 76px "IBM Plex Mono", monospace';
    ctx.fillStyle = accent;
    ctx.fillText(value, 20, 66);
    ctx.font = '500 20px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(sub, 20, H - 44);
  };

  const drawCacheHeaderScreen = () => {
    const W = cacheHeaderCanvas.width;
    const H = cacheHeaderCanvas.height;
    const ctx = cacheHeaderCtx;
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(0, 0, W, 6);
    ctx.fillStyle = '#d6b06b';
    ctx.fillRect(0, H - 4, W, 4);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 30px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('L1 NVMe CACHE STORAGE ARRAY', 22, 18);

    const cs = snapshot?.cacheStats;
    ctx.font = '600 20px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(
      cs
        ? `HIT ${cs.hitRatePct.toFixed(1)}%   SLOTS ${cs.entries}/${cs.capacity}   EVICT ${cs.evictions}   BUS 24x400G`
        : '64-BAY NVMe FLASH BANK · 24x400G DIRECT CATENARY BUS ACTIVE',
      22,
      62
    );

    const cols = 32;
    const rows = 2;
    const cellW = 20;
    const cellH = 26;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const filled = slotFilled[idx] === 1;
        const glowing = slotGlow[idx] > 0.1;
        ctx.fillStyle = glowing ? '#34d399' : filled ? '#22d3ee' : '#1b273b';
        ctx.fillRect(22 + c * (cellW + 2.5), 108 + r * (cellH + 8), cellW, cellH);
      }
    }
    cacheHeaderTex.needsUpdate = true;
  };

  const drawHeroServerScreen = () => {
    const W = heroCanvas.width;
    const H = heroCanvas.height;
    const ctx = heroCtx;
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#d6b06b';
    ctx.fillRect(0, 0, W, 7);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 30px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#f8e6be';
    ctx.fillText('OMEGA-PRIME · KEY MASTER SERVER', 24, 22);

    ctx.font = '500 18px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('PRIMARY DISPATCH -> AEGIS-00 SWARM  ·  L1 NVMe CACHE  ·  DB VAULT', 24, 62);

    const cs = snapshot?.cacheStats;
    const ds = snapshot?.dbStats;
    const tiles = [
      { title: 'LIVE RPS', val: `${dummyRps}`, col: '#38bdf8' },
      { title: 'L1 CACHE HIT', val: cs ? `${cs.hitRatePct.toFixed(1)}%` : '94.2%', col: '#34d399' },
      { title: 'SWARM NODES', val: routerSummary ? `${routerSummary.onlineNodes}/${routerSummary.totalNodes}` : '8/8', col: '#d6b06b' },
      { title: 'DB FALLBACKS', val: ds ? `${ds.reads}` : '14', col: '#a78bfa' },
    ];
    tiles.forEach((t, idx) => {
      const tx = 24 + idx * 182;
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fillRect(tx, 102, 170, 106);
      ctx.fillStyle = t.col;
      ctx.fillRect(tx, 102, 170, 4);
      ctx.font = '600 15px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(t.title, tx + 12, 118);
      ctx.font = '700 34px "IBM Plex Mono", monospace';
      ctx.fillStyle = t.col;
      ctx.fillText(t.val, tx + 12, 154);
    });

    // Live request ticker directly on OMEGA-PRIME's hull screens
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.fillRect(24, 226, W - 48, 228);
    ctx.fillStyle = lastLookupAccent;
    ctx.fillRect(24, 226, 5, 228);

    ctx.font = '600 16px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#d6b06b';
    ctx.fillText(`LIVE DISPATCH FEED  ·  ${lastLookupLabel}`, 42, 238);

    for (let i = 0; i < 6 && i < liveRequests.length; i++) {
      const req = liveRequests[i];
      const ry = 272 + i * 29;
      ctx.font = '600 17px "IBM Plex Mono", monospace';
      ctx.fillStyle = req.route === 'L1 CACHE' ? '#34d399' : req.route === 'SWARM' ? '#38bdf8' : '#f59e0b';
      ctx.fillText(req.method.padEnd(5), 42, ry);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(req.endpoint.slice(0, 29), 112, ry);
      ctx.fillStyle = req.route === 'L1 CACHE' ? '#22d3ee' : req.route === 'SWARM' ? '#d6b06b' : '#a78bfa';
      ctx.fillText(req.targetNode, 466, ry);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`${req.latencyMs.toFixed(1)}ms`, 640, ry);
    }

    heroTex.needsUpdate = true;
  };

  // GIANT CURVED EAST-WALL MASTER LIVE API REQUEST FIREHOSE (1536 x 544)
  const drawEastMasterWall = () => {
    const ctx = eastMasterWall.ctx;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    ctx.fillStyle = '#050a14';
    ctx.fillRect(0, 0, W, H);

    // Luxury top gold & cyan header bar
    ctx.fillStyle = '#d6b06b';
    ctx.fillRect(0, 0, W, 7);
    ctx.fillStyle = 'rgba(214, 176, 107, 0.08)';
    ctx.fillRect(0, 7, W, 74);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 32px "IBM Plex Sans", system-ui, sans-serif';
    ctx.fillStyle = '#f8e6be';
    ctx.fillText('LIVE INCOMING API REQUEST STREAM · OMEGA-PRIME MASTER INGRESS', 28, 22);

    // Status pill indicating dummy stream ready for live API hook
    ctx.fillStyle = 'rgba(34, 211, 238, 0.16)';
    ctx.fillRect(W - 446, 20, 418, 42);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.strokeRect(W - 446, 20, 418, 42);
    ctx.font = '600 18px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('● DUMMY STREAM ACTIVE · API READY', W - 428, 31);

    // Left 68%: High-density Live API Request Firehose Table
    const tableW = 1040;
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(24, 96, tableW, 38);
    ctx.font = '600 16px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('TIME', 36, 106);
    ctx.fillText('REQ ID', 142, 106);
    ctx.fillText('METHOD', 268, 106);
    ctx.fillText('ENDPOINT', 362, 106);
    ctx.fillText('CODE', 686, 106);
    ctx.fillText('ROUTE TARGET', 762, 106);
    ctx.fillText('LATENCY', 944, 106);

    for (let i = 0; i < 11 && i < liveRequests.length; i++) {
      const req = liveRequests[i];
      const ry = 142 + i * 35;
      if (i % 2 === 0) {
        ctx.fillStyle = i === 0 ? 'rgba(34, 211, 238, 0.10)' : 'rgba(255,255,255,0.02)';
        ctx.fillRect(24, ry - 4, tableW, 33);
      }
      ctx.font = '500 18px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#64748b';
      ctx.fillText(req.timeStr, 36, ry + 2);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(req.reqId, 142, ry + 2);

      ctx.fillStyle =
        req.method === 'GET' ? '#38bdf8' : req.method === 'POST' ? '#34d399' : '#f59e0b';
      ctx.fillText(req.method, 268, ry + 2);

      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(req.endpoint, 362, ry + 2);

      ctx.fillStyle = req.status >= 400 ? '#f87171' : '#34d399';
      ctx.fillText(String(req.status), 686, ry + 2);

      ctx.fillStyle =
        req.route === 'L1 CACHE' ? '#22d3ee' : req.route === 'SWARM' ? '#d6b06b' : '#a78bfa';
      ctx.fillText(req.targetNode, 762, ry + 2);

      ctx.fillStyle = req.latencyMs < 5 ? '#34d399' : req.latencyMs < 18 ? '#38bdf8' : '#f59e0b';
      ctx.fillText(`${req.latencyMs.toFixed(1)} ms`, 944, ry + 2);
    }

    // Right 30%: Live RPS Sparkline & Dispatch Breakdown Panel
    const rx = 1090;
    const rw = W - rx - 24;
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.fillRect(rx, 96, rw, 424);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(rx, 96, rw, 4);

    ctx.font = '600 18px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('INGRESS THROUGHPUT (REQ/S)', rx + 20, 114);
    ctx.font = '700 62px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`${dummyRps.toLocaleString()}`, rx + 20, 144);

    // Live Area Waveform Chart
    const gx = rx + 20;
    const gy = 230;
    const gw = rw - 40;
    const gh = 136;
    ctx.fillStyle = '#09111f';
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeStyle = 'rgba(148,163,184,0.14)';
    ctx.lineWidth = 1;
    for (let l = 1; l < 4; l++) {
      ctx.beginPath();
      ctx.moveTo(gx, gy + (gh * l) / 4);
      ctx.lineTo(gx + gw, gy + (gh * l) / 4);
      ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i < rpsHistory.length; i++) {
      const px = gx + (i / (rpsHistory.length - 1)) * gw;
      const norm = THREE.MathUtils.clamp((rpsHistory[i] - 400) / 2200, 0.05, 0.96);
      const py = gy + gh - norm * gh;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineTo(gx + gw, gy + gh);
    ctx.lineTo(gx, gy + gh);
    ctx.closePath();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.16)';
    ctx.fill();

    // Dispatch mix bars
    const cs = snapshot?.cacheStats;
    const hitPct = cs ? cs.hitRatePct : 64.5;
    const swarmPct = Math.max(12, Math.min(48, 100 - hitPct - 11));
    const dbPct = Math.max(4, 100 - hitPct - swarmPct);
    const bars = [
      { label: `L1 NVMe CACHE (${hitPct.toFixed(0)}%)`, pct: hitPct / 100, col: '#22d3ee' },
      { label: `AEGIS SWARM (${swarmPct.toFixed(0)}%)`, pct: swarmPct / 100, col: '#d6b06b' },
      { label: `DB VAULT FALLBACK (${dbPct.toFixed(0)}%)`, pct: dbPct / 100, col: '#a78bfa' },
    ];
    bars.forEach((b, idx) => {
      const by = 384 + idx * 42;
      ctx.font = '600 15px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(b.label, gx, by);
      ctx.fillStyle = '#142033';
      ctx.fillRect(gx, by + 20, gw, 12);
      ctx.fillStyle = b.col;
      ctx.fillRect(gx, by + 20, Math.max(8, gw * b.pct), 12);
    });

    eastMasterWall.tex.needsUpdate = true;
  };

  // GIANT WEST-WALL OVER-CACHE ARCHITECTURE TOPOLOGY & 64-BAY NVMe HEATMAP (1280 x 360)
  const drawWestTopologyWall = () => {
    const ctx = westTopologyWall.ctx;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    ctx.fillStyle = '#060c17';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(0, 0, W, 6);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 26px "IBM Plex Sans", system-ui, sans-serif';
    ctx.fillStyle = '#f8e6be';
    ctx.fillText('OMEGA-PRIME ROUTING FABRIC  ·  L1 NVMe CACHE HEATMAP & SWARM FANOUT', 24, 18);

    // Live Topology Flow Blocks
    const drawNodeBox = (x: number, y: number, w: number, h: number, title: string, sub: string, col: string) => {
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);
      ctx.font = '700 20px "IBM Plex Mono", monospace';
      ctx.fillStyle = col;
      ctx.fillText(title, x + 14, y + 14);
      ctx.font = '500 16px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(sub, x + 14, y + 46);
    };

    drawNodeBox(28, 128, 224, 92, 'API INGRESS', `${dummyRps} REQ/S LIVE`, '#38bdf8');
    drawNodeBox(314, 108, 266, 132, 'OMEGA-PRIME', 'KEY MASTER CORE\n64 CEIL + 24 CACHE', '#d6b06b');
    drawNodeBox(648, 72, 236, 78, 'L1 NVMe CACHE', '24x400G CATENARY BUS', '#22d3ee');
    drawNodeBox(648, 162, 236, 78, 'AEGIS-00 SWARM', `${routerSummary?.onlineNodes ?? 8}/${routerSummary?.totalNodes ?? 8} WORKER NODES`, '#34d399');
    drawNodeBox(648, 252, 236, 78, 'DB VAULT', `${snapshot?.dbStats.reads ?? 0} FALLBACK READS`, '#a78bfa');

    // Connecting lines
    ctx.strokeStyle = '#d6b06b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(252, 174);
    ctx.lineTo(314, 174);
    ctx.moveTo(580, 140);
    ctx.lineTo(648, 110);
    ctx.moveTo(580, 174);
    ctx.lineTo(648, 200);
    ctx.moveTo(580, 212);
    ctx.lineTo(648, 290);
    ctx.stroke();

    // Right side: 64-Bay Live NVMe Cache Matrix Heatmap
    const hx = 924;
    ctx.font = '600 17px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('64-BAY NVMe FLASH OCCUPANCY', hx, 74);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const idx = r * 8 + c;
        const filled = slotFilled[idx] === 1;
        const glowing = slotGlow[idx] > 0.1;
        ctx.fillStyle = glowing ? '#34d399' : filled ? '#22d3ee' : (idx + dummySeq) % 19 === 0 ? '#1d4ed8' : '#142033';
        ctx.fillRect(hx + c * 40, 106 + r * 28, 34, 22);
      }
    }

    westTopologyWall.tex.needsUpdate = true;
  };

  // GRAND SOUTH PORTAL MEZZANINE GLOBAL STATUS BANNER (1280 x 360)
  const drawSouthBannerWall = () => {
    const ctx = southBannerWall.ctx;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    ctx.fillStyle = '#060c16';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#d6b06b';
    ctx.fillRect(0, 0, W, 7);
    ctx.fillRect(0, H - 5, W, 5);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 28px "IBM Plex Sans", system-ui, sans-serif';
    ctx.fillStyle = '#f8e6be';
    ctx.fillText('AETHER MESH · SOVEREIGN GLOBAL REQUEST TELEMETRY', 28, 22);

    const kpis = [
      { label: 'GLOBAL INGRESS', val: `${dummyRps} RPS`, sub: 'OMEGA-PRIME MASTER', col: '#38bdf8' },
      { label: 'L1 CACHE HIT', val: `${(snapshot?.cacheStats.hitRatePct ?? 92.4).toFixed(1)}%`, sub: '64-BAY NVMe ARRAY', col: '#22d3ee' },
      { label: 'SWARM CLUSTER', val: `${routerSummary?.onlineNodes ?? 8}/${routerSummary?.totalNodes ?? 8}`, sub: `LOAD ${routerSummary?.coreLoad ?? 38}%`, col: '#34d399' },
      { label: 'P95 LATENCY', val: `${(liveRequests[0]?.latencyMs ?? 3.4).toFixed(1)} ms`, sub: 'LIVE STREAM SLA', col: '#d6b06b' },
    ];
    kpis.forEach((k, idx) => {
      const kx = 28 + idx * 308;
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(kx, 76, 290, 154);
      ctx.fillStyle = k.col;
      ctx.fillRect(kx, 76, 290, 4);
      ctx.font = '600 17px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(k.label, kx + 16, 94);
      ctx.font = '700 46px "IBM Plex Mono", monospace';
      ctx.fillStyle = k.col;
      ctx.fillText(k.val, kx + 16, 128);
      ctx.font = '500 16px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(k.sub, kx + 16, 192);
    });

    // Bottom live scrolling API request ticker strip
    ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
    ctx.fillRect(28, 254, W - 56, 78);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(28, 254, 6, 78);
    const r0 = liveRequests[0];
    const r1 = liveRequests[1];
    ctx.font = '600 20px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#34d399';
    if (r0) {
      ctx.fillText(
        `LATEST  ${r0.timeStr}  ${r0.reqId}  ${r0.method.padEnd(5)} ${r0.endpoint.padEnd(28)} -> ${r0.targetNode.padEnd(11)} ${r0.status}  ${r0.latencyMs}ms`,
        48,
        266
      );
    }
    ctx.fillStyle = '#94a3b8';
    if (r1) {
      ctx.fillText(
        `PREV    ${r1.timeStr}  ${r1.reqId}  ${r1.method.padEnd(5)} ${r1.endpoint.padEnd(28)} -> ${r1.targetNode.padEnd(11)} ${r1.status}  ${r1.latencyMs}ms`,
        48,
        298
      );
    }

    southBannerWall.tex.needsUpdate = true;
  };

  // ALL 8 EXECUTIVE DESK MONITORS — CRISP LIVE REQUEST DATA & WAVEFORMS (ZERO BLANK SCREENS!)
  const drawDeskMonitors = () => {
    for (const dm of deskMonitors) {
      // LEFT MONITOR: Live Request Stream Terminal customized to operator's role
      const lCtx = dm.leftCtx;
      const W = lCtx.canvas.width;
      const H = lCtx.canvas.height;
      lCtx.fillStyle = '#060c17';
      lCtx.fillRect(0, 0, W, H);
      lCtx.fillStyle = dm.stationIdx % 2 === 0 ? '#22d3ee' : '#d6b06b';
      lCtx.fillRect(0, 0, W, 5);
      lCtx.textAlign = 'left';
      lCtx.textBaseline = 'top';

      lCtx.font = '700 18px "IBM Plex Mono", monospace';
      lCtx.fillStyle = '#f8e6be';
      lCtx.fillText(`STATION 0${dm.stationIdx + 1} · ${dm.role.toUpperCase()}`, 14, 14);
      lCtx.font = '500 13px "IBM Plex Mono", monospace';
      lCtx.fillStyle = '#34d399';
      lCtx.fillText('● LIVE FEED', W - 104, 16);

      for (let i = 0; i < 8; i++) {
        const req = liveRequests[(i + dm.stationIdx) % liveRequests.length];
        if (!req) continue;
        const ry = 48 + i * 28;
        lCtx.fillStyle = i === 0 ? 'rgba(34,211,238,0.12)' : 'rgba(255,255,255,0.02)';
        lCtx.fillRect(10, ry - 2, W - 20, 24);
        lCtx.font = '600 14px "IBM Plex Mono", monospace';
        lCtx.fillStyle = req.method === 'GET' ? '#38bdf8' : '#34d399';
        lCtx.fillText(req.method.padEnd(4), 16, ry + 2);
        lCtx.fillStyle = '#e2e8f0';
        lCtx.fillText(req.endpoint.slice(0, 24), 68, ry + 2);
        lCtx.fillStyle = req.route === 'L1 CACHE' ? '#22d3ee' : req.route === 'SWARM' ? '#d6b06b' : '#a78bfa';
        lCtx.fillText(req.targetNode.slice(0, 9), 300, ry + 2);
        lCtx.fillStyle = '#94a3b8';
        lCtx.fillText(`${req.latencyMs.toFixed(1)}ms`, 432, ry + 2);
      }
      dm.leftTex.needsUpdate = true;

      // RIGHT MONITOR: Live Throughput Sparkline + Cache / Swarm Metrics
      const rCtx = dm.rightCtx;
      rCtx.fillStyle = '#060c17';
      rCtx.fillRect(0, 0, W, H);
      rCtx.fillStyle = '#38bdf8';
      rCtx.fillRect(0, 0, W, 5);
      rCtx.textAlign = 'left';
      rCtx.textBaseline = 'top';

      rCtx.font = '700 17px "IBM Plex Mono", monospace';
      rCtx.fillStyle = '#38bdf8';
      rCtx.fillText('OMEGA-PRIME TELEMETRY', 14, 14);

      const cs = snapshot?.cacheStats;
      rCtx.font = '700 32px "IBM Plex Mono", monospace';
      rCtx.fillStyle = '#f8e6be';
      rCtx.fillText(`${dummyRps} RPS`, 14, 42);
      rCtx.font = '600 16px "IBM Plex Mono", monospace';
      rCtx.fillStyle = '#34d399';
      rCtx.fillText(`CACHE ${(cs?.hitRatePct ?? 92.4).toFixed(1)}%`, 254, 48);
      rCtx.fillStyle = '#d6b06b';
      rCtx.fillText(`LOAD ${routerSummary?.coreLoad ?? 38}%`, 254, 72);

      // Live waveform graph
      const gx = 14;
      const gy = 104;
      const gw = W - 28;
      const gh = 112;
      rCtx.fillStyle = '#0b1424';
      rCtx.fillRect(gx, gy, gw, gh);
      rCtx.beginPath();
      for (let i = 0; i < rpsHistory.length; i++) {
        const px = gx + (i / (rpsHistory.length - 1)) * gw;
        const norm = THREE.MathUtils.clamp((rpsHistory[i] - 400) / 2200, 0.08, 0.94);
        const py = gy + gh - norm * gh;
        if (i === 0) rCtx.moveTo(px, py);
        else rCtx.lineTo(px, py);
      }
      rCtx.strokeStyle = dm.stationIdx % 2 === 0 ? '#22d3ee' : '#d6b06b';
      rCtx.lineWidth = 2.5;
      rCtx.stroke();

      // Bottom status bar
      rCtx.font = '600 14px "IBM Plex Mono", monospace';
      rCtx.fillStyle = '#94a3b8';
      rCtx.fillText(
        `SWARM ${routerSummary?.onlineNodes ?? 8}/${routerSummary?.totalNodes ?? 8} ONLINE  ·  DB READS ${snapshot?.dbStats.reads ?? 0}  ·  STATUS OK`,
        14,
        H - 36
      );
      dm.rightTex.needsUpdate = true;
    }
  };

  const drawScreens = () => {
    drawHeroServerScreen();
    drawCacheHeaderScreen();
    drawEastMasterWall();
    drawWestTopologyWall();
    drawSouthBannerWall();
    drawDeskMonitors();

    const cs = snapshot?.cacheStats;
    const ds = snapshot?.dbStats;
    for (const s of screens) {
      const ctx = s.ctx;
      const { width: W, height: H } = ctx.canvas;
      switch (s.kind) {
        case 'cache-hit-rate':
          drawKpi(
            ctx,
            'L1 Cache Hit Rate',
            cs ? `${cs.hitRatePct.toFixed(1)}%` : '94.2%',
            cs ? `${cs.hits} hits / ${cs.misses} misses` : '24x400G direct catenary bus',
            '#22d3ee'
          );
          break;
        case 'cache-entries':
          drawKpi(
            ctx,
            'L1 NVMe Array',
            cs ? `${cs.entries}/${cs.capacity}` : '48/64',
            cs ? `${cs.evictions} evicted · ${cs.expirations} expired` : '64 hot-swap NVMe bays active',
            '#d6b06b'
          );
          break;
        case 'db-reads':
          drawKpi(
            ctx,
            'DB Vault Reads',
            ds ? `${ds.reads}` : '14',
            ds ? `${ds.found} found · ${ds.notFound} empty` : 'Exascale Vault optical trunk',
            '#a78bfa'
          );
          break;
        case 'not-found':
          drawKpi(
            ctx,
            'Live Ingress RPS',
            `${dummyRps}`,
            `NOT FOUND: ${snapshot?.notFoundCount ?? 0} · SLA 99.98%`,
            '#34d399'
          );
          break;
        case 'activity': {
          ctx.fillStyle = '#060c17';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#22d3ee';
          ctx.fillRect(0, 0, W, 6);
          ctx.font = '700 28px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#f8e6be';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText('OMEGA-PRIME · LIVE REQUEST DISPATCH LOG', 24, 18);

          for (let i = 0; i < 9 && i < liveRequests.length; i++) {
            const req = liveRequests[i];
            const y = 66 + i * 36;
            if (i % 2 === 0) {
              ctx.fillStyle = 'rgba(255,255,255,0.03)';
              ctx.fillRect(20, y - 4, W - 40, 32);
            }
            ctx.font = '600 22px "IBM Plex Mono", monospace';
            ctx.fillStyle = req.route === 'L1 CACHE' ? '#34d399' : req.route === 'SWARM' ? '#38bdf8' : '#f59e0b';
            ctx.fillText(req.route.padEnd(9), 26, y);
            ctx.fillStyle = '#e2e8f0';
            ctx.fillText(`${req.method.padEnd(5)} ${req.endpoint}`, 182, y);
            ctx.fillStyle = '#d6b06b';
            ctx.fillText(req.targetNode, 686, y);
            ctx.fillStyle = '#94a3b8';
            ctx.fillText(`${req.latencyMs.toFixed(1)}ms`, W - 128, y);
          }
          break;
        }
        case 'router': {
          ctx.fillStyle = '#060c17';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#d6b06b';
          ctx.fillRect(0, 0, W, 6);
          ctx.font = '700 28px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#f8e6be';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText('SUPPORTING SWARM CLUSTER · AEGIS-00 UPLINK', 24, 18);

          const r = routerSummary;
          ctx.font = '700 84px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#38bdf8';
          ctx.fillText(r ? `${r.onlineNodes}/${r.totalNodes}` : '8/8', 24, 72);
          ctx.font = '600 22px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#94a3b8';
          ctx.fillText('COMPUTE NODES ONLINE', 24, 174);

          ctx.font = '600 26px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(`SWARM REQ/1M : ${r ? Math.round(r.requests1m) : 1240}`, 390, 80);
          ctx.fillText(`QUEUE DEPTH  : ${r ? r.totalInQueue : 12}`, 390, 124);
          ctx.fillText(`CORE LOAD    : ${r ? r.coreLoad : 38}%`, 390, 168);

          // Live Swarm Node status bar grid across bottom half
          const totalN = r?.totalNodes ?? 8;
          const onlineN = r?.onlineNodes ?? 8;
          const barW = Math.floor((W - 60) / Math.max(1, totalN)) - 8;
          for (let n = 0; n < totalN; n++) {
            const bx = 24 + n * (barW + 8);
            const isUp = n < onlineN;
            ctx.fillStyle = isUp ? 'rgba(52, 211, 153, 0.18)' : 'rgba(248, 113, 113, 0.18)';
            ctx.fillRect(bx, 232, barW, 134);
            ctx.fillStyle = isUp ? '#34d399' : '#f87171';
            ctx.fillRect(bx, 232, barW, 5);
            ctx.font = '700 20px "IBM Plex Mono", monospace';
            ctx.fillText(`N${String(n + 1).padStart(2, '0')}`, bx + 12, 248);
            ctx.font = '500 16px "IBM Plex Mono", monospace';
            ctx.fillStyle = '#cbd5e1';
            ctx.fillText(isUp ? 'ONLINE' : 'DOWN', bx + 12, 282);
            const nodeLoad = isUp ? Math.min(99, Math.round((r?.coreLoad ?? 36) + ((n * 17 + dummySeq) % 24) - 8)) : 0;
            ctx.fillStyle = '#38bdf8';
            ctx.fillText(`${nodeLoad}%`, bx + 12, 316);
          }
          break;
        }
      }
      s.tex.needsUpdate = true;
    }
  };

  const setSnapshot = (snap: OfficeSnapshot, summary: RouterSummary) => {
    snapshot = snap;
    routerSummary = summary;
    const key = `${snap.cacheStats.hits}|${snap.cacheStats.misses}|${snap.cacheStats.entries}|${snap.dbStats.reads}|${snap.notFoundCount}|${snap.activity[0]?.id ?? ''}|${summary.onlineNodes}|${Math.round(summary.requests1m)}|${summary.totalInQueue}|${Math.round(summary.coreLoad)}`;
    if (key !== lastSnapshotKey) {
      lastSnapshotKey = key;
      screensDirty = true;
    }

    const filled = new Set<number>();
    for (const e of snap.cacheEntries) {
      filled.add(hashSlotIndex(e.key));
    }
    let changed = false;
    for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
      const want = filled.has(i) ? 1 : 0;
      if (slotFilled[i] !== want) {
        slotFilled[i] = want;
        if (want) {
          slotGlow[i] = Math.max(slotGlow[i], 0.85);
          slotFlashHex[i] = COL_CACHE;
        }
        changed = true;
      }
    }
    if (changed) slotColorsDirty = true;
  };

  const getFocusTarget = (
    id: string
  ): { position: THREE.Vector3; target: THREE.Vector3 } | null => {
    if (id === MAIN_SERVER_CORE.id) {
      const p = officeToWorld(0.4, 6.2);
      const t = officeToWorld(MAIN_SERVER_CORE.u, MAIN_SERVER_CORE.v);
      return {
        position: new THREE.Vector3(p.x, 5.4, p.z),
        target: new THREE.Vector3(t.x, 5.0, t.z),
      };
    }
    if (id === 'office-cache-storage') {
      const p = officeToWorld(-5.4, 17.5);
      const t = officeToWorld(CACHE_BAY.minU + 1.5, 17.5);
      return {
        position: new THREE.Vector3(p.x, 4.2, p.z),
        target: new THREE.Vector3(t.x, 3.6, t.z),
      };
    }
    return null;
  };

  // ==========================================================================
  // 10. PER-FRAME ANIMATION LOOP (LOAD-REACTIVE FANS + PULSES + CORE + LIVE FEED)
  // ==========================================================================
  let disposed = false;

  const update = (
    dt: number,
    elapsed: number,
    cameraPos: THREE.Vector3,
    paused: boolean,
    fanRgbOn = true
  ) => {
    if (disposed) return;

    const liveLoad = routerSummary ? (routerSummary.spikeActive ? 95 : routerSummary.coreLoad) : 38;
    const online = routerSummary ? routerSummary.onlineNodes > 0 : true;
    const loadNorm = liveLoad / 100;

    // 0. Advance dummy live API request feed every ~0.42s so all big screens & desk monitors stay alive!
    if (!paused) {
      dummyReqTimer += dt;
      if (dummyReqTimer >= 0.42) {
        dummyReqTimer = 0;
        pushDummyRequest();
        screensDirty = true;
      }
    }

    // 1. Update optical data pulses racing across all loose Cache, Swarm & DB cables
    const rpsBoost = routerSummary ? 1 + Math.min(1.3, routerSummary.requests1m / 240) : 1;
    for (let i = 0; i < MAX_PULSES; i++) {
      const p = pulses[i];
      if (!p.active) {
        _scale.set(0, 0, 0);
        _pos.set(0, -100, 0);
        pulseInst.setMatrixAt(i, _m4.compose(_pos, _quat.identity(), _scale));
        continue;
      }

      if (!paused) {
        if (p.delay > 0) {
          p.delay -= dt;
        } else {
          const speedScale = i < AMBIENT_COUNT ? rpsBoost : 1;
          p.t += dt * p.speed * speedScale * p.dir;
          if (i < AMBIENT_COUNT) {
            if (p.t > 1) p.t -= 1;
            if (p.t < 0) p.t += 1;
          } else if (p.t > 1 || p.t < 0) {
            p.active = false;
            _scale.set(0, 0, 0);
            _pos.set(0, -100, 0);
            pulseInst.setMatrixAt(i, _m4.compose(_pos, _quat.identity(), _scale));
            continue;
          }
        }
      }

      if (p.delay > 0) {
        _scale.set(0, 0, 0);
        _pos.set(0, -100, 0);
        pulseInst.setMatrixAt(i, _m4.compose(_pos, _quat.identity(), _scale));
        continue;
      }

      const curve =
        p.kind === 'swarm'
          ? swarmCurves[p.curveIdx % swarmCurves.length]
          : p.kind === 'db'
            ? dbCurves[p.curveIdx % dbCurves.length]
            : cacheCurves[p.curveIdx % cacheCurves.length];
      const clampedT = THREE.MathUtils.clamp(p.t, 0, 1);
      curve.getPointAt(clampedT, _pos);
      curve.getTangentAt(clampedT, _tan);
      if (p.dir < 0) _tan.negate();

      _quat.setFromUnitVectors(_zAxis, _tan.normalize());
      _scale.set(1, 1, p.scaleLen);
      pulseInst.setMatrixAt(i, _m4.compose(_pos, _quat, _scale));
      _col.setHex(p.colorHex);
      pulseInst.setColorAt(i, _col);
    }
    _scale.set(1, 1, 1);
    pulseInst.instanceMatrix.needsUpdate = true;
    if (pulseInst.instanceColor) pulseInst.instanceColor.needsUpdate = true;

    // 2. Decay NVMe cache slot flashes smoothly
    let anyDecay = false;
    for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
      if (slotGlow[i] > 0.001) {
        slotGlow[i] = Math.max(0, slotGlow[i] - dt * 0.9);
        anyDecay = true;
      }
    }
    if (slotColorsDirty || anyDecay) {
      slotColorsDirty = false;
      for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
        if (slotGlow[i] > 0.02) {
          _col.setHex(slotFlashHex[i] || COL_CACHE).multiplyScalar(0.75 + slotGlow[i] * 0.85);
        } else if (slotFilled[i]) {
          _col.setHex(COL_CACHE).multiplyScalar(0.72);
        } else {
          _col.copy(EMPTY_SLOT_COL);
        }
        cacheSlots.setColorAt(i, _col);
      }
      if (cacheSlots.instanceColor) cacheSlots.instanceColor.needsUpdate = true;
    }

    // 3. OMEGA-PRIME Quantum Optical Core, 3 Gimbal Rings, Particles & Load-Reactive RGB Fans
    if (!paused) {
      coreSpindleGroup.rotation.y += dt * (0.45 + loadNorm * 0.95);
      coreHeart.rotation.x += dt * (0.65 + loadNorm * 0.85);
      coreHeart.rotation.y -= dt * (0.85 + loadNorm * 1.1);
      coreCageWire.rotation.y += dt * 0.55;
      coreCageWire.rotation.z -= dt * 0.35;

      gimbalOuter.rotation.y += dt * (0.68 + loadNorm * 1.0);
      gimbalOuter.rotation.x = Math.sin(elapsed * 0.58) * 0.36;
      gimbalMid.rotation.z -= dt * (0.82 + loadNorm * 1.1);
      gimbalMid.rotation.y += dt * 0.42;
      gimbalInner.rotation.x += dt * (1.1 + loadNorm * 1.25);

      // Swirl 420 quantum core particles cleanly without allocations
      const posAttr = coreParticleGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const speedMult = 0.65 + loadNorm * 1.15;
      for (let i = 0; i < coreParticleCount; i++) {
        pAngles[i] += dt * pSpeeds[i] * speedMult;
        arr[i * 3] = Math.cos(pAngles[i]) * pRadii[i];
        arr[i * 3 + 2] = Math.sin(pAngles[i]) * pRadii[i];
      }
      posAttr.needsUpdate = true;
    }

    computeLoadRgbColor(liveLoad, online, _fanLoadCol);
    coreCrystalMat.color.lerp(_fanLoadCol, Math.min(1, dt * 6));
    coreCrystalMat.emissive.lerp(_fanLoadCol, Math.min(1, dt * 6));
    coreCrystalMat.emissiveIntensity = 1.45 + loadNorm * 0.65 + Math.sin(elapsed * 3.2) * 0.16;
    coreAccentLight.color.lerp(_fanLoadCol, Math.min(1, dt * 4));
    coolantSightMat.emissiveIntensity = 1.15 + Math.sin(elapsed * 2.0) * 0.2;

    const targetRpm = paused ? 0 : 4.8 + loadNorm * 10.5;
    const targetFanEmissive = fanRgbOn && online ? 1.45 + loadNorm * 0.75 : 0.0;
    for (let i = 0; i < officeFans.length; i++) {
      const f = officeFans[i];
      f.currentSpeed = THREE.MathUtils.damp(f.currentSpeed, targetRpm * f.speedScale, 2.2, dt);
      if (f.axis === 'y') {
        f.rotor.rotation.y += dt * f.currentSpeed * f.dir;
      } else {
        f.rotor.rotation.z += dt * f.currentSpeed * f.dir;
      }
      if (fanRgbOn && online) {
        f.rgbRingMat.color.lerp(_fanLoadCol, Math.min(1, dt * 8));
        f.rgbRingMat.emissive.lerp(_fanLoadCol, Math.min(1, dt * 8));
      } else {
        f.rgbRingMat.color.lerp(_fanOffCol, Math.min(1, dt * 10));
        f.rgbRingMat.emissive.lerp(_fanOffCol, Math.min(1, dt * 10));
      }
      f.rgbRingMat.emissiveIntensity = THREE.MathUtils.damp(
        f.rgbRingMat.emissiveIntensity,
        targetFanEmissive,
        9,
        dt
      );
    }

    // Animate all 158 Main-Room-style Dual-Layer Armored Fiber-Optic Cables!
    officeArmoredCables.update(elapsed, loadNorm, currentRoomLight);

    // 4. Distance LOD for mega-screens, desk monitors & seated engineers
    const officeCenter = officeToWorld(0, OFFICE_END_V / 2);
    const dx = cameraPos.x - officeCenter.x;
    const dz = cameraPos.z - officeCenter.z;
    const near = dx * dx + dz * dz < LOD_DISTANCE * LOD_DISTANCE;

    screenTimer += dt;
    if ((near || !snapshot) && screensDirty && screenTimer >= SCREEN_REDRAW_INTERVAL) {
      screenTimer = 0;
      screensDirty = false;
      drawScreens();
    }

    if (!near || paused) return;

    for (let i = 0; i < seated.length; i++) {
      animateSeatedHumanPose(seated[i].parts, dt, elapsed, seated[i].phase, false);
    }
  };

  let currentRoomLight = 1.0;
  const setRoomLightLevel = (level: number) => {
    const l = THREE.MathUtils.clamp(level, 0, 1);
    currentRoomLight = l;
    panelLightMat.emissiveIntensity = 0.35 + l * 0.95;
    fillA.intensity = 14 + l * 32;
    fillB.intensity = 16 + l * 34;
  };

  const setNodeRingRadius = (_r: number) => {
    // Overhead optical trunks clear the node ring height cleanly (y >= 7.4).
  };

  const dispose = () => {
    disposed = true;
    officeArmoredCables.dispose();
    group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) {
        (o as THREE.InstancedMesh).dispose();
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    texs.forEach((t) => t.dispose());
    geos.length = 0;
    mats.length = 0;
    texs.length = 0;
    canvases.length = 0;
    group.clear();
  };

  // Paint all screens & desk monitors immediately so frame 1 is live & populated!
  drawScreens();

  return {
    group,
    hitProxies,
    screenPickables,
    setSnapshot,
    triggerLookupPulse,
    getFocusTarget,
    update,
    setRoomLightLevel,
    setNodeRingRadius,
    dispose,
  };
}
