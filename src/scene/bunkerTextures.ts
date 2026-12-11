import * as THREE from 'three';
import { GpuTier, chooseTextureSize, concreteFormwork, epoxyFloor } from './textureRecipes';

export interface BunkerTextureSet {
  concreteAlbedo: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  concreteRoughness: THREE.CanvasTexture;
  floorAlbedo: THREE.CanvasTexture;
  floorBump: THREE.CanvasTexture;
  floorRoughness: THREE.CanvasTexture;
  grateAlbedo: THREE.CanvasTexture;
  grateBump: THREE.CanvasTexture;
  hazardAlbedo: THREE.CanvasTexture;
  mainServerAlbedo: THREE.CanvasTexture;
  mainServerEmissive: THREE.CanvasTexture;
  mainServerBump: THREE.CanvasTexture;
  nodeFaceAlbedo: THREE.CanvasTexture;
  nodeFaceEmissive: THREE.CanvasTexture;
  nodeFaceBump: THREE.CanvasTexture;
  blastDoorAlbedo: THREE.CanvasTexture;
  blastDoorBump: THREE.CanvasTexture;
  cableBraidAlbedo: THREE.CanvasTexture;
  cableBraidBump: THREE.CanvasTexture;
  switchboardFace: THREE.CanvasTexture;
  kouzuBrandAlbedo: THREE.CanvasTexture;
  kouzuBrandEmissive: THREE.CanvasTexture;
  wallGlowHalo: THREE.CanvasTexture;
  dustSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Replace a canvas's pixels with a pure recipe buffer (see textureRecipes.ts). Resizing the
 * canvas also resets any logical-size transform, so putImageData writes 1:1 pixels.
 */
function writeBuffer(
  canvas: HTMLCanvasElement,
  data: Uint8ClampedArray,
  w: number,
  h: number
): void {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const img = ctx.createImageData(w, h);
  img.data.set(data);
  ctx.putImageData(img, 0, 0);
}

function makeCanvas(
  w: number,
  h: number,
  logicalW = w,
  logicalH = h
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  if (w !== logicalW || h !== logicalH) {
    ctx.scale(w / logicalW, h / logicalH);
  }
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a realistic architectural enterprise/tactical data-center PBR texture suite:
 * - Natural architectural poured concrete (warm neutral grey, clean formwork seams)
 * - Realistic 600mm modular raised anti-static data-center floor tiles (speckled HPL grey + bevel seams + corner fasteners)
 * - Perforated cold-aisle airflow steel grating
 * - Woven braided cable jacket albedo + bump maps for round physical cables
 * - Crisp server blade chassis faceplates with realistic subtle LEDs (emerald/white/amber)
 * - Corner electrical switchboard control faceplate
 */
export function createBunkerTextures(
  maxAnisotropy: number,
  /** GPU tier: caps procedural texture resolution (software 512, otherwise 1024). */
  tier: GpuTier = 'desktop'
): BunkerTextureSet {
  const rand = mulberry32(88317);
  const allTextures: THREE.CanvasTexture[] = [];

  const register = (
    canvas: HTMLCanvasElement,
    isColor: boolean,
    rx = 1,
    ry = 1
  ): THREE.CanvasTexture => {
    const t = finalizeTexture(canvas, isColor, maxAnisotropy, rx, ry);
    allTextures.push(t);
    return t;
  };

  // ============================================================================
  // 1. ARCHITECTURAL POURED CONCRETE WALLS (Crisp 1024px Neutral Industrial Concrete)
  // ============================================================================
  const [cAlbCanvas, cAlb] = makeCanvas(1024, 1024, 512, 512);
  const [cBmpCanvas, cBmp] = makeCanvas(1024, 1024, 512, 512);
  const [cRghCanvas, cRgh] = makeCanvas(1024, 1024, 512, 512);

  // Authentic architectural neutral concrete (#8c9197 base)
  cAlb.fillStyle = '#8b9096';
  cAlb.fillRect(0, 0, 512, 512);
  cBmp.fillStyle = '#808080';
  cBmp.fillRect(0, 0, 512, 512);
  cRgh.fillStyle = '#d4d4d4';
  cRgh.fillRect(0, 0, 512, 512);

  // Subtle multi-scale mineral aggregate grain
  for (let i = 0; i < 6000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 1 + rand() * 4.5;
    const delta = Math.floor((rand() - 0.5) * 28);
    const v = 136 + delta;
    cAlb.fillStyle = `rgba(${v},${v + 2},${v + 4},0.22)`;
    cAlb.fillRect(x, y, r, r);

    const bv = 100 + Math.floor(rand() * 56);
    cBmp.fillStyle = `rgba(${bv},${bv},${bv},0.24)`;
    cBmp.fillRect(x, y, r, r);
  }

  // Subtle vertical formwork tonal variation per panel
  const panelRows = 4;
  const panelCols = 2;
  const rowH = 512 / panelRows;
  const colW = 512 / panelCols;

  for (let r = 0; r < panelRows; r++) {
    for (let c = 0; c < panelCols; c++) {
      const tint = Math.floor((rand() - 0.5) * 16);
      cAlb.fillStyle =
        tint > 0
          ? `rgba(220,224,230,${tint / 220})`
          : `rgba(40,44,50,${-tint / 180})`;
      cAlb.fillRect(c * colW, r * rowH, colW, rowH);
    }
  }

  // Clean recessed concrete formwork joints
  for (let r = 0; r < panelRows; r++) {
    const y = r * rowH;
    cAlb.fillStyle = 'rgba(42,46,52,0.72)';
    cAlb.fillRect(0, y, 512, 3);
    cAlb.fillStyle = 'rgba(195,200,206,0.35)';
    cAlb.fillRect(0, y + 3, 512, 2);

    cBmp.fillStyle = '#242424';
    cBmp.fillRect(0, y, 512, 3);
    cBmp.fillStyle = '#c8c8c8';
    cBmp.fillRect(0, y + 3, 512, 2);
  }
  for (let c = 0; c < panelCols; c++) {
    const x = c * colW;
    cAlb.fillStyle = 'rgba(42,46,52,0.65)';
    cAlb.fillRect(x, 0, 3, 512);
    cBmp.fillStyle = '#282828';
    cBmp.fillRect(x, 0, 3, 512);
  }

  // Architectural formwork tie-cone holes
  for (let r = 0; r < panelRows; r++) {
    for (let c = 0; c < panelCols; c++) {
      const y1 = r * rowH + 26;
      const y2 = (r + 1) * rowH - 26;
      const x1 = c * colW + 40;
      const x2 = (c + 1) * colW - 40;
      for (const px of [x1, x2]) {
        for (const py of [y1, y2]) {
          cAlb.fillStyle = '#474c52';
          cAlb.beginPath();
          cAlb.arc(px, py, 4.0, 0, Math.PI * 2);
          cAlb.fill();
          cBmp.fillStyle = '#1a1a1a';
          cBmp.beginPath();
          cBmp.arc(px, py, 4.2, 0, Math.PI * 2);
          cBmp.fill();
        }
      }
    }
  }

  // Board-formed concrete from the pure, tileable recipe (board seams, tie holes, stains).
  {
    const s = chooseTextureSize(tier, 1024);
    const buf = concreteFormwork(s, s, 4417, { boards: 6, tieCols: 4 });
    writeBuffer(cAlbCanvas, buf.albedo, s, s);
    writeBuffer(cBmpCanvas, buf.bump, s, s);
    writeBuffer(cRghCanvas, buf.roughness, s, s);
  }
  const concreteAlbedo = register(cAlbCanvas, true, 4, 2);
  const concreteBump = register(cBmpCanvas, false, 4, 2);
  const concreteRoughness = register(cRghCanvas, false, 4, 2);

  // ============================================================================
  // 2. REALISTIC 600mm RAISED ANTI-STATIC DATA-CENTER ACCESS FLOOR TILES (Crisp 1024px)
  // ============================================================================
  const [fAlbCanvas, fAlb] = makeCanvas(1024, 1024, 512, 512);
  const [fBmpCanvas, fBmp] = makeCanvas(1024, 1024, 512, 512);
  const [fRghCanvas, fRgh] = makeCanvas(1024, 1024, 512, 512);

  // Realistic clean industrial cool-slate HPL laminate tile color (#5d646e)
  fAlb.fillStyle = '#5f6670';
  fAlb.fillRect(0, 0, 512, 512);
  fBmp.fillStyle = '#888888';
  fBmp.fillRect(0, 0, 512, 512);
  fRgh.fillStyle = '#7e7e7e'; // Semi-matte anti-static floor sheen
  fRgh.fillRect(0, 0, 512, 512);

  const tilesPerSide = 4; // 4x4 = 16 raised tiles per texture tile
  const tilePx = 512 / tilesPerSide;

  for (let ty = 0; ty < tilesPerSide; ty++) {
    for (let tx = 0; tx < tilesPerSide; tx++) {
      const x0 = tx * tilePx;
      const y0 = ty * tilePx;

      // Subtle per-tile manufacturing shade variation (super realistic!)
      const shade = 86 + Math.floor((rand() - 0.5) * 14);
      fAlb.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
      fAlb.fillRect(x0 + 2, y0 + 2, tilePx - 4, tilePx - 4);

      const roughShade = 112 + Math.floor((rand() - 0.5) * 24);
      fRgh.fillStyle = `rgb(${roughShade},${roughShade},${roughShade})`;
      fRgh.fillRect(x0 + 2, y0 + 2, tilePx - 4, tilePx - 4);

      // Authentic anti-static conductive vinyl micro-speckles inside each HPL tile
      for (let s = 0; s < 160; s++) {
        const sx = x0 + 4 + rand() * (tilePx - 8);
        const sy = y0 + 4 + rand() * (tilePx - 8);
        const bright = rand() > 0.52;
        fAlb.fillStyle = bright
          ? 'rgba(185,194,205,0.22)'
          : 'rgba(38,43,50,0.28)';
        fAlb.fillRect(sx, sy, 1.8, 1.8);
      }

      // Crisp chamfered tile border & dark precision steel stringer seam
      fAlb.strokeStyle = '#252a31';
      fAlb.lineWidth = 2.5;
      fAlb.strokeRect(x0 + 1, y0 + 1, tilePx - 2, tilePx - 2);

      fAlb.strokeStyle = 'rgba(165,176,188,0.28)';
      fAlb.lineWidth = 1;
      fAlb.strokeRect(x0 + 3.5, y0 + 3.5, tilePx - 7, tilePx - 7);

      fBmp.strokeStyle = '#222222';
      fBmp.lineWidth = 3;
      fBmp.strokeRect(x0 + 1, y0 + 1, tilePx - 2, tilePx - 2);

      // Corner pedestal lock screws
      for (const [cx, cy] of [
        [x0 + 8, y0 + 8],
        [x0 + tilePx - 8, y0 + 8],
        [x0 + 8, y0 + tilePx - 8],
        [x0 + tilePx - 8, y0 + tilePx - 8],
      ]) {
        fAlb.fillStyle = '#38404a';
        fAlb.beginPath();
        fAlb.arc(cx, cy, 2.2, 0, Math.PI * 2);
        fAlb.fill();
        fBmp.fillStyle = '#404040';
        fBmp.beginPath();
        fBmp.arc(cx, cy, 2.4, 0, Math.PI * 2);
        fBmp.fill();
      }
    }
  }

  // Worn epoxy floor from the pure recipe: tile seams, lighter low-roughness wear lanes, scuffs.
  {
    const s = chooseTextureSize(tier, 1024);
    const buf = epoxyFloor(s, s, 9021, { tiles: 4, laneU: [0.25, 0.75], laneWidth: 0.07 });
    writeBuffer(fAlbCanvas, buf.albedo, s, s);
    writeBuffer(fBmpCanvas, buf.bump, s, s);
    writeBuffer(fRghCanvas, buf.roughness, s, s);
  }
  const floorAlbedo = register(fAlbCanvas, true, 12, 12);
  const floorBump = register(fBmpCanvas, false, 12, 12);
  const floorRoughness = register(fRghCanvas, false, 12, 12);

  // ============================================================================
  // 3. PERFORATED COLD-AISLE AIRFLOW FLOOR GRATE
  // ============================================================================
  const [gAlbCanvas, gAlb] = makeCanvas(256, 256);
  const [gBmpCanvas, gBmp] = makeCanvas(256, 256);
  gAlb.fillStyle = '#3c434d';
  gAlb.fillRect(0, 0, 256, 256);
  gBmp.fillStyle = '#b4b4b4';
  gBmp.fillRect(0, 0, 256, 256);

  // Precision rectangular airflow slots
  for (let y = 10; y < 252; y += 20) {
    for (let x = 10; x < 246; x += 40) {
      gAlb.fillStyle = '#11151a';
      gAlb.fillRect(x, y, 28, 9);
      gAlb.strokeStyle = '#626d7a';
      gAlb.lineWidth = 1;
      gAlb.strokeRect(x, y, 28, 9);
      gBmp.fillStyle = '#181818';
      gBmp.fillRect(x, y, 28, 9);
    }
  }
  const grateAlbedo = register(gAlbCanvas, true, 1, 6);
  const grateBump = register(gBmpCanvas, false, 1, 6);

  // ============================================================================
  // 4. INDUSTRIAL SAFETY YELLOW / CHARCOAL CHEVRON TAPE (Restrained, realistic)
  // ============================================================================
  const [hAlbCanvas, hAlb] = makeCanvas(256, 256);
  hAlb.fillStyle = '#20242a';
  hAlb.fillRect(0, 0, 256, 256);
  hAlb.fillStyle = '#d9a126';
  for (let i = -256; i < 512; i += 64) {
    hAlb.beginPath();
    hAlb.moveTo(i, 0);
    hAlb.lineTo(i + 30, 0);
    hAlb.lineTo(i + 30 - 256, 256);
    hAlb.lineTo(i - 256, 256);
    hAlb.closePath();
    hAlb.fill();
  }
  for (let i = 0; i < 550; i++) {
    hAlb.fillStyle = rand() > 0.5 ? 'rgba(20,22,26,0.32)' : 'rgba(90,85,78,0.2)';
    hAlb.fillRect(rand() * 256, rand() * 256, 1 + rand() * 7, 1 + rand() * 2.5);
  }
  const hazardAlbedo = register(hAlbCanvas, true, 8, 1);

  // ============================================================================
  // 5. MAIN SERVER ENTERPRISE BLADE RACK FACEPLATE (Realistic Charcoal & Brushed Aluminum)
  // ============================================================================
  const [msAlbC, msAlb] = makeCanvas(512, 1024);
  const [msEmiC, msEmi] = makeCanvas(512, 1024);
  const [msBmpC, msBmp] = makeCanvas(512, 1024);

  msAlb.fillStyle = '#1b1f25';
  msAlb.fillRect(0, 0, 512, 1024);
  msEmi.fillStyle = '#000000';
  msEmi.fillRect(0, 0, 512, 1024);
  msBmp.fillStyle = '#686868';
  msBmp.fillRect(0, 0, 512, 1024);

  // Brushed aluminum mounting ears
  msAlb.fillStyle = '#5a636e';
  msAlb.fillRect(0, 0, 30, 1024);
  msAlb.fillRect(482, 0, 30, 1024);
  msBmp.fillStyle = '#c4c4c4';
  msBmp.fillRect(0, 0, 30, 1024);
  msBmp.fillRect(482, 0, 30, 1024);

  const bladeCount = 22;
  const bladeH = 1024 / bladeCount;
  for (let b = 0; b < bladeCount; b++) {
    const y = Math.floor(b * bladeH) + 3;
    const h = Math.floor(bladeH) - 6;

    const shade = 34 + Math.floor(rand() * 14);
    msAlb.fillStyle = `rgb(${shade},${shade + 3},${shade + 7})`;
    msAlb.fillRect(36, y, 440, h);
    msAlb.strokeStyle = '#0d1014';
    msAlb.lineWidth = 2;
    msAlb.strokeRect(36, y, 440, h);
    msBmp.fillStyle = '#9e9e9e';
    msBmp.fillRect(38, y + 2, 436, h - 4);

    // Rack hex screws
    for (const sx of [15, 497]) {
      msAlb.fillStyle = '#9aa3ae';
      msAlb.beginPath();
      msAlb.arc(sx, y + h * 0.5, 4.2, 0, Math.PI * 2);
      msAlb.fill();
      msBmp.fillStyle = '#f0f0f0';
      msBmp.beginPath();
      msBmp.arc(sx, y + h * 0.5, 4.2, 0, Math.PI * 2);
      msBmp.fill();
    }

    // Perforated hexagonal-feel intake grille
    msAlb.fillStyle = '#11151a';
    msAlb.fillRect(50, y + 6, 236, h - 12);
    msBmp.fillStyle = '#242424';
    msBmp.fillRect(50, y + 6, 236, h - 12);
    for (let vx = 56; vx < 282; vx += 7) {
      msAlb.fillStyle = '#28303a';
      msAlb.fillRect(vx, y + 6, 2, h - 12);
    }

    // Drive caddies + realistic enterprise green/cool-white/amber micro-LEDs
    msAlb.fillStyle = '#242b34';
    msAlb.fillRect(296, y + 6, 168, h - 12);
    for (let px = 304; px < 454; px += 18) {
      msAlb.fillStyle = '#12161c';
      msAlb.fillRect(px, y + 9, 12, h - 18);
      msBmp.fillStyle = '#202020';
      msBmp.fillRect(px, y + 9, 12, h - 18);

      if (rand() > 0.25) {
        const pick = rand();
        // Realistic enterprise server LEDs: emerald green, crisp white-blue, occasional amber
        const ledColor =
          pick > 0.82 ? '#ffb300' : pick > 0.4 ? '#00e676' : '#e0f7fa';
        msEmi.fillStyle = ledColor;
        msEmi.fillRect(px + 2, y + 11, 3.5, 3);
        msAlb.fillStyle = ledColor;
        msAlb.fillRect(px + 2, y + 11, 3.5, 3);
      }
    }
  }

  const mainServerAlbedo = register(msAlbC, true, 1, 1);
  const mainServerEmissive = register(msEmiC, true, 1, 1);
  const mainServerBump = register(msBmpC, false, 1, 1);

  // ============================================================================
  // 6. SERVER NODE RACK FACEPLATE (Crisp 512x1024 Enterprise Powder-Coated Charcoal)
  // ============================================================================
  const [nAlbC, nAlb] = makeCanvas(512, 1024, 256, 512);
  const [nEmiC, nEmi] = makeCanvas(512, 1024, 256, 512);
  const [nBmpC, nBmp] = makeCanvas(512, 1024, 256, 512);

  nAlb.fillStyle = '#1c2026';
  nAlb.fillRect(0, 0, 256, 512);
  nEmi.fillStyle = '#000000';
  nEmi.fillRect(0, 0, 256, 512);
  nBmp.fillStyle = '#686868';
  nBmp.fillRect(0, 0, 256, 512);

  nAlb.fillStyle = '#4e5661';
  nAlb.fillRect(0, 0, 18, 512);
  nAlb.fillRect(238, 0, 18, 512);

  const nodeSlots = 14;
  const slotH = 512 / nodeSlots;
  for (let s = 0; s < nodeSlots; s++) {
    const y = Math.floor(s * slotH) + 3;
    const h = Math.floor(slotH) - 6;

    nAlb.fillStyle = s % 3 === 0 ? '#272e38' : '#20262f';
    nAlb.fillRect(22, y, 212, h);
    nAlb.strokeStyle = '#0e1116';
    nAlb.lineWidth = 1.5;
    nAlb.strokeRect(22, y, 212, h);
    nBmp.fillStyle = '#9c9c9c';
    nBmp.fillRect(24, y + 2, 208, h - 4);

    // Ventilated mesh door
    nAlb.fillStyle = '#11151a';
    nAlb.fillRect(30, y + 6, 118, h - 12);
    for (let x = 34; x < 146; x += 6) {
      nAlb.fillStyle = '#262e38';
      nAlb.fillRect(x, y + 6, 2, h - 12);
    }

    // Micro activity LEDs (realistic enterprise green & cool white)
    for (let k = 0; k < 5; k++) {
      const px = 156 + k * 14;
      nAlb.fillStyle = '#12161c';
      nAlb.fillRect(px, y + 8, 9, h - 16);
      if (rand() > 0.28) {
        const col = rand() > 0.8 ? '#ffb300' : rand() > 0.35 ? '#00e676' : '#e0f7fa';
        nEmi.fillStyle = col;
        nEmi.fillRect(px + 2, y + 10, 3.5, 3);
        nAlb.fillStyle = col;
        nAlb.fillRect(px + 2, y + 10, 3.5, 3);
      }
    }
  }

  const nodeFaceAlbedo = register(nAlbC, true, 1, 1);
  const nodeFaceEmissive = register(nEmiC, true, 1, 1);
  const nodeFaceBump = register(nBmpC, false, 1, 1);

  // ============================================================================
  // 7. REINFORCED INDUSTRIAL STEEL SECURITY BLAST DOOR
  // ============================================================================
  const [bdAlbC, bdAlb] = makeCanvas(512, 512);
  const [bdBmpC, bdBmp] = makeCanvas(512, 512);

  bdAlb.fillStyle = '#4c545e';
  bdAlb.fillRect(0, 0, 512, 512);
  bdBmp.fillStyle = '#808080';
  bdBmp.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 1800; i++) {
    const v = 64 + Math.floor(rand() * 26);
    bdAlb.fillStyle = `rgba(${v},${v + 3},${v + 6},0.22)`;
    bdAlb.fillRect(rand() * 512, rand() * 512, 6 + rand() * 22, 1.5);
  }

  bdAlb.strokeStyle = '#252a30';
  bdAlb.lineWidth = 8;
  bdAlb.strokeRect(22, 22, 468, 468);
  bdBmp.strokeStyle = '#242424';
  bdBmp.lineWidth = 8;
  bdBmp.strokeRect(22, 22, 468, 468);

  bdAlb.fillStyle = '#1b1f24';
  bdAlb.fillRect(253, 0, 6, 512);

  bdAlb.fillStyle = '#d9a126';
  bdAlb.fillRect(36, 176, 440, 44);
  bdAlb.fillStyle = '#14171c';
  bdAlb.font = 'bold 23px monospace';
  bdAlb.fillText('SECTOR 07 // DATA HALL', 86, 206);

  bdAlb.fillStyle = '#1e2228';
  bdAlb.fillRect(26, 434, 460, 50);
  bdAlb.fillStyle = '#d9a126';
  for (let i = -40; i < 520; i += 44) {
    bdAlb.beginPath();
    bdAlb.moveTo(i, 434);
    bdAlb.lineTo(i + 22, 434);
    bdAlb.lineTo(i - 6, 484);
    bdAlb.lineTo(i - 28, 484);
    bdAlb.closePath();
    bdAlb.fill();
  }

  const blastDoorAlbedo = register(bdAlbC, true, 1, 1);
  const blastDoorBump = register(bdBmpC, false, 1, 1);

  // ============================================================================
  // 8. WOVEN BRAIDED PHYSICAL CABLE JACKET (Albedo + Bump for round tubes!)
  // ============================================================================
  const [cbAlbC, cbAlb] = makeCanvas(256, 256);
  const [cbBmpC, cbBmp] = makeCanvas(256, 256);

  cbAlb.fillStyle = '#1c2026';
  cbAlb.fillRect(0, 0, 256, 256);
  cbBmp.fillStyle = '#606060';
  cbBmp.fillRect(0, 0, 256, 256);

  // Criss-crossing woven nylon/kevlar braid pattern
  cbAlb.lineWidth = 7;
  cbBmp.lineWidth = 7;
  for (let i = -256; i < 512; i += 22) {
    cbAlb.strokeStyle = '#2d333c';
    cbAlb.beginPath();
    cbAlb.moveTo(i, 0);
    cbAlb.lineTo(i + 256, 256);
    cbAlb.stroke();

    cbAlb.strokeStyle = '#15181d';
    cbAlb.beginPath();
    cbAlb.moveTo(i + 11, 0);
    cbAlb.lineTo(i + 267, 256);
    cbAlb.stroke();

    cbAlb.strokeStyle = '#292f38';
    cbAlb.beginPath();
    cbAlb.moveTo(i + 256, 0);
    cbAlb.lineTo(i, 256);
    cbAlb.stroke();

    cbBmp.strokeStyle = '#d0d0d0';
    cbBmp.beginPath();
    cbBmp.moveTo(i, 0);
    cbBmp.lineTo(i + 256, 256);
    cbBmp.stroke();
    cbBmp.beginPath();
    cbBmp.moveTo(i + 256, 0);
    cbBmp.lineTo(i, 256);
    cbBmp.stroke();
  }

  const cableBraidAlbedo = register(cbAlbC, true, 18, 2);
  const cableBraidBump = register(cbBmpC, false, 18, 2);

  // ============================================================================
  // 9. CORNER WALL ELECTRICAL SWITCHBOARD CONTROL PANEL FACEPLATE (Crisp 512x512 POT)
  // ============================================================================
  const [swC, sw] = makeCanvas(512, 512, 256, 384);
  sw.fillStyle = '#313840';
  sw.fillRect(0, 0, 256, 384);
  sw.strokeStyle = '#181c22';
  sw.lineWidth = 8;
  sw.strokeRect(8, 8, 240, 368);

  // Header safety plate
  sw.fillStyle = '#d9a126';
  sw.fillRect(24, 24, 208, 42);
  sw.fillStyle = '#111418';
  sw.font = 'bold 17px monospace';
  sw.fillText('LIGHTING BREAKER', 44, 51);

  // Labels for breaker switch
  sw.fillStyle = '#dfe5ec';
  sw.font = 'bold 16px monospace';
  sw.fillText('ROOM LIGHTS', 72, 108);
  sw.fillStyle = '#9aa6b4';
  sw.font = '13px monospace';
  sw.fillText('CLICK TO TOGGLE', 68, 128);

  // ON / OFF indicators flanking the 3D physical lever slot
  sw.fillStyle = '#16a34a';
  sw.font = 'bold 16px monospace';
  sw.fillText('ON', 118, 174);
  sw.fillStyle = '#dc2626';
  sw.fillText('OFF', 113, 294);

  // Lower voltage spec stencil
  sw.fillStyle = '#1d2229';
  sw.fillRect(28, 318, 200, 38);
  sw.fillStyle = '#9ca8b6';
  sw.font = '12px monospace';
  sw.fillText('480V BAY-01 // 4500K LED', 42, 342);

  const switchboardFace = register(swC, true, 1, 1);

  // ============================================================================
  // 10. KOUZU INDUSTRIES ARCHITECTURAL BACKLIT BRAND SIGNAGE (Ultra-Crisp 2048x512 POT)
  // ============================================================================
  const [kzAlbC, kzAlb] = makeCanvas(2048, 512, 1024, 320);
  const [kzEmC, kzEm] = makeCanvas(2048, 512, 1024, 320);

  // Dark anodized brushed titanium fascia plate for Albedo
  const plateGrad = kzAlb.createLinearGradient(0, 0, 1024, 320);
  plateGrad.addColorStop(0, '#131922');
  plateGrad.addColorStop(0.5, '#1b2330');
  plateGrad.addColorStop(1, '#11161f');
  kzAlb.fillStyle = plateGrad;
  kzAlb.fillRect(0, 0, 1024, 320);

  // Fine horizontal brushed metal grain on fascia plate
  kzAlb.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < 320; y += 3) {
    kzAlb.fillRect(0, y, 1024, 1);
  }

