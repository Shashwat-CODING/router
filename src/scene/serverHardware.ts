import * as THREE from 'three';
import {
  RequestLogEntry,
  RouterSummary,
  ServerNodeState,
} from '../types/router';
import {
  computeLoadRgbColor,
  computeNodeRingRadius,
  computePortsPerNode,
} from './bunkerArchitecture';
import { BunkerTextureSet } from './bunkerTextures';

interface InertialRgbFan {
  rotor: THREE.Object3D;
  rgbRingMat: THREE.MeshStandardMaterial;
  currentSpeed: number;
  dir: number;
  axis: 'z' | 'y';
  speedScale: number;
}

export interface MainServerRig {
  group: THREE.Group;
  hitProxy: THREE.Mesh;
  screenMeshes: THREE.Object3D[];
  coreMat: THREE.MeshStandardMaterial;
  gimbalRings: THREE.Object3D[];
  coolingFans: THREE.Object3D[];
  faceplateMat: THREE.MeshStandardMaterial;
  hoverRing: THREE.Mesh;
  selectRing: THREE.Mesh;
  crownRoofSockets: THREE.Vector3[];
  crownOuterSockets: THREE.Vector3[];
  perNodePortSockets: THREE.Vector3[][];
  rebuildNodeManifolds: (
    nodeAngles: number[],
    portsPerNode: number
  ) => THREE.Vector3[][];
  update: (
    dt: number,
    elapsed: number,
    coreLoad: number,
    spikeIntensity: number,
    isHovered: boolean,
    isSelected: boolean,
    fanRgbOn: boolean
  ) => void;
  updateScreen: (
    summary: RouterSummary,
    nodes: ServerNodeState[],
    recentLogs: RequestLogEntry[]
  ) => void;
  dispose: () => void;
}

export interface ServerNodeRackRig {
  nodeId: string;
  nodeIndex: number;
  group: THREE.Group;
  position: THREE.Vector3;
  hitProxy: THREE.Mesh;
  screenMeshes: THREE.Object3D[];
  statusBarMat: THREE.MeshStandardMaterial;
  beaconMat: THREE.MeshStandardMaterial;
  faceplateMat: THREE.MeshStandardMaterial;
  fans: THREE.Object3D[];
  hoverRing: THREE.Mesh;
  selectRing: THREE.Mesh;
  portSockets: THREE.Vector3[];
  pulseBoost: number;
  update: (
    dt: number,
    elapsed: number,
    state: ServerNodeState,
    isHovered: boolean,
    isSelected: boolean,
    fanRgbOn: boolean
  ) => void;
  updateScreen: (state: ServerNodeState, recentLogs: RequestLogEntry[]) => void;
  dispose: () => void;
}

const _tmpColor = new THREE.Color();
const _rgbTarget = new THREE.Color();
const _fanRgbColor = new THREE.Color();
const _fanOffColor = new THREE.Color(0x222832);

/**
 * Builds a precision industrial RGB cooling fan unit with protective wire grille,
 * pitched aerodynamic metallic blades, center motor hub, and load-reactive RGB LED halo ring.
 */
function buildRgbHardwareFan(
  radius: number,
  housingMat: THREE.Material,
  bladeMat: THREE.Material,
  brushedAlumMat: THREE.Material,
  axis: 'z' | 'y' = 'z',
  bladeCount = 7
): {
  assembly: THREE.Group;
  rotor: THREE.Group;
  rgbRingMat: THREE.MeshStandardMaterial;
} {
  const assembly = new THREE.Group();

  const shroudDepth = radius * 0.32;
  const shroudTube = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.06, radius * 1.06, shroudDepth, 24, 1, true),
    housingMat
  );
  if (axis === 'z') shroudTube.rotation.x = Math.PI / 2;
  assembly.add(shroudTube);

  const shroudRim = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 1.02, radius * 0.11, 10, 28),
    housingMat
  );
  if (axis === 'y') {
    shroudRim.rotation.x = Math.PI / 2;
    shroudRim.position.y = shroudDepth * 0.45;
  } else {
    shroudRim.position.z = shroudDepth * 0.45;
  }
  assembly.add(shroudRim);

  // Vivid Dual-Zone RGB LED Halo Ring (outer shroud halo + inner rotor hub ring)
  const rgbRingMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.85,
    roughness: 0.16,
    metalness: 0.1,
  });
  const rgbRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.93, radius * 0.058, 8, 32),
    rgbRingMat
  );
  if (axis === 'y') {
    rgbRing.rotation.x = Math.PI / 2;
    rgbRing.position.y = shroudDepth * 0.34;
  } else {
    rgbRing.position.z = shroudDepth * 0.34;
  }
  assembly.add(rgbRing);

  const grilleOffset = shroudDepth * 0.52;
  for (const frac of [0.36, 0.64, 0.88]) {
    const grRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius * frac, radius * 0.018, 6, 24),
      brushedAlumMat
    );
    if (axis === 'y') {
      grRing.rotation.x = Math.PI / 2;
      grRing.position.y = grilleOffset;
    } else {
      grRing.position.z = grilleOffset;
    }
    assembly.add(grRing);
  }
  for (let c = 0; c < 2; c++) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 2.02, radius * 0.032, radius * 0.032),
      brushedAlumMat
    );
    if (axis === 'y') {
      bar.position.y = grilleOffset;
      bar.rotation.y = (c * Math.PI) / 2;
    } else {
      bar.position.z = grilleOffset;
      bar.rotation.z = (c * Math.PI) / 2;
    }
    assembly.add(bar);
  }

  const rotor = new THREE.Group();
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.24, radius * 0.27, radius * 0.22, 14),
    brushedAlumMat
  );
  if (axis === 'z') hub.rotation.x = Math.PI / 2;
  rotor.add(hub);

  const hubCap = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.19, radius * 0.034, 6, 18),
    rgbRingMat
  );
  if (axis === 'y') {
    hubCap.rotation.x = Math.PI / 2;
    hubCap.position.y = radius * 0.115;
  } else {
    hubCap.position.z = radius * 0.115;
  }
  rotor.add(hubCap);

  for (let b = 0; b < bladeCount; b++) {
    const ba = (b / bladeCount) * Math.PI * 2;
    const holder = new THREE.Group();
    if (axis === 'y') {
      holder.rotation.y = ba;
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(radius * 0.24, radius * 0.035, radius * 0.72),
        bladeMat
      );
      blade.position.set(0, 0, radius * 0.52);
      blade.rotation.z = 0.4;
      holder.add(blade);
    } else {
      holder.rotation.z = ba;
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(radius * 0.24, radius * 0.72, radius * 0.035),
        bladeMat
      );
      blade.position.set(0, radius * 0.52, 0);
      blade.rotation.y = 0.4;
      holder.add(blade);
    }
    rotor.add(holder);
  }

  assembly.add(rotor);
  return { assembly, rotor, rgbRingMat };
}

function buildMachinedGimbalRing(
  radius: number,
  tube: number,
  ringMat: THREE.Material,
  accentMat: THREE.Material,
  ledMat: THREE.Material,
  podCount: number
): THREE.Group {
  const g = new THREE.Group();
  const mainRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tube, 10, 36),
    ringMat
  );
  g.add(mainRing);

  const innerRail = new THREE.Mesh(
    new THREE.TorusGeometry(radius - tube * 1.45, tube * 0.42, 8, 32),
    accentMat
  );
  g.add(innerRail);

  for (let i = 0; i < podCount; i++) {
    const a = (i / podCount) * Math.PI * 2;
    const px = Math.cos(a) * radius;
    const py = Math.sin(a) * radius;

    const bracket = new THREE.Mesh(
      new THREE.BoxGeometry(tube * 2.6, tube * 3.1, tube * 3.2),
      accentMat
    );
    bracket.position.set(px, py, 0);
    bracket.rotation.z = a;
    g.add(bracket);

    const emitter = new THREE.Mesh(
      new THREE.BoxGeometry(tube * 0.85, tube * 1.2, tube * 1.4),
      ledMat
    );
    emitter.position.set(
      Math.cos(a) * (radius - tube * 1.5),
      Math.sin(a) * (radius - tube * 1.5),
      0
    );
    emitter.rotation.z = a;
    g.add(emitter);
  }
  return g;
}

function createLiveScreenSurface(
  logicalW: number,
  logicalH: number,
  maxAnisotropy: number,
  dpr = 1.5
) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalW * dpr);
  canvas.height = Math.round(logicalH * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = maxAnisotropy;
  return { canvas, ctx, texture, logicalWidth: logicalW, logicalHeight: logicalH };
}

function getLoadStatusHex(load: number, online: boolean): string {
  if (!online) return '#64748b';
  if (load >= 84) return '#ef4444';
  if (load >= 66) return '#f59e0b';
  if (load >= 42) return '#38bdf8';
  return '#10b981';
}

/**
 * Builds the hyper-detailed Main Server Monolith ("AEGIS-00") with:
 * - Glossy machined charcoal & brushed aluminum chassis
 * - BIG 1.72m recessed top turbine fan + 4 symmetrical lower RGB intake fans
 * - 4 embedded side high-DPI telemetry LCD monitors + 1 floating overhead wired Command Monitor
 * - Organized 16-port roof twin-gland collar, 8-port shoulder power junction boxes, and 7x6 node patch manifolds!
 */
