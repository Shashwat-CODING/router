import * as THREE from 'three';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { ServerNodeState } from '../types/router';
import { WorkstationSeatAnchor } from './nocDisplaysAndDesks';

export interface RobotStatusSnapshot {
  code: string;
  task: string;
  target: string;
  battery: number;
}

export interface ServerCrewAndRobotsRig {
  group: THREE.Group;
  syncRingTopology: (nodeAngles: number[], ringRadius: number) => void;
  update: (
    dt: number,
    elapsed: number,
    nodes: ServerNodeState[],
    coreLoad: number,
    spikeActive: boolean
  ) => void;
  getRobotStatuses: () => RobotStatusSnapshot[];
  dispose: () => void;
}

export interface ArticulatedHumanParts {
  root: THREE.Group;
  pelvis: THREE.Object3D;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  shoulderL: THREE.Object3D;
  elbowL: THREE.Object3D;
  shoulderR: THREE.Object3D;
  elbowR: THREE.Object3D;
  hipL: THREE.Object3D;
  kneeL: THREE.Object3D;
  hipR: THREE.Object3D;
  kneeR: THREE.Object3D;
  pelvisBaseY: number;
  ready: boolean;
  scanBeam?: THREE.Mesh;
  scanBeamMat?: THREE.MeshBasicMaterial;
}

let cachedPlyRawPromise: Promise<THREE.BufferGeometry> | null = null;

export function loadSharedSloydHumanRaw(): Promise<THREE.BufferGeometry> {
  if (!cachedPlyRawPromise) {
    cachedPlyRawPromise = new Promise<THREE.BufferGeometry>((resolve, reject) => {
      const loader = new PLYLoader();
      loader.load('/models/sloyd-human.ply', resolve, undefined, reject);
    });
  }
  return cachedPlyRawPromise;
}

interface SeatedOperatorActor {
  parts: ArticulatedHumanParts;
  phase: number;
  baseFacingY: number;
}

interface RoamingEngineerActor {
  parts: ArticulatedHumanParts;
  gender: 'male' | 'female';
  laneOffset: number;
  angle: number;
  targetAngle: number;
  targetNodeIdx: number;
  state: 'walking' | 'inspecting';
  stateTimer: number;
  walkCycle: number;
  facingY: number;
  speed: number;
}

interface MaintenanceRobotActor {
  code: string;
  root: THREE.Group;
  wheels: THREE.Object3D[];
  mast: THREE.Group;
  upperBody: THREE.Group;
  head: THREE.Group;
  lidar: THREE.Object3D;
  armL: THREE.Group;
  forearmL: THREE.Group;
  armR: THREE.Group;
  forearmR: THREE.Group;
  eyeMat: THREE.MeshStandardMaterial;
  scanFan: THREE.Mesh;
  scanFanMat: THREE.MeshBasicMaterial;
  zone: 'outer' | 'inner';
  angle: number;
  radius: number;
  targetAngle: number;
  targetNodeIdx: number;
  targetLabel: string;
  state: 'patrol' | 'service';
  stateTimer: number;
  facingY: number;
  battery: number;
  phase: number;
}

function normalizeAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = normalizeAngleDelta(current, target);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export function dampRot(
  obj: THREE.Object3D,
  tx: number,
  ty: number,
  tz: number,
  lambda: number,
  dt: number
) {
  obj.rotation.x = THREE.MathUtils.damp(obj.rotation.x, tx, lambda, dt);
  obj.rotation.y = THREE.MathUtils.damp(obj.rotation.y, ty, lambda, dt);
  obj.rotation.z = THREE.MathUtils.damp(obj.rotation.z, tz, lambda, dt);
}

export function animateSeatedHumanPose(
  p: ArticulatedHumanParts,
  dt: number,
  elapsed: number,
  phase: number,
  alertActive: boolean
) {
  if (!p.ready) return;
  const t = elapsed + phase;
  const breath = Math.sin(t * 1.15);

  dampRot(
    p.torso,
    0.055 + breath * 0.014 + (alertActive ? 0.025 : 0),
    Math.sin(t * 0.34) * 0.045,
    0,
    5,
    dt
  );

  const glanceYaw = Math.sin(t * 0.42) * 0.22 + Math.sin(t * 0.17) * 0.1;
  const glancePitch = -0.03 - Math.max(0, Math.sin(t * 0.26 - 0.9)) * 0.16;
  dampRot(p.head, glancePitch, glanceYaw, Math.sin(t * 0.31) * 0.025, 4.5, dt);

  const isTyping = Math.sin(t * 0.55) > -0.25;
  const typeTapL = isTyping ? Math.sin(t * 5.2) * 0.018 : 0;
  const typeTapR = isTyping ? Math.cos(t * 5.6) * 0.018 : 0;

  dampRot(p.shoulderL, -0.48 + breath * 0.01, 0.08, 0.62, 6, dt);
  dampRot(p.elbowL, -0.46 + typeTapL, 0.14, 0.08, 9, dt);

  const usingMouse = Math.sin(t * 0.45) > 0.35;
  if (usingMouse) {
    dampRot(p.shoulderR, -0.46, -0.14 + Math.sin(t * 1.4) * 0.03, -0.61, 5, dt);
    dampRot(p.elbowR, -0.42 + Math.cos(t * 1.6) * 0.015, -0.14, -0.08, 6, dt);
  } else {
    dampRot(p.shoulderR, -0.48 + breath * 0.01, -0.08, -0.62, 6, dt);
    dampRot(p.elbowR, -0.46 + typeTapR, -0.14, -0.08, 9, dt);
  }
}

export function animateWalkingHumanPose(
  p: ArticulatedHumanParts,
  dt: number,
  walkCycle: number
) {
  if (!p.ready) return;
  const stride = Math.sin(walkCycle);
  const swingL = Math.max(0, -Math.cos(walkCycle));
  const swingR = Math.max(0, Math.cos(walkCycle));

  p.pelvis.position.y = THREE.MathUtils.damp(
    p.pelvis.position.y,
    p.pelvisBaseY + Math.abs(Math.cos(walkCycle)) * 0.026,
    10,
    dt
  );
  dampRot(p.torso, 0.035, -stride * 0.055, stride * 0.018, 8, dt);
  dampRot(p.head, -0.02, stride * 0.04, 0, 7, dt);

  dampRot(p.hipL, stride * 0.28, 0, 0, 12, dt);
  dampRot(p.kneeL, swingL * 0.4, 0, 0, 12, dt);
  dampRot(p.hipR, -stride * 0.28, 0, 0, 12, dt);
  dampRot(p.kneeR, swingR * 0.4, 0, 0, 12, dt);

  dampRot(p.shoulderL, -0.34, 0.1, 0.6, 8, dt);
  dampRot(p.elbowL, -0.36, 0.16, 0.06, 8, dt);
  dampRot(p.shoulderR, stride * 0.24, -0.02, -0.64, 9, dt);
  dampRot(p.elbowR, -0.14 - Math.max(0, -stride) * 0.14, 0, -0.03, 9, dt);

  if (p.scanBeamMat) {
    p.scanBeamMat.opacity = THREE.MathUtils.damp(p.scanBeamMat.opacity, 0, 8, dt);
  }
}

export function animateInspectingHumanPose(
  p: ArticulatedHumanParts,
  dt: number,
  elapsed: number,
  phase: number,
  warnColorHex: number
) {
  if (!p.ready) return;
  const t = elapsed + phase;
  const breath = Math.sin(t * 1.25);
  const weightShift = Math.sin(t * 0.42);

  p.pelvis.position.y = THREE.MathUtils.damp(
    p.pelvis.position.y,
    p.pelvisBaseY - 0.015 + breath * 0.008,
    6,
    dt
  );
  dampRot(p.hipL, -0.04, 0.04, 0, 6, dt);
  dampRot(p.kneeL, 0.06, 0, 0, 6, dt);
  dampRot(p.hipR, 0.04, -0.04, 0, 6, dt);
  dampRot(p.kneeR, 0.05, 0, 0, 6, dt);

  dampRot(p.torso, 0.045 + breath * 0.012, weightShift * 0.045, weightShift * 0.014, 5.5, dt);

  const checkTablet = Math.sin(t * 0.48) > 0.45;
  dampRot(
    p.head,
    checkTablet ? 0.18 : -0.06 + Math.sin(t * 0.55) * 0.06,
    checkTablet ? -0.22 : Math.sin(t * 0.65) * 0.16,
    0,
    4.5,
    dt
  );

  dampRot(p.shoulderL, -0.46, 0.14, 0.58, 6, dt);
  dampRot(p.elbowL, -0.44, 0.2, 0.08, 6, dt);
  dampRot(
    p.shoulderR,
    -0.64 + Math.sin(t * 0.72) * 0.08,
    -0.08 + Math.cos(t * 0.55) * 0.07,
    -0.6,
    5.5,
    dt
  );
  dampRot(p.elbowR, -0.24 + Math.sin(t * 0.9) * 0.04, -0.08, -0.04, 6, dt);

  if (p.scanBeamMat) {
    p.scanBeamMat.color.setHex(warnColorHex);
    p.scanBeamMat.opacity = THREE.MathUtils.damp(
      p.scanBeamMat.opacity,
      0.15 + Math.sin(t * 5.5) * 0.03,
      7,
      dt
    );
  }
}

/**
 * Helper to create a smooth chamfered octagonal/polygonal extruded hull (zero sharp boxes!)
 */
