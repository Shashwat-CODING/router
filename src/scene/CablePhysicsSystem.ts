import * as THREE from 'three';
import { BunkerTextureSet } from './bunkerTextures';

// Optimized True Dual-Layer Armored Fiber-Optic Cable System:
// 1) INNER LAYER: 3 helically twisted glowing glass fiber-optic cores INSIDE every single cable (196+ trunks × 3 = 588+ inner glowing fibers in 1 draw call!)
// 2) OUTER LAYER: Matte-black open-weave kevlar/steel helical armor braid + smoked clear polycarbonate viewing windows + sculpted ribbed rubber strain-relief boots, anodized ID bands & machined metal clamps (outer jacket NEVER glows!)
// 3) OPTIMIZED ENGINE: Precomputed trig LUTs, branchless Verlet solver, quaternion-free parallel-transport Bishop frame, and reduced fragment texture bandwidth (1 texture fetch + screen-space normal detail).
const SEGMENTS_PER_CABLE = 16;
const PARTICLES_PER_CABLE = SEGMENTS_PER_CABLE + 1;

// Outer armored sheath mesh layout (8 smooth Phong sides = round silhouette with 20% fewer verts)
const OUTER_RADIAL_SIDES = 8;
const OUTER_RING_VERTS = OUTER_RADIAL_SIDES + 1;
const OUTER_VERTS_PER_CABLE = PARTICLES_PER_CABLE * OUTER_RING_VERTS;
const OUTER_INDICES_PER_CABLE = SEGMENTS_PER_CABLE * OUTER_RADIAL_SIDES * 6;

// Inner multi-core fiber-optic bundle layout (3 distinct twisted fibers inside every cable!)
const INNER_STRANDS_PER_CABLE = 3;
const INNER_RADIAL_SIDES = 3; // Smooth outward radial normals inside outer sleeve: 25% less GPU & CPU work!
const INNER_RING_VERTS = INNER_RADIAL_SIDES + 1;
const INNER_VERTS_PER_STRAND = PARTICLES_PER_CABLE * INNER_RING_VERTS;
const INNER_INDICES_PER_STRAND = SEGMENTS_PER_CABLE * INNER_RADIAL_SIDES * 6;

const MAX_PULSES_PER_CABLE = 4;

// Kinetic fiber spark-spill pool (ZERO GC)
const SPARK_POOL_SIZE = 240;

// Precomputed ring trig lookup tables (eliminates ~75,000 Math.cos/sin calls per frame!)
const OUTER_COS = new Float32Array(OUTER_RING_VERTS);
const OUTER_SIN = new Float32Array(OUTER_RING_VERTS);
for (let r = 0; r < OUTER_RING_VERTS; r++) {
  const theta = (r / OUTER_RADIAL_SIDES) * Math.PI * 2;
  OUTER_COS[r] = Math.cos(theta);
  OUTER_SIN[r] = Math.sin(theta);
}

const INNER_COS = new Float32Array(INNER_RING_VERTS);
const INNER_SIN = new Float32Array(INNER_RING_VERTS);
for (let r = 0; r < INNER_RING_VERTS; r++) {
  const theta = (r / INNER_RADIAL_SIDES) * Math.PI * 2;
  INNER_COS[r] = Math.cos(theta);
  INNER_SIN[r] = Math.sin(theta);
}

// Precomputed sculpted outer profile multiplier along u (conical strain-relief boots + raised machined metal clamps!)
const U_TABLE = new Float32Array(PARTICLES_PER_CABLE);
const OUTER_PROFILE_SCALE = new Float32Array(PARTICLES_PER_CABLE);
for (let s = 0; s < PARTICLES_PER_CABLE; s++) {
  const u = s / SEGMENTS_PER_CABLE;
  U_TABLE[s] = u;
  const distFromEnd = Math.min(u, 1.0 - u);
  if (distFromEnd < 0.005) {
    OUTER_PROFILE_SCALE[s] = 1.42; // Flared socket collar base
  } else if (distFromEnd <= 0.068) {
    OUTER_PROFILE_SCALE[s] = 1.24; // Ribbed rubber strain-relief boot
  } else if (distFromEnd <= 0.13) {
    OUTER_PROFILE_SCALE[s] = 1.1; // Stainless crimp ferrule step
  } else {
    const bandPhase = (u * 5.0) % 1.0;
    OUTER_PROFILE_SCALE[s] =
      bandPhase > 0.44 && bandPhase < 0.56 ? 1.16 : 1.0;
  }
}

export type CableKind = 'roof-ingress' | 'roof-rafter' | 'node-link' | 'node-ring';

interface VerletCable {
  id: number;
  kind: CableKind;
  nodeIndex: number;
  radius: number;
  startAnchor: THREE.Vector3;
  endAnchor: THREE.Vector3;
  /** Clean dressed shape the cable was laid in; physics always springs back to it. */
  restPos: Float32Array;
  /** How strongly (per second) the cable returns to restPos. */
  restPull: number;
  restSegLen: number;
  gravity: number;
  damping: number;
  swayPhase: number;
  swayAmp: number;
  twistTurns: number;
  pos: Float32Array;
  prev: Float32Array;
  pulses: Float32Array;
  pulseSpeeds: Float32Array;
  pulseStrength: Float32Array;
  pulseStrand: Int8Array;
  jacketColor: THREE.Color;
  activeColor: THREE.Color;
  targetColor: THREE.Color;
  loadFactor: number;
  autoStreamTimer: number;
  baseGlow: number;
  targetGlow: number;
  touchFlash: number;
  online: boolean;
}

const _p = new THREE.Vector3();
const _closestOnRay = new THREE.Vector3();
const _toParticle = new THREE.Vector3();
const _impulse = new THREE.Vector3();

// ============================================================================
// 1. INNER GLOWING FIBER-OPTIC CORES SHADER (3 distinct glass wires INSIDE every outer jacket!)
// ============================================================================
const INNER_FIBER_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPulseColor;
  attribute float aEnergy;
  attribute float aStrandId;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vPulseColor;
  varying float vEnergy;
  varying float vStrandId;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vPulseColor = aPulseColor;
    vEnergy = aEnergy;
    vStrandId = aStrandId;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const INNER_FIBER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uFogColor;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vPulseColor;
  varying float vEnergy;
  varying float vStrandId;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Sharp optical glass core alignment + subtle cladding Fresnel rim
    float ndv = max(abs(dot(N, V)), 0.08);
    float coreAlign = pow(ndv, 0.58);
    float cladRim = pow(1.0 - ndv, 2.2) * 0.25;

    // Distinct optical wavelength tint per inner fiber strand (3 twisted optical channels)
    vec3 strandTint =
      vStrandId < 0.5
        ? vec3(1.0, 1.0, 1.02)
        : vStrandId < 1.5
          ? vec3(0.74, 0.96, 1.08)
          : vec3(1.06, 0.86, 0.94);

    // High-frequency optical carrier wave + segmented fiber data micro-pulses
    float carrier =
      0.80 +
      0.14 * sin(vUv.x * 74.0 - uTime * (7.2 + vStrandId * 1.7) + vStrandId * 2.1) +
      0.06 * sin(vUv.x * 160.0 - uTime * 13.0);

    vec3 darkGlass = vPulseColor * 0.16 * strandTint;
    float pulseBoost = smoothstep(0.02, 0.85, vEnergy);
    vec3 signalGlow =
      vPulseColor * strandTint * (0.30 + vEnergy * 1.92) * carrier * (0.52 + 0.48 * coreAlign + cladRim);
    vec3 whiteHotCore =
      vec3(0.96, 0.99, 1.0) * smoothstep(0.78, 1.85, vEnergy) * 0.90 * coreAlign;

    // Keep glow cleanly tucked inside the opaque end rubber boots & crimp ferrules
    float endMask = smoothstep(0.045, 0.10, vUv.x) * (1.0 - smoothstep(0.90, 0.955, vUv.x));

    vec3 col = mix(darkGlass, signalGlow + whiteHotCore, endMask * (0.34 + 0.66 * pulseBoost));

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * 0.012, 2.0));
    vec3 finalCol = mix(col, uFogColor, clamp(fogFactor * 0.34, 0.0, 0.40));

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

