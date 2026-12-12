import * as THREE from 'three';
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
  withTools?: boolean;
  scanBeam?: THREE.Mesh;
  scanBeamMat?: THREE.MeshBasicMaterial;
}

let cachedDummyGeo: THREE.BufferGeometry | null = null;

/**
 * Retained for API compatibility with callers across rooms.
 * Human figures are now constructed synchronously with studio-sculpted multi-part PBR rigs
 * (no low-poly vertex-colored scan pop-in).
 */
export function loadSharedSloydHumanRaw(): Promise<THREE.BufferGeometry> {
  if (!cachedDummyGeo) {
    cachedDummyGeo = new THREE.BufferGeometry();
  }
  return Promise.resolve(cachedDummyGeo);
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
  currentSpeed: number;
  battery: number;
  phase: number;
}

export function normalizeAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function dampAngle(
  current: number,
  target: number,
  lambda: number,
  dt: number
): number {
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

/**
 * Calm, ergonomic seated posture with realistic keyboard/mouse micro-motion and
 * smooth monitor scanning glances. Works with the clean anatomical rest pose
 * (arms hang straight down along -Y at rest).
 */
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
    0.07 + breath * 0.012 + (alertActive ? 0.02 : 0),
    Math.sin(t * 0.32) * 0.04,
    0,
    5,
    dt
  );

  const glanceYaw = Math.sin(t * 0.38) * 0.22 + Math.sin(t * 0.17) * 0.08;
  const glancePitch = -0.02 - Math.max(0, Math.sin(t * 0.24 - 0.8)) * 0.14;
  dampRot(p.head, glancePitch, glanceYaw, Math.sin(t * 0.29) * 0.02, 4.5, dt);

  const isTyping = Math.sin(t * 0.52) > -0.25;
  const typeTapL = isTyping ? Math.sin(t * 5.0) * 0.022 : 0;
  const typeTapR = isTyping ? Math.cos(t * 5.4) * 0.022 : 0;

  // Arms gently angled forward & elbows bent ~75-85 deg over keyboard/desk
  dampRot(p.shoulderL, -0.52 + breath * 0.01, 0.14, 0.08, 6, dt);
  dampRot(p.elbowL, -1.02 + typeTapL, 0.12, 0, 9, dt);

  const usingMouse = Math.sin(t * 0.42) > 0.35;
  if (usingMouse) {
    dampRot(p.shoulderR, -0.56, -0.18 + Math.sin(t * 1.2) * 0.03, -0.1, 5, dt);
    dampRot(p.elbowR, -0.92 + Math.cos(t * 1.4) * 0.018, -0.08, 0, 6, dt);
  } else {
    dampRot(p.shoulderR, -0.52 + breath * 0.01, -0.14, -0.08, 6, dt);
    dampRot(p.elbowR, -1.02 + typeTapR, -0.12, 0, 9, dt);
  }
}

/**
 * Ground-synced natural bipedal walk cycle (opposite arm/leg swing, realistic knee flex
 * during swing phase, subtle pelvis vertical cadence & torso counter-rotation).
 */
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
    p.pelvisBaseY + Math.abs(Math.cos(walkCycle)) * 0.032 - 0.016,
    10,
    dt
  );
  dampRot(p.torso, 0.04, -stride * 0.065, stride * 0.018, 8, dt);
  dampRot(p.head, -0.015, stride * 0.04, 0, 7, dt);

  // Smooth natural hip & knee articulation
  dampRot(p.hipL, stride * 0.36, 0, 0, 12, dt);
  dampRot(p.kneeL, swingL * 0.52, 0, 0, 12, dt);
  dampRot(p.hipR, -stride * 0.36, 0, 0, 12, dt);
  dampRot(p.kneeR, swingR * 0.52, 0, 0, 12, dt);

  // Left arm carries tablet calmly if equipped with tools; otherwise swings naturally opposite leg
  if (p.withTools) {
    dampRot(p.shoulderL, -0.44 + stride * 0.04, 0.14, 0.08, 8, dt);
    dampRot(p.elbowL, -0.96, 0.16, 0, 8, dt);
  } else {
    dampRot(p.shoulderL, -stride * 0.28, 0, 0.06, 9, dt);
    dampRot(p.elbowL, -0.14 - Math.max(0, stride) * 0.16, 0, 0, 9, dt);
  }
  dampRot(p.shoulderR, stride * 0.28, 0, -0.06, 9, dt);
  dampRot(p.elbowR, -0.14 - Math.max(0, -stride) * 0.16, 0, 0, 9, dt);

  if (p.scanBeamMat) {
    p.scanBeamMat.opacity = THREE.MathUtils.damp(p.scanBeamMat.opacity, 0, 8, dt);
  }
}

/**
 * Calm grounded standing rack inspection stance with diagnostic tablet + thermal scanner.
 */
export function animateInspectingHumanPose(
  p: ArticulatedHumanParts,
  dt: number,
  elapsed: number,
  phase: number,
  warnColorHex: number
) {
  if (!p.ready) return;
  const t = elapsed + phase;
  const breath = Math.sin(t * 1.2);
  const weightShift = Math.sin(t * 0.38);

  p.pelvis.position.y = THREE.MathUtils.damp(
    p.pelvis.position.y,
    p.pelvisBaseY - 0.01 + breath * 0.008,
    6,
    dt
  );
  dampRot(p.hipL, -0.03, 0.04, -0.02, 6, dt);
  dampRot(p.kneeL, 0.05, 0, 0, 6, dt);
  dampRot(p.hipR, 0.03, -0.04, 0.02, 6, dt);
  dampRot(p.kneeR, 0.04, 0, 0, 6, dt);

  dampRot(p.torso, 0.04 + breath * 0.012, weightShift * 0.04, weightShift * 0.012, 5.5, dt);

  const checkTablet = Math.sin(t * 0.45) > 0.45;
  dampRot(
    p.head,
    checkTablet ? 0.2 : -0.06 + Math.sin(t * 0.5) * 0.06,
    checkTablet ? -0.22 : Math.sin(t * 0.58) * 0.16,
    0,
    4.5,
    dt
  );

  // Left arm holds tablet steady; right arm performs smooth diagnostic sweep
  dampRot(p.shoulderL, -0.52, 0.18, 0.1, 6, dt);
  dampRot(p.elbowL, -1.04, 0.18, 0, 6, dt);
  dampRot(
    p.shoulderR,
    -0.82 + Math.sin(t * 0.65) * 0.08,
    -0.08 + Math.cos(t * 0.5) * 0.08,
    -0.08,
    5.5,
    dt
  );
  dampRot(p.elbowR, -0.42 + Math.sin(t * 0.85) * 0.05, -0.06, 0, 6, dt);

  if (p.scanBeamMat) {
    p.scanBeamMat.color.setHex(warnColorHex);
    p.scanBeamMat.opacity = THREE.MathUtils.damp(
      p.scanBeamMat.opacity,
      0.14 + Math.sin(t * 5.0) * 0.025,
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
    new THREE.Vector2(topR * 0.85, -len * 0.04),
    new THREE.Vector2(topR, -len * 0.16),
    new THREE.Vector2(midR, -len * midFrac),
    new THREE.Vector2(botR * 1.06, -len * 0.85),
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
      seatHeight?: number;
    }
  ) => void;
}

/**
 * Studio-sculpted multi-part articulated humanoid engineer kit (~3.72 units standing).
 * Every figure is composed of anatomically proportioned LatheGeometry & beveled PBR sub-parts
 * with clean fabric/skin/hair/gear material separation (zero jagged vertex-color seams).
 */