function createChamferedOctagonGeometry(
  radius: number,
  height: number,
  bevel = 0.06
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const sides = 8;
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.05, height - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

/**
 * Helper to create a smooth rounded-corner beveled panel (tablets, armor plates, footwear soles)
 */
function createBeveledPillGeometry(
  w: number,
  h: number,
  d: number,
  r: number,
  bevel = 0.02
): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const cr = Math.min(r, hw * 0.48, hh * 0.48);
  const s = new THREE.Shape();
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.01, d - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.center();
  return geo;
}

/**
 * Sculpted anatomical tapered limb using LatheGeometry (origin at top joint y = 0, extending downward to -len)
 */
function createSculptedLimbGeometry(
  topR: number,
  midR: number,
  botR: number,
  len: number,
  midFrac = 0.45,
  segs = 14
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(topR * 0.85, -len * 0.03),
    new THREE.Vector2(topR, -len * 0.14),
    new THREE.Vector2(midR, -len * midFrac),
    new THREE.Vector2(botR * 1.06, -len * 0.86),
    new THREE.Vector2(botR, -len * 0.96),
    new THREE.Vector2(0.001, -len),
  ];
  return new THREE.LatheGeometry(pts, segs);
}

export interface PlyTechnicianKit {
  createHumanActorSlot: () => ArticulatedHumanParts;
  prepareSkinnedPlyBase: (rawGeo: THREE.BufferGeometry) => THREE.BufferGeometry;
  attachPlyTechnicianToSlot: (
    parts: ArticulatedHumanParts,
    baseGeo: THREE.BufferGeometry,
    opts: {
      gender: 'male' | 'female';
      variantIdx: number;
      withHiVisVest: boolean;
      withTools: boolean;
      isSeated: boolean;
    }
  ) => void;
}