  // Subtle architectural corner bracket hairline details on albedo
  kzAlb.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  kzAlb.lineWidth = 2;
  kzAlb.strokeRect(18, 18, 988, 284);

  // Pure black background on Emissive map so only logo, lettering & light bars glow
  kzEm.fillStyle = '#000000';
  kzEm.fillRect(0, 0, 1024, 320);

  const drawKouzuBrandGraphics = (
    ctx: CanvasRenderingContext2D,
    isEmissive: boolean
  ) => {
    const cx = 148;
    const cy = 160;
    const hexR = 84;

    ctx.save();
    // Outer chamfered hexagonal emblem frame
    ctx.beginPath();
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2 - Math.PI / 2;
      const hx = cx + Math.cos(a) * hexR;
      const hy = cy + Math.sin(a) * hexR;
      if (s === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.strokeStyle = isEmissive ? '#38bdf8' : '#7dd3fc';
    ctx.lineWidth = 7;
    if (isEmissive) {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 18;
    }
    ctx.stroke();

    // Inner precision hex ring
    ctx.beginPath();
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2 - Math.PI / 2;
      const hx = cx + Math.cos(a) * (hexR - 14);
      const hy = cy + Math.sin(a) * (hexR - 14);
      if (s === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.strokeStyle = isEmissive ? 'rgba(56, 189, 248, 0.45)' : 'rgba(125, 211, 252, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Geometric architectural "K" monogram inside the hexagon
    ctx.shadowColor = isEmissive ? '#e0f2fe' : 'transparent';
    ctx.shadowBlur = isEmissive ? 12 : 0;
    ctx.fillStyle = isEmissive ? '#f8fafc' : '#f1f5f9';
    // Vertical spine of K
    ctx.fillRect(cx - 32, cy - 42, 16, 84);
    // Upper diagonal wing of K
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy - 2);
    ctx.lineTo(cx + 22, cy - 42);
    ctx.lineTo(cx + 38, cy - 42);
    ctx.lineTo(cx + 2, cy + 2);
    ctx.closePath();
    ctx.fill();
    // Lower diagonal wing of K (cyan-tipped energy accent)
    ctx.fillStyle = isEmissive ? '#38bdf8' : '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + 4);
    ctx.lineTo(cx + 8, cy - 8);
    ctx.lineTo(cx + 40, cy + 42);
    ctx.lineTo(cx + 21, cy + 42);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Vertical luminous divider between emblem and wordmark
    ctx.save();
    ctx.fillStyle = isEmissive ? '#38bdf8' : '#38bdf8';
    if (isEmissive) {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 14;
    }
    ctx.fillRect(262, 76, 4, 168);
    ctx.restore();

    // Main Primary Wordmark: K O U Z U
    ctx.save();
    ctx.font = '700 112px "IBM Plex Sans", "Inter", system-ui, sans-serif';
    ctx.textBaseline = 'alphabetic';
    const wordGrad = ctx.createLinearGradient(0, 74, 0, 178);
    wordGrad.addColorStop(0, '#ffffff');
    wordGrad.addColorStop(0.55, '#eef6ff');
    wordGrad.addColorStop(1, '#bae6fd');
    ctx.fillStyle = wordGrad;
    if (isEmissive) {
      ctx.shadowColor = 'rgba(186, 230, 253, 0.85)';
      ctx.shadowBlur = 16;
    }
    const kouzuLetters = ['K', 'O', 'U', 'Z', 'U'];
    let lx = 302;
    for (const ch of kouzuLetters) {
      ctx.fillText(ch, lx, 168);
      lx += ctx.measureText(ch).width + 26;
    }
    ctx.restore();

    // Accent horizontal light rule between KOUZU and INDUSTRIES
    ctx.save();
    const barGrad = ctx.createLinearGradient(304, 0, 956, 0);
    barGrad.addColorStop(0, '#38bdf8');
    barGrad.addColorStop(0.75, '#0ea5e9');
    barGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
    ctx.fillStyle = barGrad;
    if (isEmissive) {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10;
    }
    ctx.fillRect(304, 188, 650, 4);
    ctx.restore();

    // Secondary Wordmark: I N D U S T R I E S
    ctx.save();
    ctx.font = '600 40px "IBM Plex Sans", "Inter", system-ui, sans-serif';
    ctx.fillStyle = isEmissive ? '#7dd3fc' : '#93c5fd';
    if (isEmissive) {
      ctx.shadowColor = 'rgba(56, 189, 248, 0.75)';
      ctx.shadowBlur = 12;
    }
    const subLetters = 'INDUSTRIES'.split('');
    let sx = 306;
    for (const ch of subLetters) {
      ctx.fillText(ch, sx, 244);
      sx += ctx.measureText(ch).width + 20;
    }
    ctx.restore();

    // Minimal precision architectural division stamp (top-right)
    ctx.save();
    ctx.font = '600 18px "IBM Plex Mono", monospace';
    ctx.fillStyle = isEmissive ? 'rgba(125, 211, 252, 0.65)' : 'rgba(148, 163, 184, 0.75)';
    ctx.textAlign = 'right';
    ctx.fillText('SWARM INFRASTRUCTURE // CORE-01', 964, 62);
    ctx.restore();
  };

  drawKouzuBrandGraphics(kzAlb, false);
  drawKouzuBrandGraphics(kzEm, true);

  const kouzuBrandAlbedo = register(kzAlbC, true, 1, 1);
  kouzuBrandAlbedo.wrapS = THREE.ClampToEdgeWrapping;
  kouzuBrandAlbedo.wrapT = THREE.ClampToEdgeWrapping;

  const kouzuBrandEmissive = register(kzEmC, true, 1, 1);
  kouzuBrandEmissive.wrapS = THREE.ClampToEdgeWrapping;
  kouzuBrandEmissive.wrapT = THREE.ClampToEdgeWrapping;

  // Soft wide elliptical wall-wash glow sprite for authentic backlit concrete halo (zero GPU lights!)
  const [wgCanvas, wgCtx] = makeCanvas(256, 128);
  wgCtx.save();
  wgCtx.translate(128, 64);
  wgCtx.scale(1.0, 0.52);
  const wgGrad = wgCtx.createRadialGradient(0, 0, 12, 0, 0, 124);
  wgGrad.addColorStop(0, 'rgba(125, 211, 252, 0.92)');
  wgGrad.addColorStop(0.35, 'rgba(56, 189, 248, 0.45)');
  wgGrad.addColorStop(0.7, 'rgba(14, 165, 233, 0.14)');
  wgGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
  wgCtx.fillStyle = wgGrad;
  wgCtx.fillRect(-128, -128, 256, 256);
  wgCtx.restore();
  const wallGlowHalo = register(wgCanvas, true, 1, 1);
  wallGlowHalo.wrapS = THREE.ClampToEdgeWrapping;
  wallGlowHalo.wrapT = THREE.ClampToEdgeWrapping;

  // ============================================================================
  // 11. SUBTLE DUST MOTE SPRITE & SOFT CONTACT SHADOW
  // ============================================================================
  const [dCanvas, dCtx] = makeCanvas(64, 64);
  const dGrad = dCtx.createRadialGradient(32, 32, 0, 32, 32, 30);
  dGrad.addColorStop(0, 'rgba(240,245,250,0.85)');
  dGrad.addColorStop(0.4, 'rgba(200,215,230,0.3)');
  dGrad.addColorStop(1, 'rgba(0,0,0,0)');
  dCtx.fillStyle = dGrad;
  dCtx.fillRect(0, 0, 64, 64);
  const dustSprite = register(dCanvas, true, 1, 1);
  dustSprite.wrapS = THREE.ClampToEdgeWrapping;
  dustSprite.wrapT = THREE.ClampToEdgeWrapping;

  const [csCanvas, csCtx] = makeCanvas(128, 128);
  const csGrad = csCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  csGrad.addColorStop(0, 'rgba(0,0,0,0.72)');
  csGrad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  csGrad.addColorStop(1, 'rgba(0,0,0,0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactShadow = register(csCanvas, true, 1, 1);
  contactShadow.wrapS = THREE.ClampToEdgeWrapping;
  contactShadow.wrapT = THREE.ClampToEdgeWrapping;

  return {
    concreteAlbedo,
    concreteBump,
    concreteRoughness,
    floorAlbedo,
    floorBump,
    floorRoughness,
    grateAlbedo,
    grateBump,
    hazardAlbedo,
    mainServerAlbedo,
    mainServerEmissive,
    mainServerBump,
    nodeFaceAlbedo,
    nodeFaceEmissive,
    nodeFaceBump,
    blastDoorAlbedo,
    blastDoorBump,
    cableBraidAlbedo,
    cableBraidBump,
    switchboardFace,
    kouzuBrandAlbedo,
    kouzuBrandEmissive,
    wallGlowHalo,
    dustSprite,
    contactShadow,
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
    },
  };
}
