/**
 * Shared Dual-Layer Armored Fiber-Optic Cable Mesh Builder.
 *
 * Matches the visual craftsmanship of the Main Room's CablePhysicsSystem:
 *   1) INNER LAYER (1 batched draw call):
 *      3 helically twisted glowing glass fiber-optic cores INSIDE every cable with
 *      animated travelling optical data pulses and white-hot crests.
 *   2) OUTER LAYER (1 batched draw call):
 *      Matte-black open-weave helical kevlar/steel armor braid + smoked translucent
 *      polycarbonate viewing windows + flared socket collars + ribbed strain-relief
 *      rubber boots + machined stainless crimp ferrules + periodic gunmetal clamps.
 *
 * Zero per-frame GC allocations; animates smoothly via uniform updates only.
 */

import * as THREE from 'three';

export interface ArmoredFiberCableSpec {
  curve: THREE.Curve<THREE.Vector3>;
  radius: number;
  fiberColor: number;
  jacketColor?: number;
  /** Tubular subdivision segments along this cable (default 28). */
  segments?: number;
  /** Number of helical twists of the 3 inner fibers along the cable length (default 4.5). */
  twistTurns?: number;
  /** Optical data flow speed multiplier (default 1.0). */
  pulseSpeed?: number;
  /** Direction of data flow (+1 start->end, -1 end->start). */
  dir?: 1 | -1;
  /** Phase offset so adjacent cables pulse independently. */
  phase?: number;
}

export interface ArmoredFiberCableBatch {
  group: THREE.Group;
  update: (elapsed: number, loadFactor: number, roomLightLevel: number) => void;
  dispose: () => void;
}

const OUTER_RADIAL_SIDES = 8;
const OUTER_RING_VERTS = OUTER_RADIAL_SIDES + 1;

const INNER_STRANDS = 3;
const INNER_RADIAL_SIDES = 3;
const INNER_RING_VERTS = INNER_RADIAL_SIDES + 1;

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

function profileScaleForU(u: number): number {
  const distFromEnd = Math.min(u, 1.0 - u);
  if (distFromEnd < 0.008) return 1.44; // Flared compression gland collar base
  if (distFromEnd <= 0.068) return 1.24; // Ribbed rubber strain-relief boot
  if (distFromEnd <= 0.125) return 1.1; // Stainless crimp ferrule
  const bandPhase = (u * 5.0) % 1.0;
  return bandPhase > 0.44 && bandPhase < 0.56 ? 1.16 : 1.0;
}

const INNER_FIBER_VS = /* glsl */ `
  attribute vec3 aFiberColor;
  attribute float aStrandId;
  attribute vec3 aPulseMeta; // x = speed * dir, y = phase, z = baseGlow
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vFiberColor;
  varying float vStrandId;
  varying vec3 vPulseMeta;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vFiberColor = aFiberColor;
    vStrandId = aStrandId;
    vPulseMeta = aPulseMeta;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const INNER_FIBER_FS = /* glsl */ `
  uniform float uTime;
  uniform float uLoadFactor;
  uniform vec3 uFogColor;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vFiberColor;
  varying float vStrandId;
  varying vec3 vPulseMeta;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = max(abs(dot(N, V)), 0.08);
    float coreAlign = pow(ndv, 0.58);
    float cladRim = pow(1.0 - ndv, 2.2) * 0.24;

    vec3 strandTint =
      vStrandId < 0.5
        ? vec3(1.0, 1.0, 1.04)
        : vStrandId < 1.5
          ? vec3(0.74, 0.96, 1.08)
          : vec3(1.06, 0.88, 0.95);

    // Multi-wave travelling optical data pulses inside each individual fiber strand
    float flow = vUv.x * 2.4 - uTime * vPulseMeta.x * (0.55 + uLoadFactor * 0.95) + vPulseMeta.y + vStrandId * 0.37;
    float pA = pow(max(0.0, sin(flow * 6.2831853)), 8.0);
    float pB = pow(max(0.0, sin((flow * 1.7 + 0.41) * 6.2831853)), 10.0);
    float energy = vPulseMeta.z + (pA * 1.15 + pB * 0.95) * (0.55 + uLoadFactor * 0.85);

    float carrier =
      0.82 +
      0.12 * sin(vUv.x * 68.0 - uTime * (6.8 + vStrandId * 1.6) + vStrandId * 2.1) +
      0.06 * sin(vUv.x * 144.0 - uTime * 11.5);

    vec3 darkGlass = vFiberColor * 0.20 * strandTint;
    float pulseBoost = smoothstep(0.05, 0.95, energy);
    vec3 signalGlow =
      vFiberColor * strandTint * (0.38 + energy * 1.78) * carrier * (0.52 + 0.48 * coreAlign + cladRim);
    vec3 whiteHotCore =
      vec3(0.96, 0.99, 1.0) * smoothstep(0.85, 1.75, energy) * 0.85 * coreAlign;

    float endMask = smoothstep(0.045, 0.10, vUv.x) * (1.0 - smoothstep(0.90, 0.955, vUv.x));
    vec3 col = mix(darkGlass, signalGlow + whiteHotCore, endMask * (0.38 + 0.62 * pulseBoost));

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * 0.011, 2.0));
    vec3 finalCol = mix(col, uFogColor, clamp(fogFactor * 0.32, 0.0, 0.38));
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

