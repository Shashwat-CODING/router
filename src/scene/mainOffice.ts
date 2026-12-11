/**
 * MAIN OFFICE — the 3D premises hanging off octagon side 5.
 *
 * This is the human floor of the bunker: clerks take every lookup here. The physical
 * layout mirrors the data path exactly:
 *   CACHE bay (glass-walled shelf of 64 binders)  ->  a HIT is found on the shelf
 *   portal -> hall -> north hallway -> DB vault    ->  a MISS is fetched from the archive
 *   a NOT_FOUND runner comes back with a red marker and files nothing
 *
 * All placement goes through `officeToWorld` from ./mainOfficeLayout, so the geometry,
 * the containment solver and the walking routes share one definition and stay in sync.
 *
 * Performance rules followed here:
 *   - shell (floor/walls/ceiling) is merged into single BufferGeometries
 *   - desks, chairs, monitors, shelf uprights and binders are InstancedMesh
 *   - the 6 video-wall screens are CanvasTextures redrawn at most at 4 Hz, and only
 *     when the snapshot actually changed
 *   - no shadow-casting lights are added (the hall's single shadow camera is untouched)
 *   - no per-frame allocations: all vector/colour scratch objects are module-level
 *   - pose animation and screen redraws are skipped when the camera is far away
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BunkerTextureSet } from './bunkerTextures';
import {
  TextureBuffers,
  acousticCeilingTile,
  carpetTile,
  chooseTextureSize,
  woodGrain,
} from './textureRecipes';
import {
  animateSeatedHumanPose,
  animateWalkingHumanPose,
  ArticulatedHumanParts,
  createPlyTechnicianKit,
  loadSharedSloydHumanRaw,
} from './serverPersonnelAndRobots';
import {
  ARCHIVIST_DESK,
  CACHE_AISLE_U,
  CACHE_BAY,
  CACHE_DOOR_V,
  CACHE_SHELF_COLS,
  CACHE_SHELF_ROWS,
  CACHE_SHELF_SLOT_COUNT,
  CACHE_SHELF_SLOTS,
  CACHE_SHELF_TIER_Y,
  DESK_HALF_U,
  DESK_HALF_V,
  DESK_POSITIONS,
  OFFICE_CEILING_Y,
  OFFICE_END_V,
  OFFICE_HALF_W,
  OFFICE_PORTAL_HALF_W,
  OFFICE_PORTAL_HEIGHT,
  OFFICE_SIDE_ANGLE,
  officeToWorld,
  ROUTER_OPERATOR_DESK,
  SUPERVISOR_DESK,
  VIDEO_WALL,
  VIDEO_WALL_V,
} from './mainOfficeLayout';
import { OfficeSnapshot } from '../engine/data/MainOffice';
import { CourierTask } from '../engine/data/OfficeCourierPlanner';
import { Vec3Tuple } from './databaseVaultLayout';
import { RouterSummary } from '../types/router';

/** Walking speeds, in scene units per second (the scene is ~2.15x human scale). */
const CLERK_SPEED = 2.9;
const RUNNER_SPEED = 4.7;

/** How long a walker pauses at the shelf / vault terminal. */
const DWELL_MIN = 0.6;
const DWELL_MAX = 1.2;

/** Screens redraw at most 4x per second. */
const SCREEN_REDRAW_INTERVAL = 0.25;

/** Beyond this camera distance the office stops animating poses and redrawing screens. */
const LOD_DISTANCE = 45;

/** Accent colours, matched to the Main Office panel in the UI. */
const COL_CACHE = 0x22d3ee;
const COL_DB = 0xa78bfa;
const COL_ROUTER = 0x38bdf8;
const COL_HIT = 0x34d399;
const COL_FALLBACK = 0xf59e0b;
const COL_NOTFOUND = 0xf87171;

// Module-level scratch objects: reused every frame so update() never allocates.
const _m4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);
const _pos = new THREE.Vector3();
const _col = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

export interface MainOfficeRig {
  group: THREE.Group;
  /** Clickable proxies registered with the scene controller's raycaster. */
  hitProxies: THREE.Mesh[];
  /** Push new office data into the screens and the cache shelf. */
  setSnapshot: (snapshot: OfficeSnapshot, routerSummary: RouterSummary) => void;
  /** Send a walker out along a route. Returns false when no walker is free. */
  spawnTask: (task: CourierTask, route: Vec3Tuple[], onArrive?: () => void) => boolean;
  update: (dt: number, elapsed: number, cameraPos: THREE.Vector3, paused: boolean) => void;
  setRoomLightLevel: (level: number) => void;
  setNodeRingRadius: (r: number) => void;
  /** Fired when a walker finishes its errand (used to free the planner slot). */
  onTaskComplete: (fn: (taskId: number) => void) => void;
  dispose: () => void;
}

type WalkerKind = 'clerk' | 'runner';