export function createPlyTechnicianKit(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean
): PlyTechnicianKit {
  // Anatomical proportions for 3.72-unit standing technician:
  // Foot sole y=0.0 -> ankle y=0.18 -> knee y=1.02 -> hip y=1.88 -> pelvis y=1.94
  // Spine base y=2.08 -> shoulders y=2.94 -> neck y=3.06 -> head center y=3.34 -> crown y=3.64
  const STAND_PELVIS_Y = 1.94;

  const humanShadowGeo = trackGeo(new THREE.PlaneGeometry(2.1, 2.1));
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.46,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  // ---- Shared Sculpted Anatomical Body Geometries ----
  const pelvisGeo = trackGeo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, -0.14),
        new THREE.Vector2(0.28, -0.12),
        new THREE.Vector2(0.35, -0.02),
        new THREE.Vector2(0.34, 0.12),
        new THREE.Vector2(0.31, 0.2),
        new THREE.Vector2(0.001, 0.22),
      ],
      18
    )
  );
  pelvisGeo.scale(1.06, 1.0, 0.72);

  // Male & Female sculpted jacket torsos (origin at waist y = 0, extending up to collar y = 0.94)
  const makeTorsoGeo = (female: boolean) => {
    const pts = female
      ? [
          new THREE.Vector2(0.001, 0.0),
          new THREE.Vector2(0.27, 0.04),
          new THREE.Vector2(0.26, 0.24), // tapered waist
          new THREE.Vector2(0.34, 0.56), // bust/chest
          new THREE.Vector2(0.37, 0.78), // shoulders
          new THREE.Vector2(0.26, 0.91), // trapezius slope
          new THREE.Vector2(0.14, 0.95), // collar opening
          new THREE.Vector2(0.001, 0.96),
        ]
      : [
          new THREE.Vector2(0.001, 0.0),
          new THREE.Vector2(0.31, 0.04),
          new THREE.Vector2(0.32, 0.26), // athletic waist
          new THREE.Vector2(0.39, 0.58), // chest
          new THREE.Vector2(0.43, 0.8), // broad shoulders
          new THREE.Vector2(0.29, 0.92), // trapezius
          new THREE.Vector2(0.15, 0.96), // collar
          new THREE.Vector2(0.001, 0.97),
        ];
    const g = new THREE.LatheGeometry(pts, 20);
    g.scale(1.08, 1.0, 0.66);
    return trackGeo(g);
  };
  const torsoMaleGeo = makeTorsoGeo(false);
  const torsoFemaleGeo = makeTorsoGeo(true);

  // High-visibility safety vest shell (slightly larger outer contour over torso)
  const hiVisVestGeo = trackGeo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.34, 0.06),
        new THREE.Vector2(0.35, 0.3),
        new THREE.Vector2(0.42, 0.62),
        new THREE.Vector2(0.44, 0.8),
        new THREE.Vector2(0.28, 0.91),
      ],
      18
    )
  );
  hiVisVestGeo.scale(1.09, 1.0, 0.69);

  const vestStripeGeo = trackGeo(new THREE.TorusGeometry(0.36, 0.028, 8, 22));
  vestStripeGeo.scale(1.12, 0.72, 1.0);

  const collarGeo = trackGeo(new THREE.TorusGeometry(0.145, 0.036, 8, 18));
  collarGeo.scale(1.05, 0.92, 1.0);
  const neckGeo = trackGeo(new THREE.CylinderGeometry(0.105, 0.125, 0.22, 14));

  // Sculpted Oval Anatomical Head (origin at head pivot y = 0, centered around y = 0.22)
  const headGeo = trackGeo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, 0.02),
        new THREE.Vector2(0.11, 0.04),  // chin
        new THREE.Vector2(0.175, 0.11), // jaw
        new THREE.Vector2(0.205, 0.22), // cheekbones
        new THREE.Vector2(0.212, 0.33), // brow / temples
        new THREE.Vector2(0.185, 0.42), // upper forehead
        new THREE.Vector2(0.11, 0.475), // crown curve
        new THREE.Vector2(0.001, 0.49), // top apex
      ],
      20
    )
  );
  headGeo.scale(0.95, 1.0, 1.06);

  const earGeo = trackGeo(new THREE.SphereGeometry(0.045, 10, 8));
  earGeo.scale(0.55, 1.15, 0.78);
  const noseGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.08, 8));
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.022, 10, 8));
  const browGeo = trackGeo(createBeveledPillGeometry(0.068, 0.016, 0.018, 0.006, 0.004));

  // Distinct Male & Female Sculpted Hair Caps
  const maleHairGeo = trackGeo(
    new THREE.SphereGeometry(0.222, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)
  );
  maleHairGeo.scale(0.98, 1.04, 1.08);
  const maleHairSideGeo = trackGeo(
    new THREE.CylinderGeometry(0.216, 0.195, 0.16, 16, 1, true, Math.PI * 0.55, Math.PI * 0.9)
  );

  const femaleHairCapGeo = trackGeo(
    new THREE.SphereGeometry(0.228, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)
  );
  femaleHairCapGeo.scale(1.01, 1.05, 1.1);
  const femaleBunGeo = trackGeo(new THREE.SphereGeometry(0.115, 14, 12));
  femaleBunGeo.scale(1.0, 0.92, 1.05);

  // Arms & Legs (origin at joint y = 0, pointing straight down along -Y)
  const shoulderCapGeo = trackGeo(new THREE.SphereGeometry(0.125, 14, 10));
  const upperArmGeo = trackGeo(createSculptedLimbGeometry(0.115, 0.102, 0.088, 0.58, 0.45, 14));
  const elbowCapGeo = trackGeo(new THREE.SphereGeometry(0.088, 12, 10));
  const forearmGeo = trackGeo(createSculptedLimbGeometry(0.086, 0.076, 0.062, 0.54, 0.42, 14));
  const handGeo = trackGeo(new THREE.CapsuleGeometry(0.056, 0.11, 6, 10));
  handGeo.scale(0.76, 1.0, 1.05);

  const hipCapGeo = trackGeo(new THREE.SphereGeometry(0.155, 14, 10));
  const thighGeo = trackGeo(createSculptedLimbGeometry(0.16, 0.142, 0.115, 0.86, 0.45, 16));
  const kneeCapGeo = trackGeo(new THREE.SphereGeometry(0.112, 12, 10));
  const calfGeo = trackGeo(createSculptedLimbGeometry(0.112, 0.104, 0.08, 0.84, 0.36, 16));

  // Grounded Boot / Shoe (origin at ankle y = 0; sole rests at y = -0.18)
  const bootAnkleGeo = trackGeo(new THREE.CylinderGeometry(0.082, 0.095, 0.14, 12));
  const bootUpperGeo = trackGeo(createBeveledPillGeometry(0.17, 0.12, 0.36, 0.06, 0.025));
  const bootSoleGeo = trackGeo(createBeveledPillGeometry(0.19, 0.052, 0.39, 0.065, 0.014));

  // ---- Technician Equipment Geometries ----
  const hardHatDomePts = [
    new THREE.Vector2(0.205, -0.015),
    new THREE.Vector2(0.255, -0.015),
    new THREE.Vector2(0.258, 0.008),
    new THREE.Vector2(0.232, 0.03),
    new THREE.Vector2(0.222, 0.105),
    new THREE.Vector2(0.19, 0.175),
    new THREE.Vector2(0.118, 0.224),
    new THREE.Vector2(0.001, 0.238),
  ];
  const hardHatDomeGeo = trackGeo(new THREE.LatheGeometry(hardHatDomePts, 24));
  hardHatDomeGeo.scale(0.96, 1.0, 1.08);

  const brimShape = new THREE.Shape();
  brimShape.absarc(0, 0, 0.235, -Math.PI * 0.36, Math.PI * 0.36, false);
  brimShape.quadraticCurveTo(0.29, 0.21, 0.35, 0.0);
  brimShape.quadraticCurveTo(
    0.29,
    -0.21,
    Math.cos(-Math.PI * 0.36) * 0.235,
    Math.sin(-Math.PI * 0.36) * 0.235
  );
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
  hardHatBrimGeo.rotateX(Math.PI / 2);
  hardHatBrimGeo.rotateY(-Math.PI / 2);

  const hardHatRidgeGeo = trackGeo(createBeveledPillGeometry(0.068, 0.032, 0.34, 0.024, 0.01));
  const headlampBodyGeo = trackGeo(createBeveledPillGeometry(0.092, 0.048, 0.042, 0.016, 0.008));
  const headlampLensGeo = trackGeo(new THREE.PlaneGeometry(0.066, 0.028));

  const headsetBandGeo = trackGeo(new THREE.TorusGeometry(0.225, 0.016, 8, 22, Math.PI));
  const headsetCupGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.038, 14));
  const micBoomCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.21, -0.02, 0.02),
    new THREE.Vector3(-0.2, -0.08, 0.14),
    new THREE.Vector3(-0.075, -0.1, 0.24),
  ]);
  const micBoomGeo = trackGeo(new THREE.TubeGeometry(micBoomCurve, 10, 0.008, 6, false));
  const techVisorGlassGeo = trackGeo(
    new THREE.CylinderGeometry(0.226, 0.226, 0.062, 18, 1, true, -0.58, 1.16)
  );

  const waistBeltGeo = trackGeo(new THREE.TorusGeometry(0.345, 0.036, 8, 22));
  waistBeltGeo.scale(1.06, 0.72, 1.0);
  const beltBuckleGeo = trackGeo(createBeveledPillGeometry(0.11, 0.082, 0.038, 0.016, 0.008));
  const toolPouchGeo = trackGeo(createBeveledPillGeometry(0.14, 0.18, 0.095, 0.028, 0.012));
  const radioBodyGeo = trackGeo(createBeveledPillGeometry(0.078, 0.165, 0.052, 0.016, 0.008));
  const radioAntGeo = trackGeo(new THREE.CylinderGeometry(0.006, 0.01, 0.18, 6));
  const lanyardBadgeGeo = trackGeo(createBeveledPillGeometry(0.1, 0.138, 0.018, 0.016, 0.005));

  const tabletHullGeo = trackGeo(createBeveledPillGeometry(0.46, 0.32, 0.036, 0.04, 0.01));
  const tabletScreenGeo = trackGeo(new THREE.PlaneGeometry(0.39, 0.25));
  const scannerBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.042, 0.3, 12));
  const scannerGripGeo = trackGeo(new THREE.CapsuleGeometry(0.03, 0.12, 5, 8));
  const techBeamGeo = trackGeo(new THREE.ConeGeometry(0.54, 2.1, 18, 1, true));

  // ---- Clean PBR Material Palettes ----
  const skinPalette = [0xebc09b, 0xd49b72, 0x9b6442, 0xe3b18a, 0xc0865e];
  const hairPalette = [0x1c1715, 0x3b2618, 0x563520, 0x241f1e, 0x6f4728];
  const uniformTopPalette = [
    0x1e3a5f, // Operations Navy
    0x1b4d5c, // Data-Center Teal
    0x2b394d, // Architectural Slate
    0x20473f, // Deep Pine
    0x2f3859, // Core Indigo
    0x37475e, // Steel Blue
  ];
  const pantsPalette = [0x161c26, 0x1f2836, 0x19202b];

  const skinMats = skinPalette.map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.56, metalness: 0.02 }))
  );
  const hairMats = hairPalette.map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72, metalness: 0.06 }))
  );
  const topMats = uniformTopPalette.map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.68, metalness: 0.06 }))
  );
  const pantsMats = pantsPalette.map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.76, metalness: 0.04 }))
  );
  const collarMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdbe6f2, roughness: 0.62, metalness: 0.04 })
  );
  const eyeDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.22, metalness: 0.15 })
  );
  const bootMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x13171f, roughness: 0.54, metalness: 0.18 })
  );
  const bootSoleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3a4352, roughness: 0.85, metalness: 0.04 })
  );
  const hiVisVestMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe67e0a, roughness: 0.54, metalness: 0.08 })
  );
  const hiVisReflectMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.55,
      roughness: 0.26,
      metalness: 0.4,
    })
  );
  const hardHatWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xeaf0f6,
      roughness: 0.26,
      metalness: 0.16,
      side: THREE.DoubleSide,
    })
  );
  const hardHatAmberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.28,
      metalness: 0.16,
      side: THREE.DoubleSide,
    })
  );
  const headlampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.8,
      roughness: 0.15,
    })
  );
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x161b25, roughness: 0.38, metalness: 0.65 })
  );
  const pouchFabricMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e2633, roughness: 0.82, metalness: 0.08 })
  );
  const chromeTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb2bcc9, roughness: 0.24, metalness: 0.88 })
  );
  const visorTintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
  );
  const badgeCyanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    })
  );
  const tabletGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.4,
      roughness: 0.18,
    })
  );

  const prepareSkinnedPlyBase = (rawGeo: THREE.BufferGeometry): THREE.BufferGeometry => rawGeo;

  const attachPlyTechnicianToSlot = (
    parts: ArticulatedHumanParts,
    _baseGeo: THREE.BufferGeometry,
    opts: {
      gender: 'male' | 'female';
      variantIdx: number;
      withHiVisVest: boolean;
      withTools: boolean;
      isSeated: boolean;
      seatHeight?: number;
    }
  ) => {
    const female = opts.gender === 'female';
    const skinMat = skinMats[opts.variantIdx % skinMats.length];
    const hairMat =
      hairMats[(opts.variantIdx * 2 + (female ? 1 : 0)) % hairMats.length];
    const jacketMat = topMats[opts.variantIdx % topMats.length];
    const trouserMat = pantsMats[opts.variantIdx % pantsMats.length];
    const handMat = opts.withHiVisVest ? darkMetalMat : skinMat;
    const castSh = !isSoftwareGl;

    // 1. Pelvis
    const pelvis = new THREE.Group();
    pelvis.name = 'pelvis';
    pelvis.position.set(0, STAND_PELVIS_Y, 0);
    parts.root.add(pelvis);

    const pelvisMesh = new THREE.Mesh(pelvisGeo, trouserMat);
    pelvisMesh.castShadow = castSh;
    pelvisMesh.receiveShadow = true;
    pelvis.add(pelvisMesh);

    const belt = new THREE.Mesh(waistBeltGeo, darkMetalMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.set(0, 0.14, 0.01);
    pelvis.add(belt);

    const buckle = new THREE.Mesh(beltBuckleGeo, chromeTrimMat);
    buckle.position.set(0, 0.14, 0.26);
    pelvis.add(buckle);

    if (opts.withHiVisVest) {
      for (const side of [-1, 1]) {
        const pouch = new THREE.Mesh(toolPouchGeo, pouchFabricMat);
        pouch.position.set(side * 0.36, 0.08, 0.03);
        pouch.rotation.y = side * 0.24;
        pelvis.add(pouch);
      }
    }

    // 2. Torso
    const torso = new THREE.Group();
    torso.name = 'torso';
    torso.position.set(0, 0.16, 0);
    pelvis.add(torso);

    const torsoMesh = new THREE.Mesh(female ? torsoFemaleGeo : torsoMaleGeo, jacketMat);
    torsoMesh.castShadow = castSh;
    torsoMesh.receiveShadow = true;
    torso.add(torsoMesh);

    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.rotation.x = Math.PI / 2 + 0.15;
    collar.position.set(0, 0.93, 0.02);
    torso.add(collar);

    const neck = new THREE.Mesh(neckGeo, skinMat);
    neck.position.set(0, 1.02, 0.01);
    torso.add(neck);

    if (opts.withHiVisVest) {
      const vestMesh = new THREE.Mesh(hiVisVestGeo, hiVisVestMat);
      vestMesh.castShadow = castSh;
      torso.add(vestMesh);

      for (const sy of [0.28, 0.56]) {
        const stripe = new THREE.Mesh(vestStripeGeo, hiVisReflectMat);
        stripe.rotation.x = Math.PI / 2;
        stripe.position.set(0, sy, 0.01);
        torso.add(stripe);
      }

      const radio = new THREE.Group();
      radio.position.set(-0.28, 0.72, 0.22);
      radio.add(new THREE.Mesh(radioBodyGeo, darkMetalMat));
      const ant = new THREE.Mesh(radioAntGeo, darkMetalMat);
      ant.position.set(0.02, 0.15, 0);
      radio.add(ant);
      torso.add(radio);
    }

    const badge = new THREE.Mesh(lanyardBadgeGeo, badgeCyanMat);
    badge.position.set(0.16, 0.58, 0.28);
    torso.add(badge);

    // 3. Head + Facial Detail + Hair + Gear
    const head = new THREE.Group();
    head.name = 'head';
    head.position.set(0, 1.08, 0.02);
    torso.add(head);

    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.castShadow = castSh;
    headMesh.receiveShadow = true;
    head.add(headMesh);

    const nose = new THREE.Mesh(noseGeo, skinMat);
    nose.rotation.x = Math.PI * 0.42;
    nose.position.set(0, 0.22, 0.22);
    head.add(nose);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, skinMat);
      ear.position.set(side * 0.198, 0.24, -0.01);
      head.add(ear);

      const eye = new THREE.Mesh(eyeGeo, eyeDarkMat);
      eye.position.set(side * 0.072, 0.265, 0.195);
      head.add(eye);

      const brow = new THREE.Mesh(browGeo, hairMat);
      brow.position.set(side * 0.074, 0.305, 0.205);
      brow.rotation.z = -side * 0.06;
      head.add(brow);
    }

    if (female) {
      const hCap = new THREE.Mesh(femaleHairCapGeo, hairMat);
      hCap.position.set(0, 0.27, -0.02);
      hCap.rotation.x = -0.18;
      head.add(hCap);

      const bun = new THREE.Mesh(femaleBunGeo, hairMat);
      bun.position.set(0, 0.24, -0.24);
      head.add(bun);
    } else {
      const hCap = new THREE.Mesh(maleHairGeo, hairMat);
      hCap.position.set(0, 0.28, -0.015);
      hCap.rotation.x = -0.14;
      head.add(hCap);

      const hSide = new THREE.Mesh(maleHairSideGeo, hairMat);
      hSide.position.set(0, 0.26, -0.015);
      head.add(hSide);
    }

    if (opts.withHiVisVest) {
      const hatGroup = new THREE.Group();
      hatGroup.position.set(0, 0.34, 0.0);
      hatGroup.rotation.x = -0.06;
      const hatMat = opts.variantIdx % 2 === 0 ? hardHatWhiteMat : hardHatAmberMat;

      const dome = new THREE.Mesh(hardHatDomeGeo, hatMat);
      dome.castShadow = castSh;
      hatGroup.add(dome);

      const brim = new THREE.Mesh(hardHatBrimGeo, hatMat);
      brim.position.set(0, -0.008, 0.02);
      brim.rotation.x = 0.08;
      hatGroup.add(brim);

      const ridge = new THREE.Mesh(hardHatRidgeGeo, hatMat);
      ridge.position.set(0, 0.225, 0.0);
      hatGroup.add(ridge);

      const lamp = new THREE.Mesh(headlampBodyGeo, darkMetalMat);
      lamp.position.set(0, 0.08, 0.25);
      hatGroup.add(lamp);
      const lens = new THREE.Mesh(headlampLensGeo, headlampGlowMat);
      lens.position.set(0, 0.08, 0.276);
      hatGroup.add(lens);
      head.add(hatGroup);

      const visor = new THREE.Mesh(techVisorGlassGeo, visorTintMat);
      visor.position.set(0, 0.26, 0.015);
      head.add(visor);
    } else {
      const headsetGroup = new THREE.Group();
      headsetGroup.position.set(0, 0.28, 0.0);
      const band = new THREE.Mesh(headsetBandGeo, darkMetalMat);
      band.position.set(0, 0.01, 0);
      headsetGroup.add(band);
      for (const side of [-1, 1]) {
        const cup = new THREE.Mesh(headsetCupGeo, darkMetalMat);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(side * 0.212, -0.02, 0.0);
        headsetGroup.add(cup);
      }
      headsetGroup.add(new THREE.Mesh(micBoomGeo, darkMetalMat));
      head.add(headsetGroup);

      if (opts.variantIdx % 2 === 0) {
        const visor = new THREE.Mesh(techVisorGlassGeo, visorTintMat);
        visor.position.set(0, 0.26, 0.015);
        head.add(visor);
      }
    }

    // 4. Arms (shoulder -> elbow -> hand)
    const shoulderOffsetX = female ? 0.41 : 0.46;
    const buildArm = (side: -1 | 1) => {
      const shoulder = new THREE.Group();
      shoulder.name = side < 0 ? 'shoulderL' : 'shoulderR';
      shoulder.position.set(side * shoulderOffsetX, 0.82, 0);
      torso.add(shoulder);

      const cap = new THREE.Mesh(shoulderCapGeo, jacketMat);
      cap.castShadow = castSh;
      shoulder.add(cap);

      const upper = new THREE.Mesh(upperArmGeo, jacketMat);
      upper.castShadow = castSh;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.name = side < 0 ? 'elbowL' : 'elbowR';
      elbow.position.set(0, -0.58, 0);
      shoulder.add(elbow);

      const eCap = new THREE.Mesh(elbowCapGeo, jacketMat);
      elbow.add(eCap);

      const lower = new THREE.Mesh(
        forearmGeo,
        opts.withHiVisVest ? jacketMat : skinMat
      );
      lower.castShadow = castSh;
      elbow.add(lower);

      const hand = new THREE.Mesh(handGeo, handMat);
      hand.position.set(0, -0.58, 0.01);
      elbow.add(hand);

      return { shoulder, elbow };
    };

    const armL = buildArm(-1);
    const armR = buildArm(1);

    // 5. Legs (hip -> knee -> grounded boot)
    const hipOffsetX = female ? 0.175 : 0.195;
    const buildLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.name = side < 0 ? 'hipL' : 'hipR';
      hip.position.set(side * hipOffsetX, -0.06, 0);
      pelvis.add(hip);

      const hCap = new THREE.Mesh(hipCapGeo, trouserMat);
      hip.add(hCap);

      const thigh = new THREE.Mesh(thighGeo, trouserMat);
      thigh.castShadow = castSh;
      thigh.receiveShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.name = side < 0 ? 'kneeL' : 'kneeR';
      knee.position.set(0, -0.86, 0);
      hip.add(knee);

      const kCap = new THREE.Mesh(kneeCapGeo, opts.withHiVisVest ? darkMetalMat : trouserMat);
      knee.add(kCap);

      const calf = new THREE.Mesh(calfGeo, trouserMat);
      calf.castShadow = castSh;
      calf.receiveShadow = true;
      knee.add(calf);

      // Boot at ankle (y = -0.84; sole bottom reaches -1.02 -> standing world Y = 1.94 - 0.06 - 0.86 - 1.02 = 0.00!)
      const boot = new THREE.Group();
      boot.position.set(0, -0.84, 0);
      const ankle = new THREE.Mesh(bootAnkleGeo, bootMat);
      ankle.position.set(0, -0.05, 0);
      boot.add(ankle);
      const upper = new THREE.Mesh(bootUpperGeo, bootMat);
      upper.position.set(0, -0.105, 0.085);
      boot.add(upper);
      const sole = new THREE.Mesh(bootSoleGeo, bootSoleMat);
      sole.position.set(0, -0.156, 0.085);
      boot.add(sole);
      knee.add(boot);

      return { hip, knee };
    };

    const legL = buildLeg(-1);
    const legR = buildLeg(1);

    // 6. Field Technician Diagnostic Tablet + Rack Scanner
    if (opts.withTools) {
      const tablet = new THREE.Group();
      tablet.position.set(0.06, -0.58, 0.14);
      tablet.rotation.set(-0.62, 0.25, -0.1);
      tablet.add(new THREE.Mesh(tabletHullGeo, darkMetalMat));
      const tScr = new THREE.Mesh(tabletScreenGeo, tabletGlowMat);
      tScr.position.z = 0.021;
      tablet.add(tScr);
      armL.elbow.add(tablet);

      const scannerGroup = new THREE.Group();
      scannerGroup.position.set(0, -0.6, 0.08);
      scannerGroup.rotation.set(0.32, 0, 0);
      const barrel = new THREE.Mesh(scannerBarrelGeo, darkMetalMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.z = 0.08;
      scannerGroup.add(barrel);
      const grip = new THREE.Mesh(scannerGripGeo, hiVisVestMat);
      grip.position.set(0, -0.07, -0.02);
      grip.rotation.x = -0.22;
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
      scanBeam.position.set(0, 0, 1.25);
      scannerGroup.add(scanBeam);
      armR.elbow.add(scannerGroup);

      parts.scanBeam = scanBeam;
      parts.scanBeamMat = scanBeamMat;
    }

    // Subtle gender height refinement (grounded at y = 0!)
    const scaleH = female ? 0.95 : 1.0;
    const scaleW = female ? 0.94 : 1.0;
    parts.root.scale.set(scaleW, scaleH, scaleH);

    // Bind parts
    parts.pelvis = pelvis;
    parts.torso = torso;
    parts.head = head;
    parts.shoulderL = armL.shoulder;
    parts.elbowL = armL.elbow;
    parts.shoulderR = armR.shoulder;
    parts.elbowR = armR.elbow;
    parts.hipL = legL.hip;
    parts.kneeL = legL.knee;
    parts.hipR = legR.hip;
    parts.kneeR = legR.knee;
    parts.pelvisBaseY = STAND_PELVIS_Y;
    parts.withTools = opts.withTools;
    parts.ready = true;

    // Immediate clean resting pose
    if (opts.isSeated) {
      const seatY = opts.seatHeight ?? 1.2;
      // Place pelvis right on the chair cushion so thighs lie horizontally and boots rest near the floor
      parts.pelvis.position.set(0, seatY / scaleH + 0.14, -0.04);
      parts.torso.rotation.set(0.07, 0, 0);

      parts.hipL.rotation.set(-1.48, 0.05, 0);
      parts.kneeL.rotation.set(1.48, 0, 0);
      parts.hipR.rotation.set(-1.48, -0.05, 0);
      parts.kneeR.rotation.set(1.48, 0, 0);

      parts.shoulderL.rotation.set(-0.52, 0.14, 0.08);
      parts.elbowL.rotation.set(-1.02, 0.12, 0);
      parts.shoulderR.rotation.set(-0.52, -0.14, -0.08);
      parts.elbowR.rotation.set(-1.02, -0.12, 0);
    } else {
      parts.shoulderL.rotation.set(opts.withTools ? -0.44 : 0, opts.withTools ? 0.14 : 0, 0.06);
      parts.elbowL.rotation.set(opts.withTools ? -0.96 : -0.14, 0, 0);
      parts.shoulderR.rotation.set(0, 0, -0.06);
      parts.elbowR.rotation.set(-0.14, 0, 0);
    }
  };

  const createHumanActorSlot = (): ArticulatedHumanParts => {
    const root = new THREE.Group();
    const shadow = new THREE.Mesh(humanShadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.022;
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
      pelvisBaseY: STAND_PELVIS_Y,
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
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  // STRIDER-MK4 Industrial Twin-Tracked Autonomous Inspection Rover palette
  const roverCeramicMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdce4ee, roughness: 0.28, metalness: 0.24 })
  );
  const roverArmorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x161c26, roughness: 0.38, metalness: 0.74 })
  );
  const roverSlateMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x263040, roughness: 0.42, metalness: 0.64 })
  );
  const roverTitaniumMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb6c1ce, roughness: 0.22, metalness: 0.88 })
  );
  const roverAccentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.34, metalness: 0.3 })
  );
  const roverVisorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x050912, roughness: 0.08, metalness: 0.92 })
  );
  const roverTrackRubberMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x12161e, roughness: 0.88, metalness: 0.08 })
  );
  const roverHeadlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.9,
      roughness: 0.14,
    })
  );
  const roverCoreGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.75,
      roughness: 0.16,
    })
  );

  // 1. Twin Continuous-Track Bogie Pods (extruded angled tank-tread silhouette!)
  const createTrackPodGeo = (w: number) => {
    const s = new THREE.Shape();
    s.moveTo(-0.78, -0.26);
    s.lineTo(0.78, -0.26);
    s.lineTo(1.02, 0.02);
    s.lineTo(0.84, 0.28);
    s.lineTo(-0.84, 0.28);
    s.lineTo(-1.02, 0.02);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, {
      depth: w,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 2,
    });
    g.center();
    g.rotateY(Math.PI / 2); // align length along Z, thickness along X
    return g;
  };
  const trackBeltGeo = trackGeo(createTrackPodGeo(0.32));
  const trackArmorPlateGeo = trackGeo(createTrackPodGeo(0.08));
  trackArmorPlateGeo.scale(1.0, 0.78, 0.86);

  // Drive sprockets / road wheels (3 per track bogie = 6 spinning sprockets!)
  const sprocketDrumGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.38, 12));
  sprocketDrumGeo.rotateZ(Math.PI / 2);
  const sprocketHubGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 8));
  sprocketHubGeo.rotateZ(Math.PI / 2);
  const sprocketRingGeo = trackGeo(new THREE.TorusGeometry(0.14, 0.02, 6, 14));
  sprocketRingGeo.rotateY(Math.PI / 2);

  // Wishbone suspension arms + skid plate
  const suspStrutGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.062, 0.56, 8));
  suspStrutGeo.rotateZ(Math.PI / 2);
  const skidPlateGeo = trackGeo(createBeveledPillGeometry(1.18, 0.16, 1.56, 0.14, 0.03));

  // 2. Angular Chamfered Rover Carapace Hull (distinct sloped stealth-industrial profile!)
  const hullSideShape = new THREE.Shape();
  hullSideShape.moveTo(-0.98, 0.0);
  hullSideShape.lineTo(0.96, 0.0);
  hullSideShape.lineTo(1.14, 0.26);
  hullSideShape.lineTo(0.86, 0.56);
  hullSideShape.lineTo(-0.78, 0.62);
  hullSideShape.lineTo(-1.08, 0.34);
  hullSideShape.closePath();
  const roverCarapaceGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullSideShape, {
      depth: 1.24,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    })
  );
  roverCarapaceGeo.center();
  roverCarapaceGeo.rotateY(Math.PI / 2);

  const roverLowerBellyGeo = trackGeo(createBeveledPillGeometry(1.36, 0.3, 1.88, 0.18, 0.04));
  const roverTopDeckGeo = trackGeo(createBeveledPillGeometry(1.06, 0.1, 1.44, 0.14, 0.025));
  const roverAccentBandGeo = trackGeo(createBeveledPillGeometry(1.38, 0.11, 0.42, 0.04, 0.015));
  const roverFlankLedGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.06, 1.22));
  const roverHeadlightBarGeo = trackGeo(createBeveledPillGeometry(0.84, 0.09, 0.08, 0.03, 0.015));
  const roverRearFinGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.28, 0.26));
  const roverBumperBarGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 1.44, 10));
  roverBumperBarGeo.rotateZ(Math.PI / 2);

  // 3. Compact Telescoping Hex-Lift Column (mast) + Armored Gimbal Sensor Turret (upperBody)
  const liftCollarGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.54, 0.18, 6));
  const liftHexColumnGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.3, 0.72, 6));
  const liftRamGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.062, 0.7, 8));

  const turretCoreGeo = trackGeo(createBeveledPillGeometry(0.88, 0.48, 0.92, 0.12, 0.035));
  const turretSidePodGeo = trackGeo(createBeveledPillGeometry(0.24, 0.36, 0.66, 0.08, 0.025));
  const turretCoreRingGeo = trackGeo(new THREE.TorusGeometry(0.15, 0.028, 8, 20));
  const turretCoreDiscGeo = trackGeo(new THREE.CircleGeometry(0.12, 16));

  // 4. Sleek Angular Wedge Optical Head (twin-lens stereo camera + 360° solid-state LiDAR ring)
  const headWedgeShape = new THREE.Shape();
  headWedgeShape.moveTo(-0.42, -0.18);
  headWedgeShape.lineTo(0.46, -0.14);
  headWedgeShape.lineTo(0.52, 0.06);
  headWedgeShape.lineTo(0.32, 0.24);
  headWedgeShape.lineTo(-0.36, 0.22);
  headWedgeShape.closePath();
  const headWedgeGeo = trackGeo(
    new THREE.ExtrudeGeometry(headWedgeShape, {
      depth: 0.74,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.04,
      bevelSegments: 2,
    })
  );
  headWedgeGeo.center();
  headWedgeGeo.rotateY(Math.PI / 2);

  const headVisorGeo = trackGeo(createBeveledPillGeometry(0.68, 0.2, 0.12, 0.06, 0.015));
  const headOpticRingGeo = trackGeo(new THREE.TorusGeometry(0.072, 0.016, 8, 16));
  const headOpticLensGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.05, 14));
  headOpticLensGeo.rotateX(Math.PI / 2);
  const headIrLensGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 12));
  headIrLensGeo.rotateX(Math.PI / 2);
  const headAntennaGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.02, 0.42, 8));

  // 360° Solid-State LiDAR Puck
  const lidarBaseGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.25, 0.08, 16));
  const lidarBandGeo = trackGeo(new THREE.CylinderGeometry(0.205, 0.205, 0.11, 16));
  const lidarCapGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.06, 16));
  const lidarEmitterGeo = trackGeo(new THREE.BoxGeometry(0.43, 0.045, 0.06));

  // 5. Compact Precision Side-Mounted Articulated Probe Arms (NOT human limbs!)
  const servoTurretGeo = trackGeo(new THREE.CylinderGeometry(0.135, 0.15, 0.2, 12));
  servoTurretGeo.rotateZ(Math.PI / 2);
  const servoGlowRingGeo = trackGeo(new THREE.TorusGeometry(0.135, 0.018, 8, 16));
  servoGlowRingGeo.rotateY(Math.PI / 2);
  const boomUpperGeo = trackGeo(createBeveledPillGeometry(0.12, 0.62, 0.14, 0.04, 0.015));
  boomUpperGeo.translate(0, -0.28, 0);
  const boomPistonGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.5, 8));
  boomPistonGeo.translate(0, -0.28, 0);
  const elbowJointGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.18, 12));
  elbowJointGeo.rotateZ(Math.PI / 2);
  const boomLowerGeo = trackGeo(createBeveledPillGeometry(0.095, 0.58, 0.11, 0.035, 0.012));
  boomLowerGeo.translate(0, -0.27, 0);
  const probeNozzleGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.064, 0.16, 10));
  const probeTipGlowGeo = trackGeo(new THREE.SphereGeometry(0.038, 10, 8));
  const caliperProngGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.16, 0.045));

  const scanFanGeo = trackGeo(new THREE.ConeGeometry(1.05, 2.5, 18, 1, true));
  const roverShadowGeo = trackGeo(new THREE.PlaneGeometry(3.4, 3.6));

  const createRobotRig = (name: string, scale = 1.0): SculptedRobotParts => {
    const root = new THREE.Group();
    root.name = name;
    if (scale !== 1.0) {
      root.scale.setScalar(scale);
    }

    const shadow = new THREE.Mesh(roverShadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.022;
    root.add(shadow);

    const eyeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.95,
        roughness: 0.14,
      })
    );

    // ---- A. Twin Armored Continuous-Track Bogies ----
    const wheels: THREE.Object3D[] = [];
    for (const side of [-1, 1]) {
      const podX = side * 0.88;
      const trackPod = new THREE.Group();
      trackPod.position.set(podX, 0.30, 0);

      const belt = new THREE.Mesh(trackBeltGeo, roverTrackRubberMat);
      belt.castShadow = !isSoftwareGl;
      belt.receiveShadow = true;
      trackPod.add(belt);

      const outerArmor = new THREE.Mesh(trackArmorPlateGeo, roverArmorMat);
      outerArmor.position.x = side * 0.18;
      trackPod.add(outerArmor);

      const accentRail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.045, 0.075, 1.38)),
        roverAccentMat
      );
      accentRail.position.set(side * 0.23, 0.16, 0);
      trackPod.add(accentRail);

      // 3 Spinning Drive Sprockets per side (front, center idler, rear drive)
      for (const sz of [-0.66, 0.0, 0.66]) {
        const spGroup = new THREE.Group();
        spGroup.position.set(0, -0.02, sz);
        spGroup.add(new THREE.Mesh(sprocketDrumGeo, roverSlateMat));
        spGroup.add(new THREE.Mesh(sprocketHubGeo, roverTitaniumMat));
        const glow = new THREE.Mesh(sprocketRingGeo, eyeMat);
        glow.position.x = side * 0.22;
        spGroup.add(glow);
        trackPod.add(spGroup);
        wheels.push(spGroup);
      }

      // Twin suspension struts bridging track pod to central chassis
      for (const sz of [-0.46, 0.46]) {
        const strut = new THREE.Mesh(suspStrutGeo, roverTitaniumMat);
        strut.position.set(side * 0.54, 0.42, sz);
        strut.rotation.z = side * 0.24;
        root.add(strut);
      }

      root.add(trackPod);
    }

    // ---- B. Low-Profile Chamfered Stealth Carapace Hull ----
    const skid = new THREE.Mesh(skidPlateGeo, roverTitaniumMat);
    skid.position.set(0, 0.28, 0);
    root.add(skid);

    const belly = new THREE.Mesh(roverLowerBellyGeo, roverArmorMat);
    belly.position.set(0, 0.48, 0);
    belly.castShadow = !isSoftwareGl;
    belly.receiveShadow = true;
    root.add(belly);

    const carapace = new THREE.Mesh(roverCarapaceGeo, roverCeramicMat);
    carapace.position.set(0, 0.78, 0.04);
    carapace.castShadow = !isSoftwareGl;
    carapace.receiveShadow = true;
    root.add(carapace);

    const topDeck = new THREE.Mesh(roverTopDeckGeo, roverSlateMat);
    topDeck.position.set(0, 1.07, -0.04);
    root.add(topDeck);

    const liveryBand = new THREE.Mesh(roverAccentBandGeo, roverAccentMat);
    liveryBand.position.set(0, 0.76, 0.28);
    root.add(liveryBand);

    // Flank diagnostic light bars + front LED headlight bar + front tubular guard bumper
    for (const side of [-1, 1]) {
      const flankLed = new THREE.Mesh(roverFlankLedGeo, eyeMat);
      flankLed.position.set(side * 0.69, 0.56, 0.02);
      root.add(flankLed);
    }

    const headlight = new THREE.Mesh(roverHeadlightBarGeo, roverHeadlightMat);
    headlight.position.set(0, 0.68, 1.08);
    root.add(headlight);

    const frontBumper = new THREE.Mesh(roverBumperBarGeo, roverTitaniumMat);
    frontBumper.position.set(0, 0.42, 1.06);
    root.add(frontBumper);

    // Rear heat-dissipation cooling radiator fins
    for (let f = -2; f <= 2; f++) {
      const fin = new THREE.Mesh(roverRearFinGeo, roverTitaniumMat);
      fin.position.set(f * 0.2, 0.78, -1.04);
      root.add(fin);
    }

    const liftCollar = new THREE.Mesh(liftCollarGeo, roverTitaniumMat);
    liftCollar.position.set(0, 1.14, -0.06);
    root.add(liftCollar);

    // ---- C. Telescoping Hex-Column Lift (mast) + Compact Gimbal Turret (upperBody) ----
    const mast = new THREE.Group();
    mast.position.set(0, 0.94, -0.06);
    const hexCol = new THREE.Mesh(liftHexColumnGeo, roverArmorMat);
    hexCol.position.y = 0.26;
    mast.add(hexCol);

    for (const rx of [-0.24, 0.24]) {
      const ram = new THREE.Mesh(liftRamGeo, roverTitaniumMat);
      ram.position.set(rx, 0.26, -0.04);
      mast.add(ram);
    }
    root.add(mast);

    const upperBody = new THREE.Group();
    upperBody.position.set(0, 0.66, 0);
    mast.add(upperBody);

    const turretBody = new THREE.Mesh(turretCoreGeo, roverArmorMat);
    turretBody.position.set(0, 0.22, 0);
    turretBody.castShadow = !isSoftwareGl;
    upperBody.add(turretBody);

    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(turretSidePodGeo, roverCeramicMat);
      pod.position.set(side * 0.54, 0.24, -0.04);
      pod.castShadow = !isSoftwareGl;
      upperBody.add(pod);
    }

    const coreRing = new THREE.Mesh(turretCoreRingGeo, roverTitaniumMat);
    coreRing.position.set(0, 0.22, 0.47);
    upperBody.add(coreRing);

    const coreDisc = new THREE.Mesh(turretCoreDiscGeo, roverCoreGlowMat);
    coreDisc.position.set(0, 0.22, 0.48);
    upperBody.add(coreDisc);

    // ---- D. Sleek Angular Wedge Sensor Head + 360° Solid-State LiDAR Puck ----
    const head = new THREE.Group();
    head.position.set(0, 0.68, 0.08);
    upperBody.add(head);

    const headHull = new THREE.Mesh(headWedgeGeo, roverCeramicMat);
    headHull.castShadow = !isSoftwareGl;
    head.add(headHull);

    const visor = new THREE.Mesh(headVisorGeo, roverVisorMat);
    visor.position.set(0, 0.01, 0.42);
    head.add(visor);

    // Twin stereo camera optics + central infrared thermal sensor
    for (const ex of [-0.19, 0.19]) {
      const lens = new THREE.Mesh(headOpticLensGeo, eyeMat);
      lens.position.set(ex, 0.01, 0.48);
      head.add(lens);
      const ring = new THREE.Mesh(headOpticRingGeo, roverTitaniumMat);
      ring.position.set(ex, 0.01, 0.50);
      head.add(ring);
    }
    const irLens = new THREE.Mesh(headIrLensGeo, roverAccentMat);
    irLens.position.set(0, 0.01, 0.48);
    head.add(irLens);

    for (const ax of [-0.34, 0.34]) {
      const ant = new THREE.Mesh(headAntennaGeo, roverTitaniumMat);
      ant.position.set(ax, 0.36, -0.24);
      ant.rotation.x = -0.18;
      head.add(ant);
    }

    const lidar = new THREE.Group();
    lidar.position.set(0, 0.29, -0.02);
    lidar.add(new THREE.Mesh(lidarBaseGeo, roverArmorMat));
    const lBand = new THREE.Mesh(lidarBandGeo, roverVisorMat);
    lBand.position.y = 0.08;
    lidar.add(lBand);
    const lEmit = new THREE.Mesh(lidarEmitterGeo, eyeMat);
    lEmit.position.y = 0.08;
    lidar.add(lEmit);
    const lCap = new THREE.Mesh(lidarCapGeo, roverTitaniumMat);
    lCap.position.y = 0.16;
    lidar.add(lCap);
    head.add(lidar);

    // ---- E. Twin Compact Precision Multi-Joint Robotic Manipulator Probes ----
    const buildProbeArm = (side: -1 | 1) => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.72, 0.26, 0.08);
      upperBody.add(arm);

      arm.add(new THREE.Mesh(servoTurretGeo, roverSlateMat));
      const sRing = new THREE.Mesh(servoGlowRingGeo, eyeMat);
      sRing.position.x = side * 0.11;
      arm.add(sRing);

      const uBoom = new THREE.Mesh(boomUpperGeo, roverArmorMat);
      uBoom.castShadow = !isSoftwareGl;
      arm.add(uBoom);

      const piston = new THREE.Mesh(boomPistonGeo, roverTitaniumMat);
      piston.position.set(side * 0.075, 0, -0.05);
      arm.add(piston);

      const forearm = new THREE.Group();
      forearm.position.set(0, -0.58, 0);
      arm.add(forearm);

      forearm.add(new THREE.Mesh(elbowJointGeo, roverTitaniumMat));
      const lBoom = new THREE.Mesh(boomLowerGeo, roverCeramicMat);
      forearm.add(lBoom);

      // Precision optical diagnostic tip + dual micro-caliper prongs
      const nozzle = new THREE.Mesh(probeNozzleGeo, roverArmorMat);
      nozzle.position.set(0, -0.58, 0);
      forearm.add(nozzle);

      const tipGlow = new THREE.Mesh(probeTipGlowGeo, eyeMat);
      tipGlow.position.set(0, -0.68, 0);
      forearm.add(tipGlow);

      for (const cx of [-0.045, 0.045]) {
        const prong = new THREE.Mesh(caliperProngGeo, roverTitaniumMat);
        prong.position.set(cx, -0.71, 0);
        forearm.add(prong);
      }

      return { arm, forearm };
    };

    const leftBotArm = buildProbeArm(-1);
    const rightBotArm = buildProbeArm(1);

    // Sleek tucked patrol pose on first frame
    leftBotArm.arm.rotation.set(0.52, 0, 0.14);
    leftBotArm.forearm.rotation.set(-1.35, 0, 0);
    rightBotArm.arm.rotation.set(0.52, 0, -0.14);
    rightBotArm.forearm.rotation.set(-1.35, 0, 0);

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
    const scanFan = new THREE.Mesh(scanFanGeo, scanFanMat);
    scanFan.rotation.x = -Math.PI / 2;
    scanFan.scale.set(1.35, 1.0, 0.12);
    scanFan.position.set(0, 0.68, 1.75);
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
 * Builds calm, studio-sculpted Main Hall crew (3 seated NOC operators + 2 patrolling
 * engineers + 2 precision maintenance robots — uncluttered, non-overlapping lanes).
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

  const { createHumanActorSlot, attachPlyTechnicianToSlot } = createPlyTechnicianKit(
    trackGeo,
    trackMat,
    contactShadowTex,
    isSoftwareGl
  );

  const dummyGeo = new THREE.BufferGeometry();

  // 1. Full Main Hall NOC Crew: all 6 seated operators occupying every single workstation
  const seatedOperators: SeatedOperatorActor[] = seatAnchors.map((anchor, idx) => {
    const parts = createHumanActorSlot();
    parts.root.position.copy(anchor.position);
    parts.root.rotation.y = anchor.facingY;
    attachPlyTechnicianToSlot(parts, dummyGeo, {
      gender: anchor.gender,
      variantIdx: idx,
      withHiVisVest: false,
      withTools: false,
      isSeated: true,
      seatHeight: 1.0,
    });
    group.add(parts.root);
    return {
      parts,
      phase: idx * 1.73,
      baseFacingY: anchor.facingY,
    };
  });

  // 2. Calm Roaming Floor Engineers: 2 opposite-side patrolling technicians (zero crowding!)
  const roamingEngineers: RoamingEngineerActor[] = [];
  const roamingSpecs: Array<{ gender: 'male' | 'female'; startFrac: number; laneOffset: number }> = [
    { gender: 'female', startFrac: 0.12, laneOffset: 2.38 },
    { gender: 'male', startFrac: 0.62, laneOffset: 2.52 },
  ];

  roamingSpecs.forEach((spec, idx) => {
    const parts = createHumanActorSlot();
    const initAngle = spec.startFrac * Math.PI * 2;
    const walkR = ringRadius + spec.laneOffset;
    parts.root.position.set(Math.cos(initAngle) * walkR, 0, Math.sin(initAngle) * walkR);
    attachPlyTechnicianToSlot(parts, dummyGeo, {
      gender: spec.gender,
      variantIdx: idx + 3,
      withHiVisVest: true,
      withTools: true,
      isSeated: false,
    });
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
      state: idx === 0 ? 'inspecting' : 'walking',
      stateTimer: 5.5 + idx * 2.2,
      walkCycle: idx * 2.1,
      facingY: Math.atan2(-Math.sin(initAngle), Math.cos(initAngle)),
      speed: 0.135,
    });
  });

  // 3. Two Precision Maintenance Robots (1 outer node-ring patrol, 1 inner core-router patrol)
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
    const rig = createRobotRig(`maintenance_robot_${code}`, 0.94);
    const startR = zone === 'inner' ? 5.85 : ringRadius + 3.9;
    rig.root.position.set(Math.cos(initAngle) * startR, 0, Math.sin(initAngle) * startR);
    const initFacing = Math.atan2(-Math.sin(initAngle), Math.cos(initAngle));
    rig.root.rotation.y = initFacing;
    group.add(rig.root);

    return {
      code,
      ...rig,
      zone,
      angle: initAngle,
      radius: startR,
      targetAngle: initAngle + 0.9,
      targetNodeIdx: 0,
      targetLabel: zone === 'inner' ? 'CORE ROUTER' : 'ND-00',
      state: 'patrol',
      stateTimer: 2.2 + phase,
      facingY: initFacing,
      currentSpeed: 0,
      battery: 88 + ((phase * 5) % 10),
      phase,
    };
  };

  const robots: MaintenanceRobotActor[] = [
    buildMaintenanceRobot('BOT-01', 'outer', 0.45, 0.5),
    buildMaintenanceRobot('BOT-02', 'inner', Math.PI + 0.85, 1.9),
  ];

  const syncRingTopology = (nextAngles: number[], nextRadius: number) => {
    nodeAngles = [...nextAngles];
    ringRadius = nextRadius;
    roamingEngineers.forEach((eng, idx) => {
      if (nodeAngles.length > 0) {
        eng.targetNodeIdx = (idx * 3) % nodeAngles.length;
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
      let score = Math.random() * 20;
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

  const update = (
    dt: number,
    elapsed: number,
    nodes: ServerNodeState[],
    coreLoad: number,
    spikeActive: boolean
  ) => {
    // 1. Seated NOC Operators
    for (let i = 0; i < seatedOperators.length; i++) {
      const op = seatedOperators[i];
      animateSeatedHumanPose(op.parts, dt, elapsed, op.phase, spikeActive);
    }

    // 2. Calm Patrolling Floor Engineers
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
        // Smooth deceleration as technician nears destination
        const slowFactor = THREE.MathUtils.clamp(Math.abs(diff) / 0.18, 0.35, 1.0);
        const step = Math.min(Math.abs(diff), eng.speed * slowFactor * dt);
        eng.angle += dir * step;

        const px = Math.cos(eng.angle) * walkR;
        const pz = Math.sin(eng.angle) * walkR;
        p.root.position.set(px, 0, pz);

        const tangentX = -Math.sin(eng.angle) * dir;
        const tangentZ = Math.cos(eng.angle) * dir;
        eng.facingY = dampAngle(eng.facingY, Math.atan2(tangentX, tangentZ), 6.0, dt);
        p.root.rotation.y = eng.facingY;

        // Ground-locked stride cadence matched to exact 3.72-unit leg length (zero foot skating!)
        const linearDist = step * walkR;
        eng.walkCycle += linearDist * 1.48;
        animateWalkingHumanPose(p, dt, eng.walkCycle);

        if (Math.abs(diff) < 0.025) {
          eng.state = 'inspecting';
          eng.stateTimer = 7.0 + i * 2.2;
        }
      } else {
        const px = Math.cos(eng.angle) * walkR;
        const pz = Math.sin(eng.angle) * walkR;
        p.root.position.set(px, 0, pz);

        const inwardFacing = Math.atan2(-Math.cos(eng.angle), -Math.sin(eng.angle));
        eng.facingY = dampAngle(eng.facingY, inwardFacing, 5.2, dt);
        p.root.rotation.y = eng.facingY;

        const targetNode = nodes[eng.targetNodeIdx];
        const isWarn = Boolean(targetNode && (!targetNode.online || targetNode.load > 75));
        animateInspectingHumanPose(
          p,
          dt,
          elapsed,
          i * 2.3,
          isWarn ? 0xf59e0b : 0x38bdf8
        );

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

    // 3. Maintenance Robots — 100% smoothly damped joints, smooth velocity & accurate wheel spin!
    const botOccupied = new Set<number>();
    for (let i = 0; i < robots.length; i++) {
      if (robots[i].zone === 'outer') botOccupied.add(robots[i].targetNodeIdx);
    }

    for (let i = 0; i < robots.length; i++) {
      const bot = robots[i];
      const t = elapsed + bot.phase;

      bot.lidar.rotation.y += dt * 3.0;
      bot.battery = 86 + Math.sin(elapsed * 0.03 + bot.phase) * 10;

      const desiredBaseR =
        bot.zone === 'inner'
          ? 5.85
          : bot.state === 'service'
            ? ringRadius + 3.45
            : ringRadius + 4.15;
      bot.radius = THREE.MathUtils.damp(bot.radius, desiredBaseR, 2.8, dt);

      if (bot.state === 'patrol') {
        const diff = normalizeAngleDelta(bot.angle, bot.targetAngle);
        const dir = diff >= 0 ? 1 : -1;
        const maxAngSpeed = bot.zone === 'inner' ? 0.24 : 0.16;
        const targetSpeed =
          maxAngSpeed * THREE.MathUtils.clamp(Math.abs(diff) / 0.25, 0.22, 1.0);
        bot.currentSpeed = THREE.MathUtils.damp(bot.currentSpeed, targetSpeed, 4.5, dt);

        const step = Math.min(Math.abs(diff), bot.currentSpeed * dt);
        bot.angle += dir * step;

        const linearDist = step * bot.radius;
        for (let w = 0; w < bot.wheels.length; w++) {
          bot.wheels[w].rotation.x += linearDist / 0.22;
        }

        bot.root.position.set(
          Math.cos(bot.angle) * bot.radius,
          0,
          Math.sin(bot.angle) * bot.radius
        );

        const tx = -Math.sin(bot.angle) * dir;
        const tz = Math.cos(bot.angle) * dir;
        bot.facingY = dampAngle(bot.facingY, Math.atan2(tx, tz), 5.5, dt);
        bot.root.rotation.y = bot.facingY;

        bot.mast.position.y = THREE.MathUtils.damp(bot.mast.position.y, 0.94, 4.0, dt);
        dampRot(bot.upperBody, 0.02, 0, 0, 5.0, dt);
        dampRot(bot.head, 0, Math.sin(t * 1.1) * 0.28, 0, 5.0, dt);

        // Smoothly tucked probe arms during rover transit
        dampRot(bot.armL, 0.52, 0, 0.14, 6.0, dt);
        dampRot(bot.forearmL, -1.35, 0, 0, 6.0, dt);
        dampRot(bot.armR, 0.52, 0, -0.14, 6.0, dt);
        dampRot(bot.forearmR, -1.35, 0, 0, 6.0, dt);

        bot.eyeMat.color.setHex(0x38bdf8);
        bot.eyeMat.emissive.setHex(0x38bdf8);
        bot.scanFanMat.opacity = THREE.MathUtils.damp(bot.scanFanMat.opacity, 0, 7, dt);

        if (Math.abs(diff) < 0.025) {
          bot.state = 'service';
          bot.currentSpeed = 0;
          bot.stateTimer = 5.5 + i * 2.0;
        }
      } else {
        bot.currentSpeed = THREE.MathUtils.damp(bot.currentSpeed, 0, 6.0, dt);
        bot.root.position.set(
          Math.cos(bot.angle) * bot.radius,
          0,
          Math.sin(bot.angle) * bot.radius
        );

        const inwardFacing = Math.atan2(-Math.cos(bot.angle), -Math.sin(bot.angle));
        bot.facingY = dampAngle(bot.facingY, inwardFacing, 5.0, dt);
        bot.root.rotation.y = bot.facingY;

        const targetMastY = 1.08 + (Math.sin(t * 0.85) * 0.5 + 0.5) * 0.34;
        bot.mast.position.y = THREE.MathUtils.damp(bot.mast.position.y, targetMastY, 3.6, dt);

        dampRot(bot.upperBody, 0, Math.sin(t * 0.95) * 0.16, 0, 4.5, dt);
        dampRot(bot.head, -0.1 + Math.sin(t * 1.0) * 0.1, Math.sin(t * 1.6) * 0.22, 0, 5.0, dt);

        // Unfolded precision optical probe arms scanning rack
        dampRot(bot.armL, -1.08 + Math.sin(t * 2.1) * 0.12, 0.18, 0.12, 5.5, dt);
        dampRot(bot.forearmL, -0.42 + Math.cos(t * 2.8) * 0.14, 0, 0, 5.5, dt);
        dampRot(bot.armR, -1.08 + Math.cos(t * 1.9) * 0.12, -0.18, -0.12, 5.5, dt);
        dampRot(bot.forearmR, -0.42 + Math.sin(t * 3.1) * 0.14, 0, 0, 5.5, dt);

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
          0.16 + Math.sin(t * 5.5) * 0.03,
          6.5,
          dt
        );
        bot.scanFan.rotation.x = THREE.MathUtils.damp(
          bot.scanFan.rotation.x,
          -Math.PI / 2 + Math.sin(t * 2.0) * 0.24,
          6.0,
          dt
        );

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
    dummyGeo.dispose();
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