const OUTER_SHEATH_VS = /* glsl */ `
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

const OUTER_SHEATH_FS = /* glsl */ `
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

    vec2 braidUv = vec2(vUv.x * 38.0, vUv.y * 2.0);
    vec3 braidSample = texture2D(uBraidMap, braidUv).rgb;

    float bandPhase = fract(vUv.x * 5.0);
    float isMetalClamp =
      smoothstep(0.455, 0.472, bandPhase) *
      (1.0 - smoothstep(0.528, 0.545, bandPhase)) *
      (1.0 - vBootMask);
    float clampGroove =
      smoothstep(0.492, 0.50, bandPhase) * (1.0 - smoothstep(0.50, 0.508, bandPhase));

    float bootRib = 0.5 + 0.5 * sin(vUv.x * 320.0);
    float distEnd = min(vUv.x, 1.0 - vUv.x);
    float isCrimpCollar =
      smoothstep(0.064, 0.072, distEnd) * (1.0 - smoothstep(0.095, 0.104, distEnd));
    float isIdRing =
      smoothstep(0.106, 0.111, distEnd) * (1.0 - smoothstep(0.122, 0.128, distEnd));

    // Double-helix matte-black kevlar/steel armor braid with clear viewing windows!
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

    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0);
    vec3 H1 = normalize(L1 + V);
    float specMetal = pow(max(dot(N, H1), 0.0), 42.0);
    float specSheath = pow(max(dot(N, H1), 0.0), 16.0);

    float roomBoost = 0.42 + uRoomLightLevel * 0.72;
    vec3 armorBase = (vJacketColor * 0.62 + braidSample * 0.18 + vec3(0.03, 0.04, 0.05) * fineWire);
    vec3 armorLit = armorBase * (0.28 + diff1 * 0.72 + diff2 * 0.34) * roomBoost + vec3(0.24, 0.28, 0.34) * specSheath * 0.34;

    vec3 bootCol = vec3(0.055, 0.065, 0.08) * (0.45 + 0.55 * bootRib) * (0.35 + diff1 * 0.75) * roomBoost;
    vec3 metalCol = vec3(0.36, 0.40, 0.47) * (0.34 + diff1 * 0.8 + diff2 * 0.35) * roomBoost * (1.0 - clampGroove * 0.45) + vec3(0.75, 0.80, 0.88) * specMetal * 0.65;
    vec3 idCol = vec3(0.76, 0.60, 0.32) * (0.4 + diff1 * 0.75) * roomBoost;

    vec3 hwCol = bootCol;
    hwCol = mix(hwCol, metalCol, max(isMetalClamp, isCrimpCollar));
    hwCol = mix(hwCol, idCol, isIdRing);

    // Clear smoked polycarbonate window reflection between armor braid ribbons
    vec3 windowCol = vec3(0.16, 0.22, 0.30) * (0.25 + fresnel * 0.9) + vec3(0.62, 0.72, 0.84) * specMetal * 0.45;
    vec3 finalSurface = mix(windowCol, armorLit, armorMask);
    finalSurface = mix(finalSurface, hwCol, solidHardware);

    // Alpha: opaque on armor mesh & hardware boots/clamps, translucent polycarbonate window between ribbons!
    float alpha = max(solidHardware, max(armorMask * 0.96, 0.14 + fresnel * 0.34));

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * 0.011, 2.0));
    finalSurface = mix(finalSurface, uFogColor, clamp(fogFactor * 0.34, 0.0, 0.42));

    gl_FragColor = vec4(finalSurface, alpha);
  }