interface Walker {
  kind: WalkerKind;
  parts: ArticulatedHumanParts;
  busy: boolean;
  taskId: number | null;
  /** Full path: out to the destination and back again. */
  path: THREE.Vector3[];
  legIdx: number;
  speed: number;
  walkCycle: number;
  dwell: number;
  dwellAt: number;
  phase: number;
  folder: THREE.Mesh;
  marker: THREE.Sprite | null;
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
  // 1. MATERIALS — warmer and brighter than the hall, so the office reads human
  // ==========================================================================
  // Office-only procedural maps from the pure, tested recipes. Generated once here and
  // tracked, so dispose() frees them. Small surfaces, so 512px (256px on software GL).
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
    tex.needsUpdate = true;
    return tex;
  };
  const recipeMaps = (buf: TextureBuffers, rx: number, ry: number) => ({
    map: recipeTex(buf.albedo, buf.width, true, rx, ry),
    roughnessMap: recipeTex(buf.roughness, buf.width, false, rx, ry),
    bumpMap: recipeTex(buf.bump, buf.width, false, rx, ry),
  });
  // Carpet tiles: 4 tiles per texture, repeated so each tile is roughly 1.9 units square.
  const carpetMaps = recipeMaps(
    carpetTile(officeTexSize, officeTexSize, 3101, { tiles: 4, color: [58, 65, 80] }),
    4,
    3
  );
  const walnutMaps = recipeMaps(woodGrain(officeTexSize, officeTexSize, 5113, { rings: 14 }), 1, 1);
  const fabricMaps = recipeMaps(
    carpetTile(officeTexSize, officeTexSize, 7207, { tiles: 8, color: [36, 42, 51] }),
    1,
    1
  );
  const ceilingMaps = recipeMaps(acousticCeilingTile(officeTexSize, officeTexSize, 8311, { tiles: 2 }), 6, 4);

  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: 0.02,
      map: carpetMaps.map,
      bumpMap: carpetMaps.bumpMap,
      bumpScale: 0.03,
      roughnessMap: carpetMaps.roughnessMap,
    })
  );

  const wallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc9cdd3, roughness: 0.73, metalness: 0.03 })
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1f2328, roughness: 0.52, metalness: 0.42 })
  );
  const ceilMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc4c9d0,
      roughness: 1,
      metalness: 0.02,
      map: ceilingMaps.map,
      roughnessMap: ceilingMaps.roughnessMap,
      bumpMap: ceilingMaps.bumpMap,
      bumpScale: 0.02,
    })
  );
  const panelLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf3f1ea,
      emissive: new THREE.Color(0xf3f1ea),
      emissiveIntensity: 1.25,
      roughness: 0.4,
    })
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: 0.05,
      map: walnutMaps.map,
      roughnessMap: walnutMaps.roughnessMap,
      bumpMap: walnutMaps.bumpMap,
      bumpScale: 0.012,
    })
  );
  const blackMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1f2328, roughness: 0.46, metalness: 0.55 })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa8c6d8,
      transparent: true,
      opacity: 0.18,
      roughness: 0.08,
      metalness: 0.1,
      side: THREE.DoubleSide,
    })
  );
  const shelfMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.6, metalness: 0.35 })
  );

  // ==========================================================================
  // 2. SHELL — merged floor, walls and ceiling (one draw call each)
  // ==========================================================================
  const toWorldMatrix = (u: number, v: number, y: number, yaw = 0) => {
    const w = officeToWorld(u, v);
    _quat.setFromAxisAngle(_up, -OFFICE_SIDE_ANGLE + yaw);
    _pos.set(w.x, y, w.z);
    return _m4.compose(_pos, _quat, _scale).clone();
  };

  const shellParts: THREE.BufferGeometry[] = [];
  const pushBox = (
    target: THREE.BufferGeometry[],
    w: number,
    h: number,
    d: number,
    u: number,
    v: number,
    y: number
  ) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.applyMatrix4(toWorldMatrix(u, v, y));
    target.push(g);
  };

  // Floor slab.
  pushBox(shellParts, OFFICE_HALF_W * 2, 0.3, OFFICE_END_V, 0, OFFICE_END_V / 2, -0.15);
  const floorGeo = trackGeo(mergeGeometries(shellParts, false)!);
  shellParts.forEach((g) => g.dispose());
  shellParts.length = 0;
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.receiveShadow = true;
  floorMesh.matrixAutoUpdate = false;
  floorMesh.updateMatrix();
  group.add(floorMesh);

  // Walls: back, two sides, and the portal wall with its opening.
  const wallParts: THREE.BufferGeometry[] = [];
  const H = OFFICE_CEILING_Y;
  // Back wall (behind the video wall).
  pushBox(wallParts, OFFICE_HALF_W * 2, H, 0.4, 0, OFFICE_END_V, H / 2);
  // East and west side walls.
  pushBox(wallParts, 0.4, H, OFFICE_END_V, -OFFICE_HALF_W, OFFICE_END_V / 2, H / 2);
  pushBox(wallParts, 0.4, H, OFFICE_END_V, OFFICE_HALF_W, OFFICE_END_V / 2, H / 2);
  // Portal wall: two cheeks either side of the opening, plus a header above it.
  const cheek = OFFICE_HALF_W - OFFICE_PORTAL_HALF_W;
  pushBox(
    wallParts,
    cheek,
    H,
    0.4,
    -OFFICE_PORTAL_HALF_W - cheek / 2,
    0,
    H / 2
  );
  pushBox(wallParts, cheek, H, 0.4, OFFICE_PORTAL_HALF_W + cheek / 2, 0, H / 2);
  pushBox(
    wallParts,
    OFFICE_PORTAL_HALF_W * 2,
    H - OFFICE_PORTAL_HEIGHT,
    0.4,
    0,
    0,
    OFFICE_PORTAL_HEIGHT + (H - OFFICE_PORTAL_HEIGHT) / 2
  );
  const wallGeo = trackGeo(mergeGeometries(wallParts, false)!);
  wallParts.forEach((g) => g.dispose());
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.matrixAutoUpdate = false;
  wallMesh.updateMatrix();
  group.add(wallMesh);

  // Ceiling slab + emissive light panels (no real shadow lights).
  const ceilParts: THREE.BufferGeometry[] = [];
  pushBox(ceilParts, OFFICE_HALF_W * 2, 0.3, OFFICE_END_V, 0, OFFICE_END_V / 2, H + 0.15);
  const ceilGeo = trackGeo(mergeGeometries(ceilParts, false)!);
  ceilParts.forEach((g) => g.dispose());
  const ceilMesh = new THREE.Mesh(ceilGeo, ceilMat);
  ceilMesh.matrixAutoUpdate = false;
  ceilMesh.updateMatrix();
  group.add(ceilMesh);

  const panelParts: THREE.BufferGeometry[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      pushBox(
        panelParts,
        6.2,
        0.12,
        1.5,
        -8.4 + c * 8.4,
        3.4 + r * 5.0,
        H - 0.08
      );
    }
  }
  const panelGeo = trackGeo(mergeGeometries(panelParts, false)!);
  panelParts.forEach((g) => g.dispose());
  const panelMesh = new THREE.Mesh(panelGeo, panelLightMat);
  panelMesh.matrixAutoUpdate = false;
  panelMesh.updateMatrix();
  group.add(panelMesh);

  // Two cheap fill lights (never cast shadows).
  const fillA = new THREE.PointLight(0xfff4e0, 36, 30, 2.1);
  const fa = officeToWorld(-5, 7);
  fillA.position.set(fa.x, H - 1.1, fa.z);
  fillA.castShadow = false;
  group.add(fillA);
  const fillB = new THREE.PointLight(0xe8f2ff, 30, 30, 2.1);
  const fb = officeToWorld(5, 16);
  fillB.position.set(fb.x, H - 1.1, fb.z);
  fillB.castShadow = false;
  group.add(fillB);

  // ==========================================================================
  // 3. INSTANCED FURNITURE — desks, chairs, monitors (one draw call per part)
  // ==========================================================================
  /** Every desk that gets a physical desk mesh: the 12 clerk desks + 3 east desks. */
  const allDesks = [
    ...DESK_POSITIONS.map((d) => ({ u: d.u, v: d.v, yaw: d.yaw, halfU: DESK_HALF_U, halfV: DESK_HALF_V })),
    { u: ARCHIVIST_DESK.u, v: ARCHIVIST_DESK.v, yaw: ARCHIVIST_DESK.yaw, halfU: 0.95, halfV: 1.5 },
    { u: ROUTER_OPERATOR_DESK.u, v: ROUTER_OPERATOR_DESK.v, yaw: ROUTER_OPERATOR_DESK.yaw, halfU: 0.95, halfV: 1.5 },
    { u: SUPERVISOR_DESK.u, v: SUPERVISOR_DESK.v, yaw: SUPERVISOR_DESK.yaw, halfU: 0.95, halfV: 1.5 },
  ];

  // Desk tops (walnut) — sized per desk via the instance matrix scale.
  const deskTopGeo = trackGeo(new THREE.BoxGeometry(1, 0.12, 1));
  const deskTops = new THREE.InstancedMesh(deskTopGeo, woodMat, allDesks.length);
  deskTops.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  allDesks.forEach((d, i) => {
    const w = officeToWorld(d.u, d.v);
    _quat.setFromAxisAngle(_up, -OFFICE_SIDE_ANGLE + d.yaw);
    _pos.set(w.x, 2.22, w.z);
    _scale.set(d.halfU * 2, 1, d.halfV * 2);
    deskTops.setMatrixAt(i, _m4.compose(_pos, _quat, _scale));
  });
  _scale.set(1, 1, 1);
  deskTops.castShadow = false;
  deskTops.receiveShadow = true;
  group.add(deskTops);

  // Desk legs (matte black): 4 per desk.
  const legGeo = trackGeo(new THREE.BoxGeometry(0.12, 2.16, 0.12));
  const legs = new THREE.InstancedMesh(legGeo, blackMat, allDesks.length * 4);
  let legI = 0;
  for (const d of allDesks) {
    for (const [su, sv] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const w = officeToWorld(d.u + su * (d.halfU - 0.18), d.v + sv * (d.halfV - 0.18));
      _quat.setFromAxisAngle(_up, -OFFICE_SIDE_ANGLE);
      _pos.set(w.x, 1.08, w.z);
      legs.setMatrixAt(legI++, _m4.compose(_pos, _quat, _scale));
    }
  }
  group.add(legs);

  // Monitors: 2 per clerk desk, 1 per east desk.
  const monitorGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.72, 0.07));
  const monitorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      emissive: new THREE.Color(0x1b3b55),
      emissiveIntensity: 0.85,
      roughness: 0.3,
      metalness: 0.2,
    })
  );
  const monitorCount = DESK_POSITIONS.length * 2 + 3;
  const monitors = new THREE.InstancedMesh(monitorGeo, monitorMat, monitorCount);
  let monI = 0;
  for (const d of DESK_POSITIONS) {
    for (const off of [-0.68, 0.68]) {
      const w = officeToWorld(d.u + off, d.v + 0.45);
      _quat.setFromAxisAngle(_up, -OFFICE_SIDE_ANGLE + Math.PI);
      _pos.set(w.x, 2.74, w.z);
      monitors.setMatrixAt(monI++, _m4.compose(_pos, _quat, _scale));
    }
  }
  for (const d of [ARCHIVIST_DESK, ROUTER_OPERATOR_DESK, SUPERVISOR_DESK]) {
    const w = officeToWorld(d.u - 0.5, d.v);
    _quat.setFromAxisAngle(_up, -OFFICE_SIDE_ANGLE + d.yaw + Math.PI);
    _pos.set(w.x, 2.74, w.z);
    monitors.setMatrixAt(monI++, _m4.compose(_pos, _quat, _scale));
  }
  group.add(monitors);

  // Chairs: a seat pad + back, one per desk.
  const chairSeatGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.14, 0.95));
  const chairMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: 0.04,
      map: fabricMaps.map,
      roughnessMap: fabricMaps.roughnessMap,
      bumpMap: fabricMaps.bumpMap,
      bumpScale: 0.015,
    })
  );
  const chairs = new THREE.InstancedMesh(chairSeatGeo, chairMat, allDesks.length * 2);
  let chairI = 0;
  for (const d of allDesks) {
    const seatU = d.u + Math.sin(d.yaw) * 0;
    const seatV = d.v - 1.6;
    const ws = officeToWorld(seatU, seatV);
    _quat.setFromAxisAngle(_up, -OFFICE_SIDE_ANGLE + d.yaw);
    _pos.set(ws.x, 1.55, ws.z);
    chairs.setMatrixAt(chairI++, _m4.compose(_pos, _quat, _scale));
    // Backrest.
    const wb = officeToWorld(seatU, seatV - 0.42);
    _pos.set(wb.x, 2.12, wb.z);
    _scale.set(1, 7.5, 0.18);
    chairs.setMatrixAt(chairI++, _m4.compose(_pos, _quat, _scale));
    _scale.set(1, 1, 1);
  }
  group.add(chairs);

  // ==========================================================================
  // 4. CACHE BAY — glass partitions, shelf uprights and 64 instanced binders
  // ==========================================================================
  const glassParts: THREE.BufferGeometry[] = [];
  // Partition either side of the doorway gap.
  const gN = new THREE.BoxGeometry(0.12, 4.3, CACHE_DOOR_V - 1.5 - CACHE_BAY.minV);
  gN.applyMatrix4(
    toWorldMatrix(CACHE_BAY.maxU, (CACHE_BAY.minV + CACHE_DOOR_V - 1.5) / 2, 2.15)
  );
  glassParts.push(gN);
  const gS = new THREE.BoxGeometry(0.12, 4.3, CACHE_BAY.maxV - (CACHE_DOOR_V + 1.5));
  gS.applyMatrix4(
    toWorldMatrix(CACHE_BAY.maxU, (CACHE_DOOR_V + 1.5 + CACHE_BAY.maxV) / 2, 2.15)
  );
  glassParts.push(gS);
  const glassGeo = trackGeo(mergeGeometries(glassParts, false)!);
  glassParts.forEach((g) => g.dispose());
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  glassMesh.matrixAutoUpdate = false;
  glassMesh.updateMatrix();
  group.add(glassMesh);

  // Shelf uprights and tier boards.
  const shelfParts: THREE.BufferGeometry[] = [];
  for (let c = 0; c <= CACHE_SHELF_COLS; c += 4) {
    const v = CACHE_BAY.minV + 0.9 + (c / (CACHE_SHELF_COLS - 1)) * (CACHE_BAY.maxV - CACHE_BAY.minV - 1.8);
    const g = new THREE.BoxGeometry(2.3, 5.4, 0.12);
    g.applyMatrix4(toWorldMatrix(CACHE_BAY.minU + 1.15, v, 2.7));
    shelfParts.push(g);
  }
  for (const tier of CACHE_SHELF_TIER_Y) {
    const g = new THREE.BoxGeometry(2.3, 0.1, CACHE_BAY.maxV - CACHE_BAY.minV);
    g.applyMatrix4(
      toWorldMatrix(CACHE_BAY.minU + 1.15, (CACHE_BAY.minV + CACHE_BAY.maxV) / 2, tier - 0.32)
    );
    shelfParts.push(g);
  }
  const shelfGeo = trackGeo(mergeGeometries(shelfParts, false)!);
  shelfParts.forEach((g) => g.dispose());
  const shelfMesh = new THREE.Mesh(shelfGeo, shelfMat);
  shelfMesh.matrixAutoUpdate = false;
  shelfMesh.updateMatrix();
  group.add(shelfMesh);

  // 64 binders: one per cache slot, coloured per instance (cyan = stored, dim = empty).
  const binderGeo = trackGeo(new THREE.BoxGeometry(1.5, 0.78, 0.3));
  const binderMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.06 })
  );
  const binders = new THREE.InstancedMesh(binderGeo, binderMat, CACHE_SHELF_SLOT_COUNT);
  binders.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(CACHE_SHELF_SLOT_COUNT * 3),
    3
  );
  const EMPTY_BINDER = new THREE.Color(0x2c333f);
  for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
    const slot = CACHE_SHELF_SLOTS[i];
    const w = officeToWorld(slot.x, slot.z);
    _quat.setFromAxisAngle(_up, -OFFICE_SIDE_ANGLE);
    _pos.set(w.x, slot.y, w.z);
    binders.setMatrixAt(i, _m4.compose(_pos, _quat, _scale));
    binders.setColorAt(i, EMPTY_BINDER);
  }
  binders.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  group.add(binders);

  /** Per-binder glow timers, used to flash a binder when it is filed or evicted. */
  const binderGlow = new Float32Array(CACHE_SHELF_SLOT_COUNT);
  const binderFilled = new Uint8Array(CACHE_SHELF_SLOT_COUNT);

  // ==========================================================================
  // 5. VIDEO WALL — 6 CanvasTexture screens, redrawn at most at 4 Hz
  // ==========================================================================
  interface ScreenHandle {
    kind: (typeof VIDEO_WALL)[number]['kind'];
    ctx: CanvasRenderingContext2D;
    tex: THREE.CanvasTexture;
  }
  const screens: ScreenHandle[] = [];
  const hitProxies: THREE.Mesh[] = [];

  const bezelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.44, metalness: 0.5 })
  );

  for (const cfg of VIDEO_WALL) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round((512 * cfg.height) / cfg.width);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    canvases.push({ canvas, ctx });

    const tex = trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;

    const scrMat = trackMat(
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
    );
    const scrGeo = trackGeo(new THREE.PlaneGeometry(cfg.width, cfg.height));
    const scr = new THREE.Mesh(scrGeo, scrMat);
    const w = officeToWorld(cfg.u, VIDEO_WALL_V);
    scr.position.set(w.x, cfg.y, w.z);
    scr.rotation.y = -OFFICE_SIDE_ANGLE + Math.PI;
    scr.matrixAutoUpdate = false;
    scr.updateMatrix();
    scr.name = `office_screen_${cfg.id}`;
    group.add(scr);
    hitProxies.push(scr);

    // Bezel behind each panel.
    const bz = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cfg.width + 0.16, cfg.height + 0.16, 0.1)),
      bezelMat
    );
    const wb = officeToWorld(cfg.u, VIDEO_WALL_V + 0.07);
    bz.position.set(wb.x, cfg.y, wb.z);
    bz.rotation.y = -OFFICE_SIDE_ANGLE + Math.PI;
    bz.matrixAutoUpdate = false;
    bz.updateMatrix();
    group.add(bz);

    screens.push({ kind: cfg.kind, ctx, tex });
  }

  /** Signage above the video wall and over the cache bay. */
  const makeSign = (text: string, color: string, u: number, v: number, y: number, width: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, 512, 128);
    ctx.font = '600 58px "IBM Plex Sans", system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = '8px';
    ctx.fillText(text, 256, 68);
    canvases.push({ canvas, ctx });
    const tex = trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    const mesh = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(width, width / 4)),
      trackMat(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true }))
    );
    const w = officeToWorld(u, v);
    mesh.position.set(w.x, y, w.z);
    mesh.rotation.y = -OFFICE_SIDE_ANGLE + Math.PI;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  };
  makeSign('MAIN OFFICE', '#e2e8f0', 0, VIDEO_WALL_V, 6.5, 8.4);
  makeSign('CACHE LAYER', '#22d3ee', CACHE_BAY.maxU - 2.6, CACHE_BAY.maxV - 0.3, 5.9, 5.6);

  // Wayfinding floor stripes: cyan to the cache bay, violet to the portal (TO DB VAULT).
  const stripeMat = (hex: number) =>
    trackMat(
      new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.5, toneMapped: false })
    );
  const addStripe = (fromU: number, fromV: number, toU: number, toV: number, hex: number) => {
    const len = Math.hypot(toU - fromU, toV - fromV);
    const g = trackGeo(new THREE.PlaneGeometry(0.34, len));
    const mesh = new THREE.Mesh(g, stripeMat(hex));
    const midU = (fromU + toU) / 2;
    const midV = (fromV + toV) / 2;
    const w = officeToWorld(midU, midV);
    mesh.position.set(w.x, 0.02, w.z);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = -OFFICE_SIDE_ANGLE - Math.atan2(toU - fromU, toV - fromV);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  };
  addStripe(2.4, 1.6, 2.4, CACHE_DOOR_V, COL_CACHE);
  addStripe(2.4, CACHE_DOOR_V, CACHE_AISLE_U + 0.6, CACHE_DOOR_V, COL_CACHE);
  addStripe(2.4, 1.6, 0, 0.4, COL_DB);

  // ==========================================================================
  // 6. PEOPLE — seated clerks at the desks + a pool of walkers
  // ==========================================================================
  const { createHumanActorSlot, prepareSkinnedPlyBase, attachPlyTechnicianToSlot } =
    createPlyTechnicianKit(trackGeo, trackMat, textures.contactShadow, isSoftwareGl);

  interface SeatedClerk {
    parts: ArticulatedHumanParts;
    phase: number;
  }
  const seated: SeatedClerk[] = [];
  /** 8 of the 12 desks are staffed, plus the 3 east stations. */
  const staffedDesks = [0, 1, 2, 4, 5, 6, 8, 9].map((i) => DESK_POSITIONS[i]);
  for (let i = 0; i < staffedDesks.length; i++) {
    const d = staffedDesks[i];
    const parts = createHumanActorSlot();
    const w = officeToWorld(d.seatU, d.seatV);
    parts.root.position.set(w.x, 0, w.z);
    parts.root.rotation.y = -OFFICE_SIDE_ANGLE + d.yaw;
    group.add(parts.root);
    seated.push({ parts, phase: i * 0.83 });
  }
  for (const [i, d] of [ARCHIVIST_DESK, ROUTER_OPERATOR_DESK, SUPERVISOR_DESK].entries()) {
    const parts = createHumanActorSlot();
    const w = officeToWorld(d.u - 1.5, d.v);
    parts.root.position.set(w.x, 0, w.z);
    parts.root.rotation.y = -OFFICE_SIDE_ANGLE + d.yaw;
    group.add(parts.root);
    seated.push({ parts, phase: 4.1 + i * 0.7 });
  }

  // Folder carried by each walker, recoloured per errand outcome.
  const folderGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.82, 0.12));

  const walkers: Walker[] = [];
  const makeWalker = (kind: WalkerKind, idx: number): Walker => {
    const parts = createHumanActorSlot();
    parts.root.visible = false;
    group.add(parts.root);
    const folderMat = trackMat(
      new THREE.MeshStandardMaterial({ color: COL_FALLBACK, roughness: 0.6, metalness: 0.08 })
    );
    const folder = new THREE.Mesh(folderGeo, folderMat);
    folder.position.set(0.42, 2.1, 0.28);
    folder.visible = false;
    parts.root.add(folder);
    return {
      kind,
      parts,
      busy: false,
      taskId: null,
      path: [],
      legIdx: 0,
      speed: kind === 'runner' ? RUNNER_SPEED : CLERK_SPEED,
      walkCycle: 0,
      dwell: 0,
      dwellAt: -1,
      phase: idx * 1.37,
      folder,
      marker: null,
    };
  };
  // 2 cache clerks + 4 vault runners, matching the planner's default pool.
  for (let i = 0; i < 2; i++) walkers.push(makeWalker('clerk', i));
  for (let i = 0; i < 4; i++) walkers.push(makeWalker('runner', i));

  /** Tasks that arrived before the PLY body geometry finished loading. */
  const pendingTasks: Array<{ task: CourierTask; route: Vec3Tuple[]; onArrive?: () => void }> = [];
  let plyReady = false;
  let disposed = false;

  loadSharedSloydHumanRaw()
    .then((raw) => {
      if (disposed) return;
      const base = prepareSkinnedPlyBase(raw);
      seated.forEach((s, i) => {
        attachPlyTechnicianToSlot(s.parts, base, {
          gender: i % 3 === 0 ? 'female' : 'male',
          variantIdx: i % 4,
          withHiVisVest: false,
          withTools: false,
          isSeated: true,
        });
      });
      walkers.forEach((wk, i) => {
        attachPlyTechnicianToSlot(wk.parts, base, {
          gender: i % 2 === 0 ? 'male' : 'female',
          variantIdx: (i + 1) % 4,
          withHiVisVest: wk.kind === 'runner',
          withTools: false,
          isSeated: false,
        });
      });
      plyReady = true;
      // Flush anything that was dispatched while the body was still loading.
      while (pendingTasks.length > 0) {
        const p = pendingTasks.shift()!;
        spawnTask(p.task, p.route, p.onArrive);
      }
    })
    .catch(() => {
      // Office still works without bodies; the walkers simply stay hidden.
      plyReady = false;
    });

  // ==========================================================================
  // 7. SCREEN RENDERING — only on snapshot change, throttled to 4 Hz
  // ==========================================================================
  let snapshot: OfficeSnapshot | null = null;
  let routerSummary: RouterSummary | null = null;
  let screensDirty = false;
  let screenTimer = 0;
  let lastSnapshotKey = '';

  const drawKpi = (
    ctx: CanvasRenderingContext2D,
    label: string,
    value: string,
    sub: string,
    accent: string
  ) => {
    const { width: W, height: H } = ctx.canvas;
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 5);
    ctx.font = '600 20px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label.toUpperCase(), 18, 22);
    ctx.font = '700 74px "IBM Plex Mono", monospace';
    ctx.fillStyle = accent;
    ctx.fillText(value, 18, 58);
    ctx.font = '400 20px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#64748b';
    ctx.fillText(sub, 18, H - 36);
  };

  const drawScreens = () => {
    if (!snapshot) return;
    const cs = snapshot.cacheStats;
    const ds = snapshot.dbStats;
    for (const s of screens) {
      const ctx = s.ctx;
      const { width: W, height: H } = ctx.canvas;
      switch (s.kind) {
        case 'cache-hit-rate':
          drawKpi(ctx, 'Cache hit rate', `${cs.hitRatePct.toFixed(1)}%`, `${cs.hits} hits / ${cs.misses} misses`, '#22d3ee');
          break;
        case 'cache-entries':
          drawKpi(ctx, 'Shelf occupancy', `${cs.entries}/${cs.capacity}`, `${cs.evictions} evicted · ${cs.expirations} expired`, '#22d3ee');
          break;
        case 'db-reads':
          drawKpi(ctx, 'Vault reads', `${ds.reads}`, `${ds.found} found · ${ds.notFound} empty`, '#a78bfa');
          break;
        case 'not-found':
          drawKpi(ctx, 'Not found', `${snapshot.notFoundCount}`, 'records missing everywhere', snapshot.notFoundCount > 0 ? '#f87171' : '#64748b');
          break;
        case 'activity': {
          ctx.fillStyle = '#0b1220';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#334155';
          ctx.fillRect(0, 0, W, 4);
          ctx.font = '600 19px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#94a3b8';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText('LOOKUP ACTIVITY', 16, 14);
          const rows = snapshot.activity.slice(0, 7);
          rows.forEach((a, i) => {
            const y = 48 + i * 24;
            ctx.font = '400 17px "IBM Plex Mono", monospace';
            ctx.fillStyle =
              a.result === 'HIT' ? '#34d399' : a.result === 'MISS_DB_HIT' ? '#f59e0b' : '#f87171';
            const tag = a.result === 'HIT' ? 'HIT ' : a.result === 'MISS_DB_HIT' ? 'DB  ' : 'MISS';
            ctx.fillText(`${tag} ${a.recordId}`, 16, y);
            ctx.fillStyle = '#475569';
            ctx.fillText(a.staffId, W - 150, y);
          });
          break;
        }
        case 'router': {
          ctx.fillStyle = '#0b1220';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(0, 0, W, 4);
          ctx.font = '600 19px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#94a3b8';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText('ROUTER CORE · LIVE SWARM', 16, 14);
          if (routerSummary) {
            const r = routerSummary;
            ctx.font = '700 52px "IBM Plex Mono", monospace';
            ctx.fillStyle = '#38bdf8';
            ctx.fillText(`${r.onlineNodes}/${r.totalNodes}`, 16, 46);
            ctx.font = '400 18px "IBM Plex Mono", monospace';
            ctx.fillStyle = '#64748b';
            ctx.fillText('NODES ONLINE', 16, 104);
            ctx.font = '400 20px "IBM Plex Mono", monospace';
            ctx.fillStyle = '#e2e8f0';
            ctx.fillText(`REQ/1M ${Math.round(r.requests1m)}`, W / 2, 52);
            ctx.fillText(`QUEUE  ${r.totalInQueue}`, W / 2, 80);
            ctx.fillText(`TOTAL  ${r.requestsTotal}`, W / 2, 108);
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
    // Cheap change key so we only redraw when something actually moved.
    const key = `${snap.cacheStats.hits}|${snap.cacheStats.misses}|${snap.cacheStats.entries}|${snap.dbStats.reads}|${snap.notFoundCount}|${snap.activity[0]?.id ?? ''}|${summary.onlineNodes}|${Math.round(summary.requests1m)}|${summary.totalInQueue}`;
    if (key !== lastSnapshotKey) {
      lastSnapshotKey = key;
      screensDirty = true;
    }

    // Reflect the live cache contents on the shelf: filed slots glow cyan.
    const filled = new Set<number>();
    for (const e of snap.cacheEntries) {
      let h = 2166136261;
      for (let i = 0; i < e.key.length; i++) {
        h ^= e.key.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      filled.add(Math.abs(h) % CACHE_SHELF_SLOT_COUNT);
    }
    let colorsChanged = false;
    for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
      const want = filled.has(i) ? 1 : 0;
      if (binderFilled[i] !== want) {
        binderFilled[i] = want;
        binderGlow[i] = want ? 1 : 0.6;
        colorsChanged = true;
      }
    }
    if (colorsChanged) binderColorsDirty = true;
  };

  let binderColorsDirty = true;

  // ==========================================================================
  // 8. WALKERS — follow the pure layout routes
  // ==========================================================================
  const taskCompleteListeners: Array<(taskId: number) => void> = [];

  function spawnTask(task: CourierTask, route: Vec3Tuple[], onArrive?: () => void): boolean {
    if (disposed) return false;
    if (!plyReady) {
      // Keep it until the bodies are ready, but never let the backlog grow unbounded.
      if (pendingTasks.length < 8) pendingTasks.push({ task, route, onArrive });
      return true;
    }
    const kind: WalkerKind = task.kind === 'cache-fetch' ? 'clerk' : 'runner';
    const walker = walkers.find((w) => w.kind === kind && !w.busy);
    if (!walker) return false;

    // Out and back: the walker retraces the route home.
    walker.path.length = 0;
    for (const p of route) walker.path.push(new THREE.Vector3(p.x, 0, p.z));
    for (let i = route.length - 2; i >= 0; i--) {
      walker.path.push(new THREE.Vector3(route[i].x, 0, route[i].z));
    }
    walker.busy = true;
    walker.taskId = task.id;
    walker.legIdx = 0;
    walker.dwellAt = route.length - 1;
    walker.dwell = 0;
    walker.parts.root.visible = true;
    walker.parts.root.position.copy(walker.path[0]);
    walker.folder.visible = true;
    const folderMat = walker.folder.material as THREE.MeshStandardMaterial;
    folderMat.color.setHex(
      task.outcome === 'NOT_FOUND' ? COL_NOTFOUND : task.outcome === 'HIT' ? COL_HIT : COL_FALLBACK
    );
    if (onArrive) onArrive();
    return true;
  }

  const update = (dt: number, elapsed: number, cameraPos: THREE.Vector3, paused: boolean) => {
    if (disposed) return;

    // LOD: the office is a separate room, so skip all animation when the camera is far.
    const officeCenter = officeToWorld(0, OFFICE_END_V / 2);
    const dx = cameraPos.x - officeCenter.x;
    const dz = cameraPos.z - officeCenter.z;
    const near = dx * dx + dz * dz < LOD_DISTANCE * LOD_DISTANCE;

    // Screens: at most 4 Hz, only when dirty, only when someone can see them.
    screenTimer += dt;
    if (near && screensDirty && screenTimer >= SCREEN_REDRAW_INTERVAL) {
      screenTimer = 0;
      screensDirty = false;
      drawScreens();
    }

    if (binderColorsDirty) {
      binderColorsDirty = false;
      for (let i = 0; i < CACHE_SHELF_SLOT_COUNT; i++) {
        if (binderFilled[i]) {
          _col.setHex(COL_CACHE).multiplyScalar(0.55 + binderGlow[i] * 0.45);
        } else {
          _col.setHex(0x2c333f);
        }
        binders.setColorAt(i, _col);
      }
      if (binders.instanceColor) binders.instanceColor.needsUpdate = true;
    }

    if (!near) return;

    // Seated clerks breathe and shift at their desks.
    for (let i = 0; i < seated.length; i++) {
      if (!paused) animateSeatedHumanPose(seated[i].parts, dt, elapsed, seated[i].phase, false);
    }

    if (paused) return;

    // Walkers advance along their piecewise-linear path at constant speed.
    for (let i = 0; i < walkers.length; i++) {
      const wk = walkers[i];
      if (!wk.busy) continue;

      if (wk.dwell > 0) {
        wk.dwell -= dt;
        animateSeatedHumanPose(wk.parts, dt, elapsed, wk.phase, false);
        continue;
      }

      const target = wk.path[wk.legIdx + 1];
      if (!target) {
        // Errand finished: park the walker and free the planner slot.
        wk.busy = false;
        wk.parts.root.visible = false;
        wk.folder.visible = false;
        const id = wk.taskId;
        wk.taskId = null;
        if (id) taskCompleteListeners.forEach((fn) => fn(id));
        continue;
      }

      const root = wk.parts.root;
      _pos.copy(target).sub(root.position);
      const dist = Math.hypot(_pos.x, _pos.z);
      const step = wk.speed * dt;
      if (dist <= step) {
        root.position.copy(target);
        wk.legIdx++;
        if (wk.legIdx === wk.dwellAt) {
          wk.dwell = DWELL_MIN + Math.random() * (DWELL_MAX - DWELL_MIN);
        }
      } else {
        root.position.x += (_pos.x / dist) * step;
        root.position.z += (_pos.z / dist) * step;
        // Damped turn towards the direction of travel (bearing: x = sin, z = -cos).
        const want = Math.atan2(_pos.x, -_pos.z);
        let delta = want - root.rotation.y;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        root.rotation.y += delta * Math.min(1, dt * 6);
      }
      wk.walkCycle += dt * wk.speed * 1.5;
      animateWalkingHumanPose(wk.parts, dt, wk.walkCycle);
    }
  };

  const setRoomLightLevel = (level: number) => {
    const l = THREE.MathUtils.clamp(level, 0, 1);
    panelLightMat.emissiveIntensity = 0.35 + l * 1.15;
    fillA.intensity = 10 + l * 30;
    fillB.intensity = 8 + l * 26;
  };

  const setNodeRingRadius = (_r: number) => {
    // Routes are rebuilt by the controller from the layout module, which takes the radius
    // as a parameter, so the rig itself holds no baked ring geometry. Kept for symmetry
    // with the vault rig and so topology changes have a single entry point.
  };

  const dispose = () => {
    disposed = true;
    pendingTasks.length = 0;
    taskCompleteListeners.length = 0;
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

  return {
    group,
    hitProxies,
    setSnapshot,
    spawnTask,
    update,
    setRoomLightLevel,
    setNodeRingRadius,
    onTaskComplete: (fn) => {
      taskCompleteListeners.push(fn);
    },
    dispose,
  };
}