export function buildMainServerMonolith(
  textures: BunkerTextureSet,
  nodeAngles: number[],
  isSoftwareGl: boolean
): MainServerRig {
  const group = new THREE.Group();
  group.name = 'aegis_main_server';
  const baseY = 0.56;

  const gimbalRings: THREE.Object3D[] = [];
  const coolingFans: THREE.Object3D[] = [];
  const inertialFans: InertialRgbFan[] = [];
  const screenMeshes: THREE.Object3D[] = [];

  const chassisCharcoalMat = new THREE.MeshStandardMaterial({
    color: 0x161a20,
    roughness: 0.44,
    metalness: 0.68,
  });

  const panelSlateMat = new THREE.MeshStandardMaterial({
    color: 0x222831,
    roughness: 0.46,
    metalness: 0.62,
  });

  const brushedAlumMat = new THREE.MeshStandardMaterial({
    color: 0xa4adb8,
    roughness: 0.32,
    metalness: 0.84,
  });

  const galvanizedMat = new THREE.MeshStandardMaterial({
    color: 0x808994,
    roughness: 0.42,
    metalness: 0.72,
  });

  const coldCoolantMat = new THREE.MeshStandardMaterial({
    color: 0x1a568e,
    roughness: 0.56,
    metalness: 0.26,
  });

  const hotCoolantMat = new THREE.MeshStandardMaterial({
    color: 0x9a3426,
    roughness: 0.58,
    metalness: 0.24,
  });

  const cableSheathMat = new THREE.MeshStandardMaterial({
    map: textures.cableBraidAlbedo,
    bumpMap: textures.cableBraidBump,
    bumpScale: 0.03,
    color: 0x0d1015,
    roughness: 0.72,
    metalness: 0.14,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    map: textures.hazardAlbedo,
    roughness: 0.7,
    metalness: 0.12,
  });

  const faceplateMat = new THREE.MeshStandardMaterial({
    map: textures.mainServerAlbedo,
    bumpMap: textures.mainServerBump,
    bumpScale: 0.04,
    emissive: 0xffffff,
    emissiveMap: textures.mainServerEmissive,
    emissiveIntensity: 0.85,
    roughness: 0.62,
    metalness: 0.52,
  });

  const smokedGlassMat = new THREE.MeshStandardMaterial({
    color: 0x121b26,
    roughness: 0.22,
    metalness: 0.12,
    transparent: true,
    opacity: isSoftwareGl ? 0.3 : 0.22,
    depthWrite: false,
  });

  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    emissive: 0x3b82f6,
    emissiveIntensity: 1.45,
    roughness: 0.18,
    metalness: 0.45,
  });

  const coreFilamentMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    emissive: 0x60a5fa,
    emissiveIntensity: 1.8,
    roughness: 0.16,
    metalness: 0.25,
  });

  // High-DPI 640x400 Live Telemetry LCD Screen for the Main Server
  const mainScreen = createLiveScreenSurface(
    640,
    400,
    textures.mainServerAlbedo.anisotropy,
    1.6
  );
  const mainLoadHist: number[] = new Array(32).fill(38);
  const mainRpsHist: number[] = new Array(32).fill(52);
  const mainScreenMat = new THREE.MeshStandardMaterial({
    map: mainScreen.texture,
    emissive: 0xffffff,
    emissiveMap: mainScreen.texture,
    emissiveIntensity: 0.92,
    roughness: 0.16,
    metalness: 0.1,
  });

  // 1. Base Plinth & Leveling Jacks
  const lowerSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(2.62, 2.92, 0.88, 8),
    chassisCharcoalMat
  );
  lowerSkirt.position.y = baseY + 0.44;
  lowerSkirt.rotation.y = Math.PI / 8;
  lowerSkirt.castShadow = true;
  lowerSkirt.receiveShadow = true;
  group.add(lowerSkirt);

  const lowerHazard = new THREE.Mesh(
    new THREE.CylinderGeometry(2.70, 2.77, 0.15, 8, 1, true),
    hazardMat
  );
  lowerHazard.position.y = baseY + 0.78;
  lowerHazard.rotation.y = Math.PI / 8;
  group.add(lowerHazard);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const strut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.16, 1.1, 8),
      brushedAlumMat
    );
    strut.position.set(Math.cos(a) * 2.78, baseY + 0.42, Math.sin(a) * 2.78);
    strut.rotation.z = Math.cos(a) * 0.22;
    strut.rotation.x = -Math.sin(a) * 0.22;
    group.add(strut);
  }

  // 2. Lower & Upper Hulls
  const lowerCoreBody = new THREE.Mesh(
    new THREE.CylinderGeometry(1.9, 2.04, 1.72, 8),
    panelSlateMat
  );
  lowerCoreBody.position.y = baseY + 1.72;
  lowerCoreBody.rotation.y = Math.PI / 8;
  lowerCoreBody.castShadow = true;
  lowerCoreBody.receiveShadow = true;
  group.add(lowerCoreBody);

  const upperCoreBody = new THREE.Mesh(
    new THREE.CylinderGeometry(1.96, 1.9, 1.92, 8),
    panelSlateMat
  );
  upperCoreBody.position.y = baseY + 5.1;
  upperCoreBody.rotation.y = Math.PI / 8;
  upperCoreBody.castShadow = true;
  upperCoreBody.receiveShadow = true;
  group.add(upperCoreBody);

  // 3. Precision Optical Switching Core Chamber
  const chamberY = baseY + 3.36;
  const coreChamberGroup = new THREE.Group();
  coreChamberGroup.position.y = chamberY;
  group.add(coreChamberGroup);

  for (const fy of [-0.82, 0.82]) {
    const flange = new THREE.Mesh(
      new THREE.CylinderGeometry(1.68, 1.68, 0.14, 16),
      chassisCharcoalMat
    );
    flange.position.y = fy;
    coreChamberGroup.add(flange);

    const glowLip = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.024, 8, 28),
      coreFilamentMat
    );
    glowLip.rotation.x = Math.PI / 2;
    glowLip.position.y = fy + (fy > 0 ? -0.07 : 0.07);
    coreChamberGroup.add(glowLip);

    for (let b = 0; b < 12; b++) {
      const ba = (b / 12) * Math.PI * 2;
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 0.18, 6),
        brushedAlumMat
      );
      bolt.position.set(Math.cos(ba) * 1.58, fy, Math.sin(ba) * 1.58);
      coreChamberGroup.add(bolt);
    }
  }

  const innerColumnGroup = new THREE.Group();
  coreChamberGroup.add(innerColumnGroup);

  const innerSpindle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 1.52, 12),
    chassisCharcoalMat
  );
  innerColumnGroup.add(innerSpindle);

  const coreHeart = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.5, 1),
    coreMat
  );
  innerColumnGroup.add(coreHeart);

  for (let c = 0; c < 7; c++) {
    const cy = -0.6 + (c / 6) * 1.2;
    const rCoil = 0.56 + Math.sin((c / 6) * Math.PI) * 0.14;
    const coil = new THREE.Mesh(
      new THREE.TorusGeometry(rCoil, 0.025, 8, 24),
      coreFilamentMat
    );
    coil.rotation.x = Math.PI / 2;
    coil.position.y = cy;
    innerColumnGroup.add(coil);

    const fin = new THREE.Mesh(
      new THREE.CylinderGeometry(rCoil + 0.06, rCoil + 0.06, 0.024, 12, 1, true),
      brushedAlumMat
    );
    fin.position.y = cy + 0.05;
    innerColumnGroup.add(fin);
  }

  for (let k = 0; k < 6; k++) {
    const ka = (k / 6) * Math.PI * 2;
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 1.54, 0.08),
      brushedAlumMat
    );
    bar.position.set(Math.cos(ka) * 0.72, 0, Math.sin(ka) * 0.72);
    bar.rotation.y = -ka;
    innerColumnGroup.add(bar);
  }
  gimbalRings.push(innerColumnGroup);

  const gimbal1 = buildMachinedGimbalRing(
    1.18,
    0.04,
    brushedAlumMat,
    chassisCharcoalMat,
    coreFilamentMat,
    6
  );
  coreChamberGroup.add(gimbal1);
  gimbalRings.push(gimbal1);

  const gimbal2 = buildMachinedGimbalRing(
    0.98,
    0.035,
    galvanizedMat,
    panelSlateMat,
    coreFilamentMat,
    4
  );
  gimbal2.rotation.x = Math.PI / 2.6;
  coreChamberGroup.add(gimbal2);
  gimbalRings.push(gimbal2);

  const coreParticleCount = 340;
  const cpPositions = new Float32Array(coreParticleCount * 3);
  const cpColors = new Float32Array(coreParticleCount * 3);
  for (let i = 0; i < coreParticleCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const rad = 0.62 + Math.random() * 0.72;
    const y = (Math.random() - 0.5) * 1.38;
    cpPositions[i * 3] = Math.cos(a) * rad;
    cpPositions[i * 3 + 1] = y;
    cpPositions[i * 3 + 2] = Math.sin(a) * rad;

    const isEmerald = Math.random() > 0.72;
    cpColors[i * 3] = isEmerald ? 0.1 : 0.25;
    cpColors[i * 3 + 1] = isEmerald ? 0.85 : 0.62;
    cpColors[i * 3 + 2] = isEmerald ? 0.55 : 1.0;
  }
  const cpGeo = new THREE.BufferGeometry();
  cpGeo.setAttribute('position', new THREE.BufferAttribute(cpPositions, 3));
  cpGeo.setAttribute('color', new THREE.BufferAttribute(cpColors, 3));
  const cpMat = new THREE.PointsMaterial({
    size: 0.052,
    vertexColors: true,
    transparent: true,
    opacity: 0.84,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreParticles = new THREE.Points(cpGeo, cpMat);
  coreChamberGroup.add(coreParticles);

  const coreGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(1.48, 1.48, 1.56, 20, 1, true),
    smokedGlassMat
  );
  coreGlass.renderOrder = 4;
  coreChamberGroup.add(coreGlass);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const guardBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1.62, 6),
      brushedAlumMat
    );
    guardBar.position.set(Math.cos(a) * 1.54, 0, Math.sin(a) * 1.54);
    coreChamberGroup.add(guardBar);
  }

  // 4. Four Structural Pillars + Coolant Risers + 4 Large Side Monitors + Recessed RGB Intake Fans
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const cornerA = a + Math.PI / 4;

    const pillar = new THREE.Group();
    pillar.rotation.y = -cornerA;

    const column = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 6.0, 0.72),
      chassisCharcoalMat
    );
    column.position.set(0, baseY + 3.45, 2.2);
    column.castShadow = true;
    column.receiveShadow = true;
    pillar.add(column);

    for (const ry of [1.35, 2.65, 4.15, 5.55]) {
      const rib = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.16, 0.86),
        brushedAlumMat
      );
      rib.position.set(0, baseY + ry, 2.2);
      pillar.add(rib);
    }

    for (const isCold of [true, false]) {
      const sx = isCold ? 0.38 : -0.38;
      const pipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, baseY + 6.18, 2.32),
        new THREE.Vector3(sx * 1.18, baseY + 4.5, 2.48),
        new THREE.Vector3(sx * 1.18, baseY + 2.2, 2.48),
        new THREE.Vector3(sx, baseY + 0.65, 2.24),
      ]);
      const coolantPipe = new THREE.Mesh(
        new THREE.TubeGeometry(pipeCurve, 18, 0.088, 10, false),
        isCold ? coldCoolantMat : hotCoolantMat
      );
      coolantPipe.castShadow = true;
      pillar.add(coolantPipe);
    }

    // Pressurized Coolant Accumulator Cylinder + Illuminated Fluid Sight-Glass Gauge tucked beside each pillar!
    const accTank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 1.18, 14),
      panelSlateMat
    );
    accTank.position.set(0, baseY + 1.18, 2.72);
    accTank.castShadow = true;
    pillar.add(accTank);

    for (const capY of [0.58, 1.78]) {
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.21, 0.21, 0.1, 14),
        brushedAlumMat
      );
      cap.position.set(0, baseY + capY, 2.72);
      pillar.add(cap);
    }

    const sightGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.86, 8),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.05,
        roughness: 0.2,
      })
    );
    sightGlass.position.set(0, baseY + 1.18, 2.91);
    pillar.add(sightGlass);

    group.add(pillar);

    // Cardinal Server Bay
    const bay = new THREE.Group();
    bay.rotation.y = -a;

    const lowerBladeFace = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 1.56, 0.34),
      faceplateMat
    );
    lowerBladeFace.position.set(0, baseY + 1.66, 1.96);
    lowerBladeFace.castShadow = true;
    bay.add(lowerBladeFace);

    const fanHousingBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 1.18, 0.28),
      chassisCharcoalMat
    );
    fanHousingBox.position.set(0, baseY + 1.52, 2.12);
    bay.add(fanHousingBox);

    const intakeFan = buildRgbHardwareFan(
      0.48,
      chassisCharcoalMat,
      galvanizedMat,
      brushedAlumMat,
      'z',
      7
    );
    intakeFan.assembly.position.set(0, baseY + 1.52, 2.24);
    bay.add(intakeFan.assembly);
    coolingFans.push(intakeFan.rotor);
    inertialFans.push({
      rotor: intakeFan.rotor,
      rgbRingMat: intakeFan.rgbRingMat,
      currentSpeed: 7.0,
      dir: i % 2 === 0 ? -1 : 1,
      axis: 'z',
      speedScale: 1.0,
    });

    // Upper Recessed Monitor Frame + Visible Jumper Wires into Chassis
    const upperBayBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.86, 1.96, 0.34),
      chassisCharcoalMat
    );
    upperBayBody.position.set(0, baseY + 5.08, 1.96);
    upperBayBody.castShadow = true;
    bay.add(upperBayBody);

    const monitorBezel = new THREE.Mesh(
      new THREE.BoxGeometry(1.82, 1.2, 0.12),
      brushedAlumMat
    );
    monitorBezel.position.set(0, baseY + 5.1, 2.15);
    monitorBezel.userData.screenTarget = 'router';
    bay.add(monitorBezel);
    screenMeshes.push(monitorBezel);

    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.06),
      mainScreenMat
    );
    screenMesh.position.set(0, baseY + 5.1, 2.218);
    screenMesh.userData.screenTarget = 'router';
    bay.add(screenMesh);
    screenMeshes.push(screenMesh);

    // Precision SFP+ Optical Transceiver Cage Bank directly below each monitor bezel
    const sfpPanel = new THREE.Mesh(
      new THREE.BoxGeometry(1.52, 0.2, 0.14),
      panelSlateMat
    );
    sfpPanel.position.set(0, baseY + 4.35, 2.13);
    bay.add(sfpPanel);

    for (let p = -3; p <= 3; p++) {
      const sfpCage = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.09, 0.08),
        brushedAlumMat
      );
      sfpCage.position.set(p * 0.2, baseY + 4.35, 2.2);
      bay.add(sfpCage);
    }

    // Visible short twin braided monitor power/data cables tucked neatly below each bezel
    for (const wx of [-0.52, 0.52]) {
      const wCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(wx, baseY + 4.5, 2.16),
        new THREE.Vector3(wx, baseY + 4.24, 2.28),
        new THREE.Vector3(wx, baseY + 4.14, 2.02),
      ]);
      const wMesh = new THREE.Mesh(
        new THREE.TubeGeometry(wCurve, 10, 0.032, 8, false),
        cableSheathMat
      );
      bay.add(wMesh);
    }

    group.add(bay);
  }

  // 5. BIG MAIN SERVER COOLING TURBINE FAN (Crown)
  const crownDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(2.68, 2.48, 0.56, 8),
    chassisCharcoalMat
  );
  crownDeck.position.y = baseY + 6.26;
  crownDeck.rotation.y = Math.PI / 8;
  crownDeck.castShadow = true;
  crownDeck.receiveShadow = true;
  group.add(crownDeck);

  const crownHazard = new THREE.Mesh(
    new THREE.CylinderGeometry(2.67, 2.61, 0.15, 8, 1, true),
    hazardMat
  );
  crownHazard.position.y = baseY + 6.28;
  crownHazard.rotation.y = Math.PI / 8;
  group.add(crownHazard);

  const bigFanPlenum = new THREE.Mesh(
    new THREE.CylinderGeometry(1.98, 2.18, 0.72, 24),
    panelSlateMat
  );
  bigFanPlenum.position.y = baseY + 6.88;
  bigFanPlenum.castShadow = true;
  group.add(bigFanPlenum);

  const bigMainFan = buildRgbHardwareFan(
    1.72,
    chassisCharcoalMat,
    galvanizedMat,
    brushedAlumMat,
    'y',
    9
  );
  bigMainFan.assembly.position.y = baseY + 7.26;
  group.add(bigMainFan.assembly);
  coolingFans.push(bigMainFan.rotor);
  inertialFans.push({
    rotor: bigMainFan.rotor,
    rgbRingMat: bigMainFan.rgbRingMat,
    currentSpeed: 4.2,
    dir: 1,
    axis: 'y',
    speedScale: 0.55,
  });

  // Protective tubular steel roll-cage grab handles tucked cleanly onto the crown turbine plenum (clear of all cables!)
  for (let h = 0; h < 4; h++) {
    const ha = (h / 4) * Math.PI * 2;
    const hGroup = new THREE.Group();
    hGroup.rotation.y = ha;
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, baseY + 6.62, 1.98),
      new THREE.Vector3(-0.56, baseY + 7.26, 1.94),
      new THREE.Vector3(0.56, baseY + 7.26, 1.94),
      new THREE.Vector3(0.62, baseY + 6.62, 1.98),
    ]);
    const railMesh = new THREE.Mesh(
      new THREE.TubeGeometry(railCurve, 12, 0.038, 8, false),
      brushedAlumMat
    );
    hGroup.add(railMesh);
    group.add(hGroup);
  }

  // Heavy circular armored Cable-Termination Collar Ring bolted around the crown deck (solid mounting surface for all 96 top cables!)
  const cableCollarRing = new THREE.Mesh(
    new THREE.CylinderGeometry(2.92, 2.76, 0.34, 32),
    chassisCharcoalMat
  );
  cableCollarRing.position.y = baseY + 6.42;
  cableCollarRing.castShadow = true;
  cableCollarRing.receiveShadow = true;
  group.add(cableCollarRing);

  const cableCollarRim = new THREE.Mesh(
    new THREE.TorusGeometry(2.91, 0.055, 8, 48),
    brushedAlumMat
  );
  cableCollarRim.rotation.x = Math.PI / 2;
  cableCollarRim.position.y = baseY + 6.59;
  group.add(cableCollarRim);

  // 8 diagonal heavy steel gusset struts supporting the circular termination ring
  for (let s = 0; s < 8; s++) {
    const sa = (s / 8) * Math.PI * 2 + Math.PI / 8;
    const strut = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.72, 0.24),
      panelSlateMat
    );
    strut.position.set(
      Math.sin(sa) * 2.52,
      baseY + 5.96,
      -Math.cos(sa) * 2.52
    );
    strut.rotation.y = -sa;
    strut.rotation.x = -0.34;
    group.add(strut);
  }

  // 6. ORGANIZED, ALIGNED PHYSICAL CABLE PATCH MANIFOLDS (1:1 coordinate match with Ceiling Hub & Girder Trays!)
  // A) 64 Roof Hub Octa-Gland Sockets directly underneath the 64 ceiling hub drop collars!
  const crownRoofSockets: THREE.Vector3[] = [];
  const hubLatOffsets = [-0.36, -0.12, 0.12, 0.36];
  for (let bay = 0; bay < 8; bay++) {
    const baseA = (bay / 8) * Math.PI * 2 + Math.PI / 8;
    const rx = Math.sin(baseA);
    const rz = -Math.cos(baseA);
    const tx = Math.cos(baseA);
    const tz = Math.sin(baseA);

    const junctionBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.22, 0.56),
      panelSlateMat
    );
    junctionBox.position.set(
      rx * 2.4,
      baseY + 6.66,
      rz * 2.4
    );
    junctionBox.rotation.y = -baseA;
    group.add(junctionBox);

    for (const radOff of [2.26, 2.54]) {
      for (const latOff of hubLatOffsets) {
        const pt = new THREE.Vector3(
          rx * radOff + tx * latOff,
          baseY + 6.82,
          rz * radOff + tz * latOff
        );
        crownRoofSockets.push(pt);
      }
    }
  }

  // InstancedMesh for all 64 Main Server crown compression glands (1 draw call!)
  {
    const glandGeo = new THREE.CylinderGeometry(0.064, 0.084, 0.22, 8);
    const glandInst = new THREE.InstancedMesh(
      glandGeo,
      brushedAlumMat,
      crownRoofSockets.length
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < crownRoofSockets.length; i++) {
      dummy.position.set(
        crownRoofSockets[i].x,
        crownRoofSockets[i].y - 0.04,
        crownRoofSockets[i].z
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      glandInst.setMatrixAt(i, dummy.matrix);
    }
    glandInst.instanceMatrix.needsUpdate = true;
    glandInst.computeBoundingSphere();
    group.add(glandInst);
  }

  // B) 32 Outer Girder Backbone-Bus Side-Intake Manifolds (8 girders × 4 parallel side-by-side ports — ZERO crossing!)
  const crownOuterSockets: THREE.Vector3[] = [];
  const outerSocketAngles: number[] = [];
  const dropLaterals = [-0.3, -0.1, 0.1, 0.3];
  for (let i = 0; i < 8; i++) {
    const baseA = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rx = Math.sin(baseA);
    const rz = -Math.cos(baseA);
    const tx = Math.cos(baseA);
    const tz = Math.sin(baseA);

    // Unified 4-port sloped steel side-intake manifold housing bolted flush to the outer edge of the crown ring
    const sideManifold = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.32, 0.34),
      panelSlateMat
    );
    sideManifold.position.set(rx * 2.86, baseY + 6.38, rz * 2.86);
    sideManifold.rotation.y = -baseA;
    group.add(sideManifold);

    for (let k = 0; k < 4; k++) {
      const latOff = dropLaterals[k];
      const px = rx * 2.94 + tx * latOff;
      const pz = rz * 2.94 + tz * latOff;
      const py = baseY + 6.52 - k * 0.025; // Clean slight tiering matching dropRadii [5.1..7.8]
      crownOuterSockets.push(new THREE.Vector3(px, py, pz));
      outerSocketAngles.push(-baseA);
    }
  }

  // InstancedMesh for all 32 angled outer intake compression collars (1 draw call!)
  {
    const powerCollarGeo = new THREE.CylinderGeometry(0.06, 0.078, 0.18, 8);
    const powerCollarInst = new THREE.InstancedMesh(
      powerCollarGeo,
      brushedAlumMat,
      crownOuterSockets.length
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < crownOuterSockets.length; i++) {
      const p = crownOuterSockets[i];
      dummy.position.set(p.x, p.y - 0.02, p.z);
      dummy.rotation.set(0, outerSocketAngles[i], 0);
      dummy.rotateX(-0.45); // Angled upward & outward toward the incoming overhead girder cable!
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      powerCollarInst.setMatrixAt(i, dummy.matrix);
    }
    powerCollarInst.instanceMatrix.needsUpdate = true;
    powerCollarInst.computeBoundingSphere();
    group.add(powerCollarInst);
  }

  // C) Dynamic Dedicated Armored Node Patch Manifolds (rebuilds automatically for exact live Swarm instance count!)
  const nodeManifoldGroup = new THREE.Group();
  nodeManifoldGroup.name = 'main_server_node_manifolds';
  group.add(nodeManifoldGroup);

  let perNodePortSockets: THREE.Vector3[][] = [];

  const rebuildNodeManifolds = (
    angles: number[],
    portsPerNode: number
  ): THREE.Vector3[][] => {
    while (nodeManifoldGroup.children.length > 0) {
      const child = nodeManifoldGroup.children[0];
      nodeManifoldGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
        }
      });
    }

    const cols = Math.max(2, Math.ceil(portsPerNode / 2));
    const boxW = Math.min(1.24, Math.max(0.76, cols * 0.23 + 0.14));
    const colSpacing = (boxW - 0.22) / Math.max(1, cols - 1);
    const colOffsets: number[] = [];
    for (let c = 0; c < cols; c++) {
      colOffsets.push(-(boxW - 0.22) * 0.5 + c * colSpacing);
    }
    const rowOffsets = [0.14, -0.14];

    perNodePortSockets = angles.map((angle) => {
      const sockets: THREE.Vector3[] = [];
      const dirX = Math.cos(angle);
      const dirZ = Math.sin(angle);
      const sideX = -dirZ;
      const sideZ = dirX;

      const manifoldY = baseY + 5.72;
      const manifoldR = 2.52;
      const manifoldBox = new THREE.Mesh(
        new THREE.BoxGeometry(boxW, 0.62, 0.34),
        chassisCharcoalMat
      );
      manifoldBox.position.set(dirX * manifoldR, manifoldY, dirZ * manifoldR);
      manifoldBox.rotation.y = -angle + Math.PI / 2;
      nodeManifoldGroup.add(manifoldBox);

      const manifoldTrim = new THREE.Mesh(
        new THREE.BoxGeometry(boxW + 0.04, 0.065, 0.38),
        brushedAlumMat
      );
      manifoldTrim.position.set(dirX * manifoldR, manifoldY + 0.31, dirZ * manifoldR);
      manifoldTrim.rotation.y = -angle + Math.PI / 2;
      nodeManifoldGroup.add(manifoldTrim);

      for (const ry of rowOffsets) {
        for (const cx of colOffsets) {
          if (sockets.length >= portsPerNode) break;
          const pt = new THREE.Vector3(
            dirX * (manifoldR + 0.18) + sideX * cx,
            manifoldY + ry,
            dirZ * (manifoldR + 0.18) + sideZ * cx
          );
          sockets.push(pt);

          const ferrule = new THREE.Mesh(
            new THREE.CylinderGeometry(0.052, 0.066, 0.16, 8),
            brushedAlumMat
          );
          ferrule.position.copy(pt);
          ferrule.lookAt(pt.x + dirX * 2, pt.y, pt.z + dirZ * 2);
          ferrule.rotateX(Math.PI / 2);
          nodeManifoldGroup.add(ferrule);
        }
      }
      return sockets;
    });

    return perNodePortSockets;
  };

  rebuildNodeManifolds(nodeAngles, computePortsPerNode(nodeAngles.length));

  // Floor Selection Rings & Hit Proxy
  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(4.45, 4.64, 32),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.position.y = 0.05;
  group.add(hoverRing);

  const selectRing = new THREE.Mesh(
    new THREE.RingGeometry(4.7, 4.9, 32),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.y = 0.058;
  group.add(selectRing);

  const hitProxy = new THREE.Mesh(
    new THREE.CylinderGeometry(2.9, 3.0, 7.6, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = baseY + 3.7;
  hitProxy.userData.entityId = 'router';
  group.add(hitProxy);

  // Ultra-Detailed 640x400 REAL Swarm Router Telemetry Renderer for Main Server LCD Monitors
  const updateScreen = (
    summary: RouterSummary,
    nodes: ServerNodeState[],
    recentLogs: RequestLogEntry[]
  ) => {
    const { ctx, texture, logicalWidth: w, logicalHeight: h } = mainScreen;

    mainLoadHist.push(summary.coreLoad);
    if (mainLoadHist.length > 32) mainLoadHist.shift();
    mainRpsHist.push(Math.min(100, (summary.requests1m / 120) * 100));
    if (mainRpsHist.length > 32) mainRpsHist.shift();

    const accent = summary.spikeActive
      ? '#ef4444'
      : getLoadStatusHex(summary.coreLoad, summary.onlineNodes > 0);
    const bigFanRpm = Math.round(1150 + summary.coreLoad * 24 + (summary.spikeActive ? 680 : 0));

    ctx.fillStyle = '#090e15';
    ctx.fillRect(0, 0, w, h);

    // Header banner
    ctx.fillStyle = summary.spikeActive ? '#6b1218' : '#131d2b';
    ctx.fillRect(0, 0, w, 48);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 44, w, 4);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('SWARM CORE ROUTER // swarm.kouzu.in', 14, 30);

    const statusBadge =
      summary.connectionStatus !== 'live'
        ? summary.connectionStatus.toUpperCase()
        : summary.spikeActive
          ? 'LIVE SPIKE'
          : `SEQ #${summary.seq}`;
    ctx.fillStyle =
      summary.connectionStatus !== 'live'
        ? '#fbbf24'
        : summary.spikeActive
          ? '#fca5a5'
          : '#34d399';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(statusBadge, w - 135, 30);

    // Row 1: 5 REAL Swarm Telemetry KPI Cards
    const kpis: Array<{ label: string; value: string; sub: string; col: string }> = [
      { label: 'REQ / 1 MIN', value: `${summary.requests1m}`, sub: `LIVE ${summary.liveRps}/s`, col: '#38bdf8' },
      { label: 'TOTAL REQ', value: `${summary.requestsTotal.toLocaleString()}`, sub: `SEQ #${summary.seq}`, col: '#e2e8f0' },
      { label: 'CORE LOAD', value: `${Math.round(summary.coreLoad)}%`, sub: `FAN ${bigFanRpm} RPM`, col: accent },
      { label: 'IN QUEUE', value: `${summary.totalInQueue}`, sub: `WORK/1M ${summary.workItems1m}`, col: '#fbbf24' },
      { label: 'INSTANCES', value: `${summary.onlineNodes}/${summary.totalNodes}`, sub: `WORK ${summary.takingWorkNodes} READY`, col: summary.onlineNodes < summary.totalNodes ? '#f59e0b' : '#34d399' },
    ];

    const cardW = 116;
    kpis.forEach((k, idx) => {
      const x = 14 + idx * (cardW + 8);
      ctx.fillStyle = '#111924';
      ctx.fillRect(x, 56, cardW, 70);
      ctx.strokeStyle = '#223146';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, 56, cardW, 70);

      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(k.label, x + 7, 72);

      ctx.fillStyle = k.col;
      ctx.font = 'bold 19px monospace';
      ctx.fillText(k.value, x + 7, 99);

      ctx.fillStyle = '#64748b';
      ctx.font = '9.5px monospace';
      ctx.fillText(k.sub, x + 7, 118);
    });

    // Left panel: Live REAL Instance Matrix (supports up to 10+ instances cleanly in 2 columns or dense rows!)
    const mx = 14;
    const my = 136;
    const mw = 316;
    const mh = 176;
    ctx.fillStyle = '#0e1520';
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeStyle = '#1e2c40';
    ctx.strokeRect(mx, my, mw, mh);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 10.5px monospace';
    ctx.fillText(`REAL SWARM INSTANCES (${nodes.length} TOTAL)`, mx + 8, my + 16);

    const visibleNodes = nodes.slice(0, 10);
    const rowStep = visibleNodes.length > 8 ? 15 : 18;
    visibleNodes.forEach((n, idx) => {
      const ry = my + 24 + idx * rowStep;
      const nCol = !n.online
        ? '#64748b'
        : n.paused || !n.takesNewWork
          ? '#94a3b8'
          : getLoadStatusHex(n.load, true);
      ctx.fillStyle = n.online ? '#cbd5e1' : '#64748b';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(n.code, mx + 8, ry + 9);

      ctx.fillStyle = '#1e293b';
      ctx.fillRect(mx + 54, ry + 1, 134, 9);
      ctx.fillStyle = nCol;
      const pct = n.online ? Math.min(100, n.load) : 0;
      ctx.fillRect(mx + 54, ry + 1, (134 * pct) / 100, 9);

      ctx.fillStyle = nCol;
      ctx.font = '10px monospace';
      ctx.fillText(
        n.online
          ? `Q:${String(n.inQueue).padStart(2, ' ')}  ${n.idSharePct.toFixed(1)}%`
          : 'DOWN',
        mx + 196,
        ry + 9
      );
    });

    // Right panel: Dual-Trace Rolling Waveform (Core Load + Real Req/1m)
    const gx = 340;
    const gy = 136;
    const gw = w - gx - 14;
    const gh = 176;
    ctx.fillStyle = '#0e1520';
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeStyle = '#1e2c40';
    ctx.strokeRect(gx, gy, gw, gh);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 10.5px monospace';
    ctx.fillText('LOAD % (SOLID) vs REQ/1M (CYAN)', gx + 8, gy + 16);

    ctx.strokeStyle = 'rgba(51,65,85,0.45)';
    ctx.lineWidth = 1;
    for (let g = 1; g <= 3; g++) {
      const ly = gy + 24 + ((gh - 32) * g) / 4;
      ctx.beginPath();
      ctx.moveTo(gx + 6, ly);
      ctx.lineTo(gx + gw - 6, ly);
      ctx.stroke();
    }

    ctx.beginPath();
    for (let i = 0; i < mainRpsHist.length; i++) {
      const px = gx + 8 + (i / (mainRpsHist.length - 1)) * (gw - 16);
      const py = gy + gh - 8 - (mainRpsHist[i] / 100) * (gh - 34);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < mainLoadHist.length; i++) {
      const px = gx + 8 + (i / (mainLoadHist.length - 1)) * (gw - 16);
      const py = gy + gh - 8 - (Math.min(100, mainLoadHist[i]) / 100) * (gh - 34);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // Bottom live REAL Swarm routing event strip
    ctx.fillStyle = '#101824';
    ctx.fillRect(14, 320, w - 28, 66);
    ctx.strokeStyle = '#1f2e42';
    ctx.strokeRect(14, 320, w - 28, 66);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 10.5px monospace';
    ctx.fillText(
      `LIVE EVENTS · ${summary.spikeReason ? summary.spikeReason.toUpperCase() : 'STREAMING wss://swarm.kouzu.in/ws/swarm'}`,
      22,
      337
    );

    const topLogs = recentLogs.slice(0, 2);
    topLogs.forEach((lg, idx) => {
      ctx.fillStyle = lg.statusCode >= 400 ? '#fca5a5' : lg.front ? '#fde68a' : '#cbd5e1';
      ctx.font = '11.5px monospace';
      ctx.fillText(
        `#${lg.seq} ${lg.timestamp} ${lg.front ? '[FRONT]' : '[BATCH]'} (${lg.totalUnits}) ${lg.routeSummary.slice(0, 30)} [${lg.statusCode}]`,
        22,
        356 + idx * 17
      );
    });

    texture.needsUpdate = true;
  };

  updateScreen(
    {
      seq: 0,
      requests1m: 0,
      requestsTotal: 0,
      totalInQueue: 0,
      workItems1m: 0,
      liveRps: 0,
      activeAgents: 0,
      onlineNodes: 0,
      takingWorkNodes: 0,
      totalNodes: 0,
      coreLoad: 0,
      spikeActive: false,
      spikeReason: null,
      connectionStatus: 'connecting',
      endpointUrl: 'wss://swarm.kouzu.in/ws/swarm',
      lastUpdateMs: 0,
    },
    [],
    []
  );

  const update = (
    dt: number,
    elapsed: number,
    coreLoad: number,
    spikeIntensity: number,
    isHovered: boolean,
    isSelected: boolean,
    fanRgbOn: boolean
  ) => {
    const loadNorm = coreLoad / 100;

    innerColumnGroup.rotation.y += dt * (0.45 + loadNorm * 0.95 + spikeIntensity * 0.55);
    coreHeart.rotation.x += dt * (0.65 + loadNorm * 1.0);
    coreHeart.rotation.y -= dt * (0.9 + loadNorm * 1.3);
    gimbal1.rotation.y += dt * (0.72 + loadNorm * 1.25);
    gimbal1.rotation.x = Math.sin(elapsed * 0.62) * 0.4;
    gimbal2.rotation.z -= dt * (0.95 + loadNorm * 1.35);
    gimbal2.rotation.y -= dt * 0.5;
    coreParticles.rotation.y += dt * (0.85 + loadNorm * 1.4);

    const targetFanRpm = 5.2 + loadNorm * 11.5 + spikeIntensity * 4.5;
    const effectiveCoreLoad = spikeIntensity > 0.25 ? 95 : coreLoad;
    computeLoadRgbColor(effectiveCoreLoad, true, _fanRgbColor);
    const targetRgbEmissive = fanRgbOn
      ? 1.55 + loadNorm * 0.65 + spikeIntensity * 0.55
      : 0.0;
    for (let i = 0; i < inertialFans.length; i++) {
      const f = inertialFans[i];
      const desired = targetFanRpm * f.speedScale;
      f.currentSpeed = THREE.MathUtils.damp(f.currentSpeed, desired, 2.0, dt);
      if (f.axis === 'y') {
        f.rotor.rotation.y += dt * f.currentSpeed * f.dir;
      } else {
        f.rotor.rotation.z += dt * f.currentSpeed * f.dir;
      }
      if (fanRgbOn) {
        f.rgbRingMat.color.lerp(_fanRgbColor, Math.min(1, dt * 8));
        f.rgbRingMat.emissive.lerp(_fanRgbColor, Math.min(1, dt * 8));
      } else {
        f.rgbRingMat.color.lerp(_fanOffColor, Math.min(1, dt * 10));
        f.rgbRingMat.emissive.lerp(_fanOffColor, Math.min(1, dt * 10));
      }
      f.rgbRingMat.emissiveIntensity = THREE.MathUtils.damp(
        f.rgbRingMat.emissiveIntensity,
        targetRgbEmissive,
        9,
        dt
      );
    }

    if (spikeIntensity > 0.25) {
      _tmpColor.setHex(0xef4444);
    } else if (loadNorm > 0.72) {
      _tmpColor.setHex(0xf59e0b);
    } else {
      _tmpColor.setHex(0x2563eb);
    }
    coreMat.color.lerp(_tmpColor, Math.min(1, dt * 6));
    coreMat.emissive.lerp(_tmpColor, Math.min(1, dt * 6));
    coreFilamentMat.emissive.lerp(_tmpColor, Math.min(1, dt * 6));
    coreMat.emissiveIntensity =
      1.15 + loadNorm * 0.45 + spikeIntensity * 0.55 + Math.sin(elapsed * 3.8) * 0.12;

    faceplateMat.emissiveIntensity = 0.72 + loadNorm * 0.32;

    const hMat = hoverRing.material as THREE.MeshBasicMaterial;
    hMat.opacity = THREE.MathUtils.damp(hMat.opacity, isHovered ? 0.75 : 0.0, 10, dt);
    const sMat = selectRing.material as THREE.MeshBasicMaterial;
    sMat.opacity = THREE.MathUtils.damp(sMat.opacity, isSelected ? 0.88 : 0.0, 10, dt);
  };

  return {
    group,
    hitProxy,
    screenMeshes,
    coreMat,
    gimbalRings,
    coolingFans,
    faceplateMat,
    hoverRing,
    selectRing,
    crownRoofSockets,
    crownOuterSockets,
    get perNodePortSockets() {
      return perNodePortSockets;
    },
    rebuildNodeManifolds,
    update,
    updateScreen,
    dispose: () => {
      mainScreen.texture.dispose();
    },
  };
}

/**
 * Builds one of the 7 Enterprise Server Node Racks surrounding the Main Server:
 * - Clean glossy charcoal + brushed aluminum 42U cabinet
 * - Properly recessed 3-FAN VERTICAL RGB EXHAUST STACK on the rear door (-Z)
 * - FLOATING CONNECTED TELEMETRY MONITOR mounted on an articulated aluminum gantry arm
 *   hovering cleanly above the rack, FACING THE SAME DIRECTION AS THE FANS (-Z),
 *   with TWO REAL VISIBLE BRAIDED POWER/DATA UMBILICAL CABLES connected to the rack!
 * - Organized 6-port heavy cable distribution manifold facing the Main Server
 * - Ultra-detailed 512x340 live engineering telemetry display!
 */
export function buildServerNodeRack(
  node: ServerNodeState,
  nodeIndex: number,
  textures: BunkerTextureSet,
  ringRadius = computeNodeRingRadius(10),
  portsPerNode = computePortsPerNode(10)
): ServerNodeRackRig {
  const group = new THREE.Group();
  group.name = `server_node_${node.id}`;

  const posX = Math.cos(node.angle) * ringRadius;
  const posZ = Math.sin(node.angle) * ringRadius;
  const position = new THREE.Vector3(posX, 0, posZ);
  group.position.copy(position);

  // +Z faces inward toward Main Server; -Z (the 3-fan exhaust stack & floating screen!) faces outward cleanly!
  const facingYaw = Math.atan2(-posX, -posZ);
  group.rotation.y = facingYaw;

  const baseY = 0.14;

  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x161a20,
    roughness: 0.44,
    metalness: 0.68,
  });

  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x222831,
    roughness: 0.46,
    metalness: 0.62,
  });

  const brushedAlumMat = new THREE.MeshStandardMaterial({
    color: 0xa4adb8,
    roughness: 0.32,
    metalness: 0.84,
  });

  const galvanizedMat = new THREE.MeshStandardMaterial({
    color: 0x808994,
    roughness: 0.42,
    metalness: 0.72,
  });

  const cableSheathMat = new THREE.MeshStandardMaterial({
    map: textures.cableBraidAlbedo,
    bumpMap: textures.cableBraidBump,
    bumpScale: 0.035,
    color: 0x0b0e13,
    roughness: 0.74,
    metalness: 0.14,
  });

  const fiberJacketBlueMat = new THREE.MeshStandardMaterial({
    color: 0x131924,
    roughness: 0.68,
    metalness: 0.16,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    map: textures.hazardAlbedo,
    roughness: 0.7,
    metalness: 0.12,
  });

  const faceplateMat = new THREE.MeshStandardMaterial({
    map: textures.nodeFaceAlbedo,
    bumpMap: textures.nodeFaceBump,
    bumpScale: 0.036,
    emissive: 0xffffff,
    emissiveMap: textures.nodeFaceEmissive,
    emissiveIntensity: 0.8,
    roughness: 0.62,
    metalness: 0.5,
  });

  const statusBarMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x10b981,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x10b981,
    emissiveIntensity: 1.3,
    roughness: 0.2,
  });

  // High-DPI 512x340 Live Telemetry Display Texture for this real Swarm instance
  const nodeScreen = createLiveScreenSurface(
    512,
    340,
    textures.nodeFaceAlbedo.anisotropy,
    1.5
  );
  const nodeLoadHist: number[] = new Array(24).fill(node.load);
  const nodeQueueHist: number[] = new Array(24).fill(Math.min(100, node.inQueue * 5));
  const nodeScreenMat = new THREE.MeshStandardMaterial({
    map: nodeScreen.texture,
    emissive: 0xffffff,
    emissiveMap: nodeScreen.texture,
    emissiveIntensity: 0.94,
    roughness: 0.16,
    metalness: 0.08,
  });

  // Primary Enterprise 42U Cabinet Hull
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.74, 3.68, 1.52),
    chassisMat
  );
  hull.position.y = baseY + 1.84;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  // Clean structural side plates + vertical rack-mounted PDU breaker strip + front quick-disconnect cooling manifold!
  for (const side of [-1, 1]) {
    const sideArmor = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 3.24, 1.32),
      panelMat
    );
    sideArmor.position.set(side * 0.88, baseY + 1.84, 0);
    group.add(sideArmor);

    // Side vertical PDU power distribution bar with mini breaker ribs
    const pduStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 2.55, 0.16),
      chassisMat
    );
    pduStrip.position.set(side * 0.93, baseY + 1.84, -0.32);
    group.add(pduStrip);

    for (let b = 0; b < 5; b++) {
      const latch = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.09, 0.12),
        brushedAlumMat
      );
      latch.position.set(side * 0.95, baseY + 0.9 + b * 0.46, -0.32);
      group.add(latch);
    }
  }

  // Front lower Quick-Disconnect Liquid-Cooling Manifold Block (where blue/red floor pipes plug in!)
  const qdBlock = new THREE.Mesh(
    new THREE.BoxGeometry(1.48, 0.34, 0.24),
    panelMat
  );
  qdBlock.position.set(0, baseY + 0.44, 0.84);
  group.add(qdBlock);

  for (const [qx, qHex] of [
    [-0.58, 0x1a568e],
    [0.58, 0x9a3426],
  ] as Array<[number, number]>) {
    const qdCoupler = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 0.18, 10),
      brushedAlumMat
    );
    qdCoupler.rotation.x = Math.PI / 2;
    qdCoupler.position.set(qx, baseY + 0.44, 0.96);
    group.add(qdCoupler);

    const qdRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10),
      new THREE.MeshStandardMaterial({ color: qHex, roughness: 0.5, metalness: 0.3 })
    );
    qdRing.rotation.x = Math.PI / 2;
    qdRing.position.set(qx, baseY + 0.44, 0.92);
    group.add(qdRing);
  }

  // Front ventilated blade door (+Z facing Main Server)
  const frontFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.48, 3.14),
    faceplateMat
  );
  frontFace.position.set(0, baseY + 1.84, 0.77);
  group.add(frontFace);

  for (const hx of [-0.79, 0.79]) {
    const handleBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 3.26, 8),
      brushedAlumMat
    );
    handleBar.position.set(hx, baseY + 1.84, 0.83);
    group.add(handleBar);
  }

  for (const lx of [-0.71, 0.71]) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.038, 3.06, 0.036),
      statusBarMat
    );
    bar.position.set(lx, baseY + 1.84, 0.79);
    group.add(bar);
  }

  const bottomKick = new THREE.Mesh(
    new THREE.BoxGeometry(1.78, 0.22, 1.56),
    hazardMat
  );
  bottomKick.position.set(0, baseY + 0.11, 0);
  group.add(bottomKick);

  // Top Hood + Organized Heavy 6-Port Patch Manifold (facing Main Server)
  const topHood = new THREE.Mesh(
    new THREE.BoxGeometry(1.82, 0.24, 1.6),
    panelMat
  );
  topHood.position.set(0, baseY + 3.8, 0);
  topHood.castShadow = true;
  group.add(topHood);

  const patchManifold = new THREE.Mesh(
    new THREE.BoxGeometry(1.26, 0.56, 0.42),
    chassisMat
  );
  patchManifold.position.set(0, baseY + 4.12, 0.56);
  patchManifold.castShadow = true;
  group.add(patchManifold);

  const patchTrim = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.07, 0.46),
    brushedAlumMat
  );
  patchTrim.position.set(0, baseY + 4.41, 0.56);
  group.add(patchTrim);

  const beaconPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.13, 0.12, 8),
    chassisMat
  );
  beaconPedestal.position.set(-0.7, baseY + 3.98, 0.56);
  group.add(beaconPedestal);

  const beaconLamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 0.16, 10),
    beaconMat
  );
  beaconLamp.position.set(-0.7, baseY + 4.12, 0.56);
  group.add(beaconLamp);

  // PROPERLY PLACED 3-FAN VERTICAL RGB EXHAUST COOLING STACK (Rear face -Z)
  const fans: THREE.Object3D[] = [];
  const inertialFans: InertialRgbFan[] = [];

  const rearFanPlate = new THREE.Mesh(
    new THREE.BoxGeometry(1.38, 3.16, 0.14),
    panelMat
  );
  rearFanPlate.position.set(0, baseY + 1.86, -0.76);
  group.add(rearFanPlate);

  for (const [idx, fy] of [0.84, 1.86, 2.88].entries()) {
    const rearFan = buildRgbHardwareFan(
      0.44,
      chassisMat,
      galvanizedMat,
      brushedAlumMat,
      'z',
      7
    );
    rearFan.assembly.position.set(0, baseY + fy, -0.83);
    rearFan.assembly.rotation.y = Math.PI;
    group.add(rearFan.assembly);
    fans.push(rearFan.rotor);
    inertialFans.push({
      rotor: rearFan.rotor,
      rgbRingMat: rearFan.rgbRingMat,
      currentSpeed: 6.2,
      dir: idx % 2 === 0 ? 1 : -1,
      axis: 'z',
      speedScale: 1.0,
    });
  }

  // ============================================================================
  // FLOATING CONNECTED MONITOR OVER THE RACK — FACING THE EXACT DIRECTION OF THE FANS (-Z)
  // WITH HEAVY ARTICULATED ALUMINUM GANTRY ARM + REAL VISIBLE POWER & FIBER WIRING!
  // ============================================================================
  const monitorY = baseY + 4.86;
  const monitorZ = -0.88;

  // Heavy machined base flange bolted to top-rear of rack
  const armBasePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.14, 0.44),
    brushedAlumMat
  );
  armBasePlate.position.set(0, baseY + 3.96, -0.42);
  group.add(armBasePlate);

  // Articulated twin brushed-aluminum curved support boom lifting the monitor cleanly above the rack
  for (const ax of [-0.14, 0.14]) {
    const boomCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ax, baseY + 4.0, -0.42),
      new THREE.Vector3(ax, baseY + 4.65, -0.44),
      new THREE.Vector3(ax, monitorY + 0.04, -0.68),
      new THREE.Vector3(ax, monitorY, monitorZ + 0.08),
    ]);
    const boomTube = new THREE.Mesh(
      new THREE.TubeGeometry(boomCurve, 16, 0.042, 10, false),
      brushedAlumMat
    );
    boomTube.castShadow = true;
    group.add(boomTube);
  }

  // Hydraulic swivel knuckle behind the floating monitor
  const vesaMount = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.36, 0.16),
    chassisMat
  );
  vesaMount.position.set(0, monitorY, monitorZ + 0.1);
  group.add(vesaMount);

  // Floating Industrial Monitor Chassis (angled subtly downward toward viewer, facing -Z like the fans!)
  const monitorGroup = new THREE.Group();
  monitorGroup.position.set(0, monitorY, monitorZ);
  monitorGroup.rotation.y = Math.PI; // Faces exact same outward direction as the 3 rear cooling fans!
  monitorGroup.rotation.x = 0.14; // Subtle ergonomic downward tilt for easy reading from floor/orbital views

  const screenMeshes: THREE.Object3D[] = [];

  const monitorHousing = new THREE.Mesh(
    new THREE.BoxGeometry(1.78, 1.18, 0.12),
    chassisMat
  );
  monitorHousing.castShadow = true;
  monitorHousing.userData.screenTarget = node.id;
  monitorGroup.add(monitorHousing);
  screenMeshes.push(monitorHousing);

  const monitorRim = new THREE.Mesh(
    new THREE.BoxGeometry(1.84, 1.24, 0.06),
    brushedAlumMat
  );
  monitorRim.position.z = 0.025;
  monitorRim.userData.screenTarget = node.id;
  monitorGroup.add(monitorRim);
  screenMeshes.push(monitorRim);

  // Subtle status LED strip along the top edge of the floating screen
  const screenTopLed = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.028, 0.04),
    statusBarMat
  );
  screenTopLed.position.set(0, 0.62, 0.04);
  monitorGroup.add(screenTopLed);

  // Crisp High-DPI Live Telemetry LCD Screen Surface (clickable for Full Screen!)
  const floatingScreenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.68, 1.1),
    nodeScreenMat
  );
  floatingScreenMesh.position.z = 0.066;
  floatingScreenMesh.userData.screenTarget = node.id;
  monitorGroup.add(floatingScreenMesh);
  screenMeshes.push(floatingScreenMesh);

  group.add(monitorGroup);

  // REAL VISIBLE PHYSICAL WIRING connecting the Server Rack's Rear Junction Box -> Floating Monitor!
  const rearTelemetryBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.66, 0.24, 0.24),
    chassisMat
  );
  rearTelemetryBox.position.set(0, baseY + 3.68, -0.78);
  group.add(rearTelemetryBox);

  // 1) Heavy Black Braided Power Umbilical Cable (Left side loop)
  const powerCableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, baseY + 3.74, -0.82),
    new THREE.Vector3(-0.46, baseY + 4.02, -0.94),
    new THREE.Vector3(-0.44, baseY + 4.46, -0.76),
    new THREE.Vector3(-0.26, monitorY - 0.16, monitorZ + 0.08),
  ]);
  const powerWireMesh = new THREE.Mesh(
    new THREE.TubeGeometry(powerCableCurve, 18, 0.036, 10, false),
    cableSheathMat
  );
  powerWireMesh.castShadow = true;
  group.add(powerWireMesh);

  // 2) Blue Armored Optical Telemetry Data Cable (Right side loop)
  const dataCableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.22, baseY + 3.74, -0.82),
    new THREE.Vector3(0.46, baseY + 4.06, -0.94),
    new THREE.Vector3(0.42, baseY + 4.48, -0.76),
    new THREE.Vector3(0.26, monitorY - 0.16, monitorZ + 0.08),
  ]);
  const dataWireMesh = new THREE.Mesh(
    new THREE.TubeGeometry(dataCableCurve, 18, 0.03, 10, false),
    fiberJacketBlueMat
  );
  dataWireMesh.castShadow = true;
  group.add(dataWireMesh);

  // Brushed stainless steel connector ferrules at both ends of the monitor wires
  for (const fx of [-0.22, 0.22]) {
    const plug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.048, 0.1, 8),
      brushedAlumMat
    );
    plug.position.set(fx, baseY + 3.78, -0.84);
    plug.rotation.x = Math.PI / 4;
    group.add(plug);
  }

  // Dynamic Organized Heavy-Trunk Fiber Port Sockets (6, 8, or 10 neat 2-row ports matching Main Server!)
  group.updateMatrixWorld(true);
  const cols = Math.max(2, Math.ceil(portsPerNode / 2));
  const spanW = 1.04;
  const colStep = spanW / Math.max(1, cols - 1);
  const localSockets: Array<[number, number, number]> = [];
  for (const ry of [baseY + 4.24, baseY + 4.0]) {
    for (let c = 0; c < cols; c++) {
      if (localSockets.length >= portsPerNode) break;
      localSockets.push([-spanW * 0.5 + c * colStep, ry, 0.79]);
    }
  }

  const portSockets: THREE.Vector3[] = localSockets.map(([lx, ly, lz]) => {
    const ferrule = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.062, 0.14, 8),
      brushedAlumMat
    );
    ferrule.position.set(lx, ly, lz - 0.03);
    ferrule.rotation.x = Math.PI / 2;
    group.add(ferrule);

    const worldPt = new THREE.Vector3(lx, ly, lz);
    worldPt.applyMatrix4(group.matrixWorld);
    return worldPt;
  });

  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(1.5, 1.66, 24),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.position.y = 0.05;
  group.add(hoverRing);

  const selectRing = new THREE.Mesh(
    new THREE.RingGeometry(1.7, 1.88, 24),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.y = 0.058;
  group.add(selectRing);

  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 5.6, 2.2),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = baseY + 2.75;
  hitProxy.userData.entityId = node.id;
  group.add(hitProxy);

  // Ultra-Detailed 512x340 REAL Swarm Instance Telemetry Renderer for Floating Fan-Facing Monitor
  const updateScreen = (st: ServerNodeState, recentLogs: RequestLogEntry[]) => {
    const { ctx, texture, logicalWidth: w, logicalHeight: h } = nodeScreen;

    nodeLoadHist.push(st.online ? st.load : 0);
    if (nodeLoadHist.length > 24) nodeLoadHist.shift();
    nodeQueueHist.push(st.online ? Math.min(100, st.inQueue * 5.2) : 0);
    if (nodeQueueHist.length > 24) nodeQueueHist.shift();

    const accent = !st.online
      ? '#64748b'
      : st.paused || !st.takesNewWork
        ? '#f59e0b'
        : getLoadStatusHex(st.load, true);
    const loadPct = st.online ? Math.round(st.load) : 0;
    const sharePct = st.online ? st.idSharePct : 0;
    const fanRpm = st.online ? Math.round(1380 + st.load * 34) : 0;

    ctx.fillStyle = st.online ? '#090e15' : '#090b0f';
    ctx.fillRect(0, 0, w, h);

    // Header
    ctx.fillStyle = st.online ? '#131d2b' : '#181c22';
    ctx.fillRect(0, 0, w, 48);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 44, w, 4);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 21px monospace';
    ctx.fillText(`${st.code} // ${st.name.toUpperCase()}`, 14, 30);

    ctx.fillStyle = accent;
    ctx.font = 'bold 14px monospace';
    const stText = !st.online
      ? st.health.toUpperCase()
      : st.paused
        ? 'PAUSED'
        : !st.takesNewWork
          ? 'DRAINING'
          : st.status === 'overloaded'
            ? 'OVERLOAD'
            : st.status === 'elevated'
              ? 'BUSY'
              : 'ONLINE';
    ctx.fillText(stText, w - 98, 30);

    // Sub-header REAL Swarm metadata
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11.5px monospace';
    ctx.fillText(
      `ID: ${st.id} · HEALTH: ${st.health.toUpperCase()} · ${st.permanent ? 'PERMANENT' : 'EPHEMERAL'} · ${st.takesNewWork ? 'ACCEPTING' : 'PAUSED'}`,
      14,
      67
    );

    // 4 REAL Swarm Instance Metric Boxes
    const boxes: Array<{ l: string; v: string; c: string }> = [
      { l: 'IN QUEUE', v: `${st.inQueue}`, c: st.inQueue >= 12 ? '#ef4444' : '#38bdf8' },
      { l: 'ID SHARE', v: `${sharePct.toFixed(1)}%`, c: '#34d399' },
      { l: 'WORK / 1M', v: `${st.workItems1m}`, c: '#fbbf24' },
      { l: 'FAN RPM', v: `${fanRpm}`, c: '#e2e8f0' },
    ];
    boxes.forEach((b, idx) => {
      const bx = 14 + idx * 122;
      ctx.fillStyle = '#101824';
      ctx.fillRect(bx, 78, 114, 52);
      ctx.strokeStyle = '#203044';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, 78, 114, 52);

      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(b.l, bx + 7, 94);

      ctx.fillStyle = st.online ? b.c : '#475569';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(b.v, bx + 7, 120);
    });

    // Live Load & Traffic Share Bars
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('LIVE INSTANCE LOAD', 14, 150);
    ctx.fillStyle = accent;
    ctx.fillText(`${loadPct}%  (Q:${st.inQueue})`, w - 135, 150);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(14, 156, w - 28, 13);
    ctx.fillStyle = accent;
    ctx.fillRect(14, 156, ((w - 28) * loadPct) / 100, 13);

    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('SWARM ID SHARE', 14, 187);
    ctx.fillStyle = '#60a5fa';
    ctx.fillText(`${sharePct.toFixed(1)}% of cluster`, w - 165, 187);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(14, 193, w - 28, 11);
    ctx.fillStyle = st.online ? '#3b82f6' : '#334155';
    ctx.fillRect(14, 193, ((w - 28) * Math.min(100, sharePct * 3.5)) / 100, 11);

    // Live Oscilloscope Chart (Load vs Queue Depth)
    const gx = 14;
    const gy = 214;
    const gw = w - 28;
    const gh = 56;
    ctx.fillStyle = '#0e1520';
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeStyle = '#1f2e42';
    ctx.strokeRect(gx, gy, gw, gh);

    if (st.online) {
      ctx.beginPath();
      for (let i = 0; i < nodeQueueHist.length; i++) {
        const px = gx + 4 + (i / (nodeQueueHist.length - 1)) * (gw - 8);
        const py = gy + gh - 4 - (nodeQueueHist[i] / 100) * (gh - 8);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < nodeLoadHist.length; i++) {
        const px = gx + 4 + (i / (nodeLoadHist.length - 1)) * (gw - 8);
        const py = gy + gh - 4 - (Math.min(100, nodeLoadHist[i]) / 100) * (gh - 8);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    // Bottom live REAL route event targeting this exact node!
    ctx.fillStyle = '#101824';
    ctx.fillRect(14, 278, w - 28, 50);
    ctx.strokeStyle = '#1f2e42';
    ctx.strokeRect(14, 278, w - 28, 50);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(
      `OBSERVED UNITS: ${st.totalHandled.toLocaleString()}   WORK/1M: ${st.workItems1m}   ERR: ${st.errorCount}`,
      20,
      295
    );

    const lastLog = recentLogs.find((l) => l.routes[st.id] !== undefined);
    const routedQty = lastLog ? lastLog.routes[st.id] : 0;
    ctx.fillStyle = st.online ? '#cbd5e1' : '#64748b';
    ctx.font = '11.5px monospace';
    ctx.fillText(
      lastLog
        ? `LAST #${lastLog.seq}: +${routedQty} unit${routedQty === 1 ? '' : 's'} ${lastLog.front ? '[FRONT]' : '[BATCH]'} [${lastLog.statusCode}]`
        : st.online
          ? 'AWAITING LIVE ROUTE DISPATCH...'
          : `INSTANCE ${st.health.toUpperCase()} — NO WORK ROUTED`,
      20,
      316
    );

    texture.needsUpdate = true;
  };

  updateScreen(node, []);

  const rig: ServerNodeRackRig = {
    nodeId: node.id,
    nodeIndex,
    group,
    position,
    hitProxy,
    screenMeshes,
    statusBarMat,
    beaconMat,
    faceplateMat,
    fans,
    hoverRing,
    selectRing,
    portSockets,
    pulseBoost: 0,
    updateScreen,
    dispose: () => {
      nodeScreen.texture.dispose();
    },
    update: (dt, elapsed, state, isHovered, isSelected, fanRgbOn) => {
      rig.pulseBoost = Math.max(0, rig.pulseBoost - dt * 2.6);

      computeLoadRgbColor(state.load, state.online, _rgbTarget);
      const targetRpm = !state.online ? 0.0 : 5.0 + (state.load / 100) * 12.5;
      const inertiaRate = !state.online ? 0.9 : 2.5;
      const rgbActive = fanRgbOn && state.online;
      const targetFanEmissive = rgbActive ? 1.55 + (state.load / 100) * 0.85 : 0.0;

      for (let f = 0; f < inertialFans.length; f++) {
        const fan = inertialFans[f];
        fan.currentSpeed = THREE.MathUtils.damp(
          fan.currentSpeed,
          targetRpm,
          inertiaRate,
          dt
        );
        fan.rotor.rotation.z += dt * fan.currentSpeed * fan.dir;
        if (rgbActive) {
          fan.rgbRingMat.color.lerp(_rgbTarget, Math.min(1, dt * 8));
          fan.rgbRingMat.emissive.lerp(_rgbTarget, Math.min(1, dt * 8));
        } else {
          fan.rgbRingMat.color.lerp(_fanOffColor, Math.min(1, dt * 10));
          fan.rgbRingMat.emissive.lerp(_fanOffColor, Math.min(1, dt * 10));
        }
        fan.rgbRingMat.emissiveIntensity = THREE.MathUtils.damp(
          fan.rgbRingMat.emissiveIntensity,
          targetFanEmissive,
          9,
          dt
        );
      }

      if (!state.online) {
        _tmpColor.setHex(0x222b36);
        statusBarMat.color.lerp(_tmpColor, Math.min(1, dt * 8));
        statusBarMat.emissive.lerp(_tmpColor, Math.min(1, dt * 8));
        statusBarMat.emissiveIntensity = THREE.MathUtils.damp(
          statusBarMat.emissiveIntensity,
          0.08,
          8,
          dt
        );
        beaconMat.emissiveIntensity = THREE.MathUtils.damp(
          beaconMat.emissiveIntensity,
          0.06,
          8,
          dt
        );
        faceplateMat.emissiveIntensity = THREE.MathUtils.damp(
          faceplateMat.emissiveIntensity,
          0.06,
          8,
          dt
        );
        nodeScreenMat.emissiveIntensity = THREE.MathUtils.damp(
          nodeScreenMat.emissiveIntensity,
          0.24,
          6,
          dt
        );
      } else {
        const loadNorm = state.load / 100;
        statusBarMat.color.lerp(_rgbTarget, Math.min(1, dt * 8));
        statusBarMat.emissive.lerp(_rgbTarget, Math.min(1, dt * 8));
        beaconMat.color.lerp(_rgbTarget, Math.min(1, dt * 8));
        beaconMat.emissive.lerp(_rgbTarget, Math.min(1, dt * 8));

        const flicker =
          0.5 +
          0.5 *
            Math.sin(
              elapsed * (state.status === 'overloaded' ? 11.0 : 3.0) +
                nodeIndex * 1.3
            );
        statusBarMat.emissiveIntensity =
          1.0 + loadNorm * 0.75 + rig.pulseBoost * 0.85;
        beaconMat.emissiveIntensity =
          0.7 +
          flicker * (state.status === 'overloaded' ? 2.0 : 0.85) +
          rig.pulseBoost * 0.65;
        faceplateMat.emissiveIntensity =
          0.8 + loadNorm * 0.4 + rig.pulseBoost * 0.3;
        nodeScreenMat.emissiveIntensity = THREE.MathUtils.damp(
          nodeScreenMat.emissiveIntensity,
          0.95,
          6,
          dt
        );
      }

      const hMat = hoverRing.material as THREE.MeshBasicMaterial;
      hMat.opacity = THREE.MathUtils.damp(hMat.opacity, isHovered ? 0.75 : 0.0, 10, dt);
      const sMat = selectRing.material as THREE.MeshBasicMaterial;
      sMat.opacity = THREE.MathUtils.damp(sMat.opacity, isSelected ? 0.88 : 0.0, 10, dt);
    },
  };

  return rig;
}
