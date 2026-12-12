import * as THREE from 'three';
import { BunkerTextureSet } from './bunkerTextures';

export const BUNKER_RADIUS = 26.0;
export const BUNKER_CEILING_Y = 16.4;
export const NODE_RING_RADIUS = 9.4;

/**
 * Which octagon wall carries the MAIN OFFICE portal (south-west diagonal).
 * Sides 2/4/6 hold the giant curved NOC video walls, side 1 the switchboard corner and
 * side 3 sits behind the FPP spawn, so side 5 is the only free wall.
 *
 * These are duplicated (not imported) from mainOfficeLayout.ts on purpose:
 * mainOfficeLayout imports BUNKER_RADIUS from this file, so importing back would create
 * an import cycle. mainOfficeLayout.test.ts asserts the two definitions stay in sync.
 */
export const OFFICE_SIDE_INDEX = 5;
export const OFFICE_PORTAL_HALF_W = 3.55;
export const OFFICE_PORTAL_HEIGHT = 7.0;

export function computeNodeRingRadius(nodeCount: number): number {
  if (nodeCount <= 7) return 8.8;
  return Math.min(13.6, Math.max(9.2, (nodeCount * 2.55) / (2 * Math.PI) + 5.6));
}

export function computePortsPerNode(nodeCount: number): number {
  if (nodeCount <= 8) return 10;
  if (nodeCount <= 12) return 8;
  return 6;
}

interface ExhaustTurbine {
  rotor: THREE.Object3D;
  rgbRingMat: THREE.MeshStandardMaterial;
  currentSpeed: number;
  dir: number;
}

export interface BunkerEnvironmentRig {
  group: THREE.Group;
  exhaustFans: THREE.Object3D[];
  ceilingHubAnchors: THREE.Vector3[];
  ceilingOuterAnchors: THREE.Vector3[];
  /** Interactive 3D corner wall breaker switchboard to turn room lights ON/OFF */
  switchboardHitProxy: THREE.Mesh;
  switchboardWorldPos: THREE.Vector3;
  rebuildNodeFloorRig: (nodeAngles: number[], ringRadius: number) => void;
  setRoomLightsState: (on: boolean) => void;
  updateDoor: (shouldOpen: boolean, dt: number) => { openRatio: number; edge: 'opening' | 'closing' | null };
  getDoorOpenRatio: () => number;
  update: (
    dt: number,
    elapsed: number,
    spikeIntensity: number,
    avgLoad: number,
    lightsOn: boolean,
    fanRgbOn: boolean
  ) => void;
}

const _rgbColor = new THREE.Color();
const _rgbOffColor = new THREE.Color(0x222832);

/**
 * Computes crisp RGB load-reactive color (Emerald -> Sky/Indigo -> Amber -> Crimson)
 */
export function computeLoadRgbColor(
  loadPercent: number,
  online: boolean,
  target: THREE.Color
): THREE.Color {
  if (!online) return target.setHex(0x181c22);
  if (loadPercent >= 84) return target.setHex(0xef4444); // Overload red
  if (loadPercent >= 66) return target.setHex(0xf59e0b); // High load amber
  if (loadPercent >= 42) return target.setHex(0x3b82f6); // Active cobalt blue
  return target.setHex(0x10b981); // Cool healthy emerald
}

/**
 * Builds a properly recessed, symmetrically mounted ceiling HVAC exhaust shaft turbine
 * with concentric wire safety grille, 7 pitched metal blades, and load-reactive RGB halo ring.
 */
function createRecessedCeilingVentFan(
  darkSteelMat: THREE.Material,
  brushedSteelMat: THREE.Material,
  bladeMat: THREE.Material
): { housing: THREE.Group; rotor: THREE.Group; rgbRingMat: THREE.MeshStandardMaterial } {
  const housing = new THREE.Group();

  // Heavy square-to-round architectural HVAC ceiling plenum box
  const plenumBox = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 0.75, 4.4),
    darkSteelMat
  );
  plenumBox.position.y = 0.2;
  housing.add(plenumBox);

  const ductCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(1.9, 1.9, 0.85, 24, 1, true),
    darkSteelMat
  );
  housing.add(ductCylinder);

  const flange = new THREE.Mesh(
    new THREE.TorusGeometry(1.92, 0.14, 10, 28),
    brushedSteelMat
  );
  flange.rotation.x = Math.PI / 2;
  flange.position.y = -0.36;
  housing.add(flange);

  // Vivid RGB Shroud Halo Ring + Spinning Hub LED Ring (toggleable ON/OFF)
  const rgbRingMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x10b981,
    emissiveIntensity: 1.75,
    roughness: 0.2,
    metalness: 0.14,
  });
  const rgbRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.82, 0.068, 8, 32),
    rgbRingMat
  );
  rgbRing.rotation.x = Math.PI / 2;
  rgbRing.position.y = -0.3;
  housing.add(rgbRing);

  // Protective safety grille
  for (const gr of [0.65, 1.25, 1.72]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(gr, 0.024, 6, 24),
      brushedSteelMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.4;
    housing.add(ring);
  }
  for (let s = 0; s < 2; s++) {
    const strut = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.035, 0.045),
      darkSteelMat
    );
    strut.position.y = -0.4;
    strut.rotation.y = (s * Math.PI) / 2;
    housing.add(strut);
  }

  // 7-blade aerodynamic rotor
  const rotor = new THREE.Group();
  rotor.position.y = -0.08;
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.48, 0.36, 12),
    brushedSteelMat
  );
  rotor.add(hub);

  const hubRgbRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.042, 6, 20),
    rgbRingMat
  );
  hubRgbRing.rotation.x = Math.PI / 2;
  hubRgbRing.position.y = -0.18;
  rotor.add(hubRgbRing);

  for (let b = 0; b < 7; b++) {
    const ba = (b / 7) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.y = ba;
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.03, 1.42),
      bladeMat
    );
    blade.position.set(0, 0, 1.0);
    blade.rotation.z = 0.36;
    holder.add(blade);
    rotor.add(holder);
  }
  housing.add(rotor);

  return { housing, rotor, rgbRingMat };
}

/**
 * Builds a realistic, naturally lit modern tactical data-center chamber:
 * - Authentic 600mm raised anti-static grey floor tiles + cold-aisle grates
 * - Neutral architectural poured-concrete walls, clean galvanized steel girders & roof cable trays
 * - Highly visible industrial LIQUID-COOLING PIPES (Chilled Supply Blue + Warm Return Red + Brushed Steel Flanges & Handwheel Valves!)
 * - Symmetrical recessed ceiling HVAC exhaust shafts with RGB load rings
 * - Linear 4500K overhead daylight LED bay fixtures (toggleable via the interactive 3D Wall Switchboard!)
 * - Interactive 3D Wall Corner Lighting Switchboard with physical flipping breaker lever!
 */