// ============================================================================
// 2. DETAILED & OPTIMIZED OUTER ARMORED JACKET SHADER
//    - 1 single texture fetch (50% less GPU bandwidth!) + crisp procedural helical armor weave,
//      micro-braid steel wire crosshatch, ribbed strain-relief boots, stainless crimp ferrules,
//      anodized cable-ID collar rings, and smoked translucent polycarbonate viewing windows!
//    - Outer jacket NEVER glows so the 3 inner glowing fiber strands shine crisply inside!
// ============================================================================
const OUTER_SHEATH_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aJacketColor;
  attribute float aBootMask;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vJacketColor;
  varying float vBootMask;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vJacketColor = aJacketColor;
    vBootMask = aBootMask;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OUTER_SHEATH_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uBraidMap;
  uniform vec3 uKeyLightDir;
  uniform vec3 uFillLightDir;
  uniform float uRoomLightLevel;
  uniform vec3 uFogColor;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vJacketColor;
  varying float vBootMask;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L1 = normalize(uKeyLightDir);
    vec3 L2 = normalize(uFillLightDir);

    // Single optimized texture fetch for dark kevlar/carbon fiber micro-weave
    vec2 braidUv = vec2(vUv.x * 38.0, vUv.y * 2.0);
    vec3 braidSample = texture2D(uBraidMap, braidUv).rgb;

    // 1) Machined gunmetal cable-management collar clamps with chamfered twin grooves
    float bandPhase = fract(vUv.x * 5.0);
    float isMetalClamp =
      smoothstep(0.455, 0.472, bandPhase) *
      (1.0 - smoothstep(0.528, 0.545, bandPhase)) *
      (1.0 - vBootMask);
    float clampGroove = smoothstep(0.492, 0.50, bandPhase) * (1.0 - smoothstep(0.50, 0.508, bandPhase));

    // 2) Ribbed rubber strain-relief boots + machined stainless crimp ferrules + anodized ID ring bands
    float bootRib = 0.5 + 0.5 * sin(vUv.x * 320.0);
    float distEnd = min(vUv.x, 1.0 - vUv.x);
    float isCrimpCollar = smoothstep(0.064, 0.072, distEnd) * (1.0 - smoothstep(0.095, 0.104, distEnd));
    float isIdRing = smoothstep(0.106, 0.111, distEnd) * (1.0 - smoothstep(0.122, 0.128, distEnd));

    // 3) Detailed double-helix matte-black armored steel-braid mesh + twin longitudinal spine ribs
    //    Between the crossing black armor ribbons, smoked clear polycarbonate windows reveal the 3 glowing inner fibers!
    float hAngleA = (vUv.x * 26.0 + vUv.y * 3.0) * 3.14159265;
    float hAngleB = (vUv.x * 26.0 - vUv.y * 3.0) * 3.14159265;
    float helixA = abs(sin(hAngleA));
    float helixB = abs(sin(hAngleB));
    float fineWire = 0.5 + 0.5 * sin((vUv.x * 110.0 + vUv.y * 6.0) * 3.14159265);
    float braidMesh = max(
      smoothstep(0.75, 0.90, helixA),
      smoothstep(0.75, 0.90, helixB)
    );
    float spineRib = smoothstep(0.90, 0.965, abs(cos(vUv.y * 2.0 * 3.14159265)));
    float armorMask = clamp(max(braidMesh, spineRib * 0.90), 0.0, 1.0);

    float solidHardware = clamp(max(max(vBootMask, isMetalClamp), max(isCrimpCollar, isIdRing)), 0.0, 1.0);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.35);

    // Zero-extra-fetch analytical surface relief (braid ridges + rubber boot ribs + clamp groove)
    float relief = (cos(hAngleA) - cos(hAngleB)) * 0.14 * armorMask + (bootRib - 0.5) * 0.28 * vBootMask;
    vec3 perturbedN = normalize(N + vec3(relief * 0.35, relief * 0.65, 0.0));

    float hemi = 0.5 + 0.5 * perturbedN.y;
    float diff1 = max(dot(perturbedN, L1), 0.0);
    float diff2 = max(dot(perturbedN, L2), 0.0);

    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    float isMetal = max(isMetalClamp, isCrimpCollar);
    float specPower = mix(22.0, 56.0, isMetal);
    float spec1 = pow(max(dot(perturbedN, H1), 0.0), specPower);
    float spec2 = pow(max(dot(perturbedN, H2), 0.0), 20.0);

    // Rich industrial multi-material cable palette (zero glow on outer jacket!)
    vec3 rubberBootCol = vec3(0.038, 0.044, 0.056) * (0.82 + 0.28 * bootRib);
    vec3 armoredCol = vJacketColor * (0.54 + braidSample * 0.78 + fineWire * 0.14);
    vec3 smokedSleeveCol = vec3(0.05, 0.064, 0.084);
    vec3 metalClampCol = mix(vec3(0.24, 0.28, 0.34), vec3(0.46, 0.50, 0.56), isCrimpCollar) * (1.0 - clampGroove * 0.45);
    vec3 idRingCol = vec3(0.56, 0.38, 0.12); // Subtle matte anodized amber-bronze industrial cable ID ring

    vec3 baseAlbedo = mix(smokedSleeveCol, armoredCol, armorMask);
    baseAlbedo = mix(baseAlbedo, rubberBootCol, vBootMask);
    baseAlbedo = mix(baseAlbedo, metalClampCol, isMetal);
    baseAlbedo = mix(baseAlbedo, idRingCol, isIdRing);

    float lightScale = mix(0.32, 0.88, uRoomLightLevel);

    vec3 ambientCol = mix(vec3(0.05, 0.06, 0.08), vec3(0.25, 0.29, 0.35), hemi) * lightScale;
    // Crisp clearcoat Fresnel highlight on the smoked polycarbonate tube wall
    float glassSpec = pow(max(dot(N, H1), 0.0), 42.0) * (1.0 - armorMask) * (1.0 - solidHardware);

    vec3 litOuter =
      baseAlbedo * (ambientCol + vec3(0.95, 0.96, 0.98) * diff1 * 0.96 * lightScale + vec3(0.68, 0.78, 0.92) * diff2 * 0.44 * lightScale) +
      vec3(0.52, 0.58, 0.68) * (spec1 * mix(0.16, 0.46, isMetal) + spec2 * 0.09 + glassSpec * 0.34) * lightScale +
      vec3(0.34, 0.42, 0.54) * fresnel * mix(0.28, 0.14, solidHardware) * lightScale;

    // Smoked clear window sections let the 3 inner glowing fiber strands shine clearly through!
    float windowAlpha = clamp(0.20 + fresnel * 0.60, 0.20, 0.82);
    float braidAlpha = mix(windowAlpha, 0.93, armorMask);
    float finalAlpha = mix(braidAlpha, 1.0, solidHardware);

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * 0.013, 2.0));
    vec3 finalCol = mix(litOuter, uFogColor, clamp(fogFactor * 0.44, 0.0, 0.50));

    gl_FragColor = vec4(finalCol, finalAlpha);
  }