export function createPlyTechnicianKit(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean
): PlyTechnicianKit {
  const PLY_RAW_HEIGHT = 172.68;
  const PLY_TARGET_HEIGHT = 3.72;
  const PLY_SCALE = PLY_TARGET_HEIGHT / PLY_RAW_HEIGHT; // ~0.021543 units/cm
  const PLY_PELVIS_Y = 86.0 * PLY_SCALE; // ~1.853m standing hip height

  const humanShadowGeo = trackGeo(new THREE.PlaneGeometry(2.2, 2.2));
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    })
  );

  // Sculpted 3D Technician Equipment Geometries (mounted directly to PLY skeleton bones!)
  // Solid Sculpted Safety Hard Hat / Cap (BOTTOM-TO-TOP LatheGeometry for proper outward normals + smooth curved front visor bill!)
  const hardHatDomePts = [
    new THREE.Vector2(0.195, -0.015), // inner sweatband lip
    new THREE.Vector2(0.242, -0.015), // flared outer safety rim
    new THREE.Vector2(0.245, 0.005),
    new THREE.Vector2(0.222, 0.025),  // lower shell wall
    new THREE.Vector2(0.214, 0.095),  // mid dome
    new THREE.Vector2(0.184, 0.165),  // upper crown curve
    new THREE.Vector2(0.115, 0.212),
    new THREE.Vector2(0.001, 0.226),  // smooth apex
  ];
  const hardHatDomeGeo = trackGeo(new THREE.LatheGeometry(hardHatDomePts, 24));
  hardHatDomeGeo.scale(0.96, 1.0, 1.08);

  // Smooth beveled crescent front visor bill (solid ExtrudeGeometry, zero open pie-slices!)
  const brimShape = new THREE.Shape();
  brimShape.absarc(0, 0, 0.225, -Math.PI * 0.36, Math.PI * 0.36, false);
  brimShape.quadraticCurveTo(0.28, 0.21, 0.34, 0.0);
  brimShape.quadraticCurveTo(0.28, -0.21, Math.cos(-Math.PI * 0.36) * 0.225, Math.sin(-Math.PI * 0.36) * 0.225);
  const hardHatBrimGeo = trackGeo(
    new THREE.ExtrudeGeometry(brimShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
      curveSegments: 16,
    })
  );
  // Rotate so the bill extends along +Z (forward over brow!) and lies flat in XZ
  hardHatBrimGeo.rotateX(Math.PI / 2);
  hardHatBrimGeo.rotateY(-Math.PI / 2);

  const hardHatRidgeGeo = trackGeo(createBeveledPillGeometry(0.068, 0.032, 0.34, 0.024, 0.01));
  const headlampBodyGeo = trackGeo(createBeveledPillGeometry(0.092, 0.048, 0.042, 0.016, 0.008));
  const headlampLensGeo = trackGeo(new THREE.PlaneGeometry(0.066, 0.028));

  // NOC Over-Head Comms Headset + Protective Tech Safety Glasses
  const headsetBandGeo = trackGeo(new THREE.TorusGeometry(0.218, 0.016, 8, 22, Math.PI));
  const headsetCupGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.038, 14));
  const micBoomCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.205, -0.01, 0.02),
    new THREE.Vector3(-0.195, -0.08, 0.14),
    new THREE.Vector3(-0.075, -0.095, 0.23),
  ]);
  const micBoomGeo = trackGeo(new THREE.TubeGeometry(micBoomCurve, 10, 0.008, 6, false));
  const techVisorGlassGeo = trackGeo(
    new THREE.CylinderGeometry(0.222, 0.222, 0.064, 18, 1, true, -0.62, 1.24)
  );

  // Industrial Technician Utility Belt + Side Tool Pouches + Walkie-Talkie Radio + Kouzu ID Badge
  const waistBeltGeo = trackGeo(new THREE.TorusGeometry(0.355, 0.038, 8, 22));
  waistBeltGeo.scale(1.06, 0.72, 1.0);
  const beltBuckleGeo = trackGeo(createBeveledPillGeometry(0.12, 0.088, 0.04, 0.018, 0.009));
  const toolPouchGeo = trackGeo(createBeveledPillGeometry(0.15, 0.2, 0.1, 0.03, 0.012));
  const radioBodyGeo = trackGeo(createBeveledPillGeometry(0.08, 0.175, 0.055, 0.018, 0.008));
  const radioAntGeo = trackGeo(new THREE.CylinderGeometry(0.006, 0.01, 0.2, 6));
  const lanyardBadgeGeo = trackGeo(createBeveledPillGeometry(0.11, 0.148, 0.02, 0.018, 0.005));

  // Rugged Curved Handheld Diagnostic Tablet + Ergonomic Thermal Rack Scanner
  const tabletHullGeo = trackGeo(createBeveledPillGeometry(0.48, 0.33, 0.038, 0.045, 0.01));
  const tabletScreenGeo = trackGeo(new THREE.PlaneGeometry(0.41, 0.26));
  const scannerBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.034, 0.044, 0.32, 12));
  const scannerGripGeo = trackGeo(new THREE.CapsuleGeometry(0.032, 0.13, 5, 8));
  const techBeamGeo = trackGeo(new THREE.ConeGeometry(0.58, 2.2, 18, 1, true));

  // Shared Studio PBR Materials for Technician Gear
  const hiVisVestMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe67e0a, roughness: 0.56, metalness: 0.08 })
  );
  const hardHatWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xeaf0f6,
      roughness: 0.28,
      metalness: 0.16,
      side: THREE.DoubleSide,
    })
  );
  const hardHatAmberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.3,
      metalness: 0.16,
      side: THREE.DoubleSide,
    })
  );
  const hiVisReflectMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.75,
      roughness: 0.24,
      metalness: 0.45,
    })
  );
  const headlampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    })
  );
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x141923, roughness: 0.38, metalness: 0.65 })
  );
  const pouchFabricMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e2633, roughness: 0.82, metalness: 0.08 })
  );
  const chromeTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb2bcc9, roughness: 0.24, metalness: 0.9 })
  );
  const visorTintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.12,
      metalness: 0.4,
      transparent: true,
      opacity: 0.45,
    })
  );
  const badgeCyanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    })
  );
  const tabletGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.55,
      roughness: 0.18,
    })
  );

  // Shared vertex-colored PBR material for all skinned sloyd-human.ply technicians (1 material!)
  const plyTechnicianMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.64,
      metalness: 0.08,
    })
  );

  const skinPalette = [0xeec29d, 0xd49c74, 0x9b6442, 0xe4b48c, 0xc0865e];
  const hairPalette = [0x1c1715, 0x3c2719, 0x5c3921, 0x241f1e, 0x7b502c];
  const uniformTopPalette = [
    0x1e3f68, // Kouzu Ops Navy
    0x1e5262, // Data-Center Teal
    0x2c3b4f, // Tactical Slate
    0x1d4f44, // Cooling Ops Forest
    0x323b5c, // Core Indigo
    0x394b61, // Steel Blue
  ];
  const pantsPalette = [0x171d28, 0x222b3a, 0x1b232e];

  // Helper: create a smooth 11-bone humanoid skeleton matching exact sloyd-human.ply cm landmarks
  const createPlySkeleton = () => {
    const S = PLY_SCALE;
    const pelvis = new THREE.Bone();
    pelvis.name = 'pelvis';
    pelvis.position.set(0, 86.0 * S, 0);

    const spine = new THREE.Bone();
    spine.name = 'spine';
    spine.position.set(0, 16.0 * S, 0); // Y = 102
    pelvis.add(spine);

    const head = new THREE.Bone();
    head.name = 'head';
    head.position.set(0, 49.0 * S, 3.0 * S); // Y = 151
    spine.add(head);

    const shoulderL = new THREE.Bone();
    shoulderL.name = 'shoulderL';
    shoulderL.position.set(-20.5 * S, 36.0 * S, -2.0 * S); // (-20.5, 138, -2)
    spine.add(shoulderL);

    const elbowL = new THREE.Bone();
    elbowL.name = 'elbowL';
    elbowL.position.set(-17.5 * S, -17.0 * S, 3.5 * S); // (-38, 121, 1.5)
    shoulderL.add(elbowL);

    const shoulderR = new THREE.Bone();
    shoulderR.name = 'shoulderR';
    shoulderR.position.set(20.5 * S, 36.0 * S, -2.0 * S); // (20.5, 138, -2)
    spine.add(shoulderR);

    const elbowR = new THREE.Bone();
    elbowR.name = 'elbowR';
    elbowR.position.set(17.5 * S, -17.0 * S, 3.5 * S); // (38, 121, 1.5)
    shoulderR.add(elbowR);

    const hipL = new THREE.Bone();
    hipL.name = 'hipL';
    hipL.position.set(-10.5 * S, -4.0 * S, 0.5 * S); // (-10.5, 82, 0.5)
    pelvis.add(hipL);

    const kneeL = new THREE.Bone();
    kneeL.name = 'kneeL';
    kneeL.position.set(-4.2 * S, -34.0 * S, -4.6 * S); // (-14.7, 48, -4.1)
    hipL.add(kneeL);

    const hipR = new THREE.Bone();
    hipR.name = 'hipR';
    hipR.position.set(10.5 * S, -4.0 * S, 0.5 * S); // (10.5, 82, 0.5)
    pelvis.add(hipR);

    const kneeR = new THREE.Bone();
    kneeR.name = 'kneeR';
    kneeR.position.set(4.2 * S, -34.0 * S, -4.6 * S); // (14.7, 48, -4.1)
    hipR.add(kneeR);

    const bones = [
      pelvis,    // 0
      spine,     // 1
      head,      // 2
      shoulderL, // 3
      elbowL,    // 4
      shoulderR, // 5
      elbowR,    // 6
      hipL,      // 7
      kneeL,     // 8
      hipR,      // 9
      kneeR,     // 10
    ];
    pelvis.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    return {
      skeleton,
      pelvis,
      torso: spine,
      head,
      shoulderL,
      elbowL,
      shoulderR,
      elbowR,
      hipL,
      kneeL,
      hipR,
      kneeR,
    };
  };

  // Precompute smooth anatomical skinning weights on sloyd-human.ply ONCE
  const prepareSkinnedPlyBase = (rawGeo: THREE.BufferGeometry): THREE.BufferGeometry => {
    const geo = rawGeo;
    geo.computeVertexNormals();
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const count = pos.count;

    const skinIndices = new Uint16Array(count * 4);
    const skinWeights = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const rx = pos.getX(i);
      const ry = pos.getY(i);
      const rz = pos.getZ(i);

      // Scale geometry directly into tower-scale world units (feet at y = 0)
      pos.setXYZ(i, rx * PLY_SCALE, Math.max(0, ry + 0.055) * PLY_SCALE, rz * PLY_SCALE);

      const ax = Math.abs(rx);
      let i0 = 0, w0 = 1, i1 = 0, w1 = 0, i2 = 0, w2 = 0;

      if (ry < 84.0) {
        // Legs: left (7/8) or right (9/10), smoothly blended at knee (40..56) and hip (73..84)
        const isRight = rx >= 0;
        const hipIdx = isRight ? 9 : 7;
        const kneeIdx = isRight ? 10 : 8;
        const shinW = 1 - THREE.MathUtils.smoothstep(ry, 40.0, 56.0);
        const pelvisW = THREE.MathUtils.smoothstep(ry, 73.0, 84.0);
        const legW = 1 - pelvisW;
        i0 = pelvisW > 0.001 ? 0 : hipIdx;
        w0 = pelvisW > 0.001 ? pelvisW : legW * (1 - shinW);
        i1 = pelvisW > 0.001 ? hipIdx : kneeIdx;
        w1 = pelvisW > 0.001 ? legW * (1 - shinW) : legW * shinW;
        i2 = kneeIdx;
        w2 = pelvisW > 0.001 ? legW * shinW : 0;
      } else if (ax > 18.0 && ry > 93.0) {
        // Arms: left (3/4) or right (5/6), wide organic blend at shoulder (18.0..27.0) and elbow (33.5..43.0)
        const isRight = rx >= 0;
        const shIdx = isRight ? 5 : 3;
        const elIdx = isRight ? 6 : 4;
        const armBlend = THREE.MathUtils.smoothstep(ax, 18.0, 27.0);
        const forearmBlend = THREE.MathUtils.smoothstep(ax, 33.5, 43.0);
        i0 = 1; // spine
        w0 = 1 - armBlend;
        i1 = shIdx;
        w1 = armBlend * (1 - forearmBlend);
        i2 = elIdx;
        w2 = armBlend * forearmBlend;
      } else {
        // Pelvis (0) -> Spine (1) -> Head (2)
        const spineW = THREE.MathUtils.smoothstep(ry, 86.0, 104.0);
        const headW = THREE.MathUtils.smoothstep(ry, 146.5, 154.0);
        i0 = 0;
        w0 = 1 - spineW;
        i1 = 1;
        w1 = spineW * (1 - headW);
        i2 = 2;
        w2 = spineW * headW;
      }

      const sum = w0 + w1 + w2 || 1;
      const o = i * 4;
      skinIndices[o] = i0;
      skinIndices[o + 1] = i1;
      skinIndices[o + 2] = i2;
      skinIndices[o + 3] = 0;
      skinWeights[o] = w0 / sum;
      skinWeights[o + 1] = w1 / sum;
      skinWeights[o + 2] = w2 / sum;
      skinWeights[o + 3] = 0;
    }

    pos.needsUpdate = true;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    geo.computeBoundingSphere();
    return geo;
  };

  // Paint crisp per-vertex technician clothing directly onto a cloned BufferGeometry (shares position/normal/skin buffers!)
  const createDressedTechnicianGeometry = (
    baseGeo: THREE.BufferGeometry,
    opts: {
      variantIdx: number;
      gender: 'male' | 'female';
      withHiVisVest: boolean;
    }
  ): THREE.BufferGeometry => {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(baseGeo.getIndex());
    geo.setAttribute('position', baseGeo.getAttribute('position'));
    geo.setAttribute('normal', baseGeo.getAttribute('normal'));
    geo.setAttribute('skinIndex', baseGeo.getAttribute('skinIndex'));
    geo.setAttribute('skinWeight', baseGeo.getAttribute('skinWeight'));

    const pos = baseGeo.getAttribute('position') as THREE.BufferAttribute;
    const count = pos.count;
    const colors = new Float32Array(count * 3);

    const cSkin = new THREE.Color(skinPalette[opts.variantIdx % skinPalette.length]);
    const cHair = new THREE.Color(
      hairPalette[(opts.variantIdx * 2 + (opts.gender === 'female' ? 1 : 0)) % hairPalette.length]
    );
    const cShirt = new THREE.Color(uniformTopPalette[opts.variantIdx % uniformTopPalette.length]);
    const cCollar = new THREE.Color(0x38bdf8).lerp(cShirt, 0.35);
    const cPants = new THREE.Color(pantsPalette[opts.variantIdx % pantsPalette.length]);
    const cKneePad = new THREE.Color(0x11161f);
    const cBoot = new THREE.Color(0x12161e);
    const cBootSole = new THREE.Color(0x8c97a6);
    const cBelt = new THREE.Color(0x11151c);
    const cVest = new THREE.Color(0xe67e0a);
    const cReflect = new THREE.Color(0xdbf0ff);
    const cGlove = new THREE.Color(0x1a2230);
    const cOut = new THREE.Color();

    const invS = 1 / PLY_SCALE;

    for (let i = 0; i < count; i++) {
      const x = pos.getX(i) * invS;
      const y = pos.getY(i) * invS;
      const z = pos.getZ(i) * invS;
      const ax = Math.abs(x);

      if (y < 3.4) {
        // Heavy-duty work boot rubber sole
        cOut.copy(cBootSole);
      } else if (y < 14.5) {
        // Steel-toe technician work boots
        cOut.copy(cBoot);
      } else if (y < 98.5 && !(ax > 22 && y > 93)) {
        // Tactical work trousers + reinforced knee pads
        if (y > 43.0 && y < 55.5 && z > -5.5) {
          cOut.copy(cKneePad);
        } else {
          cOut.copy(cPants);
        }
      } else if (y >= 98.5 && y < 104.0 && ax < 21.0) {
        // Utility waist belt
        cOut.copy(cBelt);
      } else if (ax > 51.0 && y > 93.0) {
        // Hands: dark ESD anti-static technician gloves on field techs, skin on NOC operators
        cOut.copy(opts.withHiVisVest ? cGlove : cSkin);
      } else if (ax > 36.5 && y > 93.0) {
        // Forearms: long-sleeve jacket for field technicians, rolled-sleeve polo for seated NOC operators
        cOut.copy(opts.withHiVisVest ? cShirt : cSkin);
      } else if (y >= 104.0 && y < 148.5) {
        // Torso & Upper Arms
        if (opts.withHiVisVest && ax < 20.5 && y >= 104.5 && y < 144.0) {
          // High-visibility safety vest with bright horizontal & vertical reflective strips
          const isHorizStripe =
            (y >= 113.0 && y <= 117.5) || (y >= 127.0 && y <= 131.5);
          const isVertStrap = ax >= 9.0 && ax <= 13.0 && y > 117.0;
          const isCenterZip = ax < 1.3 && z > 6.0;
          if (isCenterZip) {
            cOut.copy(cBelt);
          } else if (isHorizStripe || isVertStrap) {
            cOut.copy(cReflect);
          } else {
            cOut.copy(cVest);
          }
        } else if (y >= 144.5 && ax < 11.5) {
          // Crisp Kouzu technician collar trim
          cOut.copy(cCollar);
        } else {
          cOut.copy(cShirt);
        }
      } else if (y >= 148.5) {
        // Neck, Face & Sculpted Hair Cap
        const isHair =
          y > 164.5 ||
          (y > 155.5 && z < 3.2) ||
          (opts.gender === 'female' && y > 149.5 && z < 0.8);
        cOut.copy(isHair ? cHair : cSkin);
      } else {
        cOut.copy(cShirt);
      }

      const o = i * 3;
      colors[o] = cOut.r;
      colors[o + 1] = cOut.g;
      colors[o + 2] = cOut.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeBoundingSphere();
    return geo;
  };

  // Mount real skinned sloyd-human.ply + sculpted 3D technician gear into an actor slot
  const attachPlyTechnicianToSlot = (
    parts: ArticulatedHumanParts,
    baseGeo: THREE.BufferGeometry,
    opts: {
      gender: 'male' | 'female';
      variantIdx: number;
      withHiVisVest: boolean;
      withTools: boolean;
      isSeated: boolean;
    }
  ) => {
    const S = PLY_SCALE;
    const sk = createPlySkeleton();
    const dressedGeo = trackGeo(
      createDressedTechnicianGeometry(baseGeo, {
        variantIdx: opts.variantIdx,
        gender: opts.gender,
        withHiVisVest: opts.withHiVisVest,
      })
    );

    const mesh = new THREE.SkinnedMesh(dressedGeo, plyTechnicianMat);
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.add(sk.pelvis);
    mesh.bind(sk.skeleton);
    parts.root.add(mesh);

    // Subtle gender proportion refinement while preserving authentic sloyd-human.ply silhouette
    const scaleH = opts.gender === 'female' ? 0.94 : 1.01;
    const scaleW = opts.gender === 'female' ? 0.91 : 1.01;
    parts.root.scale.set(scaleW, scaleH, scaleH);

    // 1. Utility Tool Belt + Buckle + Twin Technician Tool Pouches (on pelvis bone)
    const beltY = (100.5 - 86.0) * S;
    const belt = new THREE.Mesh(waistBeltGeo, darkMetalMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.set(0, beltY, 0.02);
    sk.pelvis.add(belt);

    const buckle = new THREE.Mesh(beltBuckleGeo, chromeTrimMat);
    buckle.position.set(0, beltY, 11.8 * S);
    sk.pelvis.add(buckle);

    for (const side of [-1, 1]) {
      const pouch = new THREE.Mesh(toolPouchGeo, pouchFabricMat);
      pouch.position.set(side * 19.2 * S, beltY - 0.05, 1.5 * S);
      pouch.rotation.y = side * 0.25;
      sk.pelvis.add(pouch);
    }

    // 2. Chest Gear on Spine Bone (Glowing Kouzu ID Badge + Shoulder Radio)
    const badge = new THREE.Mesh(lanyardBadgeGeo, badgeCyanMat);
    badge.position.set(8.6 * S, (128.0 - 102.0) * S, 13.7 * S);
    sk.torso.add(badge);

    if (opts.withHiVisVest) {
      // Clip-on two-way comms radio on technician shoulder
      const radio = new THREE.Group();
      radio.position.set(-13.8 * S, (137.0 - 102.0) * S, 9.8 * S);
      radio.add(new THREE.Mesh(radioBodyGeo, darkMetalMat));
      const ant = new THREE.Mesh(radioAntGeo, darkMetalMat);
      ant.position.set(0.02, 0.16, 0);
      radio.add(ant);
      sk.torso.add(radio);
    }

    // 3. Head Gear on Head Bone (Fitted Sculpted Safety Hard Hat + Headlamp OR NOC Comms Headset)
    const headMidY = (161.2 - 151.0) * S;
    const headMidZ = (4.4 - 3.0) * S; // exact cranium mid-Z relative to head bone

    if (opts.withHiVisVest) {
      // Solid Sculpted Kouzu Safety Hard Hat snug on cranium (Y = 164..176cm) with curved front bill!
      const hatGroup = new THREE.Group();
      hatGroup.position.set(0, (164.6 - 151.0) * S, headMidZ);
      hatGroup.rotation.x = -0.07; // slight natural back tilt like a real safety hard hat
      const hatMat = opts.variantIdx % 2 === 0 ? hardHatWhiteMat : hardHatAmberMat;

      const dome = new THREE.Mesh(hardHatDomeGeo, hatMat);
      dome.castShadow = !isSoftwareGl;
      hatGroup.add(dome);

      const brim = new THREE.Mesh(hardHatBrimGeo, hatMat);
      brim.position.set(0, -0.008, 0.02);
      brim.rotation.x = 0.08;
      hatGroup.add(brim);

      const ridge = new THREE.Mesh(hardHatRidgeGeo, hatMat);
      ridge.position.set(0, 0.215, 0.0);
      hatGroup.add(ridge);

      const lamp = new THREE.Mesh(headlampBodyGeo, darkMetalMat);
      lamp.position.set(0, 0.075, 0.242);
      hatGroup.add(lamp);
      const lens = new THREE.Mesh(headlampLensGeo, headlampGlowMat);
      lens.position.set(0, 0.075, 0.268);
      hatGroup.add(lens);
      sk.head.add(hatGroup);

      // Protective Anti-Glare Tech Safety Eyewear aligned over eyes
      const visor = new THREE.Mesh(techVisorGlassGeo, visorTintMat);
      visor.position.set(0, (160.2 - 151.0) * S, headMidZ + 0.01);
      sk.head.add(visor);
    } else {
      // NOC Operations Over-Head Comms Headset + Mic Boom hugged cleanly to cranium & ears
      const headsetGroup = new THREE.Group();
      headsetGroup.position.set(0, headMidY, headMidZ);
      const band = new THREE.Mesh(headsetBandGeo, darkMetalMat);
      band.position.set(0, 0.02, 0);
      headsetGroup.add(band);
      for (const side of [-1, 1]) {
        const cup = new THREE.Mesh(headsetCupGeo, darkMetalMat);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(side * 0.202, -0.01, 0.01);
        headsetGroup.add(cup);
      }
      headsetGroup.add(new THREE.Mesh(micBoomGeo, darkMetalMat));
      sk.head.add(headsetGroup);

      if (opts.variantIdx % 2 === 0) {
        const visor = new THREE.Mesh(techVisorGlassGeo, visorTintMat);
        visor.position.set(0, (160.2 - 151.0) * S, headMidZ + 0.01);
        sk.head.add(visor);
      }
    }

    // 4. Handheld Diagnostic Tablet & Laser Rack Scanner on Roaming Technicians' Hands
    if (opts.withTools) {
      const handLPos = new THREE.Vector3(-20.0 * S, -16.0 * S, 17.5 * S);
      const tablet = new THREE.Group();
      tablet.position.copy(handLPos);
      tablet.rotation.set(-0.48, 0.34, -0.42);
      tablet.add(new THREE.Mesh(tabletHullGeo, darkMetalMat));
      const tScr = new THREE.Mesh(tabletScreenGeo, tabletGlowMat);
      tScr.position.z = 0.022;
      tablet.add(tScr);
      sk.elbowL.add(tablet);

      const handRPos = new THREE.Vector3(20.0 * S, -16.0 * S, 17.5 * S);
      const scannerGroup = new THREE.Group();
      scannerGroup.position.copy(handRPos);
      scannerGroup.rotation.set(0.08, -0.22, 0.58);
      const barrel = new THREE.Mesh(scannerBarrelGeo, darkMetalMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.z = 0.08;
      scannerGroup.add(barrel);
      const grip = new THREE.Mesh(scannerGripGeo, hiVisVestMat);
      grip.position.set(0, -0.08, -0.02);
      grip.rotation.x = -0.25;
      scannerGroup.add(grip);

      const scanBeamMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const scanBeam = new THREE.Mesh(techBeamGeo, scanBeamMat);
      scanBeam.rotation.x = -Math.PI / 2;
      scanBeam.position.set(0, 0, 1.32);
      scannerGroup.add(scanBeam);
      sk.elbowR.add(scannerGroup);

      parts.scanBeam = scanBeam;
      parts.scanBeamMat = scanBeamMat;
    }

    // Bind real skeleton bones onto the actor slot
    parts.pelvis = sk.pelvis;
    parts.torso = sk.torso;
    parts.head = sk.head;
    parts.shoulderL = sk.shoulderL;
    parts.elbowL = sk.elbowL;
    parts.shoulderR = sk.shoulderR;
    parts.elbowR = sk.elbowR;
    parts.hipL = sk.hipL;
    parts.kneeL = sk.kneeL;
    parts.hipR = sk.hipR;
    parts.kneeR = sk.kneeR;
    parts.pelvisBaseY = PLY_PELVIS_Y;
    parts.ready = true;

    // Apply immediate natural initial pose (seated for NOC desk techs, relaxed standing for floor techs)
    if (opts.isSeated) {
      parts.pelvis.position.set(0, 1.16, -0.05);
      parts.torso.rotation.set(0.06, 0, 0);

      parts.hipL.rotation.set(-1.42, 0.05, 0);
      parts.kneeL.rotation.set(1.42, 0, 0);
      parts.hipR.rotation.set(-1.42, -0.05, 0);
      parts.kneeR.rotation.set(1.42, 0, 0);

      parts.shoulderL.rotation.set(-0.48, 0.08, 0.62);
      parts.elbowL.rotation.set(-0.46, 0.14, 0.08);
      parts.shoulderR.rotation.set(-0.48, -0.08, -0.62);
      parts.elbowR.rotation.set(-0.46, -0.14, -0.08);
    } else {
      parts.shoulderL.rotation.set(-0.34, 0.12, 0.6);
      parts.elbowL.rotation.set(-0.36, 0.18, 0.06);
      parts.shoulderR.rotation.set(0.0, 0.0, -0.64);
      parts.elbowR.rotation.set(-0.16, 0.0, 0.0);
    }
  };

  // Helper: create an actor slot container with contact shadow immediately (populated once PLY loads)
  const createHumanActorSlot = (): ArticulatedHumanParts => {
    const root = new THREE.Group();
    const shadow = new THREE.Mesh(humanShadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.018;
    root.add(shadow);

    const dummy = new THREE.Object3D();
    return {
      root,
      pelvis: dummy,
      torso: dummy,
      head: dummy,
      shoulderL: dummy,
      elbowL: dummy,
      shoulderR: dummy,
      elbowR: dummy,
      hipL: dummy,
      kneeL: dummy,
      hipR: dummy,
      kneeR: dummy,
      pelvisBaseY: PLY_PELVIS_Y,
      ready: false,
    };
  };

  return {
    createHumanActorSlot,
    prepareSkinnedPlyBase,
    attachPlyTechnicianToSlot,
  };
}

export interface SculptedRobotParts {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  mast: THREE.Group;
  upperBody: THREE.Group;
  head: THREE.Group;
  lidar: THREE.Object3D;
  armL: THREE.Group;
  forearmL: THREE.Group;
  armR: THREE.Group;
  forearmR: THREE.Group;
  eyeMat: THREE.MeshStandardMaterial;
  scanFan: THREE.Mesh;
  scanFanMat: THREE.MeshBasicMaterial;
}

export function createSculptedRobotKit(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean,
  accentHex = 0xe59f10
) {
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
    })
  );

  const botCeramicWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xecf1f7, roughness: 0.24, metalness: 0.22 })
  );
  const botCarbonDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x161d28, roughness: 0.4, metalness: 0.74 })
  );
  const botTitaniumMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb4becb, roughness: 0.22, metalness: 0.9 })
  );
  const botAccentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.36, metalness: 0.3 })
  );
  const botObsidianVisorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x070b14, roughness: 0.08, metalness: 0.9 })
  );
  const botTireRubberMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x141820, roughness: 0.85, metalness: 0.06 })
  );
  const botCoreGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.8,
      roughness: 0.18,
    })
  );

  const botHullGeo = trackGeo(createChamferedOctagonGeometry(1.12, 0.38, 0.075));
  const botBumperRingGeo = trackGeo(new THREE.TorusGeometry(1.14, 0.072, 10, 24));
  const botUnderglowRingGeo = trackGeo(new THREE.TorusGeometry(1.06, 0.032, 8, 24));
  const botTurretCollarGeo = trackGeo(new THREE.CylinderGeometry(0.54, 0.72, 0.26, 18));

  const tirePts = [
    new THREE.Vector2(0.18, -0.14),
    new THREE.Vector2(0.32, -0.14),
    new THREE.Vector2(0.36, -0.09),
    new THREE.Vector2(0.36, 0.09),
    new THREE.Vector2(0.32, 0.14),
    new THREE.Vector2(0.18, 0.14),
  ];
  const botTireGeo = trackGeo(new THREE.LatheGeometry(tirePts, 20));
  botTireGeo.rotateZ(Math.PI / 2);
  const botWheelRimGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.24, 14));
  botWheelRimGeo.rotateZ(Math.PI / 2);
  const botWheelGlowRingGeo = trackGeo(new THREE.TorusGeometry(0.21, 0.022, 8, 18));
  botWheelGlowRingGeo.rotateY(Math.PI / 2);
  const botSuspensionArmGeo = trackGeo(new THREE.CapsuleGeometry(0.068, 0.44, 5, 8));

  const botCentralMastGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.27, 1.55, 16));
  const botHydraulicRamGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.085, 1.52, 12));
  const umbilicalCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, 0.1, -0.22),
    new THREE.Vector3(-0.46, 0.55, -0.34),
    new THREE.Vector3(-0.38, 1.05, -0.3),
    new THREE.Vector3(-0.26, 1.48, -0.18),
  ]);
  const botUmbilicalGeo = trackGeo(new THREE.TubeGeometry(umbilicalCurve, 16, 0.045, 8, false));

  const botTorsoPts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.46, 0.06),
    new THREE.Vector2(0.64, 0.34),
    new THREE.Vector2(0.76, 0.72),
    new THREE.Vector2(0.74, 1.06),
    new THREE.Vector2(0.56, 1.24),
    new THREE.Vector2(0.3, 1.3),
    new THREE.Vector2(0.001, 1.32),
  ];
  const botTorsoShellGeo = trackGeo(new THREE.LatheGeometry(botTorsoPts, 20));
  botTorsoShellGeo.scale(1.06, 1.0, 0.78);

  const botChestCoreRingGeo = trackGeo(new THREE.TorusGeometry(0.22, 0.042, 10, 22));
  const botChestCoreDiscGeo = trackGeo(new THREE.CircleGeometry(0.18, 18));
  const botShoulderPauldronGeo = trackGeo(
    new THREE.SphereGeometry(0.32, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)
  );
  const botTurbineExhaustGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.28, 14));

  const botHeadPts = [
    new THREE.Vector2(0.001, -0.24),
    new THREE.Vector2(0.26, -0.22),
    new THREE.Vector2(0.38, -0.06),
    new THREE.Vector2(0.4, 0.14),
    new THREE.Vector2(0.31, 0.3),
    new THREE.Vector2(0.14, 0.38),
    new THREE.Vector2(0.001, 0.4),
  ];
  const botHeadDomeGeo = trackGeo(new THREE.LatheGeometry(botHeadPts, 20));
  botHeadDomeGeo.scale(1.06, 1.0, 0.94);

  const botCurvedVisorGeo = trackGeo(
    new THREE.CylinderGeometry(0.415, 0.405, 0.23, 18, 1, true, -0.92, 1.84)
  );
  const botOpticLensGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.05, 14));
  botOpticLensGeo.rotateX(Math.PI / 2);
  const botOpticRingGeo = trackGeo(new THREE.TorusGeometry(0.075, 0.015, 8, 16));
  const botAntennaGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.028, 0.42, 8));
  const botLidarDrumGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 0.18, 16));
  const botLidarLensGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.36, 10));
  botLidarLensGeo.rotateZ(Math.PI / 2);

  const botJointSphereGeo = trackGeo(new THREE.SphereGeometry(0.175, 14, 12));
  const botServoRingGeo = trackGeo(new THREE.TorusGeometry(0.185, 0.025, 8, 18));
  const botUpperArmGeo = trackGeo(createSculptedLimbGeometry(0.14, 0.125, 0.105, 0.78, 0.45, 14));
  const botForearmGeo = trackGeo(createSculptedLimbGeometry(0.118, 0.11, 0.088, 0.74, 0.42, 14));
  const botPistonRodGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.62, 8));
  const botWristRingGeo = trackGeo(new THREE.TorusGeometry(0.115, 0.026, 8, 16));

  const clawCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.09, -0.14, 0),
    new THREE.Vector3(0.03, -0.32, 0),
  ]);
  const botClawFingerGeo = trackGeo(new THREE.TubeGeometry(clawCurve, 10, 0.026, 8, false));

  const botScanFanGeo = trackGeo(new THREE.ConeGeometry(1.15, 2.8, 18, 1, true));
  const botShadowGeo = trackGeo(new THREE.PlaneGeometry(3.2, 3.2));

  const createRobotRig = (name: string, scale = 1.0): SculptedRobotParts => {
    const root = new THREE.Group();
    root.name = name;
    if (scale !== 1.0) {
      root.scale.setScalar(scale);
    }

    const shadow = new THREE.Mesh(botShadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.018;
    root.add(shadow);

    const eyeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      })
    );

    const hull = new THREE.Mesh(botHullGeo, botCarbonDarkMat);
    hull.position.y = 0.48;
    hull.castShadow = !isSoftwareGl;
    hull.receiveShadow = true;
    root.add(hull);

    const bumper = new THREE.Mesh(botBumperRingGeo, botAccentMat);
    bumper.rotation.x = Math.PI / 2;
    bumper.position.y = 0.36;
    root.add(bumper);

    const underglow = new THREE.Mesh(botUnderglowRingGeo, eyeMat);
    underglow.rotation.x = Math.PI / 2;
    underglow.position.y = 0.28;
    root.add(underglow);

    const turretCollar = new THREE.Mesh(botTurretCollarGeo, botTitaniumMat);
    turretCollar.position.y = 0.74;
    root.add(turretCollar);

    const wheels: THREE.Object3D[] = [];
    const wheelOffsets: Array<[number, number]> = [
      [-0.92, 0.62],
      [0.92, 0.62],
      [-0.92, -0.62],
      [0.92, -0.62],
    ];
    wheelOffsets.forEach(([wx, wz]) => {
      const susp = new THREE.Mesh(botSuspensionArmGeo, botTitaniumMat);
      susp.position.set(wx * 0.72, 0.42, wz * 0.85);
      susp.rotation.z = wx > 0 ? -0.7 : 0.7;
      root.add(susp);

      const wGroup = new THREE.Group();
      wGroup.position.set(wx, 0.36, wz);
      wGroup.add(new THREE.Mesh(botTireGeo, botTireRubberMat));
      wGroup.add(new THREE.Mesh(botWheelRimGeo, botTitaniumMat));
      const glowRing = new THREE.Mesh(botWheelGlowRingGeo, eyeMat);
      glowRing.position.x = wx > 0 ? 0.13 : -0.13;
      wGroup.add(glowRing);
      root.add(wGroup);
      wheels.push(wGroup);
    });

    const mast = new THREE.Group();
    mast.position.set(0, 0.76, 0);
    const centralMast = new THREE.Mesh(botCentralMastGeo, botCarbonDarkMat);
    centralMast.position.y = 0.72;
    mast.add(centralMast);

    for (const rx of [-0.28, 0.28]) {
      const ram = new THREE.Mesh(botHydraulicRamGeo, botTitaniumMat);
      ram.position.set(rx, 0.72, -0.06);
      mast.add(ram);
    }
    mast.add(new THREE.Mesh(botUmbilicalGeo, botAccentMat));
    root.add(mast);

    const upperBody = new THREE.Group();
    upperBody.position.set(0, 1.38, 0);
    mast.add(upperBody);

    const torsoShell = new THREE.Mesh(botTorsoShellGeo, botCeramicWhiteMat);
    torsoShell.castShadow = !isSoftwareGl;
    upperBody.add(torsoShell);

    const coreRing = new THREE.Mesh(botChestCoreRingGeo, botTitaniumMat);
    coreRing.position.set(0, 0.76, 0.56);
    upperBody.add(coreRing);

    const coreDisc = new THREE.Mesh(botChestCoreDiscGeo, botCoreGlowMat);
    coreDisc.position.set(0, 0.76, 0.57);
    upperBody.add(coreDisc);

    for (const ex of [-0.32, 0.32]) {
      const exh = new THREE.Mesh(botTurbineExhaustGeo, botCarbonDarkMat);
      exh.rotation.x = Math.PI / 2;
      exh.position.set(ex, 0.78, -0.58);
      upperBody.add(exh);
    }

    const head = new THREE.Group();
    head.position.set(0, 1.58, 0.04);
    upperBody.add(head);

    const headDome = new THREE.Mesh(botHeadDomeGeo, botCeramicWhiteMat);
    headDome.castShadow = !isSoftwareGl;
    head.add(headDome);

    const visor = new THREE.Mesh(botCurvedVisorGeo, botObsidianVisorMat);
    visor.position.set(0, 0.02, 0.01);
    head.add(visor);

    for (const ex of [-0.15, 0.15]) {
      const lens = new THREE.Mesh(botOpticLensGeo, eyeMat);
      lens.position.set(ex, 0.02, 0.37);
      head.add(lens);
      const ring = new THREE.Mesh(botOpticRingGeo, botTitaniumMat);
      ring.position.set(ex, 0.02, 0.39);
      head.add(ring);
    }

    for (const ax of [-0.32, 0.32]) {
      const ant = new THREE.Mesh(botAntennaGeo, botTitaniumMat);
      ant.position.set(ax, 0.42, -0.12);
      ant.rotation.z = ax > 0 ? -0.18 : 0.18;
      head.add(ant);
    }

    const lidar = new THREE.Group();
    lidar.position.set(0, 0.46, 0);
    lidar.add(new THREE.Mesh(botLidarDrumGeo, botCarbonDarkMat));
    lidar.add(new THREE.Mesh(botLidarLensGeo, eyeMat));
    head.add(lidar);

    const buildRobotArm = (side: -1 | 1) => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.88, 0.96, 0.04);
      upperBody.add(arm);

      const pauldron = new THREE.Mesh(botShoulderPauldronGeo, botAccentMat);
      pauldron.position.set(side * 0.06, 0.08, 0);
      pauldron.rotation.z = -side * 0.42;
      arm.add(pauldron);

      arm.add(new THREE.Mesh(botJointSphereGeo, botCarbonDarkMat));
      const sRing = new THREE.Mesh(botServoRingGeo, eyeMat);
      sRing.rotation.y = Math.PI / 2;
      arm.add(sRing);

      const uLimb = new THREE.Mesh(botUpperArmGeo, botCarbonDarkMat);
      uLimb.castShadow = !isSoftwareGl;
      arm.add(uLimb);

      const uPiston = new THREE.Mesh(botPistonRodGeo, botTitaniumMat);
      uPiston.position.set(side * 0.11, -0.38, -0.06);
      arm.add(uPiston);

      const forearm = new THREE.Group();
      forearm.position.set(0, -0.78, 0);
      arm.add(forearm);

      forearm.add(new THREE.Mesh(botJointSphereGeo, botTitaniumMat));
      const fLimb = new THREE.Mesh(botForearmGeo, botCeramicWhiteMat);
      forearm.add(fLimb);

      const wrist = new THREE.Group();
      wrist.position.set(0, -0.76, 0);
      const wRing = new THREE.Mesh(botWristRingGeo, eyeMat);
      wRing.rotation.x = Math.PI / 2;
      wrist.add(wRing);

      for (let f = 0; f < 3; f++) {
        const fingerHolder = new THREE.Group();
        fingerHolder.rotation.y = (f / 3) * Math.PI * 2;
        const finger = new THREE.Mesh(botClawFingerGeo, botTitaniumMat);
        finger.position.set(0.05, 0, 0);
        fingerHolder.add(finger);
        wrist.add(fingerHolder);
      }
      forearm.add(wrist);

      return { arm, forearm };
    };

    const leftBotArm = buildRobotArm(-1);
    const rightBotArm = buildRobotArm(1);

    const scanFanMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const scanFan = new THREE.Mesh(botScanFanGeo, scanFanMat);
    scanFan.rotation.x = -Math.PI / 2;
    scanFan.scale.set(1.45, 1.0, 0.14);
    scanFan.position.set(0, 0.78, 1.95);
    upperBody.add(scanFan);

    return {
      root,
      wheels,
      mast,
      upperBody,
      head,
      lidar,
      armL: leftBotArm.arm,
      forearmL: leftBotArm.forearm,
      armR: rightBotArm.arm,
      forearmR: rightBotArm.forearm,
      eyeMat,
      scanFan,
      scanFanMat,
    };
  };

  return { createRobotRig };
}