export function buildBunkerArchitecture(
  textures: BunkerTextureSet,
  nodeAngles: number[],
  isSoftwareGl = false
): BunkerEnvironmentRig {
  const group = new THREE.Group();
  group.name = 'data_hall_architecture';

  const turbines: ExhaustTurbine[] = [];
  const exhaustFans: THREE.Object3D[] = [];
  const ceilingHubAnchors: THREE.Vector3[] = [];
  const ceilingOuterAnchors: THREE.Vector3[] = [];
  const overheadLampMats: THREE.MeshStandardMaterial[] = [];

  // Photorealistic architectural PBR material palette calibrated for HDR PMREM & RectAreaLight reflections
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    bumpMap: textures.concreteBump,
    bumpScale: 0.14,
    roughnessMap: textures.concreteRoughness,
    color: 0xb2b8bf,
    roughness: 0.92,
    metalness: 0.03,
  });

  const darkConcreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    bumpMap: textures.concreteBump,
    bumpScale: 0.12,
    color: 0x7b828a,
    roughness: 0.92,
    metalness: 0.03,
  });

  const floorMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        map: textures.floorAlbedo,
        bumpMap: textures.floorBump,
        bumpScale: 0.036,
        roughnessMap: textures.floorRoughness,
        color: 0xa4acb6,
        roughness: 0.62,
        metalness: 0.12,
      })
    : new THREE.MeshPhysicalMaterial({
        map: textures.floorAlbedo,
        bumpMap: textures.floorBump,
        bumpScale: 0.038,
        roughnessMap: textures.floorRoughness,
        color: 0xa8b0ba,
        roughness: 0.44,
        metalness: 0.14,
        clearcoat: 0.48,
        clearcoatRoughness: 0.22,
        reflectivity: 0.72,
        envMapIntensity: 1.35,
      });

  const charcoalSteelMat = new THREE.MeshStandardMaterial({
    color: 0x1b2026,
    roughness: 0.44,
    metalness: 0.68,
  });

  const galvanizedSteelMat = new THREE.MeshStandardMaterial({
    color: 0x808994,
    roughness: 0.42,
    metalness: 0.74,
  });

  const brushedAlumMat = new THREE.MeshStandardMaterial({
    color: 0xa4adb8,
    roughness: 0.32,
    metalness: 0.84,
  });

  // Satin industrial liquid-cooling chiller pipes with crisp specular highlights
  const coldPipeBlueMat = new THREE.MeshStandardMaterial({
    color: 0x1a5b96,
    roughness: 0.38,
    metalness: 0.36,
  });

  const hotPipeRedMat = new THREE.MeshStandardMaterial({
    color: 0xa43728,
    roughness: 0.4,
    metalness: 0.32,
  });

  const insulatedPipeMat = new THREE.MeshStandardMaterial({
    color: 0x929aa4,
    roughness: 0.46,
    metalness: 0.56,
  });

  const valveWheelMat = new THREE.MeshStandardMaterial({
    color: 0xc28f22,
    roughness: 0.58,
    metalness: 0.28,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    map: textures.hazardAlbedo,
    roughness: 0.7,
    metalness: 0.12,
  });

  const grateMat = new THREE.MeshStandardMaterial({
    map: textures.grateAlbedo,
    bumpMap: textures.grateBump,
    bumpScale: 0.04,
    roughness: 0.62,
    metalness: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // Grounded 4500K overhead linear LED fixture material (switches fully dark when room lights are off!)
  const overheadDaylightMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf5,
    emissive: 0xdce8f8,
    emissiveIntensity: 1.15,
    roughness: 0.35,
    metalness: 0.05,
  });
  overheadLampMats.push(overheadDaylightMat);

  const emergencyStripMat = new THREE.MeshStandardMaterial({
    color: 0xd9a126,
    emissive: 0xd9a126,
    emissiveIntensity: 0.75,
    roughness: 0.3,
  });

  // ============================================================================
  // 1. REALISTIC RAISED DATA-CENTER ACCESS FLOOR + CENTRAL PLINTH + AIRFLOW GRATES
  // ============================================================================
  const floorMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(BUNKER_RADIUS, BUNKER_RADIUS, 0.4, 8),
    floorMat
  );
  floorMesh.position.y = -0.2;
  floorMesh.rotation.y = Math.PI / 8;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // Central octagonal heavy machine foundation plinth (y = 0 to 0.56)
  const plinthBase = new THREE.Mesh(
    new THREE.CylinderGeometry(3.85, 4.18, 0.42, 8),
    charcoalSteelMat
  );
  plinthBase.position.y = 0.21;
  plinthBase.rotation.y = Math.PI / 8;
  plinthBase.receiveShadow = true;
  plinthBase.castShadow = true;
  group.add(plinthBase);

  const plinthHazardBand = new THREE.Mesh(
    new THREE.CylinderGeometry(3.94, 4.04, 0.13, 8, 1, true),
    hazardMat
  );
  plinthHazardBand.position.y = 0.35;
  plinthHazardBand.rotation.y = Math.PI / 8;
  group.add(plinthHazardBand);

  const plinthTopDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(3.62, 3.8, 0.14, 8),
    galvanizedSteelMat
  );
  plinthTopDeck.position.y = 0.49;
  plinthTopDeck.rotation.y = Math.PI / 8;
  plinthTopDeck.receiveShadow = true;
  group.add(plinthTopDeck);

  // Dynamic Per-Node Floor Grates, Mounting Pads & Twin Liquid-Cooling Pipes (rebuilds automatically for real Swarm instance counts!)
  const nodeFloorGroup = new THREE.Group();
  nodeFloorGroup.name = 'dynamic_node_floor_rig';
  group.add(nodeFloorGroup);

  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.52,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const rebuildNodeFloorRig = (angles: number[], ringRadius: number) => {
    while (nodeFloorGroup.children.length > 0) {
      const child = nodeFloorGroup.children[0];
      nodeFloorGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
        }
      });
    }

    // Concentric perforated cold-aisle floor grating ring sized dynamically to real node ring!
    const aisleGrateRing = new THREE.Mesh(
      new THREE.RingGeometry(ringRadius - 0.55, ringRadius + 0.55, 40),
      grateMat
    );
    aisleGrateRing.rotation.x = -Math.PI / 2;
    aisleGrateRing.position.y = 0.018;
    nodeFloorGroup.add(aisleGrateRing);

    angles.forEach((angle) => {
      const dirX = Math.cos(angle);
      const dirZ = Math.sin(angle);
      const sideX = -dirZ;
      const sideZ = dirX;

      const trenchLen = Math.max(2.2, ringRadius - 4.3);
      const trenchMidR = 4.2 + trenchLen * 0.5;
      const trenchMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.92, trenchLen),
        grateMat
      );
      trenchMesh.rotation.x = -Math.PI / 2;
      trenchMesh.rotation.z = -angle + Math.PI / 2;
      trenchMesh.position.set(dirX * trenchMidR, 0.024, dirZ * trenchMidR);
      trenchMesh.receiveShadow = true;
      nodeFloorGroup.add(trenchMesh);

      // Twin VISIBLE Floor-Mounted Liquid-Cooling Supply (Blue) & Return (Red) Pipes with floor stanchion saddles!
      for (const isSupply of [true, false]) {
        const lateral = isSupply ? 0.58 : -0.58;
        const pipeCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(dirX * 3.1 + sideX * lateral, 0.72, dirZ * 3.1 + sideZ * lateral),
          new THREE.Vector3(dirX * 4.2 + sideX * lateral, 0.18, dirZ * 4.2 + sideZ * lateral),
          new THREE.Vector3(dirX * (ringRadius - 1.35) + sideX * lateral, 0.18, dirZ * (ringRadius - 1.35) + sideZ * lateral),
          new THREE.Vector3(dirX * (ringRadius - 0.85) + sideX * lateral, 0.58, dirZ * (ringRadius - 0.85) + sideZ * lateral),
        ]);
        const pipeGeo = new THREE.TubeGeometry(pipeCurve, 18, 0.072, 10, false);
        const pipeMesh = new THREE.Mesh(
          pipeGeo,
          isSupply ? coldPipeBlueMat : hotPipeRedMat
        );
        pipeMesh.castShadow = true;
        pipeMesh.receiveShadow = true;
        nodeFloorGroup.add(pipeMesh);

        // Two machined stainless pipe-clamp stanchion saddles bolted to floor along each run
        for (const frac of [0.32, 0.68]) {
          const clampR = 4.2 + trenchLen * frac;
          const clamp = new THREE.Mesh(
            new THREE.CylinderGeometry(0.105, 0.105, 0.12, 10),
            brushedAlumMat
          );
          clamp.position.set(
            dirX * clampR + sideX * lateral,
            0.18,
            dirZ * clampR + sideZ * lateral
          );
          clamp.rotation.z = Math.PI / 2;
          clamp.rotation.y = -angle;
          nodeFloorGroup.add(clamp);

          const foot = new THREE.Mesh(
            new THREE.BoxGeometry(0.14, 0.14, 0.18),
            charcoalSteelMat
          );
          foot.position.set(
            dirX * clampR + sideX * lateral,
            0.07,
            dirZ * clampR + sideZ * lateral
          );
          foot.rotation.y = -angle;
          nodeFloorGroup.add(foot);
        }
      }

      // Rugged bolted steel mounting pad + corner anchor bolts under each server rack
      const padGroup = new THREE.Group();
      padGroup.position.set(dirX * ringRadius, 0, dirZ * ringRadius);
      padGroup.rotation.y = -angle + Math.PI / 2;

      const padPlate = new THREE.Mesh(
        new THREE.BoxGeometry(2.42, 0.14, 2.15),
        charcoalSteelMat
      );
      padPlate.position.y = 0.07;
      padPlate.receiveShadow = true;
      padPlate.castShadow = true;
      padGroup.add(padPlate);

      const padTrim = new THREE.Mesh(
        new THREE.BoxGeometry(2.48, 0.04, 2.21),
        brushedAlumMat
      );
      padTrim.position.y = 0.025;
      padGroup.add(padTrim);

      const shadowPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(3.6, 3.6),
        contactShadowMat
      );
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = 0.012;
      padGroup.add(shadowPlane);

      nodeFloorGroup.add(padGroup);
    });
  };

  rebuildNodeFloorRig(nodeAngles, computeNodeRingRadius(nodeAngles.length));

  // ============================================================================
  // 2. OCTAGONAL CONCRETE DATA-HALL WALLS, OVERHEAD CHILLER PIPING & BLAST DOOR
  // ============================================================================
  const sides = 8;
  const apothem = BUNKER_RADIUS * Math.cos(Math.PI / sides);
  const wallWidth = 2 * BUNKER_RADIUS * Math.sin(Math.PI / sides) + 0.5;

  // Overhead Perimeter Chiller Pipe Ring (2 giant insulated cooling main headers wrapping the entire room at y = 12.6 & 13.4!)
  for (const [py, pMat] of [
    [12.5, coldPipeBlueMat],
    [13.35, hotPipeRedMat],
    [14.1, insulatedPipeMat],
  ] as Array<[number, THREE.Material]>) {
    const mainHeaderRing = new THREE.Mesh(
      new THREE.TorusGeometry(apothem - 1.15, 0.24, 12, 48),
      pMat
    );
    mainHeaderRing.rotation.x = Math.PI / 2;
    mainHeaderRing.position.y = py;
    group.add(mainHeaderRing);
  }

  // 4 Heavy Radial Overhead Cooling Supply & Return Pipes dropping visibly from the wall header straight into the Main Server!
  for (let p = 0; p < 4; p++) {
    const pa = (p / 4) * Math.PI * 2 + Math.PI / 4;
    const dx = Math.cos(pa);
    const dz = Math.sin(pa);
    const sx = -dz;
    const sz = dx;

    for (const isCold of [true, false]) {
      const off = isCold ? 0.38 : -0.38;
      const topY = isCold ? 12.5 : 13.35;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(dx * (apothem - 1.15) + sx * off, topY, dz * (apothem - 1.15) + sz * off),
        new THREE.Vector3(dx * 6.5 + sx * off, topY, dz * 6.5 + sz * off),
        new THREE.Vector3(dx * 3.15 + sx * off, topY - 1.4, dz * 3.15 + sz * off),
        new THREE.Vector3(dx * 2.52 + sx * off, 6.7, dz * 2.52 + sz * off),
      ]);
      const dropPipe = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, 0.145, 10, false),
        isCold ? coldPipeBlueMat : hotPipeRedMat
      );
      dropPipe.castShadow = true;
      group.add(dropPipe);

      // Machined stainless pipe flange collar at elbow
      const elbowFlange = new THREE.Mesh(
        new THREE.CylinderGeometry(0.21, 0.21, 0.18, 12),
        brushedAlumMat
      );
      elbowFlange.position.set(dx * 2.52 + sx * off, 7.2, dz * 2.52 + sz * off);
      group.add(elbowFlange);
    }
  }

  // ============================================================================
  // KOUZU INDUSTRIES BACKLIT ARCHITECTURAL WALL BRANDING (Shared Materials & Builder)
  // ============================================================================
  const kouzuFaceMat = new THREE.MeshStandardMaterial({
    map: textures.kouzuBrandAlbedo,
    emissive: 0xffffff,
    emissiveMap: textures.kouzuBrandEmissive,
    emissiveIntensity: 1.55,
    roughness: 0.28,
    metalness: 0.52,
  });

  const kouzuLedBarMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x38bdf8,
    emissiveIntensity: 2.1,
    roughness: 0.16,
    metalness: 0.1,
  });

  const kouzuWallHaloMat = new THREE.MeshBasicMaterial({
    map: textures.wallGlowHalo,
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const buildKouzuCenterWallSign = (width: number, height: number): THREE.Group => {
    const signGroup = new THREE.Group();

    // Soft architectural backlit wall-wash halo projected onto the concrete wall behind the sign
    const haloPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 1.48, height * 1.95),
      kouzuWallHaloMat
    );
    haloPlane.position.z = 0.04;
    signGroup.add(haloPlane);

    // Sculpted beveled rounded architectural dark titanium fascia chassis (zero sharp blocky box!)
    const hw = width * 0.5;
    const hh = height * 0.5;
    const r = 0.22;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

    const chassisGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 3,
      curveSegments: 8,
    });
    chassisGeo.translate(0, 0, -0.12);
    const chassis = new THREE.Mesh(chassisGeo, charcoalSteelMat);
    chassis.position.z = 0.44;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    signGroup.add(chassis);

    // Brushed aluminum architectural standoff cylinders anchoring floating sign to concrete wall
    const standoffGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.44, 12);
    standoffGeo.rotateX(Math.PI / 2);
    for (const sx of [-width * 0.36, width * 0.36]) {
      for (const sy of [-height * 0.32, height * 0.32]) {
        const post = new THREE.Mesh(standoffGeo, brushedAlumMat);
        post.position.set(sx, sy, 0.2);
        signGroup.add(post);
      }
    }

    // Recessed glowing perimeter diffuser halo bar (top & bottom light rails + sculpted metallic endcaps)
    const railGeo = new THREE.CapsuleGeometry(0.046, width - 0.56, 5, 10);
    railGeo.rotateZ(Math.PI / 2);
    const trimGeo = new THREE.CylinderGeometry(0.075, 0.075, height + 0.04, 10);
    for (const ry of [hh + 0.11, -hh - 0.11]) {
      const ledRail = new THREE.Mesh(railGeo, kouzuLedBarMat);
      ledRail.position.set(0, ry, 0.48);
      signGroup.add(ledRail);
    }
    for (const rx of [-hw - 0.1, hw + 0.1]) {
      const sideCap = new THREE.Mesh(trimGeo, brushedAlumMat);
      sideCap.position.set(rx, 0, 0.45);
      signGroup.add(sideCap);
    }

    // Illuminated KOUZU INDUSTRIES high-DPI fascia faceplate
    const faceMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width - 0.18, height - 0.16),
      kouzuFaceMat
    );
    faceMesh.position.z = 0.635;
    signGroup.add(faceMesh);

    return signGroup;
  };

  // Dual motorized blast door refs for proximity sliding
  let doorLeftLeaf: THREE.Group | null = null;
  let doorRightLeaf: THREE.Group | null = null;
  let doorLockWheel: THREE.Mesh | null = null;
  let doorBeaconMat: THREE.MeshStandardMaterial | null = null;
  let doorOpenRatio = 0;
  let doorTargetOpen = false;

  for (let i = 0; i < sides; i++) {
    const faceAngle = (i / sides) * Math.PI * 2;
    const wallGroup = new THREE.Group();
    wallGroup.rotation.y = -faceAngle;

    if (i === 0) {
      // Side 0 (North): Real Walk-Through Security Portal (7.1m wide x 7.0m tall) -> Utility Hallway & DB Vault!
      const portalW = 7.1;
      const portalH = 7.0;
      const sideWallW = (wallWidth - portalW) * 0.5;
      const sideOffsetX = portalW * 0.5 + sideWallW * 0.5;

      for (const sideSign of [-1, 1]) {
        const sideWall = new THREE.Mesh(
          new THREE.BoxGeometry(sideWallW, BUNKER_CEILING_Y, 1.0),
          concreteMat
        );
        sideWall.position.set(sideSign * sideOffsetX, BUNKER_CEILING_Y * 0.5, -apothem - 0.5);
        sideWall.receiveShadow = true;
        wallGroup.add(sideWall);

        // Split base kick curb & safety guide strip clear of the portal walkway
        const curbW = sideWallW - 0.9;
        const sideCurb = new THREE.Mesh(
          new THREE.BoxGeometry(curbW, 0.85, 0.65),
          darkConcreteMat
        );
        sideCurb.position.set(sideSign * (portalW * 0.5 + curbW * 0.5 + 0.1), 0.425, -apothem + 0.3);
        sideCurb.receiveShadow = true;
        wallGroup.add(sideCurb);

        const sideGuide = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(1.2, curbW - 1.4), 0.055, 0.06),
          emergencyStripMat
        );
        sideGuide.position.set(sideSign * (portalW * 0.5 + curbW * 0.5 + 0.1), 0.16, -apothem + 0.64);
        wallGroup.add(sideGuide);
      }

      const headerH = BUNKER_CEILING_Y - portalH;
      const headerWall = new THREE.Mesh(
        new THREE.BoxGeometry(portalW, headerH, 1.0),
        concreteMat
      );
      headerWall.position.set(0, portalH + headerH * 0.5, -apothem - 0.5);
      headerWall.receiveShadow = true;
      wallGroup.add(headerWall);

      // Flush recessed steel threshold plate across the portal floor (clears adjacent room slabs cleanly)
      const thresholdPlate = new THREE.Mesh(
        new THREE.BoxGeometry(portalW + 0.36, 0.04, 1.16),
        charcoalSteelMat
      );
      thresholdPlate.position.set(0, 0.018, -apothem - 0.08);
      thresholdPlate.receiveShadow = true;
      wallGroup.add(thresholdPlate);

      // Heavy Industrial Door Frame Posts + Overhead Track Header + Cable Pass-Through Bulkhead
      for (const sideSign of [-1, 1]) {
        const jamb = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, portalH + 0.4, 1.32),
          charcoalSteelMat
        );
        jamb.position.set(sideSign * (portalW * 0.5 + 0.32), (portalH + 0.4) * 0.5, -apothem - 0.14);
        jamb.castShadow = true;
        jamb.receiveShadow = true;
        wallGroup.add(jamb);

        const jambTrim = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, portalH, 1.44),
          brushedAlumMat
        );
        jambTrim.position.set(sideSign * (portalW * 0.5 - 0.04), portalH * 0.5, -apothem - 0.14);
        wallGroup.add(jambTrim);
      }

      const lintel = new THREE.Mesh(
        new THREE.BoxGeometry(portalW + 1.5, 0.85, 1.55),
        charcoalSteelMat
      );
      lintel.position.set(0, portalH + 0.35, -apothem - 0.12);
      lintel.castShadow = true;
      wallGroup.add(lintel);

      // Overhead upper/lower horizontal sliding guide rails
      const upperRail = new THREE.Mesh(
        new THREE.BoxGeometry(portalW + 7.2, 0.22, 0.36),
        brushedAlumMat
      );
      upperRail.position.set(0, portalH - 0.02, -apothem + 0.42);
      wallGroup.add(upperRail);

      // Dual Motorized Sliding Armored Blast Door Leaves (slide apart ±3.5m into wall pockets)
      const leafMat = new THREE.MeshStandardMaterial({
        map: textures.blastDoorAlbedo,
        bumpMap: textures.blastDoorBump,
        bumpScale: 0.08,
        roughness: 0.42,
        metalness: 0.76,
      });

      for (const sideSign of [-1, 1]) {
        const leafGroup = new THREE.Group();
        leafGroup.position.set(sideSign * 1.78, 3.44, -apothem + 0.12);

        const leafPanel = new THREE.Mesh(
          new THREE.BoxGeometry(3.56, 6.84, 0.42),
          leafMat
        );
        leafPanel.castShadow = true;
        leafPanel.receiveShadow = true;
        leafGroup.add(leafPanel);

        // Reinforced steel edge rib + safety chevron bumper on meeting seam
        const edgeSeal = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 6.86, 0.48),
          hazardMat
        );
        edgeSeal.position.set(-sideSign * 1.71, 0, 0);
        leafGroup.add(edgeSeal);

        // Recessed heavy horizontal armor brace + pneumatic carriage rail
        const midBrace = new THREE.Mesh(
          new THREE.BoxGeometry(3.2, 0.38, 0.52),
          charcoalSteelMat
        );
        midBrace.position.set(0, -0.35, 0);
        leafGroup.add(midBrace);

        // Viewport slit with armored glass tint
        const slitFrame = new THREE.Mesh(
          new THREE.BoxGeometry(0.76, 1.35, 0.5),
          brushedAlumMat
        );
        slitFrame.position.set(-sideSign * 0.72, 0.95, 0);
        leafGroup.add(slitFrame);

        const slitGlass = new THREE.Mesh(
          new THREE.BoxGeometry(0.54, 1.12, 0.53),
          new THREE.MeshStandardMaterial({
            color: 0x0f172a,
            emissive: 0x0ea5e9,
            emissiveIntensity: 0.28,
            roughness: 0.1,
            metalness: 0.85,
          })
        );
        slitGlass.position.set(-sideSign * 0.72, 0.95, 0);
        leafGroup.add(slitGlass);

        if (sideSign === 1) {
          const lockWheel = new THREE.Mesh(
            new THREE.TorusGeometry(0.46, 0.06, 8, 18),
            brushedAlumMat
          );
          lockWheel.position.set(-0.85, -0.35, 0.34);
          leafGroup.add(lockWheel);
          doorLockWheel = lockWheel;
          doorRightLeaf = leafGroup;
        } else {
          doorLeftLeaf = leafGroup;
        }
        wallGroup.add(leafGroup);
      }

      // Overhead Dual-State Proximity Door Status Beacon (Amber = Closed, Emerald = Open)
      doorBeaconMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.8,
        roughness: 0.25,
      });
      const exitStrip = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.22, 0.28),
        doorBeaconMat
      );
      exitStrip.position.set(0, portalH + 0.38, -apothem + 0.68);
      wallGroup.add(exitStrip);
    } else if (i === OFFICE_SIDE_INDEX) {
      // Side 5 (South-West): MAIN OFFICE portal. Same 7.1m x 7.0m opening as the north
      // security portal, but open-plan (no blast door) because it leads to the staffed
      // office floor rather than the secure vault corridor. Only this side is changed;
      // every other side keeps its solid wall below.
      const portalW = OFFICE_PORTAL_HALF_W * 2;
      const portalH = OFFICE_PORTAL_HEIGHT;
      const sideWallW = (wallWidth - portalW) * 0.5;
      const sideOffsetX = portalW * 0.5 + sideWallW * 0.5;

      for (const sideSign of [-1, 1]) {
        const sideWall = new THREE.Mesh(
          new THREE.BoxGeometry(sideWallW, BUNKER_CEILING_Y, 1.0),
          concreteMat
        );
        sideWall.position.set(sideSign * sideOffsetX, BUNKER_CEILING_Y * 0.5, -apothem - 0.5);
        sideWall.receiveShadow = true;
        wallGroup.add(sideWall);

        const curbW = sideWallW - 0.9;
        const sideCurb = new THREE.Mesh(
          new THREE.BoxGeometry(curbW, 0.85, 0.65),
          darkConcreteMat
        );
        sideCurb.position.set(sideSign * (portalW * 0.5 + curbW * 0.5 + 0.1), 0.425, -apothem + 0.3);
        sideCurb.receiveShadow = true;
        wallGroup.add(sideCurb);
      }

      const officeHeaderH = BUNKER_CEILING_Y - portalH;
      const officeHeader = new THREE.Mesh(
        new THREE.BoxGeometry(portalW, officeHeaderH, 1.0),
        concreteMat
      );
      officeHeader.position.set(0, portalH + officeHeaderH * 0.5, -apothem - 0.5);
      officeHeader.receiveShadow = true;
      wallGroup.add(officeHeader);

      // Brushed-aluminium jambs and lintel framing the opening.
      for (const sideSign of [-1, 1]) {
        const jamb = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, portalH + 0.3, 1.28),
          charcoalSteelMat
        );
        jamb.position.set(sideSign * (portalW * 0.5 + 0.26), (portalH + 0.3) * 0.5, -apothem - 0.14);
        jamb.castShadow = true;
        jamb.receiveShadow = true;
        wallGroup.add(jamb);

        const jambTrim = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, portalH, 1.38),
          brushedAlumMat
        );
        jambTrim.position.set(sideSign * (portalW * 0.5 - 0.04), portalH * 0.5, -apothem - 0.14);
        wallGroup.add(jambTrim);
      }

      const officeLintel = new THREE.Mesh(
        new THREE.BoxGeometry(portalW + 1.2, 0.7, 1.44),
        charcoalSteelMat
      );
      officeLintel.position.set(0, portalH + 0.3, -apothem - 0.14);
      officeLintel.castShadow = true;
      wallGroup.add(officeLintel);

      // Flush steel threshold plate across the office doorway.
      const officeThreshold = new THREE.Mesh(
        new THREE.BoxGeometry(portalW + 0.36, 0.04, 1.16),
        charcoalSteelMat
      );
      officeThreshold.position.set(0, 0.018, -apothem - 0.08);
      officeThreshold.receiveShadow = true;
      wallGroup.add(officeThreshold);

      // Warm light spilling out of the office, so the doorway reads as occupied.
      const officeSpill = new THREE.Mesh(
        new THREE.BoxGeometry(portalW - 0.3, 0.05, 0.08),
        emergencyStripMat
      );
      officeSpill.position.set(0, 0.16, -apothem + 0.64);
      wallGroup.add(officeSpill);
    } else {
      const wallMesh = new THREE.Mesh(
        new THREE.BoxGeometry(wallWidth, BUNKER_CEILING_Y, 1.0),
        concreteMat
      );
      wallMesh.position.set(0, BUNKER_CEILING_Y * 0.5, -apothem - 0.5);
      wallMesh.receiveShadow = true;
      wallGroup.add(wallMesh);

      // Concrete base bumper + subtle recessed floor-edge perimeter safety guide light (gorgeous in dark mode!)
      const kickCurb = new THREE.Mesh(
        new THREE.BoxGeometry(wallWidth - 1.6, 0.85, 0.65),
        darkConcreteMat
      );
      kickCurb.position.set(0, 0.425, -apothem + 0.3);
      kickCurb.receiveShadow = true;
      wallGroup.add(kickCurb);

      const floorGuideLight = new THREE.Mesh(
        new THREE.BoxGeometry(wallWidth - 4.4, 0.055, 0.06),
        emergencyStripMat
      );
      floorGuideLight.position.set(0, 0.16, -apothem + 0.64);
      wallGroup.add(floorGuideLight);
    }

    // Mezzanine inspection catwalk with galvanized safety rails (y = 9.8 — clears 7.0m North portal cleanly!)
    const catwalkDeck = new THREE.Mesh(
      new THREE.BoxGeometry(wallWidth - 1.8, 0.2, 1.75),
      charcoalSteelMat
    );
    catwalkDeck.position.set(0, 9.8, -apothem + 0.9);
    wallGroup.add(catwalkDeck);

    const railTop = new THREE.Mesh(
      new THREE.BoxGeometry(wallWidth - 1.8, 0.055, 0.055),
      brushedAlumMat
    );
    railTop.position.set(0, 10.9, -apothem + 1.72);
    wallGroup.add(railTop);

    for (let sx = -7.8; sx <= 7.8; sx += 2.6) {
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 1.12, 0.055),
        brushedAlumMat
      );
      post.position.set(sx, 10.36, -apothem + 1.72);
      wallGroup.add(post);
    }

    if (i === 0) {
      // North wall header signage above portal: DB VAULT CORRIDOR indicator strip
    } else if (i % 2 === 1) {
      // Visible Vertical Industrial Chiller Manifold Standpipes framing the center KOUZU wall branding!
      for (const [px, pMat] of [
        [-7.05, coldPipeBlueMat],
        [-6.3, hotPipeRedMat],
        [-5.55, insulatedPipeMat],
      ] as Array<[number, THREE.Material]>) {
        const pipe = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.22, BUNKER_CEILING_Y, 12),
          pMat
        );
        pipe.position.set(px, BUNKER_CEILING_Y * 0.5, -apothem + 0.55);
        pipe.castShadow = true;
        wallGroup.add(pipe);

        // Pipe wall clamp rings + yellow shutoff handwheel at eye height
        for (const cy of [2.4, 5.8, 9.2]) {
          const collar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.28, 0.16, 12),
            brushedAlumMat
          );
          collar.position.set(px, cy, -apothem + 0.55);
          wallGroup.add(collar);
        }
        if (px < -6.0) {
          const wheel = new THREE.Mesh(
            new THREE.TorusGeometry(0.26, 0.04, 8, 14),
            valveWheelMat
          );
          wheel.position.set(px, 2.4, -apothem + 0.92);
          wallGroup.add(wheel);

          // Inline analog pressure gauge dial above shutoff valve
          const gaugeBody = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.14, 0.09, 14),
            brushedAlumMat
          );
          gaugeBody.rotation.x = Math.PI / 2;
          gaugeBody.position.set(px, 3.15, -apothem + 0.82);
          wallGroup.add(gaugeBody);

          const gaugeFace = new THREE.Mesh(
            new THREE.CircleGeometry(0.11, 14),
            new THREE.MeshStandardMaterial({
              color: 0xe2e8f0,
              emissive: 0x38bdf8,
              emissiveIntensity: 0.28,
              roughness: 0.4,
            })
          );
          gaugeFace.position.set(px, 3.15, -apothem + 0.87);
          wallGroup.add(gaugeFace);
        }
      }

      // Hero Illuminated KOUZU INDUSTRIES Architectural Branding dead-center on the wall (y = 5.45)!
      const heroKouzuSign = buildKouzuCenterWallSign(9.4, 2.95);
      heroKouzuSign.position.set(0, 5.45, -apothem + 0.04);
      wallGroup.add(heroKouzuSign);

      // Heavy wall-standing UPS / Power Distribution Cabinet (PDU) with status LEDs & steel conduit riser!
      const pduCab = new THREE.Mesh(
        new THREE.BoxGeometry(2.15, 3.9, 1.05),
        charcoalSteelMat
      );
      pduCab.position.set(6.7, 1.95, -apothem + 1.15);
      pduCab.castShadow = true;
      pduCab.receiveShadow = true;
      wallGroup.add(pduCab);

      const pduTrim = new THREE.Mesh(
        new THREE.BoxGeometry(2.22, 0.12, 1.12),
        brushedAlumMat
      );
      pduTrim.position.set(6.7, 3.92, -apothem + 1.15);
      wallGroup.add(pduTrim);

      const pduLed = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.05, 0.06),
        new THREE.MeshStandardMaterial({
          color: 0x10b981,
          emissive: 0x10b981,
          emissiveIntensity: 1.4,
          roughness: 0.25,
        })
      );
      pduLed.position.set(6.7, 3.42, -apothem + 1.69);
      wallGroup.add(pduLed);

      for (const cx of [6.3, 7.1]) {
        const pduConduit = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, BUNKER_CEILING_Y - 4.0, 8),
          galvanizedSteelMat
        );
        pduConduit.position.set(cx, 3.95 + (BUNKER_CEILING_Y - 4.0) * 0.5, -apothem + 1.0);
        wallGroup.add(pduConduit);
      }
    } else {
      // Clean industrial linear wall-wash LED batten + diagonal catwalk support knee-braces
      const battenHousing = new THREE.Mesh(
        new THREE.BoxGeometry(5.2, 0.24, 0.28),
        charcoalSteelMat
      );
      battenHousing.position.set(0, 7.6, -apothem + 0.24);
      wallGroup.add(battenHousing);

      const battenTube = new THREE.Mesh(
        new THREE.BoxGeometry(4.9, 0.11, 0.14),
        overheadDaylightMat
      );
      battenTube.position.set(0, 7.58, -apothem + 0.36);
      wallGroup.add(battenTube);

      for (const bx of [-4.2, 4.2]) {
        const kneeBrace = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 2.2, 0.16),
          galvanizedSteelMat
        );
        kneeBrace.position.set(bx, 9.0, -apothem + 0.92);
        kneeBrace.rotation.x = 0.65;
        wallGroup.add(kneeBrace);
      }
    }

    // Corner Reinforced Structural Concrete & Galvanized Steel Column
    const cornerAngle = faceAngle + Math.PI / sides;
    const pillarR = BUNKER_RADIUS - 1.05;
    const pillarGroup = new THREE.Group();
    pillarGroup.position.set(
      Math.sin(cornerAngle) * pillarR,
      0,
      -Math.cos(cornerAngle) * pillarR
    );
    pillarGroup.rotation.y = -cornerAngle;

    const pillarCore = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, BUNKER_CEILING_Y, 1.9),
      darkConcreteMat
    );
    pillarCore.position.y = BUNKER_CEILING_Y * 0.5;
    pillarCore.castShadow = true;
    pillarCore.receiveShadow = true;
    pillarGroup.add(pillarCore);

    const lowerGusset = new THREE.Mesh(
      new THREE.BoxGeometry(2.06, 1.2, 2.06),
      hazardMat
    );
    lowerGusset.position.y = 0.6;
    pillarGroup.add(lowerGusset);

    const steelFlange = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, BUNKER_CEILING_Y - 1.2, 2.08),
      galvanizedSteelMat
    );
    steelFlange.position.y = BUNKER_CEILING_Y * 0.5 + 0.6;
    pillarGroup.add(steelFlange);

    group.add(pillarGroup);
    group.add(wallGroup);
  }

  // ============================================================================
  // 3. INTERACTIVE 3D CORNER WALL LIGHTING SWITCHBOARD (Click to Toggle Room Lights!)
  // ============================================================================
  // Placed prominently on the front-right concrete corner pillar facing inward toward the room center!
  const swCornerAngle = Math.PI / 8; // Corner 0 (front-right visible in initial view!)
  const swPillarR = BUNKER_RADIUS - 2.15;
  const switchboardWorldPos = new THREE.Vector3(
    Math.sin(swCornerAngle) * swPillarR,
    3.1,
    -Math.cos(swCornerAngle) * swPillarR
  );

  const switchboardGroup = new THREE.Group();
  switchboardGroup.name = 'wall_light_switchboard';
  switchboardGroup.position.copy(switchboardWorldPos);
  switchboardGroup.lookAt(0, 3.1, 0);

  // Heavy industrial steel NEMA enclosure cabinet
  const swCabinet = new THREE.Mesh(
    new THREE.BoxGeometry(1.48, 2.18, 0.36),
    charcoalSteelMat
  );
  swCabinet.castShadow = true;
  switchboardGroup.add(swCabinet);

  // Illuminated faceplate showing LIGHTING BREAKER / ROOM LIGHTS ON/OFF
  const swFaceMat = new THREE.MeshStandardMaterial({
    map: textures.switchboardFace,
    emissive: 0xffffff,
    emissiveMap: textures.switchboardFace,
    emissiveIntensity: 0.42,
    roughness: 0.38,
    metalness: 0.25,
  });
  const swFaceMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.36, 2.04),
    swFaceMat
  );
  swFaceMesh.position.z = 0.185;
  switchboardGroup.add(swFaceMesh);

  // Status indicator pilot lamp on top of the switchboard (Green when ON, Amber when OFF)
  const swPilotMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const swPilotLamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.18, 12),
    swPilotMat
  );
  swPilotLamp.position.set(0, 1.18, 0);
  switchboardGroup.add(swPilotLamp);

  // Physical 3D Metallic Breaker Switch Lever (flips UP for ON, DOWN for OFF!)
  const breakerPivot = new THREE.Group();
  breakerPivot.position.set(0, -0.08, 0.2);
  const leverArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.48, 0.12),
    brushedAlumMat
  );
  leverArm.position.set(0, 0.2, 0.14);
  breakerPivot.add(leverArm);

  const leverGrip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.085, 0.42, 10),
    valveWheelMat
  );
  leverGrip.rotation.z = Math.PI / 2;
  leverGrip.position.set(0, 0.42, 0.18);
  breakerPivot.add(leverGrip);
  breakerPivot.rotation.x = -0.35; // ON position (tilted up)
  switchboardGroup.add(breakerPivot);

  // Conduit pipes rising from switchboard up to the ceiling light bus
  for (const cx of [-0.36, 0.36]) {
    const swConduit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, BUNKER_CEILING_Y - 4.2, 8),
      galvanizedSteelMat
    );
    swConduit.position.set(cx, (BUNKER_CEILING_Y - 4.2) * 0.5 + 1.05, -0.05);
    switchboardGroup.add(swConduit);
  }

  // Generous clickable raycast hitbox for the switchboard
  const switchboardHitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 2.8, 1.2),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  switchboardHitProxy.userData.entityId = 'switchboard';
  switchboardGroup.add(switchboardHitProxy);

  group.add(switchboardGroup);

  // ============================================================================
  // 4. DETAILED SERVER ROOM ROOF / CEILING (Visible when looking UP!)
  // ============================================================================
  const ceilingSlab = new THREE.Mesh(
    new THREE.CylinderGeometry(BUNKER_RADIUS + 0.6, BUNKER_RADIUS + 0.6, 0.6, 8),
    darkConcreteMat
  );
  ceilingSlab.position.y = BUNKER_CEILING_Y + 0.3;
  ceilingSlab.rotation.y = Math.PI / 8;
  group.add(ceilingSlab);

  // Structural concentric ring girders + overhead red fire-suppression sprinkler manifold ring!
  for (const ringR of [9.6, 17.5]) {
    const ringGirder = new THREE.Mesh(
      new THREE.TorusGeometry(ringR, 0.28, 8, 32),
      galvanizedSteelMat
    );
    ringGirder.rotation.x = Math.PI / 2;
    ringGirder.position.y = BUNKER_CEILING_Y - 0.55;
    group.add(ringGirder);
  }

  const sprinklerRing = new THREE.Mesh(
    new THREE.TorusGeometry(13.2, 0.095, 8, 40),
    hotPipeRedMat
  );
  sprinklerRing.rotation.x = Math.PI / 2;
  sprinklerRing.position.y = BUNKER_CEILING_Y - 0.95;
  group.add(sprinklerRing);

  // Instanced ladder cross-rungs along all 8 radial ceiling cable trays (8 x 14 = 112 rungs in 1 draw call!)
  const rungCount = sides * 14;
  const rungInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.16, 0.05, 0.075),
    galvanizedSteelMat,
    rungCount
  );
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _pos = new THREE.Vector3();
  const _scl = new THREE.Vector3(1, 1, 1);
  const _yAxis = new THREE.Vector3(0, 1, 0);
  let rIdx = 0;
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
    _q.setFromAxisAngle(_yAxis, -a);
    for (let k = 0; k < 14; k++) {
      const rr = 4.6 + k * 1.45;
      _pos.set(Math.sin(a) * rr, BUNKER_CEILING_Y - 0.96, -Math.cos(a) * rr);
      _m.compose(_pos, _q, _scl);
      rungInst.setMatrixAt(rIdx++, _m);
    }
  }
  rungInst.instanceMatrix.needsUpdate = true;
  rungInst.computeBoundingSphere();
  group.add(rungInst);

  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
    const beamLen = BUNKER_RADIUS - 3.4;
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.78, beamLen),
      galvanizedSteelMat
    );
    const midR = 3.4 + beamLen * 0.5;
    beam.position.set(Math.sin(a) * midR, BUNKER_CEILING_Y - 0.4, -Math.cos(a) * midR);
    beam.rotation.y = -a;
    group.add(beam);

    // Overhead galvanized steel cable ladder tray beside every girder
    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.14, beamLen - 1.4),
      charcoalSteelMat
    );
    tray.position.set(Math.sin(a) * midR, BUNKER_CEILING_Y - 0.88, -Math.cos(a) * midR);
    tray.rotation.y = -a;
    group.add(tray);

    // Long linear 4500K natural daylight LED ceiling bay light strips!
    const ledHousing = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.16, 7.6),
      charcoalSteelMat
    );
    const lAngle = a + Math.PI / sides;
    ledHousing.position.set(
      Math.sin(lAngle) * 11.4,
      BUNKER_CEILING_Y - 0.42,
      -Math.cos(lAngle) * 11.4
    );
    ledHousing.rotation.y = -lAngle;
    group.add(ledHousing);

    const ledBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.08, 7.2),
      overheadDaylightMat
    );
    ledBar.position.set(
      Math.sin(lAngle) * 11.4,
      BUNKER_CEILING_Y - 0.52,
      -Math.cos(lAngle) * 11.4
    );
    ledBar.rotation.y = -lAngle;
    group.add(ledBar);

    // Quad parallel overhead steel cable-tray drop conduits aligned cleanly inside each 1.15-wide cable tray (8 × 4 = 32 outer drops!)
    const rx = Math.sin(a);
    const rz = -Math.cos(a);
    const tx = Math.cos(a);
    const tz = Math.sin(a);
    const dropRadii = [5.1, 6.0, 6.9, 7.8];
    const dropLaterals = [-0.3, -0.1, 0.1, 0.3];
    for (let k = 0; k < 4; k++) {
      const dropPos = new THREE.Vector3(
        rx * dropRadii[k] + tx * dropLaterals[k],
        BUNKER_CEILING_Y - 1.06,
        rz * dropRadii[k] + tz * dropLaterals[k]
      );
      ceilingOuterAnchors.push(dropPos);
    }
  }

  // Batched InstancedMesh for all 32 outer girder cable-drop collars & steel flanges bolted flush to the cable trays
  {
    const dropCollarGeo = new THREE.CylinderGeometry(0.095, 0.125, 0.28, 8);
    const dropFlangeGeo = new THREE.CylinderGeometry(0.155, 0.155, 0.06, 8);
    const dropCollarInst = new THREE.InstancedMesh(
      dropCollarGeo,
      charcoalSteelMat,
      ceilingOuterAnchors.length
    );
    const dropFlangeInst = new THREE.InstancedMesh(
      dropFlangeGeo,
      brushedAlumMat,
      ceilingOuterAnchors.length
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < ceilingOuterAnchors.length; i++) {
      const p = ceilingOuterAnchors[i];
      dummy.position.set(p.x, p.y + 0.14, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      dropCollarInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 0.02, p.z);
      dummy.updateMatrix();
      dropFlangeInst.setMatrixAt(i, dummy.matrix);
    }
    dropCollarInst.instanceMatrix.needsUpdate = true;
    dropFlangeInst.instanceMatrix.needsUpdate = true;
    dropCollarInst.computeBoundingSphere();
    dropFlangeInst.computeBoundingSphere();
    group.add(dropCollarInst, dropFlangeInst);
  }

  // Central Ceiling Cable-Drop Hub (directly above Main Server — widened so all 64 hub glands sit 100% flush!)
  const hubOuterRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.85, 0.36, 12, 32),
    galvanizedSteelMat
  );
  hubOuterRing.rotation.x = Math.PI / 2;
  hubOuterRing.position.y = BUNKER_CEILING_Y - 0.56;
  group.add(hubOuterRing);

  const hubCoreDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(3.18, 2.94, 1.18, 24),
    charcoalSteelMat
  );
  hubCoreDrum.position.y = BUNKER_CEILING_Y - 0.59;
  group.add(hubCoreDrum);

  const hubHazardCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(2.97, 2.97, 0.18, 24, 1, true),
    hazardMat
  );
  hubHazardCollar.position.y = BUNKER_CEILING_Y - 1.06;
  group.add(hubHazardCollar);

  // 64 Managed Precision Octa-Trunk Ceiling Cable-Gland Anchors (8 bays × 2×4 matrices — exact 1:1 alignment with Main Server crown!)
  const hubLatOffsets = [-0.36, -0.12, 0.12, 0.36];
  for (let bay = 0; bay < 8; bay++) {
    const baseA = (bay / 8) * Math.PI * 2 + Math.PI / 8;
    const rx = Math.sin(baseA);
    const rz = -Math.cos(baseA);
    const tx = Math.cos(baseA);
    const tz = Math.sin(baseA);

    const collarBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 0.28, 0.62),
      charcoalSteelMat
    );
    collarBox.position.set(
      rx * 2.42,
      BUNKER_CEILING_Y - 1.18,
      rz * 2.42
    );
    collarBox.rotation.y = -baseA;
    group.add(collarBox);

    for (const radOff of [2.26, 2.58]) {
      for (const latOff of hubLatOffsets) {
        const ax = rx * radOff + tx * latOff;
        const az = rz * radOff + tz * latOff;
        const ay = BUNKER_CEILING_Y - 1.34;
        ceilingHubAnchors.push(new THREE.Vector3(ax, ay, az));
      }
    }
  }

  // Batched InstancedMesh for all 64 ceiling hub compression ferrules (1 draw call!)
  {
    const ferruleGeo = new THREE.CylinderGeometry(0.068, 0.09, 0.22, 8);
    const ferruleInst = new THREE.InstancedMesh(
      ferruleGeo,
      brushedAlumMat,
      ceilingHubAnchors.length
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < ceilingHubAnchors.length; i++) {
      const p = ceilingHubAnchors[i];
      dummy.position.set(p.x, p.y + 0.08, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ferruleInst.setMatrixAt(i, dummy.matrix);
    }
    ferruleInst.instanceMatrix.needsUpdate = true;
    ferruleInst.computeBoundingSphere();
    group.add(ferruleInst);
  }

  // 4 Symmetrical Recessed Ceiling HVAC Exhaust Duct Fans (cleanly integrated into roof structure!)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const unit = createRecessedCeilingVentFan(
      charcoalSteelMat,
      brushedAlumMat,
      galvanizedSteelMat
    );
    unit.housing.position.set(
      Math.cos(a) * 14.5,
      BUNKER_CEILING_Y - 0.42,
      Math.sin(a) * 14.5
    );
    group.add(unit.housing);
    exhaustFans.push(unit.rotor);
    turbines.push({
      rotor: unit.rotor,
      rgbRingMat: unit.rgbRingMat,
      currentSpeed: 2.8,
      dir: i % 2 === 0 ? 1 : -1,
    });
  }

  // Subtle ambient air dust motes
  const dustCount = 520;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustVelocities = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const r = Math.sqrt(Math.random()) * (BUNKER_RADIUS - 3.0);
    const a = Math.random() * Math.PI * 2;
    dustPositions[i * 3] = Math.cos(a) * r;
    dustPositions[i * 3 + 1] = 0.6 + Math.random() * (BUNKER_CEILING_Y - 1.5);
    dustPositions[i * 3 + 2] = Math.sin(a) * r;
    dustVelocities[i * 3] = (Math.random() - 0.5) * 0.2;
    dustVelocities[i * 3 + 1] = (Math.random() - 0.4) * 0.12;
    dustVelocities[i * 3 + 2] = (Math.random() - 0.5) * 0.2;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = new THREE.PointsMaterial({
    map: textures.dustSprite,
    color: 0xdce6f2,
    size: 0.13,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);

  let targetLeverAngle = -0.35; // ON
  const setRoomLightsState = (on: boolean) => {
    targetLeverAngle = on ? -0.35 : 0.42;
    swPilotMat.color.setHex(on ? 0x22c55e : 0xf59e0b);
    swPilotMat.emissive.setHex(on ? 0x22c55e : 0xf59e0b);
  };

  const update = (
    dt: number,
    elapsed: number,
    spikeIntensity: number,
    avgLoad: number,
    lightsOn: boolean,
    fanRgbOn: boolean
  ) => {
    // Smoothly flip the 3D physical wall breaker lever
    breakerPivot.rotation.x = THREE.MathUtils.damp(
      breakerPivot.rotation.x,
      targetLeverAngle,
      14,
      dt
    );

    // Smoothly transition overhead 4500K LED bay lights on/off (subtle 0.08 night-ops ember when OFF)
    const targetLampEmissive = lightsOn ? 1.15 : 0.08;
    for (let i = 0; i < overheadLampMats.length; i++) {
      overheadLampMats[i].emissiveIntensity = THREE.MathUtils.damp(
        overheadLampMats[i].emissiveIntensity,
        targetLampEmissive,
        7,
        dt
      );
    }

    // Smooth architectural backlit pulse on KOUZU INDUSTRIES center wall signage (glows richly in dark mode too!)
    const brandBreath = 0.5 + 0.5 * Math.sin(elapsed * 1.45);
    const targetBrandFace = (lightsOn ? 1.48 : 1.85) + brandBreath * 0.18 + spikeIntensity * 0.22;
    const targetBrandBar = (lightsOn ? 1.95 : 2.45) + brandBreath * 0.28 + spikeIntensity * 0.35;
    const targetHaloOpacity = (lightsOn ? 0.42 : 0.68) + brandBreath * 0.08;
    kouzuFaceMat.emissiveIntensity = THREE.MathUtils.damp(
      kouzuFaceMat.emissiveIntensity,
      targetBrandFace,
      6,
      dt
    );
    kouzuLedBarMat.emissiveIntensity = THREE.MathUtils.damp(
      kouzuLedBarMat.emissiveIntensity,
      targetBrandBar,
      6,
      dt
    );
    kouzuWallHaloMat.opacity = THREE.MathUtils.damp(
      kouzuWallHaloMat.opacity,
      targetHaloOpacity,
      6,
      dt
    );

    // Ceiling HVAC turbines spin with true inertia + strict load-reactive RGB halo rings (Emerald -> Cobalt -> Amber -> Crimson)
    const targetRpm = 2.4 + (avgLoad / 100) * 3.4 + spikeIntensity * 2.0;
    const effectiveLoad = spikeIntensity > 0.25 ? 95 : avgLoad;
    computeLoadRgbColor(effectiveLoad, true, _rgbColor);
    const targetEmissive = fanRgbOn
      ? 1.55 + (effectiveLoad / 100) * 0.55 + spikeIntensity * 0.45
      : 0.0;
    for (let i = 0; i < turbines.length; i++) {
      const t = turbines[i];
      t.currentSpeed = THREE.MathUtils.damp(t.currentSpeed, targetRpm, 1.5, dt);
      t.rotor.rotation.y += dt * t.currentSpeed * t.dir;
      if (fanRgbOn) {
        t.rgbRingMat.color.lerp(_rgbColor, Math.min(1, dt * 8));
        t.rgbRingMat.emissive.lerp(_rgbColor, Math.min(1, dt * 8));
      } else {
        t.rgbRingMat.color.lerp(_rgbOffColor, Math.min(1, dt * 10));
        t.rgbRingMat.emissive.lerp(_rgbOffColor, Math.min(1, dt * 10));
      }
      t.rgbRingMat.emissiveIntensity = THREE.MathUtils.damp(
        t.rgbRingMat.emissiveIntensity,
        targetEmissive,
        9,
        dt
      );
    }

    // Drift subtle dust motes
    const posAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const maxR = BUNKER_RADIUS - 2.6;
    for (let i = 0; i < dustCount; i++) {
      const i3 = i * 3;
      arr[i3] += (dustVelocities[i3] + Math.sin(elapsed * 0.4 + i) * 0.04) * dt;
      arr[i3 + 1] += dustVelocities[i3 + 1] * dt;
      arr[i3 + 2] += (dustVelocities[i3 + 2] + Math.cos(elapsed * 0.35 + i) * 0.04) * dt;
      if (arr[i3 + 1] > BUNKER_CEILING_Y - 0.9) arr[i3 + 1] = 0.7;
      if (arr[i3 + 1] < 0.45) arr[i3 + 1] = BUNKER_CEILING_Y - 1.1;
      const rSq = arr[i3] * arr[i3] + arr[i3 + 2] * arr[i3 + 2];
      if (rSq > maxR * maxR) {
        arr[i3] *= -0.85;
        arr[i3 + 2] *= -0.85;
      }
    }
    posAttr.needsUpdate = true;
  };

  const updateDoor = (
    shouldOpen: boolean,
    dt: number
  ): { openRatio: number; edge: 'opening' | 'closing' | null } => {
    let edge: 'opening' | 'closing' | null = null;
    if (shouldOpen !== doorTargetOpen) {
      doorTargetOpen = shouldOpen;
      edge = shouldOpen ? 'opening' : 'closing';
    }

    const targetRatio = shouldOpen ? 1 : 0;
    doorOpenRatio = THREE.MathUtils.damp(doorOpenRatio, targetRatio, 4.6, dt);

    const slideOffset = doorOpenRatio * 3.48;
    if (doorLeftLeaf) {
      doorLeftLeaf.position.x = -1.78 - slideOffset;
    }
    if (doorRightLeaf) {
      doorRightLeaf.position.x = 1.78 + slideOffset;
    }
    if (doorLockWheel) {
      doorLockWheel.rotation.z = -doorOpenRatio * Math.PI * 1.4;
    }
    if (doorBeaconMat) {
      const targetHex = shouldOpen ? 0x10b981 : 0xf59e0b;
      doorBeaconMat.color.lerp(_rgbColor.setHex(targetHex), Math.min(1, dt * 8));
      doorBeaconMat.emissive.lerp(_rgbColor, Math.min(1, dt * 8));
    }
    return { openRatio: doorOpenRatio, edge };
  };

  return {
    group,
    exhaustFans,
    ceilingHubAnchors,
    ceilingOuterAnchors,
    switchboardHitProxy,
    switchboardWorldPos,
    rebuildNodeFloorRig,
    setRoomLightsState,
    updateDoor,
    getDoorOpenRatio: () => doorOpenRatio,
    update,
  };
}