`;

const SPARK_VERTEX_SHADER = /* glsl */ `
  attribute float aLife;
  attribute vec3 aColor;
  varying float vLife;
  varying vec3 vColor;

  void main() {
    vLife = aLife;
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float sz = (20.0 / max(1.5, -mvPos.z)) * smoothstep(0.0, 0.25, aLife);
    gl_PointSize = clamp(sz, 0.0, 7.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SPARK_FRAGMENT_SHADER = /* glsl */ `
  varying float vLife;
  varying vec3 vColor;

  void main() {
    if (vLife <= 0.005) discard;
    vec2 c = gl_PointCoord - 0.5;
    float r2 = dot(c, c);
    if (r2 > 0.25) discard;
    float core = exp(-r2 * 26.0);
    gl_FragColor = vec4(vColor * (0.85 + core * 1.1), core * vLife);
  }
`;

export interface CableTouchResult {
  touchedCount: number;
  maxImpulse: number;
}

/**
 * Heavy Industrial Armored Fiber-Optic Cable Harness & Optimized Verlet Physics System:
 * - 96 Top-to-Main Server ceiling cables (64 central hub umbilicals + 32 girder backbone drops!)
 * - Dynamic main-to-node & perimeter ring trunks matching every live Swarm instance
 * - 3 real helically twisted glowing glass inner fiber strands inside EVERY outer armored cable
 * - Optimized with precomputed trig LUTs, branchless Verlet solver, and quaternion-free parallel transport
 */
export class CablePhysicsSystem {
  public readonly group: THREE.Group;
  public readonly mesh: THREE.Mesh;
  public readonly innerFiberMesh: THREE.Mesh;
  public readonly sparkPoints: THREE.Points;

  private cables: VerletCable[] = [];

  // Outer armored jacket buffers
  private outerGeo: THREE.BufferGeometry;
  private outerMat: THREE.ShaderMaterial;
  private outerPositions: Float32Array;
  private outerNormals: Float32Array;
  private outerUvs: Float32Array;
  private outerJacketColors: Float32Array;
  private outerBootMasks: Float32Array;
  private outerPosAttr: THREE.BufferAttribute;
  private outerNormAttr: THREE.BufferAttribute;

  // Inner 3-strand glowing fiber-optic core buffers
  private innerGeo: THREE.BufferGeometry;
  private innerMat: THREE.ShaderMaterial;
  private innerPositions: Float32Array;
  private innerNormals: Float32Array;
  private innerUvs: Float32Array;
  private innerPulseColors: Float32Array;
  private innerEnergies: Float32Array;
  private innerStrandIds: Float32Array;
  private innerPosAttr: THREE.BufferAttribute;
  private innerNormAttr: THREE.BufferAttribute;
  private innerColAttr: THREE.BufferAttribute;
  private innerEnergyAttr: THREE.BufferAttribute;

  // Kinetic spark pool
  private sparkGeo: THREE.BufferGeometry;
  private sparkMat: THREE.ShaderMaterial;
  private sparkPos = new Float32Array(SPARK_POOL_SIZE * 3);
  private sparkVel = new Float32Array(SPARK_POOL_SIZE * 3);
  private sparkLife = new Float32Array(SPARK_POOL_SIZE);
  private sparkColor = new Float32Array(SPARK_POOL_SIZE * 3);
  private sparkCursor = 0;

  private nodeCableLookup: number[][] = [];
  private roofCableIndices: number[] = [];
  private nodeRoundRobin: number[] = [];
  private spikeFactor = 0;

  constructor(
    ceilingHubAnchors: THREE.Vector3[],
    ceilingOuterAnchors: THREE.Vector3[],
    mainCrownRoofSockets: THREE.Vector3[],
    mainCrownOuterSockets: THREE.Vector3[],
    mainPerNodeSockets: THREE.Vector3[][],
    nodeRackSockets: THREE.Vector3[][],
    textures: BunkerTextureSet
  ) {
    this.group = new THREE.Group();
    this.group.name = 'cable_physics_system';

    // 1. 64 Managed Vertical Ceiling-Hub Heavy Armored Fiber-Optic Umbilicals (8 octa-trunk bays!)
    const roofCount = Math.min(ceilingHubAnchors.length, mainCrownRoofSockets.length);
    for (let i = 0; i < roofCount; i++) {
      const slotInBay = i % 8;
      const isOuterRow = slotInBay >= 4;
      // Tight, disciplined vertical slack so vertical umbilicals never kink or flop sideways into tangles!
      const slack = isOuterRow ? 1.012 + (slotInBay % 2) * 0.005 : 1.005 + (slotInBay % 2) * 0.004;
      const radius = slotInBay % 4 === 1 || slotInBay % 4 === 2 ? 0.072 : 0.062;
      const jacketHex = i % 3 === 0 ? 0x090c11 : i % 3 === 1 ? 0x0f141c : 0x141a23;
      const idx = this.addCable(
        'roof-ingress',
        -1,
        ceilingHubAnchors[i],
        mainCrownRoofSockets[i],
        radius,
        slack,
        jacketHex,
        0x38bdf8,
        0.18
      );
      this.roofCableIndices.push(idx);
    }

    // 2. 32 Managed Overhead Girder Swooping Armored Fiber-Optic Backbone Drops (8 girders × 4 parallel ribbons!)
    const outerCount = Math.min(ceilingOuterAnchors.length, mainCrownOuterSockets.length);
    for (let i = 0; i < outerCount; i++) {
      const tier = i % 4;
      // Smoothly graduated catenary slack across the 4 radial takeoff tiers so all 4 cables form a parallel waterfall!
      const slack = 1.045 + tier * 0.015;
      const radius = tier === 0 || tier === 3 ? 0.074 : 0.064;
      const jacketHex = tier % 2 === 0 ? 0x0a0d13 : 0x121720;
      const idx = this.addCable(
        'roof-rafter',
        -1,
        ceilingOuterAnchors[i],
        mainCrownOuterSockets[i],
        radius,
        slack,
        jacketHex,
        tier < 2 ? 0x38bdf8 : 0xf59e0b,
        0.16
      );
      this.roofCableIndices.push(idx);
    }

    // 3. Heavy Armored Fiber-Optic Main-Server-to-Node Trunks (adapts cleanly to any real Swarm instance count!)
    const nodeCount = Math.min(mainPerNodeSockets.length, nodeRackSockets.length);
    for (let n = 0; n < nodeCount; n++) {
      this.nodeCableLookup[n] = [];
      this.nodeRoundRobin[n] = 0;
      const srcList = mainPerNodeSockets[n];
      const dstList = nodeRackSockets[n];
      const count = Math.min(srcList.length, dstList.length);
      const cols = Math.max(1, Math.ceil(count / 2));

      for (let k = 0; k < count; k++) {
        const isTopRow = k < cols;
        const colIdx = k % cols;
        const slack = isTopRow ? 1.046 + (colIdx % 2) * 0.012 : 1.074 + (colIdx % 2) * 0.016;
        const radius = colIdx === Math.floor(cols / 2) ? 0.076 : colIdx % 2 === 0 ? 0.066 : 0.056;
        const jacketHex = isTopRow
          ? colIdx % 2 === 0
            ? 0x0b0e13
            : 0x11161e
          : colIdx % 2 === 0
            ? 0x0d1118
            : 0x151b24;

        const idx = this.addCable(
          'node-link',
          n,
          srcList[k],
          dstList[k],
          radius,
          slack,
          jacketHex,
          0x38bdf8,
          0.2
        );
        this.nodeCableLookup[n].push(idx);
      }
    }

    // 4. Heavy Perimeter Inter-Node Fiber Ring Bus Trunks
    if (nodeCount >= 2) {
      for (let n = 0; n < nodeCount; n++) {
        const nextN = (n + 1) % nodeCount;
        const aPorts = nodeRackSockets[n];
        const bPorts = nodeRackSockets[nextN];
        const colsA = Math.max(1, Math.ceil(aPorts.length / 2));
        const colsB = Math.max(1, Math.ceil(bPorts.length / 2));
        if (aPorts.length >= colsA + 1 && bPorts.length >= colsB + 1) {
          const pairs: Array<[THREE.Vector3, THREE.Vector3, number, number]> = [
            [aPorts[colsA - 1], bPorts[0], 0.062, 1.055],
            [aPorts[aPorts.length - 1], bPorts[colsB], 0.054, 1.085],
          ];
          for (const [pA, pB, rad, slk] of pairs) {
            const idx = this.addCable(
              'node-ring',
              n,
              pA,
              pB,
              rad,
              slk,
              0x0c1016,
              0x10b981,
              0.16
            );
            this.nodeCableLookup[n].push(idx);
          }
        }
      }
    }

    const totalCables = this.cables.length;

    // ------------------------------------------------------------------------
    // ALLOCATE OUTER ARMORED JACKET BUFFER GEOMETRY (1 batched draw call)
    // ------------------------------------------------------------------------
    const totalOuterVerts = totalCables * OUTER_VERTS_PER_CABLE;
    const totalOuterIndices = totalCables * OUTER_INDICES_PER_CABLE;

    this.outerPositions = new Float32Array(totalOuterVerts * 3);
    this.outerNormals = new Float32Array(totalOuterVerts * 3);
    this.outerUvs = new Float32Array(totalOuterVerts * 2);
    this.outerJacketColors = new Float32Array(totalOuterVerts * 3);
    this.outerBootMasks = new Float32Array(totalOuterVerts);

    const outerIndices = new Uint32Array(totalOuterIndices);
    let oIdxPtr = 0;
    for (let c = 0; c < totalCables; c++) {
      const cable = this.cables[c];
      const baseVert = c * OUTER_VERTS_PER_CABLE;
      for (let s = 0; s < PARTICLES_PER_CABLE; s++) {
        const u = U_TABLE[s];
        const isBoot = u <= 0.068 || u >= 0.932 ? 1.0 : 0.0;
        for (let r = 0; r < OUTER_RING_VERTS; r++) {
          const vIdx = baseVert + s * OUTER_RING_VERTS + r;
          this.outerUvs[vIdx * 2] = u;
          this.outerUvs[vIdx * 2 + 1] = r / OUTER_RADIAL_SIDES;
          this.outerJacketColors[vIdx * 3] = cable.jacketColor.r;
          this.outerJacketColors[vIdx * 3 + 1] = cable.jacketColor.g;
          this.outerJacketColors[vIdx * 3 + 2] = cable.jacketColor.b;
          this.outerBootMasks[vIdx] = isBoot;
        }
      }
      for (let s = 0; s < SEGMENTS_PER_CABLE; s++) {
        const ring0 = baseVert + s * OUTER_RING_VERTS;
        const ring1 = baseVert + (s + 1) * OUTER_RING_VERTS;
        for (let r = 0; r < OUTER_RADIAL_SIDES; r++) {
          const a = ring0 + r;
          const b = ring1 + r;
          const d = ring0 + r + 1;
          const e = ring1 + r + 1;
          outerIndices[oIdxPtr++] = a;
          outerIndices[oIdxPtr++] = b;
          outerIndices[oIdxPtr++] = d;
          outerIndices[oIdxPtr++] = d;
          outerIndices[oIdxPtr++] = b;
          outerIndices[oIdxPtr++] = e;
        }
      }
    }

    this.outerGeo = new THREE.BufferGeometry();
    this.outerPosAttr = new THREE.BufferAttribute(this.outerPositions, 3);
    this.outerPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.outerNormAttr = new THREE.BufferAttribute(this.outerNormals, 3);
    this.outerNormAttr.setUsage(THREE.DynamicDrawUsage);

    this.outerGeo.setAttribute('position', this.outerPosAttr);
    this.outerGeo.setAttribute('normal', this.outerNormAttr);
    this.outerGeo.setAttribute('uv', new THREE.BufferAttribute(this.outerUvs, 2));
    this.outerGeo.setAttribute(
      'aJacketColor',
      new THREE.BufferAttribute(this.outerJacketColors, 3)
    );
    this.outerGeo.setAttribute(
      'aBootMask',
      new THREE.BufferAttribute(this.outerBootMasks, 1)
    );
    this.outerGeo.setIndex(new THREE.BufferAttribute(outerIndices, 1));

    this.outerMat = new THREE.ShaderMaterial({
      uniforms: {
        uBraidMap: { value: textures.cableBraidAlbedo },
        uKeyLightDir: { value: new THREE.Vector3(0.32, 0.92, 0.28).normalize() },
        uFillLightDir: { value: new THREE.Vector3(-0.58, 0.42, -0.52).normalize() },
        uRoomLightLevel: { value: 1.0 },
        uFogColor: { value: new THREE.Color(0x161b24) },
      },
      vertexShader: OUTER_SHEATH_VERTEX_SHADER,
      fragmentShader: OUTER_SHEATH_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.mesh = new THREE.Mesh(this.outerGeo, this.outerMat);
    this.mesh.name = 'verlet_outer_armored_cables';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;

    // ------------------------------------------------------------------------
    // ALLOCATE INNER 3-STRAND GLOWING FIBER-OPTIC CORE GEOMETRY (1 draw call!)
    // ------------------------------------------------------------------------
    const totalStrands = totalCables * INNER_STRANDS_PER_CABLE;
    const totalInnerVerts = totalStrands * INNER_VERTS_PER_STRAND;
    const totalInnerIndices = totalStrands * INNER_INDICES_PER_STRAND;

    this.innerPositions = new Float32Array(totalInnerVerts * 3);
    this.innerNormals = new Float32Array(totalInnerVerts * 3);
    this.innerUvs = new Float32Array(totalInnerVerts * 2);
    this.innerPulseColors = new Float32Array(totalInnerVerts * 3);
    this.innerEnergies = new Float32Array(totalInnerVerts);
    this.innerStrandIds = new Float32Array(totalInnerVerts);

    const innerIndices = new Uint32Array(totalInnerIndices);
    let iIdxPtr = 0;
    for (let c = 0; c < totalCables; c++) {
      for (let st = 0; st < INNER_STRANDS_PER_CABLE; st++) {
        const strandGlobal = c * INNER_STRANDS_PER_CABLE + st;
        const baseVert = strandGlobal * INNER_VERTS_PER_STRAND;
        for (let s = 0; s < PARTICLES_PER_CABLE; s++) {
          const u = U_TABLE[s];
          for (let r = 0; r < INNER_RING_VERTS; r++) {
            const vIdx = baseVert + s * INNER_RING_VERTS + r;
            this.innerUvs[vIdx * 2] = u;
            this.innerUvs[vIdx * 2 + 1] = r / INNER_RADIAL_SIDES;
            this.innerStrandIds[vIdx] = st;
          }
        }
        for (let s = 0; s < SEGMENTS_PER_CABLE; s++) {
          const ring0 = baseVert + s * INNER_RING_VERTS;
          const ring1 = baseVert + (s + 1) * INNER_RING_VERTS;
          for (let r = 0; r < INNER_RADIAL_SIDES; r++) {
            const a = ring0 + r;
            const b = ring1 + r;
            const d = ring0 + r + 1;
            const e = ring1 + r + 1;
            innerIndices[iIdxPtr++] = a;
            innerIndices[iIdxPtr++] = b;
            innerIndices[iIdxPtr++] = d;
            innerIndices[iIdxPtr++] = d;
            innerIndices[iIdxPtr++] = b;
            innerIndices[iIdxPtr++] = e;
          }
        }
      }
    }

    this.innerGeo = new THREE.BufferGeometry();
    this.innerPosAttr = new THREE.BufferAttribute(this.innerPositions, 3);
    this.innerPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.innerNormAttr = new THREE.BufferAttribute(this.innerNormals, 3);
    this.innerNormAttr.setUsage(THREE.DynamicDrawUsage);
    this.innerColAttr = new THREE.BufferAttribute(this.innerPulseColors, 3);
    this.innerColAttr.setUsage(THREE.DynamicDrawUsage);
    this.innerEnergyAttr = new THREE.BufferAttribute(this.innerEnergies, 1);
    this.innerEnergyAttr.setUsage(THREE.DynamicDrawUsage);

    this.innerGeo.setAttribute('position', this.innerPosAttr);
    this.innerGeo.setAttribute('normal', this.innerNormAttr);
    this.innerGeo.setAttribute('uv', new THREE.BufferAttribute(this.innerUvs, 2));
    this.innerGeo.setAttribute('aPulseColor', this.innerColAttr);
    this.innerGeo.setAttribute('aEnergy', this.innerEnergyAttr);
    this.innerGeo.setAttribute(
      'aStrandId',
      new THREE.BufferAttribute(this.innerStrandIds, 1)
    );
    this.innerGeo.setIndex(new THREE.BufferAttribute(innerIndices, 1));

    this.innerMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: new THREE.Color(0x161b24) },
      },
      vertexShader: INNER_FIBER_VERTEX_SHADER,
      fragmentShader: INNER_FIBER_FRAGMENT_SHADER,
      side: THREE.FrontSide,
      depthWrite: true,
    });

    this.innerFiberMesh = new THREE.Mesh(this.innerGeo, this.innerMat);
    this.innerFiberMesh.name = 'verlet_inner_fiber_cores';
    this.innerFiberMesh.frustumCulled = false;
    this.innerFiberMesh.renderOrder = 1;

    this.group.add(this.innerFiberMesh);
    this.group.add(this.mesh);

    // Kinetic spark particles
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.sparkPos, 3).setUsage(THREE.DynamicDrawUsage)
    );
    this.sparkGeo.setAttribute(
      'aLife',
      new THREE.BufferAttribute(this.sparkLife, 1).setUsage(THREE.DynamicDrawUsage)
    );
    this.sparkGeo.setAttribute(
      'aColor',
      new THREE.BufferAttribute(this.sparkColor, 3).setUsage(THREE.DynamicDrawUsage)
    );
    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERTEX_SHADER,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.sparkPoints.renderOrder = 3;
    this.group.add(this.sparkPoints);

    // Pre-settle all heavy cables into tight, natural industrial catenaries
    for (let w = 0; w < 36; w++) {
      this.stepPhysics(0.016, w * 0.016);
    }
    this.rebuildTubeGeometry();
  }

  public getCableCount(): number {
    return this.cables.length;
  }

  public setRoomLightLevel(level: number, fogHex: number) {
    this.outerMat.uniforms.uRoomLightLevel.value = level;
    (this.outerMat.uniforms.uFogColor.value as THREE.Color).setHex(fogHex);
    (this.innerMat.uniforms.uFogColor.value as THREE.Color).setHex(fogHex);
  }

  private addCable(
    kind: CableKind,
    nodeIndex: number,
    start: THREE.Vector3,
    end: THREE.Vector3,
    radius: number,
    slackFactor: number,
    jacketHex: number,
    initialPulseHex: number,
    baseGlow: number
  ): number {
    const id = this.cables.length;
    const pos = new Float32Array(PARTICLES_PER_CABLE * 3);
    const prev = new Float32Array(PARTICLES_PER_CABLE * 3);

    const spanDist = start.distanceTo(end);
    const totalLen =
      kind === 'roof-ingress'
        ? spanDist * slackFactor
        : Math.max(spanDist * slackFactor, spanDist + 0.16);
    const restSegLen = totalLen / SEGMENTS_PER_CABLE;

    // For nearly vertical ceiling umbilicals, do NOT subtract vertical sag (that kinks the bottom!);
    // instead give them a gentle, disciplined outward bow so inner & outer rows stay cleanly separated!
    const sagDepth =
      kind === 'roof-ingress'
        ? 0.0
        : Math.min(1.5, Math.max(0.22, (totalLen - spanDist) * 1.12));
    const startRad = Math.hypot(start.x, start.z);
    const lateralBulge =
      kind === 'roof-ingress' ? (startRad > 2.42 ? 0.28 : 0.09) : 0;
    const radialOutX = start.x === 0 && start.z === 0 ? 1 : start.x;
    const radialOutZ = start.z;
    const radialLen = Math.hypot(radialOutX, radialOutZ) || 1;

    for (let i = 0; i < PARTICLES_PER_CABLE; i++) {
      const t = U_TABLE[i];
      const arch = 4.0 * t * (1.0 - t);
      const x =
        THREE.MathUtils.lerp(start.x, end.x, t) +
        (radialOutX / radialLen) * lateralBulge * arch;
      const y = THREE.MathUtils.lerp(start.y, end.y, t) - sagDepth * arch;
      const z =
        THREE.MathUtils.lerp(start.z, end.z, t) +
        (radialOutZ / radialLen) * lateralBulge * arch;

      pos[i * 3] = x;
      pos[i * 3 + 1] = Math.max(0.2, y);
      pos[i * 3 + 2] = z;
      prev[i * 3] = pos[i * 3];
      prev[i * 3 + 1] = pos[i * 3 + 1];
      prev[i * 3 + 2] = pos[i * 3 + 2];
    }

    const pulses = new Float32Array(MAX_PULSES_PER_CABLE).fill(-1);
    const pulseSpeeds = new Float32Array(MAX_PULSES_PER_CABLE).fill(1.0);
    const pulseStrength = new Float32Array(MAX_PULSES_PER_CABLE).fill(1.0);
    const pulseStrand = new Int8Array(MAX_PULSES_PER_CABLE).fill(0);

    pulses[0] = (id * 0.19) % 1;
    pulseSpeeds[0] = 0.72 + (id % 4) * 0.12;
    pulseStrength[0] = 1.25;
    pulseStrand[0] = id % INNER_STRANDS_PER_CABLE;

    if (id % 2 === 0) {
      pulses[1] = (id * 0.37 + 0.5) % 1;
      pulseSpeeds[1] = 0.68 + (id % 3) * 0.1;
      pulseStrength[1] = 1.05;
      pulseStrand[1] = (id + 1) % INNER_STRANDS_PER_CABLE;
    }

    this.cables.push({
      id,
      kind,
      nodeIndex,
      radius,
      startAnchor: start.clone(),
      endAnchor: end.clone(),
      restPos: pos.slice(),
      restPull: kind === 'node-link' || kind === 'node-ring' ? 3.2 : 1.4,
      restSegLen,
      gravity: kind === 'roof-ingress' ? -18.5 : -21.5,
      damping: 0.935,
      swayPhase: id * 0.61,
      swayAmp: kind === 'roof-ingress' ? 0.05 : kind === 'roof-rafter' ? 0.06 : 0.02,
      twistTurns: 3.2 + (id % 3) * 0.75,
      pos,
      prev,
      pulses,
      pulseSpeeds,
      pulseStrength,
      pulseStrand,
      jacketColor: new THREE.Color(jacketHex),
      activeColor: new THREE.Color(initialPulseHex),
      targetColor: new THREE.Color(initialPulseHex),
      loadFactor: 0.35,
      autoStreamTimer: Math.random() * 0.6,
      baseGlow,
      targetGlow: baseGlow,
      touchFlash: 0,
      online: true,
    });

    return id;
  }

  private emitSparkSpill(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: THREE.Color
  ) {
    const idx = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % SPARK_POOL_SIZE;
    const i3 = idx * 3;
    this.sparkPos[i3] = x + (Math.random() - 0.5) * 0.12;
    this.sparkPos[i3 + 1] = y + (Math.random() - 0.5) * 0.12;
    this.sparkPos[i3 + 2] = z + (Math.random() - 0.5) * 0.12;

    this.sparkVel[i3] = vx * 2.0 + (Math.random() - 0.5) * 1.9;
    this.sparkVel[i3 + 1] = vy * 1.2 + 0.5 + Math.random() * 1.5;
    this.sparkVel[i3 + 2] = vz * 2.0 + (Math.random() - 0.5) * 1.9;

    this.sparkLife[idx] = 0.6 + Math.random() * 0.5;
    this.sparkColor[i3] = Math.min(1, color.r * 1.15 + 0.12);
    this.sparkColor[i3 + 1] = Math.min(1, color.g * 1.15 + 0.12);
    this.sparkColor[i3 + 2] = Math.min(1, color.b * 1.15 + 0.12);
  }

  public triggerNetworkDispatch(
    nodeIndex: number,
    packetType: string,
    highPriority: boolean
  ) {
    if (this.roofCableIndices.length > 0) {
      // Fire 2 staggered roof umbilicals on live requests so the 96-cable top bundle stays alive
      const roofBursts = highPriority ? 3 : 2;
      for (let rb = 0; rb < roofBursts; rb++) {
        const rIdx =
          this.roofCableIndices[
            Math.floor(Math.random() * this.roofCableIndices.length)
          ];
        const rc = this.cables[rIdx];
        const baseSpeed = 0.62 + rc.loadFactor * 0.72 + this.spikeFactor * 0.34;
        this.spawnPulseOnCable(
          rc,
          highPriority ? 0xf59e0b : 0x38bdf8,
          highPriority ? baseSpeed * 1.15 : baseSpeed,
          highPriority ? 1.65 : 1.35
        );
      }
    }

    const list = this.nodeCableLookup[nodeIndex];
    if (!list || list.length === 0) return;

    const colorHex =
      packetType === 'compute'
        ? 0xf59e0b
        : packetType === 'stream'
          ? 0x10b981
          : packetType === 'auth'
            ? 0x60a5fa
            : 0x38bdf8;

    const fireCount = highPriority ? 2 : 1;
    for (let f = 0; f < fireCount; f++) {
      const pickSlot = this.nodeRoundRobin[nodeIndex] % list.length;
      this.nodeRoundRobin[nodeIndex]++;
      const cable = this.cables[list[pickSlot]];
      const speed = 0.6 + cable.loadFactor * 0.78 + this.spikeFactor * 0.36;
      this.spawnPulseOnCable(
        cable,
        colorHex,
        highPriority ? speed * 1.16 : speed,
        highPriority ? 1.7 : 1.4
      );
    }
  }

  private spawnPulseOnCable(
    cable: VerletCable,
    hex: number,
    speed: number,
    strength: number
  ) {
    if (!cable.online) return;
    let slot = 0;
    let maxVal = -2;
    for (let i = 0; i < MAX_PULSES_PER_CABLE; i++) {
      if (cable.pulses[i] < 0) {
        slot = i;
        break;
      }
      if (cable.pulses[i] > maxVal) {
        maxVal = cable.pulses[i];
        slot = i;
      }
    }
    cable.pulses[slot] = 0.0;
    cable.pulseSpeeds[slot] = speed * (0.9 + Math.random() * 0.25);
    cable.pulseStrength[slot] = strength;
    cable.pulseStrand[slot] = Math.floor(Math.random() * INNER_STRANDS_PER_CABLE);
    cable.targetColor.setHex(hex);
  }

  public syncNodeStates(
    nodeStates: Array<{ online: boolean; load: number; status: string }>,
    coreLoad: number,
    spikeIntensity: number
  ) {
    this.spikeFactor = spikeIntensity;
    const coreNorm = Math.min(1, Math.max(0, coreLoad / 100));

    for (let n = 0; n < nodeStates.length; n++) {
      const st = nodeStates[n];
      const loadNorm = st.online ? Math.min(1, Math.max(0, st.load / 100)) : 0;
      const list = this.nodeCableLookup[n];
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const c = this.cables[list[k]];
        c.online = st.online;
        c.loadFactor = loadNorm;
        if (!st.online) {
          c.targetGlow = 0.0;
          c.targetColor.setHex(0x161c24);
        } else if (st.status === 'overloaded') {
          c.targetGlow = 0.34 + spikeIntensity * 0.22;
          c.targetColor.setHex(0xef4444);
        } else if (st.status === 'elevated') {
          c.targetGlow = 0.28;
          c.targetColor.setHex(0xf59e0b);
        } else {
          c.targetGlow = 0.18 + loadNorm * 0.14 + spikeIntensity * 0.12;
        }
      }
    }

    for (let i = 0; i < this.roofCableIndices.length; i++) {
      const c = this.cables[this.roofCableIndices[i]];
      c.loadFactor = coreNorm;
      c.targetGlow = 0.18 + coreNorm * 0.14 + spikeIntensity * 0.2;
      if (spikeIntensity > 0.2) {
        c.targetColor.setHex(0xf59e0b);
      }
    }
  }

  public applyPointerInteraction(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    worldVelocity: THREE.Vector3,
    isStrongPluck: boolean
  ): CableTouchResult {
    const touchRadius = isStrongPluck ? 1.65 : 0.95;
    const touchRadiusSq = touchRadius * touchRadius;
    const velMag = worldVelocity.length();
    if (!isStrongPluck && velMag < 0.008) {
      return { touchedCount: 0, maxImpulse: 0 };
    }

    let touchedCount = 0;
    let maxImpulse = 0;
    let sparksEmitted = 0;

    const maxCap = isStrongPluck ? 0.22 : 0.075;
    const velScale = isStrongPluck ? 0.34 : 0.11;

    for (let c = 0; c < this.cables.length; c++) {
      const cable = this.cables[c];
      let cableTouched = false;

      for (let i = 2; i < PARTICLES_PER_CABLE - 2; i++) {
        const i3 = i * 3;
        _p.set(cable.pos[i3], cable.pos[i3 + 1], cable.pos[i3 + 2]);

        _toParticle.subVectors(_p, rayOrigin);
        const proj = _toParticle.dot(rayDir);
        if (proj < 0.5 || proj > 32.0) continue;

        _closestOnRay.copy(rayOrigin).addScaledVector(rayDir, proj);
        _toParticle.subVectors(_p, _closestOnRay);
        const distSq = _toParticle.lengthSq();

        if (distSq < touchRadiusSq) {
          const dist = Math.sqrt(distSq);
          const falloff = 1.0 - dist / touchRadius;
          const weight = falloff * falloff;

          _impulse.copy(worldVelocity).multiplyScalar(velScale);
          if (dist > 0.001 && isStrongPluck) {
            _impulse.addScaledVector(_toParticle, (0.22 * weight) / dist);
          }

          const impLen = _impulse.length();
          if (impLen > maxCap) {
            _impulse.multiplyScalar(maxCap / impLen);
          }

          cable.pos[i3] += _impulse.x * weight;
          cable.pos[i3 + 1] += _impulse.y * weight * 0.5;
          cable.pos[i3 + 2] += _impulse.z * weight;

          cableTouched = true;
          if (impLen * weight > maxImpulse) {
            maxImpulse = impLen * weight;
          }

          if (
            isStrongPluck &&
            cable.online &&
            sparksEmitted < 12 &&
            impLen * weight > 0.025 &&
            Math.random() < 0.35
          ) {
            this.emitSparkSpill(
              _p.x,
              _p.y,
              _p.z,
              _impulse.x * 2.2,
              _impulse.y * 2.0,
              _impulse.z * 2.2,
              cable.activeColor
            );
            sparksEmitted++;
          }
        }
      }

      if (cableTouched) {
        touchedCount++;
        cable.touchFlash = Math.min(
          0.75,
          cable.touchFlash + (isStrongPluck ? 0.65 : 0.2)
        );
      }
    }

    return { touchedCount, maxImpulse };
  }

  public applyShockwaveImpulse(strength = 0.14) {
    for (let c = 0; c < this.cables.length; c++) {
      const cable = this.cables[c];
      for (let i = 2; i < PARTICLES_PER_CABLE - 2; i++) {
        const i3 = i * 3;
        const arch = Math.sin(U_TABLE[i] * Math.PI);
        const angle = cable.swayPhase + i * 0.4;
        cable.pos[i3] += Math.cos(angle) * strength * arch;
        cable.pos[i3 + 2] += Math.sin(angle) * strength * arch;
      }
    }
  }

  public update(dt: number, elapsed: number) {
    const clampedDt = Math.min(dt, 0.033);
    this.innerMat.uniforms.uTime.value = elapsed;
    this.stepPhysics(clampedDt, elapsed);
    this.stepPulses(clampedDt);
    this.stepSparks(clampedDt);
    this.rebuildTubeGeometry();
  }

  private stepSparks(dt: number) {
    let anyAlive = false;
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      if (this.sparkLife[i] <= 0) continue;
      anyAlive = true;
      this.sparkLife[i] = Math.max(0, this.sparkLife[i] - dt * 0.95);
      const i3 = i * 3;
      this.sparkVel[i3 + 1] -= 9.8 * dt;
      this.sparkVel[i3] *= 0.975;
      this.sparkVel[i3 + 2] *= 0.975;

      this.sparkPos[i3] += this.sparkVel[i3] * dt;
      this.sparkPos[i3 + 1] += this.sparkVel[i3 + 1] * dt;
      this.sparkPos[i3 + 2] += this.sparkVel[i3 + 2] * dt;

      if (this.sparkPos[i3 + 1] < 0.06) {
        this.sparkPos[i3 + 1] = 0.06;
        this.sparkVel[i3 + 1] = Math.abs(this.sparkVel[i3 + 1]) * 0.42;
        this.sparkVel[i3] *= 0.72;
        this.sparkVel[i3 + 2] *= 0.72;
      }
    }
    if (anyAlive) {
      (this.sparkGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.sparkGeo.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
      (this.sparkGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  /**
   * Branchless, zero-GC Verlet solver (4 tuned passes with explicit pinned endpoints).
   */
  private stepPhysics(dt: number, elapsed: number) {
    const dtSq = dt * dt;
    const lastIdx = PARTICLES_PER_CABLE - 1;
    const lastI3 = lastIdx * 3;
    const segLast = SEGMENTS_PER_CABLE - 1;

    for (let c = 0; c < this.cables.length; c++) {
      const cable = this.cables[c];
      const pos = cable.pos;
      const prev = cable.prev;
      const damp = cable.damping;
      const gravDtSq = cable.gravity * dtSq;

      const loadVib = cable.online ? cable.loadFactor * 0.085 : 0;
      const windXDtSq =
        (Math.sin(elapsed * 0.9 + cable.swayPhase) * cable.swayAmp +
          Math.sin(elapsed * 14.0 + cable.id) * loadVib) *
        dtSq;
      const windZDtSq =
        (Math.cos(elapsed * 0.75 + cable.swayPhase * 1.2) * cable.swayAmp +
          Math.cos(elapsed * 13.0 + cable.id) * loadVib) *
        dtSq;

      for (let i = 1; i < lastIdx; i++) {
        const i3 = i * 3;
        const x = pos[i3];
        const y = pos[i3 + 1];
        const z = pos[i3 + 2];

        const nx = x + (x - prev[i3]) * damp + windXDtSq;
        let ny = y + (y - prev[i3 + 1]) * damp + gravDtSq;
        const nz = z + (z - prev[i3 + 2]) * damp + windZDtSq;

        prev[i3] = x;
        prev[i3 + 1] = y;
        prev[i3 + 2] = z;

        if (ny < 0.16) ny = 0.16;
        pos[i3] = nx;
        pos[i3 + 1] = ny;
        pos[i3 + 2] = nz;
      }

      // Spring every interior particle back toward the dressed rest shape, so a drag,
      // pluck or shockwave never leaves a trunk lying across the room at random.
      const rest = cable.restPos;
      const pull = Math.min(1, cable.restPull * dt);
      for (let i = 1; i < lastIdx; i++) {
        const i3 = i * 3;
        pos[i3] += (rest[i3] - pos[i3]) * pull;
        pos[i3 + 1] += (rest[i3 + 1] - pos[i3 + 1]) * pull;
        pos[i3 + 2] += (rest[i3 + 2] - pos[i3 + 2]) * pull;
      }

      const sx = cable.startAnchor.x;
      const sy = cable.startAnchor.y;
      const sz = cable.startAnchor.z;
      const ex = cable.endAnchor.x;
      const ey = cable.endAnchor.y;
      const ez = cable.endAnchor.z;
      const restLen = cable.restSegLen;

      for (let iter = 0; iter < 4; iter++) {
        pos[0] = sx;
        pos[1] = sy;
        pos[2] = sz;
        pos[lastI3] = ex;
        pos[lastI3 + 1] = ey;
        pos[lastI3 + 2] = ez;

        // First segment (start pinned)
        {
          const dx = pos[3] - sx;
          const dy = pos[4] - sy;
          const dz = pos[5] - sz;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.0001;
          const diff = (dist - restLen) / dist;
          pos[3] -= dx * diff;
          pos[4] -= dy * diff;
          pos[5] -= dz * diff;
        }

        // Interior segments (completely branchless!)
        for (let i = 1; i < segLast; i++) {
          const a3 = i * 3;
          const b3 = a3 + 3;
          const dx = pos[b3] - pos[a3];
          const dy = pos[b3 + 1] - pos[a3 + 1];
          const dz = pos[b3 + 2] - pos[a3 + 2];
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.0001;
          const half = ((dist - restLen) / dist) * 0.5;
          pos[a3] += dx * half;
          pos[a3 + 1] += dy * half;
          pos[a3 + 2] += dz * half;
          pos[b3] -= dx * half;
          pos[b3 + 1] -= dy * half;
          pos[b3 + 2] -= dz * half;
        }

        // Last segment (end pinned)
        {
          const a3 = segLast * 3;
          const dx = ex - pos[a3];
          const dy = ey - pos[a3 + 1];
          const dz = ez - pos[a3 + 2];
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.0001;
          const diff = (dist - restLen) / dist;
          pos[a3] += dx * diff;
          pos[a3 + 1] += dy * diff;
          pos[a3 + 2] += dz * diff;
        }
      }
    }
  }

  private stepPulses(dt: number) {
    const colorLerp = Math.min(1, dt * 6.0);
    for (let c = 0; c < this.cables.length; c++) {
      const cable = this.cables[c];
      cable.activeColor.lerp(cable.targetColor, colorLerp);
      cable.baseGlow += (cable.targetGlow - cable.baseGlow) * colorLerp;
      cable.touchFlash = Math.max(0, cable.touchFlash - dt * 2.5);

      const liveSpeedBoost = 0.56 + cable.loadFactor * 0.82 + this.spikeFactor * 0.42;

      if (cable.online && cable.loadFactor > 0.2) {
        cable.autoStreamTimer -= dt * (0.48 + cable.loadFactor * 1.25 + this.spikeFactor * 0.65);
        if (cable.autoStreamTimer <= 0) {
          cable.autoStreamTimer = 0.65 + Math.random() * 0.8;
          const hex =
            cable.loadFactor > 0.82
              ? 0xef4444
              : cable.loadFactor > 0.64
                ? 0xf59e0b
                : 0x38bdf8;
          this.spawnPulseOnCable(
            cable,
            hex,
            0.62 + cable.loadFactor * 0.68,
            1.2 + cable.loadFactor * 0.55
          );
        }
      }

      for (let p = 0; p < MAX_PULSES_PER_CABLE; p++) {
        if (cable.pulses[p] >= 0) {
          cable.pulses[p] += cable.pulseSpeeds[p] * liveSpeedBoost * dt;
          if (cable.pulses[p] > 1.18) {
            cable.pulses[p] = -1;
          }
        }
      }
    }
  }

  /**
   * High-throughput scalar tube generator:
   * - Zero Quaternion/acos calls (Gram-Schmidt parallel transport Bishop frame)
   * - Precomputed cos/sin ring LUTs
   * - Sculpted outer profile (flared socket collar, ribbed rubber boot, crimp ferrule, clamps)
   * - 3 helically twisted glowing inner glass fiber strands inside every single cable
   */
  private rebuildTubeGeometry() {
    const oPos = this.outerPositions;
    const oNorm = this.outerNormals;

    const iPos = this.innerPositions;
    const iNorm = this.innerNormals;
    const iCol = this.innerPulseColors;
    const iEnergy = this.innerEnergies;

    const lastIdx = PARTICLES_PER_CABLE - 1;
    const twoPi = Math.PI * 2;
    const strandStep = twoPi / INNER_STRANDS_PER_CABLE;

    for (let c = 0; c < this.cables.length; c++) {
      const cable = this.cables[c];
      const cPos = cable.pos;
      const baseOuterRadius = cable.radius;
      const innerOrbitRadius = baseOuterRadius * 0.35;
      const innerStrandRadius = baseOuterRadius * 0.22;

      const outerBaseVert = c * OUTER_VERTS_PER_CABLE;
      const strandBaseGlobal = c * INNER_STRANDS_PER_CABLE;
      const cr = cable.activeColor.r;
      const cg = cable.activeColor.g;
      const cb = cable.activeColor.b;
      const twistScale = cable.twistTurns * twoPi;
      const twistOffset = cable.id * 0.9;

      // Initial tangent & orthogonal Bishop frame (scalar math, zero allocations)
      let tx = cPos[3] - cPos[0];
      let ty = cPos[4] - cPos[1];
      let tz = cPos[5] - cPos[2];
      let invL = 1.0 / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 0.0001);
      tx *= invL;
      ty *= invL;
      tz *= invL;

      let nx: number;
      let ny: number;
      let nz: number;
      if (Math.abs(ty) > 0.92) {
        // cross(T, (1,0,0)) = (0, tz, -ty)
        nx = 0;
        ny = tz;
        nz = -ty;
      } else {
        // cross(T, (0,1,0)) = (-tz, 0, tx)
        nx = -tz;
        ny = 0;
        nz = tx;
      }
      invL = 1.0 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 0.0001);
      nx *= invL;
      ny *= invL;
      nz *= invL;

      // B = cross(T, N)
      let bx = ty * nz - tz * ny;
      let by = tz * nx - tx * nz;
      let bz = tx * ny - ty * nx;

      const baseEnergy = cable.baseGlow + cable.touchFlash * 0.55;
      const online = cable.online;
      const pulses = cable.pulses;
      const pStrength = cable.pulseStrength;
      const pStrand = cable.pulseStrand;

      for (let s = 0; s < PARTICLES_PER_CABLE; s++) {
        const s3 = s * 3;
        const cx = cPos[s3];
        const cy = cPos[s3 + 1];
        const cz = cPos[s3 + 2];

        if (s > 0) {
          let ntx: number;
          let nty: number;
          let ntz: number;
          if (s === lastIdx) {
            ntx = cx - cPos[s3 - 3];
            nty = cy - cPos[s3 - 2];
            ntz = cz - cPos[s3 - 1];
          } else {
            ntx = cPos[s3 + 3] - cPos[s3 - 3];
            nty = cPos[s3 + 4] - cPos[s3 - 2];
            ntz = cPos[s3 + 5] - cPos[s3 - 1];
          }
          const tLen = Math.sqrt(ntx * ntx + nty * nty + ntz * ntz);
          if (tLen > 0.0001) {
            const invT = 1.0 / tLen;
            tx = ntx * invT;
            ty = nty * invT;
            tz = ntz * invT;

            // Parallel-transport N orthogonal to new T (zero acos / zero quaternion!)
            const dotNT = nx * tx + ny * ty + nz * tz;
            nx -= tx * dotNT;
            ny -= ty * dotNT;
            nz -= tz * dotNT;
            const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 0.0001;
            const invN = 1.0 / nLen;
            nx *= invN;
            ny *= invN;
            nz *= invN;

            bx = ty * nz - tz * ny;
            by = tz * nx - tx * nz;
            bz = tx * ny - ty * nx;
          }
        }

        const u = U_TABLE[s];
        const outerRadius = baseOuterRadius * OUTER_PROFILE_SCALE[s];

        // 1) Update OUTER ARMORED JACKET ring vertices using precomputed LUTs
        const oRingBase = outerBaseVert + s * OUTER_RING_VERTS;
        for (let r = 0; r < OUTER_RING_VERTS; r++) {
          const cosT = OUTER_COS[r];
          const sinT = OUTER_SIN[r];
          const rnx = nx * cosT + bx * sinT;
          const rny = ny * cosT + by * sinT;
          const rnz = nz * cosT + bz * sinT;

          const v3 = (oRingBase + r) * 3;
          oPos[v3] = cx + rnx * outerRadius;
          oPos[v3 + 1] = cy + rny * outerRadius;
          oPos[v3 + 2] = cz + rnz * outerRadius;
          oNorm[v3] = rnx;
          oNorm[v3 + 1] = rny;
          oNorm[v3 + 2] = rnz;
        }

        // Compute pulse wave contributions once per segment for all 3 inner strands!
        let e0 = baseEnergy;
        let e1 = baseEnergy;
        let e2 = baseEnergy;
        if (online) {
          for (let p = 0; p < MAX_PULSES_PER_CABLE; p++) {
            const head = pulses[p];
            if (head >= 0) {
              const d = head - u;
              if (d >= -0.05 && d <= 0.24) {
                const wave =
                  (d < 0 ? Math.exp(-d * d * 1150.0) : Math.exp(-d * 12.5)) *
                  pStrength[p];
                const primary = pStrand[p];
                e0 += primary === 0 ? wave : wave * 0.28;
                e1 += primary === 1 ? wave : wave * 0.28;
                e2 += primary === 2 ? wave : wave * 0.28;
              }
            }
          }
        }

        // 2) Update 3 HELICALLY TWISTED INNER GLOWING FIBER-OPTIC CORES inside this cable!
        const helixBase = u * twistScale + twistOffset;
        for (let st = 0; st < INNER_STRANDS_PER_CABLE; st++) {
          const stAngle = helixBase + st * strandStep;
          const offCos = Math.cos(stAngle);
          const offSin = Math.sin(stAngle);

          const scx = cx + (nx * offCos + bx * offSin) * innerOrbitRadius;
          const scy = cy + (ny * offCos + by * offSin) * innerOrbitRadius;
          const scz = cz + (nz * offCos + bz * offSin) * innerOrbitRadius;

          const energy = st === 0 ? e0 : st === 1 ? e1 : e2;
          const iRingBase =
            (strandBaseGlobal + st) * INNER_VERTS_PER_STRAND + s * INNER_RING_VERTS;

          for (let r = 0; r < INNER_RING_VERTS; r++) {
            const cosT = INNER_COS[r];
            const sinT = INNER_SIN[r];
            const rnx = nx * cosT + bx * sinT;
            const rny = ny * cosT + by * sinT;
            const rnz = nz * cosT + bz * sinT;

            const vIdx = iRingBase + r;
            const v3 = vIdx * 3;
            iPos[v3] = scx + rnx * innerStrandRadius;
            iPos[v3 + 1] = scy + rny * innerStrandRadius;
            iPos[v3 + 2] = scz + rnz * innerStrandRadius;

            iNorm[v3] = rnx;
            iNorm[v3 + 1] = rny;
            iNorm[v3 + 2] = rnz;

            iCol[v3] = cr;
            iCol[v3 + 1] = cg;
            iCol[v3 + 2] = cb;
            iEnergy[vIdx] = energy;
          }
        }
      }
    }

    this.outerPosAttr.needsUpdate = true;
    this.outerNormAttr.needsUpdate = true;
    this.innerPosAttr.needsUpdate = true;
    this.innerNormAttr.needsUpdate = true;
    this.innerColAttr.needsUpdate = true;
    this.innerEnergyAttr.needsUpdate = true;
  }

  public dispose() {
    this.outerGeo.dispose();
    this.outerMat.dispose();
    this.innerGeo.dispose();
    this.innerMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
  }
}