`;

/**
 * Builds a single batched dual-layer armored fiber-optic cable system from any list of 3D curves.
 * Uses only 2 draw calls total (inner glowing 3-strand cores + outer armored braided sheath).
 */
export function buildArmoredFiberCableBatch(
  specs: readonly ArmoredFiberCableSpec[],
  braidTexture: THREE.Texture,
  fogHex = 0x111722
): ArmoredFiberCableBatch {
  const group = new THREE.Group();
  group.name = 'armored_fiber_cable_batch';

  if (specs.length === 0) {
    return {
      group,
      update: () => {},
      dispose: () => {},
    };
  }

  // Count total vertices & indices across all specs
  let totalOuterVerts = 0;
  let totalOuterIndices = 0;
  let totalInnerVerts = 0;
  let totalInnerIndices = 0;

  const segCounts: number[] = [];
  for (let i = 0; i < specs.length; i++) {
    const segs = Math.max(8, specs[i].segments ?? 28);
    segCounts.push(segs);
    const rings = segs + 1;
    totalOuterVerts += rings * OUTER_RING_VERTS;
    totalOuterIndices += segs * OUTER_RADIAL_SIDES * 6;
    totalInnerVerts += INNER_STRANDS * rings * INNER_RING_VERTS;
    totalInnerIndices += INNER_STRANDS * segs * INNER_RADIAL_SIDES * 6;
  }

  const outerPos = new Float32Array(totalOuterVerts * 3);
  const outerNorm = new Float32Array(totalOuterVerts * 3);
  const outerUv = new Float32Array(totalOuterVerts * 2);
  const outerJacketCol = new Float32Array(totalOuterVerts * 3);
  const outerBootMask = new Float32Array(totalOuterVerts);
  const outerIdx = new Uint32Array(totalOuterIndices);

  const innerPos = new Float32Array(totalInnerVerts * 3);
  const innerNorm = new Float32Array(totalInnerVerts * 3);
  const innerUv = new Float32Array(totalInnerVerts * 2);
  const innerFiberCol = new Float32Array(totalInnerVerts * 3);
  const innerStrandId = new Float32Array(totalInnerVerts);
  const innerPulseMeta = new Float32Array(totalInnerVerts * 3);
  const innerIdx = new Uint32Array(totalInnerIndices);

  const pt = new THREE.Vector3();
  const prevTan = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const rotAxis = new THREE.Vector3();
  const qStep = new THREE.Quaternion();
  const tmpCol = new THREE.Color();
  const jacketCol = new THREE.Color();

  let oVertOffset = 0;
  let oIdxOffset = 0;
  let iVertOffset = 0;
  let iIdxOffset = 0;

  for (let c = 0; c < specs.length; c++) {
    const spec = specs[c];
    const segs = segCounts[c];
    const rings = segs + 1;
    const twistTurns = spec.twistTurns ?? 4.5;
    const pulseSpeed = (spec.pulseSpeed ?? 1.0) * (spec.dir ?? 1);
    const phase = spec.phase ?? c * 0.37;
    const baseGlow = 0.24;

    tmpCol.setHex(spec.fiberColor);
    jacketCol.setHex(spec.jacketColor ?? (c % 3 === 0 ? 0x0b0f16 : c % 3 === 1 ? 0x111722 : 0x161d29));

    // Precompute parallel-transport Bishop frame along the curve
    const ptsX = new Float32Array(rings);
    const ptsY = new Float32Array(rings);
    const ptsZ = new Float32Array(rings);
    const normX = new Float32Array(rings);
    const normY = new Float32Array(rings);
    const normZ = new Float32Array(rings);
    const binX = new Float32Array(rings);
    const binY = new Float32Array(rings);
    const binZ = new Float32Array(rings);

    for (let s = 0; s < rings; s++) {
      const u = s / segs;
      spec.curve.getPointAt(u, pt);
      spec.curve.getTangentAt(u, tan).normalize();
      ptsX[s] = pt.x;
      ptsY[s] = pt.y;
      ptsZ[s] = pt.z;

      if (s === 0) {
        if (Math.abs(tan.y) < 0.92) {
          normal.set(0, 1, 0).cross(tan).normalize();
        } else {
          normal.set(1, 0, 0).cross(tan).normalize();
        }
        binormal.crossVectors(tan, normal).normalize();
        prevTan.copy(tan);
      } else {
        rotAxis.crossVectors(prevTan, tan);
        const sinA = rotAxis.length();
        if (sinA > 1e-5) {
          rotAxis.divideScalar(sinA);
          const cosA = THREE.MathUtils.clamp(prevTan.dot(tan), -1, 1);
          qStep.setFromAxisAngle(rotAxis, Math.atan2(sinA, cosA));
          normal.applyQuaternion(qStep).normalize();
        }
        // Re-orthogonalize against tangent
        normal.addScaledVector(tan, -normal.dot(tan)).normalize();
        binormal.crossVectors(tan, normal).normalize();
        prevTan.copy(tan);
      }

      normX[s] = normal.x;
      normY[s] = normal.y;
      normZ[s] = normal.z;
      binX[s] = binormal.x;
      binY[s] = binormal.y;
      binZ[s] = binormal.z;
    }

    // 1. Write Outer Armored Jacket vertices & indices
    const outerBase = oVertOffset;
    for (let s = 0; s < rings; s++) {
      const u = s / segs;
      const rad = spec.radius * profileScaleForU(u);
      const isBoot = u <= 0.068 || u >= 0.932 ? 1.0 : 0.0;
      const cx = ptsX[s];
      const cy = ptsY[s];
      const cz = ptsZ[s];
      const nx = normX[s];
      const ny = normY[s];
      const nz = normZ[s];
      const bx = binX[s];
      const by = binY[s];
      const bz = binZ[s];

      for (let r = 0; r < OUTER_RING_VERTS; r++) {
        const ca = OUTER_COS[r];
        const sa = OUTER_SIN[r];
        const rx = nx * ca + bx * sa;
        const ry = ny * ca + by * sa;
        const rz = nz * ca + bz * sa;

        const v = oVertOffset++;
        outerPos[v * 3] = cx + rx * rad;
        outerPos[v * 3 + 1] = cy + ry * rad;
        outerPos[v * 3 + 2] = cz + rz * rad;
        outerNorm[v * 3] = rx;
        outerNorm[v * 3 + 1] = ry;
        outerNorm[v * 3 + 2] = rz;
        outerUv[v * 2] = u;
        outerUv[v * 2 + 1] = r / OUTER_RADIAL_SIDES;
        outerJacketCol[v * 3] = jacketCol.r;
        outerJacketCol[v * 3 + 1] = jacketCol.g;
        outerJacketCol[v * 3 + 2] = jacketCol.b;
        outerBootMask[v] = isBoot;
      }
    }

    for (let s = 0; s < segs; s++) {
      const ring0 = outerBase + s * OUTER_RING_VERTS;
      const ring1 = outerBase + (s + 1) * OUTER_RING_VERTS;
      for (let r = 0; r < OUTER_RADIAL_SIDES; r++) {
        const a = ring0 + r;
        const b = ring1 + r;
        const d = ring0 + r + 1;
        const e = ring1 + r + 1;
        outerIdx[oIdxOffset++] = a;
        outerIdx[oIdxOffset++] = b;
        outerIdx[oIdxOffset++] = d;
        outerIdx[oIdxOffset++] = d;
        outerIdx[oIdxOffset++] = b;
        outerIdx[oIdxOffset++] = e;
      }
    }

    // 2. Write 3 Helically Twisted Inner Glowing Glass Fiber Strands
    const strandOrbitR = spec.radius * 0.34;
    const strandTubeR = spec.radius * 0.25;
    for (let st = 0; st < INNER_STRANDS; st++) {
      const strandBase = iVertOffset;
      const stAngleOffset = (st / INNER_STRANDS) * Math.PI * 2;
      for (let s = 0; s < rings; s++) {
        const u = s / segs;
        const twist = u * twistTurns * Math.PI * 2 + stAngleOffset;
        const ct = Math.cos(twist);
        const stSin = Math.sin(twist);

        const nx = normX[s];
        const ny = normY[s];
        const nz = normZ[s];
        const bx = binX[s];
        const by = binY[s];
        const bz = binZ[s];

        const scx = ptsX[s] + (nx * ct + bx * stSin) * strandOrbitR;
        const scy = ptsY[s] + (ny * ct + by * stSin) * strandOrbitR;
        const scz = ptsZ[s] + (nz * ct + bz * stSin) * strandOrbitR;

        for (let r = 0; r < INNER_RING_VERTS; r++) {
          const ca = INNER_COS[r];
          const sa = INNER_SIN[r];
          const rx = nx * ca + bx * sa;
          const ry = ny * ca + by * sa;
          const rz = nz * ca + bz * sa;

          const v = iVertOffset++;
          innerPos[v * 3] = scx + rx * strandTubeR;
          innerPos[v * 3 + 1] = scy + ry * strandTubeR;
          innerPos[v * 3 + 2] = scz + rz * strandTubeR;
          innerNorm[v * 3] = rx;
          innerNorm[v * 3 + 1] = ry;
          innerNorm[v * 3 + 2] = rz;
          innerUv[v * 2] = u;
          innerUv[v * 2 + 1] = r / INNER_RADIAL_SIDES;
          innerFiberCol[v * 3] = tmpCol.r;
          innerFiberCol[v * 3 + 1] = tmpCol.g;
          innerFiberCol[v * 3 + 2] = tmpCol.b;
          innerStrandId[v] = st;
          innerPulseMeta[v * 3] = pulseSpeed;
          innerPulseMeta[v * 3 + 1] = phase;
          innerPulseMeta[v * 3 + 2] = baseGlow;
        }
      }

      for (let s = 0; s < segs; s++) {
        const ring0 = strandBase + s * INNER_RING_VERTS;
        const ring1 = strandBase + (s + 1) * INNER_RING_VERTS;
        for (let r = 0; r < INNER_RADIAL_SIDES; r++) {
          const a = ring0 + r;
          const b = ring1 + r;
          const d = ring0 + r + 1;
          const e = ring1 + r + 1;
          innerIdx[iIdxOffset++] = a;
          innerIdx[iIdxOffset++] = b;
          innerIdx[iIdxOffset++] = d;
          innerIdx[iIdxOffset++] = d;
          innerIdx[iIdxOffset++] = b;
          innerIdx[iIdxOffset++] = e;
        }
      }
    }
  }

  const innerGeo = new THREE.BufferGeometry();
  innerGeo.setAttribute('position', new THREE.BufferAttribute(innerPos, 3));
  innerGeo.setAttribute('normal', new THREE.BufferAttribute(innerNorm, 3));
  innerGeo.setAttribute('uv', new THREE.BufferAttribute(innerUv, 2));
  innerGeo.setAttribute('aFiberColor', new THREE.BufferAttribute(innerFiberCol, 3));
  innerGeo.setAttribute('aStrandId', new THREE.BufferAttribute(innerStrandId, 1));
  innerGeo.setAttribute('aPulseMeta', new THREE.BufferAttribute(innerPulseMeta, 3));
  innerGeo.setIndex(new THREE.BufferAttribute(innerIdx, 1));
  innerGeo.computeBoundingSphere();

  const innerMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLoadFactor: { value: 0.4 },
      uFogColor: { value: new THREE.Color(fogHex) },
    },
    vertexShader: INNER_FIBER_VS,
    fragmentShader: INNER_FIBER_FS,
    toneMapped: false,
  });

  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.name = 'armored_inner_fibers';
  innerMesh.renderOrder = 1;
  group.add(innerMesh);

  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.BufferAttribute(outerPos, 3));
  outerGeo.setAttribute('normal', new THREE.BufferAttribute(outerNorm, 3));
  outerGeo.setAttribute('uv', new THREE.BufferAttribute(outerUv, 2));
  outerGeo.setAttribute('aJacketColor', new THREE.BufferAttribute(outerJacketCol, 3));
  outerGeo.setAttribute('aBootMask', new THREE.BufferAttribute(outerBootMask, 1));
  outerGeo.setIndex(new THREE.BufferAttribute(outerIdx, 1));
  outerGeo.computeBoundingSphere();

  const outerMat = new THREE.ShaderMaterial({
    uniforms: {
      uBraidMap: { value: braidTexture },
      uKeyLightDir: { value: new THREE.Vector3(0.32, 0.92, 0.28).normalize() },
      uFillLightDir: { value: new THREE.Vector3(-0.58, 0.42, -0.52).normalize() },
      uRoomLightLevel: { value: 1.0 },
      uFogColor: { value: new THREE.Color(fogHex) },
    },
    vertexShader: OUTER_SHEATH_VS,
    fragmentShader: OUTER_SHEATH_FS,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.name = 'armored_outer_sheath';
  outerMesh.renderOrder = 2;
  group.add(outerMesh);

  const update = (elapsed: number, loadFactor: number, roomLightLevel: number) => {
    innerMat.uniforms.uTime.value = elapsed;
    innerMat.uniforms.uLoadFactor.value = loadFactor;
    outerMat.uniforms.uRoomLightLevel.value = roomLightLevel;
  };

  const dispose = () => {
    innerGeo.dispose();
    innerMat.dispose();
    outerGeo.dispose();
    outerMat.dispose();
    group.clear();
  };

  return { group, update, dispose };
}