/**
 * Builds tower-scale, studio-sculpted Men & Women Engineers (~3.55–3.80 units tall)
 * and Precision Industrial Maintenance Robots (~3.8–4.8 units tall).
 */
export function buildServerCrewAndRobots(
  seatAnchors: WorkstationSeatAnchor[],
  initialNodeAngles: number[],
  initialRingRadius: number,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean
): ServerCrewAndRobotsRig {
  const group = new THREE.Group();
  group.name = 'server_personnel_and_robots';

  let nodeAngles = [...initialNodeAngles];
  let ringRadius = initialRingRadius;

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const {
    createHumanActorSlot,
    prepareSkinnedPlyBase,
    attachPlyTechnicianToSlot,
  } = createPlyTechnicianKit(trackGeo, trackMat, contactShadowTex, isSoftwareGl);

  // ============================================================================
  // 2. SPAWN 6 TOWER-SCALE SEATED NOC TECHNICIANS (3 WOMEN + 3 MEN AT THE 6 DESKS!)
  // ============================================================================
  const seatedOperators: SeatedOperatorActor[] = seatAnchors.map((anchor, idx) => {
    const parts = createHumanActorSlot();
    parts.root.position.copy(anchor.position);
    parts.root.rotation.y = anchor.facingY;
    group.add(parts.root);
    return {
      parts,
      phase: idx * 1.47,
      baseFacingY: anchor.facingY,
    };
  });

  // ============================================================================
  // 3. SPAWN 4 TOWER-SCALE ROAMING MAINTENANCE TECHNICIANS (2 WOMEN + 2 MEN)
  // ============================================================================
  const roamingEngineers: RoamingEngineerActor[] = [];
  const roamingSpecs: Array<{ gender: 'male' | 'female'; startFrac: number; laneOffset: number }> = [
    { gender: 'female', startFrac: 0.06, laneOffset: 2.35 },
    { gender: 'male', startFrac: 0.31, laneOffset: 2.55 },
    { gender: 'female', startFrac: 0.56, laneOffset: 2.38 },
    { gender: 'male', startFrac: 0.81, laneOffset: 2.58 },
  ];

  roamingSpecs.forEach((spec, idx) => {
    const parts = createHumanActorSlot();
    const initAngle = spec.startFrac * Math.PI * 2;
    const walkR = ringRadius + spec.laneOffset;
    parts.root.position.set(Math.cos(initAngle) * walkR, 0, Math.sin(initAngle) * walkR);
    group.add(parts.root);

    const targetNodeIdx = idx % Math.max(1, nodeAngles.length);
    const targetAngle = nodeAngles[targetNodeIdx] ?? initAngle;

    roamingEngineers.push({
      parts,
      gender: spec.gender,
      laneOffset: spec.laneOffset,
      angle: initAngle,
      targetAngle,
      targetNodeIdx,
      state: idx % 2 === 0 ? 'inspecting' : 'walking',
      stateTimer: 3.5 + idx * 1.4,
      walkCycle: idx * 1.9,
      facingY: 0,
      speed: 0.17 + idx * 0.012,
    });
  });

  // Load /models/sloyd-human.ply once asynchronously (shared across rooms!) & populate all 10 technician slots!
  let disposed = false;
  void loadSharedSloydHumanRaw()
    .then((rawGeo) => {
      if (disposed) return;
      const skinnedBase = trackGeo(prepareSkinnedPlyBase(rawGeo.clone()));

      seatedOperators.forEach((op, idx) => {
        const anchor = seatAnchors[idx];
        attachPlyTechnicianToSlot(op.parts, skinnedBase, {
          gender: anchor.gender,
          variantIdx: idx,
          withHiVisVest: false,
          withTools: false,
          isSeated: true,
        });
      });

      roamingEngineers.forEach((eng, idx) => {
        attachPlyTechnicianToSlot(eng.parts, skinnedBase, {
          gender: eng.gender,
          variantIdx: idx + 6,
          withHiVisVest: true,
          withTools: true,
          isSeated: false,
        });
      });
    })
    .catch((err) => {
      console.error('Failed to load sloyd-human.ply technician model:', err);
    });

  // ============================================================================
  // 4. SPAWN 4 TOWER-SCALE PRECISION SCULPTED MAINTENANCE ROBOTS (~3.9–4.8 TALL!)
  // ============================================================================
  const { createRobotRig } = createSculptedRobotKit(
    trackGeo,
    trackMat,
    contactShadowTex,
    isSoftwareGl,
    0xe59f10
  );

  const buildMaintenanceRobot = (
    code: string,
    zone: 'outer' | 'inner',
    initAngle: number,
    phase: number
  ): MaintenanceRobotActor => {
    const rig = createRobotRig(`maintenance_robot_${code}`, 1.0);
    const startR = zone === 'inner' ? 5.75 : ringRadius + 3.65;
    rig.root.position.set(Math.cos(initAngle) * startR, 0, Math.sin(initAngle) * startR);
    group.add(rig.root);

    return {
      code,
      ...rig,
      zone,
      angle: initAngle,
      radius: startR,
      targetAngle: initAngle,
      targetNodeIdx: 0,
      targetLabel: zone === 'inner' ? 'CORE ROUTER' : 'ND-00',
      state: 'patrol',
      stateTimer: 1.5 + phase,
      facingY: 0,
      battery: 84 + ((phase * 7) % 14),
      phase,
    };
  };

  const robots: MaintenanceRobotActor[] = [
    buildMaintenanceRobot('BOT-01', 'outer', 0.45, 0.5),
    buildMaintenanceRobot('BOT-02', 'outer', Math.PI + 0.45, 2.4),
    buildMaintenanceRobot('BOT-03', 'inner', 1.15, 1.2),
    buildMaintenanceRobot('BOT-04', 'inner', Math.PI + 1.15, 3.1),
  ];

  const syncRingTopology = (nextAngles: number[], nextRadius: number) => {
    nodeAngles = [...nextAngles];
    ringRadius = nextRadius;
    roamingEngineers.forEach((eng, idx) => {
      if (nodeAngles.length > 0) {
        eng.targetNodeIdx = idx % nodeAngles.length;
        eng.targetAngle = nodeAngles[eng.targetNodeIdx];
      }
    });
  };

  const chooseNextNodeIndex = (
    currentIdx: number,
    occupiedIndices: Set<number>,
    nodes: ServerNodeState[]
  ): number => {
    const count = Math.max(1, nodeAngles.length);
    let bestIdx = (currentIdx + 1) % count;
    let bestScore = -1;
    for (let i = 0; i < count; i++) {
      if (i === currentIdx || occupiedIndices.has(i)) continue;
      const n = nodes[i];
      let score = Math.random() * 22;
      if (n) {
        if (!n.online) score += 90;
        else if (n.status === 'overloaded') score += 75;
        else score += n.load * 0.65;
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  // ============================================================================
  // PER-FRAME ZERO-GC KINEMATIC ANIMATION LOOP
  // ============================================================================
  const update = (
    dt: number,
    elapsed: number,
    nodes: ServerNodeState[],
    coreLoad: number,
    spikeActive: boolean
  ) => {
    // 1. Animate 6 Seated NOC Technicians (calm, natural human posture, glancing & subtle typing!)
    for (let i = 0; i < seatedOperators.length; i++) {
      const op = seatedOperators[i];
      const p = op.parts;
      if (!p.ready) continue;
      const t = elapsed + op.phase;
      const breath = Math.sin(t * 1.15);

      dampRot(
        p.torso,
        0.055 + breath * 0.014 + (spikeActive ? 0.025 : 0),
        Math.sin(t * 0.34) * 0.045,
        0,
        5,
        dt
      );

      // Natural slow glances across left/center/right monitors and up to the cinema wall display
      const glanceYaw = Math.sin(t * 0.42) * 0.22 + Math.sin(t * 0.17) * 0.1;
      const glancePitch = -0.03 - Math.max(0, Math.sin(t * 0.26 - 0.9)) * 0.16;
      dampRot(p.head, glancePitch, glanceYaw, Math.sin(t * 0.31) * 0.025, 4.5, dt);

      // Subtle, realistic human typing & mouse motion (zero wild arm flapping!)
      const isTyping = Math.sin(t * 0.55) > -0.25;
      const typeTapL = isTyping ? Math.sin(t * 5.2) * 0.018 : 0;
      const typeTapR = isTyping ? Math.cos(t * 5.6) * 0.018 : 0;

      dampRot(p.shoulderL, -0.48 + breath * 0.01, 0.08, 0.62, 6, dt);
      dampRot(p.elbowL, -0.46 + typeTapL, 0.14, 0.08, 9, dt);

      const usingMouse = Math.sin(t * 0.45) > 0.35;
      if (usingMouse) {
        dampRot(p.shoulderR, -0.46, -0.14 + Math.sin(t * 1.4) * 0.03, -0.61, 5, dt);
        dampRot(p.elbowR, -0.42 + Math.cos(t * 1.6) * 0.015, -0.14, -0.08, 6, dt);
      } else {
        dampRot(p.shoulderR, -0.48 + breath * 0.01, -0.08, -0.62, 6, dt);
        dampRot(p.elbowR, -0.46 + typeTapR, -0.14, -0.08, 9, dt);
      }
    }

    // 2. Animate 4 Roaming Maintenance Technicians (ground-synced natural walking & calm rack inspection!)
    const techOccupied = new Set<number>();
    for (let i = 0; i < roamingEngineers.length; i++) {
      techOccupied.add(roamingEngineers[i].targetNodeIdx);
    }

    for (let i = 0; i < roamingEngineers.length; i++) {
      const eng = roamingEngineers[i];
      const p = eng.parts;
      if (!p.ready) continue;
      const walkR = ringRadius + eng.laneOffset;

      if (eng.state === 'walking') {
        const diff = normalizeAngleDelta(eng.angle, eng.targetAngle);
        const dir = diff >= 0 ? 1 : -1;
        const step = Math.min(Math.abs(diff), eng.speed * dt);
        eng.angle += dir * step;

        const px = Math.cos(eng.angle) * walkR;
        const pz = Math.sin(eng.angle) * walkR;
        p.root.position.set(px, 0, pz);

        const tangentX = -Math.sin(eng.angle) * dir;
        const tangentZ = Math.cos(eng.angle) * dir;
        eng.facingY = dampAngle(eng.facingY, Math.atan2(tangentX, tangentZ), 6.5, dt);
        p.root.rotation.y = eng.facingY;

        // Ground-synced stride cycle (zero foot skating!)
        const linearDist = step * walkR;
        eng.walkCycle += linearDist * 2.05;
        const stride = Math.sin(eng.walkCycle);
        const swingL = Math.max(0, -Math.cos(eng.walkCycle));
        const swingR = Math.max(0, Math.cos(eng.walkCycle));

        p.pelvis.position.y = THREE.MathUtils.damp(
          p.pelvis.position.y,
          p.pelvisBaseY + Math.abs(Math.cos(eng.walkCycle)) * 0.026,
          10,
          dt
        );
        dampRot(p.torso, 0.035, -stride * 0.055, stride * 0.018, 8, dt);
        dampRot(p.head, -0.02, stride * 0.04, 0, 7, dt);

        // Smooth natural bipedal walk cycle
        dampRot(p.hipL, stride * 0.28, 0, 0, 12, dt);
        dampRot(p.kneeL, swingL * 0.4, 0, 0, 12, dt);
        dampRot(p.hipR, -stride * 0.28, 0, 0, 12, dt);
        dampRot(p.kneeR, swingR * 0.4, 0, 0, 12, dt);

        // Left arm carries diagnostic tablet naturally; right arm swings smoothly at side
        dampRot(p.shoulderL, -0.34, 0.1, 0.6, 8, dt);
        dampRot(p.elbowL, -0.36, 0.16, 0.06, 8, dt);
        dampRot(p.shoulderR, stride * 0.24, -0.02, -0.64, 9, dt);
        dampRot(p.elbowR, -0.14 - Math.max(0, -stride) * 0.14, 0, -0.03, 9, dt);

        if (p.scanBeamMat) {
          p.scanBeamMat.opacity = THREE.MathUtils.damp(p.scanBeamMat.opacity, 0, 8, dt);
        }

        if (Math.abs(diff) < 0.03) {
          eng.state = 'inspecting';
          eng.stateTimer = 6.0 + (i % 3) * 1.8;
        }
      } else {
        const px = Math.cos(eng.angle) * walkR;
        const pz = Math.sin(eng.angle) * walkR;
        p.root.position.set(px, 0, pz);

        const inwardFacing = Math.atan2(-Math.cos(eng.angle), -Math.sin(eng.angle));
        eng.facingY = dampAngle(eng.facingY, inwardFacing, 5.5, dt);
        p.root.rotation.y = eng.facingY;

        const t = elapsed + i * 2.1;
        const breath = Math.sin(t * 1.25);
        const weightShift = Math.sin(t * 0.42);

        // Calm, grounded standing inspection stance (NO unnatural squats!)
        p.pelvis.position.y = THREE.MathUtils.damp(
          p.pelvis.position.y,
          p.pelvisBaseY - 0.015 + breath * 0.008,
          6,
          dt
        );
        dampRot(p.hipL, -0.04, 0.04, 0, 6, dt);
        dampRot(p.kneeL, 0.06, 0, 0, 6, dt);
        dampRot(p.hipR, 0.04, -0.04, 0, 6, dt);
        dampRot(p.kneeR, 0.05, 0, 0, 6, dt);

        dampRot(p.torso, 0.045 + breath * 0.012, weightShift * 0.045, weightShift * 0.014, 5.5, dt);

        // Calmly alternates gaze between diagnostic tablet and server tower fans/telemetry
        const checkTablet = Math.sin(t * 0.48) > 0.45;
        dampRot(
          p.head,
          checkTablet ? 0.18 : -0.06 + Math.sin(t * 0.55) * 0.06,
          checkTablet ? -0.22 : Math.sin(t * 0.65) * 0.16,
          0,
          4.5,
          dt
        );

        // Steady left hand holding diagnostic tablet + calm controlled rack-scanner sweep with right hand
        dampRot(p.shoulderL, -0.46, 0.14, 0.58, 6, dt);
        dampRot(p.elbowL, -0.44, 0.2, 0.08, 6, dt);
        dampRot(
          p.shoulderR,
          -0.64 + Math.sin(t * 0.72) * 0.08,
          -0.08 + Math.cos(t * 0.55) * 0.07,
          -0.6,
          5.5,
          dt
        );
        dampRot(p.elbowR, -0.24 + Math.sin(t * 0.9) * 0.04, -0.08, -0.04, 6, dt);

        if (p.scanBeamMat) {
          const targetNode = nodes[eng.targetNodeIdx];
          const isWarn = targetNode && (!targetNode.online || targetNode.load > 75);
          p.scanBeamMat.color.setHex(isWarn ? 0xf59e0b : 0x38bdf8);
          p.scanBeamMat.opacity = THREE.MathUtils.damp(
            p.scanBeamMat.opacity,
            0.15 + Math.sin(t * 5.5) * 0.03,
            7,
            dt
          );
        }

        eng.stateTimer -= dt;
        if (eng.stateTimer <= 0 && nodeAngles.length > 0) {
          techOccupied.delete(eng.targetNodeIdx);
          eng.targetNodeIdx = chooseNextNodeIndex(eng.targetNodeIdx, techOccupied, nodes);
          techOccupied.add(eng.targetNodeIdx);
          eng.targetAngle = nodeAngles[eng.targetNodeIdx] ?? eng.angle + 1.2;
          eng.state = 'walking';
        }
      }
    }

    // 3. Animate 4 Tower-Scale Sculpted Maintenance Robots
    const botOccupied = new Set<number>();
    for (let i = 0; i < robots.length; i++) {
      if (robots[i].zone === 'outer') botOccupied.add(robots[i].targetNodeIdx);
    }

    for (let i = 0; i < robots.length; i++) {
      const bot = robots[i];
      const t = elapsed + bot.phase;

      bot.lidar.rotation.y += dt * 3.4;
      bot.battery = 82 + Math.sin(elapsed * 0.04 + bot.phase) * 14;

      const desiredBaseR =
        bot.zone === 'inner'
          ? 5.75
          : bot.state === 'service'
            ? ringRadius + 3.25
            : ringRadius + 4.05;
      bot.radius = THREE.MathUtils.damp(bot.radius, desiredBaseR, 3.2, dt);

      if (bot.state === 'patrol') {
        const diff = normalizeAngleDelta(bot.angle, bot.targetAngle);
        const dir = diff >= 0 ? 1 : -1;
        const angSpeed = bot.zone === 'inner' ? 0.3 : 0.2;
        const step = Math.min(Math.abs(diff), angSpeed * dt);
        bot.angle += dir * step;

        const linearSpeed = step * bot.radius;
        for (let w = 0; w < bot.wheels.length; w++) {
          bot.wheels[w].rotation.x += linearSpeed / 0.36;
        }

        bot.root.position.set(
          Math.cos(bot.angle) * bot.radius,
          0,
          Math.sin(bot.angle) * bot.radius
        );

        const tx = -Math.sin(bot.angle) * dir;
        const tz = Math.cos(bot.angle) * dir;
        bot.facingY = dampAngle(bot.facingY, Math.atan2(tx, tz), 7.0, dt);
        bot.root.rotation.y = bot.facingY;

        bot.mast.position.y = THREE.MathUtils.damp(bot.mast.position.y, 0.76, 4.5, dt);
        bot.upperBody.rotation.y = dampAngle(bot.upperBody.rotation.y, 0, 6, dt);
        bot.head.rotation.y = Math.sin(t * 1.4) * 0.26;
        bot.head.rotation.x = 0;

        bot.armL.rotation.set(-0.22, 0, 0.08);
        bot.forearmL.rotation.set(-0.55, 0, 0);
        bot.armR.rotation.set(-0.22, 0, -0.08);
        bot.forearmR.rotation.set(-0.55, 0, 0);

        bot.eyeMat.color.setHex(0x38bdf8);
        bot.eyeMat.emissive.setHex(0x38bdf8);
        bot.scanFanMat.opacity = THREE.MathUtils.damp(bot.scanFanMat.opacity, 0, 8, dt);

        if (Math.abs(diff) < 0.03) {
          bot.state = 'service';
          bot.stateTimer = 5.0 + (i % 2) * 2.2;
        }
      } else {
        bot.root.position.set(
          Math.cos(bot.angle) * bot.radius,
          0,
          Math.sin(bot.angle) * bot.radius
        );

        const inwardFacing = Math.atan2(-Math.cos(bot.angle), -Math.sin(bot.angle));
        bot.facingY = dampAngle(bot.facingY, inwardFacing, 6.2, dt);
        bot.root.rotation.y = bot.facingY;

        // Hydraulic spine rises smoothly from 4.0 to 4.9 units tall to scan full 5.6-unit server towers!
        const targetMastY = 0.96 + (Math.sin(t * 0.95) * 0.5 + 0.5) * 0.78;
        bot.mast.position.y = THREE.MathUtils.damp(bot.mast.position.y, targetMastY, 4.2, dt);

        bot.upperBody.rotation.y = Math.sin(t * 1.1) * 0.16;
        bot.head.rotation.y = Math.sin(t * 2.1) * 0.2;
        bot.head.rotation.x = -0.14 + Math.sin(t * 1.2) * 0.15;

        bot.armL.rotation.set(-1.18 + Math.sin(t * 2.6) * 0.18, 0.15, 0.12);
        bot.forearmL.rotation.set(-0.44 + Math.cos(t * 3.8) * 0.2, 0, 0);
        bot.armR.rotation.set(-1.18 + Math.cos(t * 2.4) * 0.18, -0.15, -0.12);
        bot.forearmR.rotation.set(-0.44 + Math.sin(t * 4.1) * 0.2, 0, 0);

        const targetNode = bot.zone === 'outer' ? nodes[bot.targetNodeIdx] : null;
        const alertColor =
          bot.zone === 'inner'
            ? spikeActive || coreLoad > 78
              ? 0xf59e0b
              : 0x10b981
            : targetNode && (!targetNode.online || targetNode.load > 78)
              ? 0xf59e0b
              : 0x10b981;

        bot.eyeMat.color.setHex(alertColor);
        bot.eyeMat.emissive.setHex(alertColor);
        bot.scanFanMat.color.setHex(alertColor);
        bot.scanFanMat.opacity = THREE.MathUtils.damp(
          bot.scanFanMat.opacity,
          0.18 + Math.sin(t * 7.5) * 0.04,
          7,
          dt
        );
        bot.scanFan.rotation.x = -Math.PI / 2 + Math.sin(t * 2.4) * 0.28;

        bot.stateTimer -= dt;
        if (bot.stateTimer <= 0) {
          if (bot.zone === 'inner') {
            bot.targetAngle = bot.angle + Math.PI * (0.45 + Math.random() * 0.35);
            bot.targetLabel = 'CORE ROUTER';
          } else if (nodeAngles.length > 0) {
            botOccupied.delete(bot.targetNodeIdx);
            bot.targetNodeIdx = chooseNextNodeIndex(bot.targetNodeIdx, botOccupied, nodes);
            botOccupied.add(bot.targetNodeIdx);
            bot.targetAngle = nodeAngles[bot.targetNodeIdx] ?? bot.angle + 1.0;
            bot.targetLabel = nodes[bot.targetNodeIdx]?.code ?? `ND-0${bot.targetNodeIdx}`;
          }
          bot.state = 'patrol';
        }
      }
    }
  };

  const getRobotStatuses = (): RobotStatusSnapshot[] =>
    robots.map((b) => ({
      code: b.code,
      task: b.state === 'service' ? 'SERVICING' : 'PATROLLING',
      target: b.targetLabel,
      battery: b.battery,
    }));

  const dispose = () => {
    disposed = true;
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  };

  return {
    group,
    syncRingTopology,
    update,
    getRobotStatuses,
    dispose,
  };
}
