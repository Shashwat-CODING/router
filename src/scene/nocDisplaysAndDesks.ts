import * as THREE from 'three';
import {
  RequestLogEntry,
  RouterSummary,
  ServerNodeState,
} from '../types/router';
import { BUNKER_CEILING_Y, BUNKER_RADIUS, computeLoadRgbColor } from './bunkerArchitecture';

export interface WorkstationSeatAnchor {
  id: string;
  /** World position of the seat floor pivot (y = 0) */
  position: THREE.Vector3;
  /** World Y rotation facing the desk monitors (+Z local faces monitors & big wall) */
  facingY: number;
  /** Operator gender for balanced men & women crew */
  gender: 'male' | 'female';
  /** Display name / role tag */
  role: string;
}

export interface NocDisplaysAndDesksRig {
  group: THREE.Group;
  screenPickables: THREE.Object3D[];
  seatAnchors: WorkstationSeatAnchor[];
  update: (
    dt: number,
    elapsed: number,
    summary: RouterSummary,
    nodes: ServerNodeState[],
    logs: RequestLogEntry[],
    robotStatuses: Array<{ code: string; task: string; target: string; battery: number }>,
    fanRgbOn: boolean
  ) => void;
  dispose: () => void;
}

const _pcFanRgbColor = new THREE.Color();
const _pcFanOffColor = new THREE.Color(0x222832);

interface LiveCanvasScreen {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  kind: 'topology' | 'telemetry' | 'fleet' | 'desktop_code' | 'desktop_metrics' | 'desktop_nodes';
}

function createLiveCanvas(
  w: number,
  h: number,
  maxAniso: number,
  kind: LiveCanvasScreen['kind']
): LiveCanvasScreen {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.anisotropy = maxAniso;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return { canvas, ctx, texture, kind };
}

/**
 * Helper to create a curved rounded-corner extruded desktop or shell shape (zero sharp blocks!)
 */
function createCrescentDeskGeometry(
  width: number,
  depth: number,
  thickness: number
): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const r = 0.24;
  const shape = new THREE.Shape();
  // Front-left corner (operator side is -Y in 2D shape before rotating X by +PI/2)
  shape.moveTo(-hw + r, -hd);
  // Subtle ergonomic concave cutout on operator side
  shape.quadraticCurveTo(0, -hd + 0.34, hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  // Subtle sweeping curve on rear edge
  shape.quadraticCurveTo(0, hd + 0.16, -hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.032,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

/**
 * Creates a rounded chamfered rectangle geometry for chair cushions, bezels, & towers
 */
function createRoundedPanelGeometry(
  w: number,
  h: number,
  d: number,
  radius: number,
  bevel = 0.025
): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const r = Math.min(radius, hw * 0.45, hh * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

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
 * Builds an open cylindrical curved screen mesh facing INWARD along +Z (concave cinema wrap!)
 */
function createCurvedDisplayGeometry(
  arcWidth: number,
  height: number,
  curveRadius: number,
  segments = 28
): THREE.BufferGeometry {
  const thetaLen = arcWidth / curveRadius;
  const geo = new THREE.CylinderGeometry(
    curveRadius,
    curveRadius,
    height,
    segments,
    1,
    true,
    Math.PI - thetaLen * 0.5,
    thetaLen
  );
  // Shift so center of curved screen passes through z = 0, concave facing +Z
  geo.translate(0, 0, curveRadius);
  // Flip faces inward and fix UV horizontal orientation so text reads left-to-right!
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const index = geo.index;
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      const c = index.getX(i + 2);
      index.setX(i + 1, c);
      index.setX(i + 2, b);
    }
  }
  for (let i = 0; i < uv.count; i++) {
    uv.setX(i, 1 - uv.getX(i));
  }
  geo.computeVertexNormals();
  return geo;
}

function drawWallTopology(
  sc: LiveCanvasScreen,
  summary: RouterSummary,
  nodes: ServerNodeState[],
  elapsed: number
) {
  const { ctx, canvas } = sc;
  const W = canvas.width;
  const H = canvas.height;

  ctx.fillStyle = '#080d16';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  ctx.fillStyle = '#10192b';
  ctx.fillRect(0, 0, W, 58);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 56, W, 3);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px "IBM Plex Sans", sans-serif';
  ctx.fillText('AETHER MESH  //  SWARM TOPOLOGY & THERMAL MAP', 24, 37);

  const badgeCol = summary.spikeActive ? '#ef4444' : '#10b981';
  ctx.fillStyle = badgeCol;
  ctx.fillRect(W - 196, 14, 172, 30);
  ctx.fillStyle = '#070b12';
  ctx.font = '700 15px "IBM Plex Mono", monospace';
  ctx.fillText(summary.spikeActive ? 'SURGE ACTIVE' : 'MESH OPTIMAL', W - 178, 34);

  const cx = W * 0.27;
  const cy = H * 0.56;
  const radius = Math.min(W * 0.2, H * 0.34);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.lineWidth = 1.5;
  for (const r of [radius * 0.45, radius * 0.78, radius * 1.05]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const sweepA = (elapsed * 0.85) % (Math.PI * 2);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, radius * 1.04, sweepA, sweepA + 0.48);
  ctx.closePath();
  ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
  ctx.fill();

  const count = Math.max(1, nodes.length);
  for (let i = 0; i < count; i++) {
    const n = nodes[i];
    const a = (i / count) * Math.PI * 2 - Math.PI / 2;
    const nx = cx + Math.cos(a) * radius;
    const ny = cy + Math.sin(a) * radius;

    const col = !n?.online
      ? '#ef4444'
      : n.load >= 80
        ? '#f97316'
        : n.load >= 55
          ? '#38bdf8'
          : '#10b981';

    ctx.strokeStyle = !n?.online ? 'rgba(239, 68, 68, 0.35)' : 'rgba(56, 189, 248, 0.48)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(nx, ny);
    ctx.stroke();

    if (n?.online) {
      const p = (elapsed * (0.7 + (n.load / 100) * 1.1) + i * 0.23) % 1;
      const px = cx + (nx - cx) * p;
      const py = cy + (ny - cy) * p;
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(px, py, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(nx, ny, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(n ? n.code : `N${i}`, nx, ny - 2);
    ctx.fillStyle = col;
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.fillText(n?.online ? `${Math.round(n.load)}%` : 'OFF', nx, ny + 11);
  }

  ctx.fillStyle = '#0ea5e9';
  ctx.beginPath();
  ctx.arc(cx, cy, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#070b12';
  ctx.font = '700 13px "IBM Plex Mono", monospace';
  ctx.fillText('CORE', cx, cy - 3);
  ctx.font = '700 16px "IBM Plex Mono", monospace';
  ctx.fillText(`${Math.round(summary.coreLoad)}%`, cx, cy + 15);
  ctx.textAlign = 'left';

  const rx = W * 0.54;
  const rw = W * 0.43;
  ctx.fillStyle = '#111a2a';
  ctx.fillRect(rx, 76, rw, H - 96);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 14px "IBM Plex Mono", monospace';
  ctx.fillText('LIVE SERVER TOWER LOAD & THERMAL MATRIX', rx + 18, 106);

  const displayNodes = nodes.slice(0, 10);
  const rowH = Math.min(34, (H - 150) / Math.max(1, displayNodes.length));
  displayNodes.forEach((n, idx) => {
    const ry = 122 + idx * rowH;
    const pct = n.online ? Math.round(n.load) : 0;
    const temp = n.online ? (31 + pct * 0.45).toFixed(1) : '22.4';
    const barCol = !n.online
      ? '#ef4444'
      : pct >= 82
        ? '#f43f5e'
        : pct >= 60
          ? '#f59e0b'
          : '#10b981';

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 13px "IBM Plex Mono", monospace';
    ctx.fillText(n.code, rx + 18, ry + 18);

    const bx = rx + 82;
    const bw = rw - 210;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx, ry + 7, bw, 13);
    ctx.fillStyle = barCol;
    ctx.fillRect(bx, ry + 7, Math.max(3, (bw * pct) / 100), 13);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.fillText(n.online ? `${pct}%` : 'DOWN', bx + bw + 12, ry + 18);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`${temp}°C`, bx + bw + 66, ry + 18);
  });

  sc.texture.needsUpdate = true;
}

function drawWallTelemetry(
  sc: LiveCanvasScreen,
  summary: RouterSummary,
  logs: RequestLogEntry[],
  history: number[],
  elapsed: number
) {
  const { ctx, canvas } = sc;
  const W = canvas.width;
  const H = canvas.height;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#101827';
  ctx.fillRect(0, 0, W, 58);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(0, 56, W, 3);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px "IBM Plex Sans", sans-serif';
  ctx.fillText('GLOBAL THROUGHPUT  //  LIVE PACKET TELEMETRY', 24, 37);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '600 15px "IBM Plex Mono", monospace';
  ctx.fillText(`UPTIME ${Math.floor(elapsed / 60)}m ${Math.floor(elapsed % 60)}s`, W - 210, 36);

  const kpis = [
    { label: 'CLUSTER LOAD', val: `${Math.round(summary.coreLoad)}%`, col: '#38bdf8' },
    { label: 'LIVE RPS', val: `${summary.liveRps.toFixed(1)}/s`, col: '#10b981' },
    { label: 'ACTIVE NODES', val: `${summary.onlineNodes}/${summary.totalNodes}`, col: '#fbbf24' },
    { label: 'TOTAL ROUTED', val: `${summary.requestsTotal.toLocaleString()}`, col: '#a78bfa' },
  ];
  const cardW = (W - 72) / 4;
  kpis.forEach((k, i) => {
    const x = 24 + i * (cardW + 8);
    ctx.fillStyle = '#131c2e';
    ctx.fillRect(x, 74, cardW, 84);
    ctx.fillStyle = k.col;
    ctx.fillRect(x, 74, 4, 84);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.fillText(k.label, x + 16, 98);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 30px "IBM Plex Mono", monospace';
    ctx.fillText(k.val, x + 16, 138);
  });

  const gx = 24;
  const gy = 176;
  const gw = W * 0.62 - 24;
  const gh = H - gy - 24;
  ctx.fillStyle = '#0e1524';
  ctx.fillRect(gx, gy, gw, gh);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 4; i++) {
    const y = gy + (gh * i) / 5;
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + gw, y);
    ctx.stroke();
  }

  if (history.length > 2) {
    ctx.beginPath();
    for (let i = 0; i < history.length; i++) {
      const px = gx + (i / (history.length - 1)) * gw;
      const py = gy + gh - (Math.min(100, history[i]) / 100) * (gh - 28) - 14;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.lineTo(gx + gw, gy + gh);
    ctx.lineTo(gx, gy + gh);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, gy, 0, gy + gh);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = grad;
    ctx.fill();
  }

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 13px "IBM Plex Mono", monospace';
  ctx.fillText('REAL-TIME CORE LOAD WAVEFORM (%)', gx + 14, gy + 24);

  const lx = W * 0.62 + 16;
  const lw = W - lx - 24;
  ctx.fillStyle = '#0e1524';
  ctx.fillRect(lx, gy, lw, gh);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 13px "IBM Plex Mono", monospace';
  ctx.fillText('LIVE ROUTING STREAM', lx + 14, gy + 24);

  logs.slice(0, 9).forEach((l, idx) => {
    const ry = gy + 48 + idx * 28;
    ctx.fillStyle = idx % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'transparent';
    ctx.fillRect(lx + 8, ry - 16, lw - 16, 24);

    ctx.fillStyle = '#64748b';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.fillText(l.timestamp, lx + 14, ry);

    ctx.fillStyle = l.statusCode >= 500 ? '#f43f5e' : l.statusCode >= 400 ? '#fbbf24' : '#10b981';
    ctx.fillText(`${l.statusCode}`, lx + 96, ry);

    const targets = Object.keys(l.routes).slice(0, 2).join(', ').toUpperCase() || 'CORE';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(targets, lx + 140, ry);
  });

  sc.texture.needsUpdate = true;
}

function drawWallFleet(
  sc: LiveCanvasScreen,
  summary: RouterSummary,
  robots: Array<{ code: string; task: string; target: string; battery: number }>
) {
  const { ctx, canvas } = sc;
  const W = canvas.width;
  const H = canvas.height;

  ctx.fillStyle = '#0a0e17';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#111a2b';
  ctx.fillRect(0, 0, W, 58);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 56, W, 3);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px "IBM Plex Sans", sans-serif';
  ctx.fillText('AUTOMATED MAINTENANCE MECH FLEET  &  NOC OPS', 24, 37);

  ctx.fillStyle = '#10b981';
  ctx.font = '700 14px "IBM Plex Mono", monospace';
  ctx.fillText('4 SERVICE ROBOTS  ·  10 ENGINEERS ON SHIFT', W - 385, 35);

  const cardW = (W * 0.56 - 40) / 2;
  const cardH = (H - 104) / 2;
  robots.slice(0, 4).forEach((bot, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 24 + col * (cardW + 14);
    const y = 76 + row * (cardH + 14);

    ctx.fillStyle = '#131d2f';
    ctx.fillRect(x, y, cardW, cardH);
    ctx.fillStyle = bot.task === 'SERVICING' ? '#f59e0b' : '#38bdf8';
    ctx.fillRect(x, y, cardW, 4);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px "IBM Plex Mono", monospace';
    ctx.fillText(bot.code, x + 16, y + 36);

    ctx.fillStyle = bot.task === 'SERVICING' ? '#fbbf24' : '#38bdf8';
    ctx.font = '700 13px "IBM Plex Mono", monospace';
    ctx.fillText(bot.task, x + cardW - 104, y + 34);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.fillText(`TARGET: ${bot.target}`, x + 16, y + 72);
    ctx.fillText(`POWER: ${Math.round(bot.battery)}%`, x + 16, y + 100);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x + 16, y + 114, cardW - 32, 12);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(x + 16, y + 114, ((cardW - 32) * bot.battery) / 100, 12);
  });

  const rx = W * 0.58;
  const rw = W - rx - 24;
  ctx.fillStyle = '#131d2f';
  ctx.fillRect(rx, 76, rw, H - 96);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 15px "IBM Plex Mono", monospace';
  ctx.fillText('DATA HALL CREW ROSTER', rx + 18, 108);

  const roster = [
    ['CONSOLE 01', 'MAYA K.', 'TOPOLOGY OPS', '#38bdf8'],
    ['CONSOLE 02', 'MARCUS D.', 'TRAFFIC CTRL', '#38bdf8'],
    ['CONSOLE 03', 'PRIYA S.', 'THERMAL OPS', '#10b981'],
    ['CONSOLE 04', 'LIAM R.', 'CORE ROUTING', '#10b981'],
    ['CONSOLE 05', 'ELENA V.', 'SECURITY OPS', '#a78bfa'],
    ['CONSOLE 06', 'DEVON T.', 'FLEET DISPATCH', '#a78bfa'],
    ['FLOOR CREW', '4 ENGINEERS', 'TOWER SERVICE', '#fbbf24'],
  ];
  roster.forEach((r, idx) => {
    const ry = 136 + idx * 42;
    ctx.fillStyle = idx % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'transparent';
    ctx.fillRect(rx + 12, ry - 20, rw - 24, 34);
    ctx.fillStyle = r[3];
    ctx.fillRect(rx + 12, ry - 20, 4, 34);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.fillText(r[0], rx + 26, ry);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 13px "IBM Plex Sans", sans-serif';
    ctx.fillText(r[1], rx + 126, ry);
    ctx.fillStyle = r[3];
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(r[2], rx + rw - 118, ry);
  });

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 12px "IBM Plex Mono", monospace';
  ctx.fillText(
    `QUEUE: ${summary.totalInQueue}   ·   ONLINE: ${summary.onlineNodes}/${summary.totalNodes}`,
    rx + 20,
    H - 36
  );

  sc.texture.needsUpdate = true;
}

function drawDesktopScreen(
  sc: LiveCanvasScreen,
  summary: RouterSummary,
  nodes: ServerNodeState[],
  elapsed: number
) {
  const { ctx, canvas, kind } = sc;
  const W = canvas.width;
  const H = canvas.height;

  ctx.fillStyle = '#0b101b';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#151e30';
  ctx.fillRect(0, 0, W, 24);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(10, 8, 8, 8);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 11px "IBM Plex Mono", monospace';
  ctx.fillText(
    kind === 'desktop_code'
      ? 'SSH // SWARM-CTL'
      : kind === 'desktop_metrics'
        ? 'TELEMETRY // LIVE'
        : 'TOWER INSPECTOR',
    26,
    16
  );

  if (kind === 'desktop_code') {
    const lines = [
      `$ swarmctl status --live`,
      `CORE_LOAD   ${Math.round(summary.coreLoad)}%  [OK]`,
      `LIVE_RPS    ${summary.liveRps.toFixed(1)} req/s`,
      `QUEUE_DEPTH ${summary.totalInQueue}`,
      `NODES_UP    ${summary.onlineNodes}/${summary.totalNodes}`,
      `> sync thermal_loop_chiller...`,
      `> balance shard_mesh --auto`,
      `> mech_fleet heartbeat: 4/4 OK`,
      `> latency p99: ${(11 + (summary.coreLoad % 9)).toFixed(1)}ms`,
    ];
    const scrollShift = Math.floor(elapsed * 2) % 3;
    ctx.font = '500 12px "IBM Plex Mono", monospace';
    lines.forEach((ln, i) => {
      ctx.fillStyle = i === 0 ? '#38bdf8' : i % 3 === 0 ? '#10b981' : '#cbd5e1';
      ctx.fillText(ln, 14, 48 + ((i + scrollShift) % lines.length) * 20);
    });
  } else if (kind === 'desktop_metrics') {
    ctx.fillStyle = '#131c2e';
    ctx.fillRect(12, 34, W - 24, 66);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 28px "IBM Plex Mono", monospace';
    ctx.fillText(`${Math.round(summary.coreLoad)}%`, 24, 78);
    ctx.fillStyle = '#10b981';
    ctx.font = '600 14px "IBM Plex Mono", monospace';
    ctx.fillText(`${summary.liveRps.toFixed(1)} rps`, W - 110, 74);

    const barCount = 16;
    const bw = (W - 36) / barCount;
    for (let i = 0; i < barCount; i++) {
      const hFrac = 0.25 + 0.65 * Math.abs(Math.sin(elapsed * 1.9 + i * 0.55));
      const bh = hFrac * (H - 134);
      ctx.fillStyle = hFrac > 0.78 ? '#f59e0b' : '#38bdf8';
      ctx.fillRect(16 + i * bw, H - 16 - bh, bw - 4, bh);
    }
  } else {
    const cols = 2;
    const tileW = (W - 34) / cols;
    nodes.slice(0, 8).forEach((n, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const x = 12 + c * (tileW + 10);
      const y = 34 + r * 48;
      ctx.fillStyle = '#131c2e';
      ctx.fillRect(x, y, tileW, 40);
      ctx.fillStyle = !n.online ? '#ef4444' : n.load > 75 ? '#f59e0b' : '#10b981';
      ctx.fillRect(x, y, 4, 40);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 12px "IBM Plex Mono", monospace';
      ctx.fillText(n.code, x + 10, y + 18);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.fillText(n.online ? `${Math.round(n.load)}%` : 'OFF', x + 10, y + 33);
    });
  }

  sc.texture.needsUpdate = true;
}

/**
 * Builds Tower-Scale Monumental Curved Big Display Walls (15.6 × 6.4),
 * 2 Curved Suspended Overhead Gantry Displays (9.4 × 3.5), and
 * 6 Sculpted Crescent Multi-Monitor Executive Desktop Workstations (desk height 1.56)
 * matching the 5.6-unit server towers with zero blocky primitives and zero lag!
 */
export function buildNocDisplaysAndDesks(
  maxAniso: number,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean
): NocDisplaysAndDesksRig {
  const group = new THREE.Group();
  group.name = 'noc_displays_and_workstations';

  const screenPickables: THREE.Object3D[] = [];
  const seatAnchors: WorkstationSeatAnchor[] = [];
  const disposablesGeo: THREE.BufferGeometry[] = [];
  const disposablesMat: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposablesGeo.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposablesMat.push(m);
    return m;
  };

  // Shared Studio PBR Materials
  const darkChassisMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x151a24, roughness: 0.42, metalness: 0.68 })
  );
  const satinGunmetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x262f3e, roughness: 0.48, metalness: 0.58 })
  );
  const brushedAlumMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xa4aebc, roughness: 0.3, metalness: 0.86 })
  );
  const deskTopMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1c2330, roughness: 0.54, metalness: 0.18 })
  );
  const deskWalnutMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5d4331, roughness: 0.52, metalness: 0.08 })
  );
  const chairFabricMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x222a38, roughness: 0.84, metalness: 0.05 })
  );
  const chairAccentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.55, metalness: 0.12 })
  );
  const deskPadMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.92, metalness: 0.02 })
  );
  const accentLedCyan = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.55,
      roughness: 0.22,
    })
  );
  const accentLedEmerald = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 1.45,
      roughness: 0.22,
    })
  );
  const glassSideMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f1a2c,
      roughness: 0.1,
      metalness: 0.28,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    })
  );
  const contactShadowMat = trackMat(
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

  // Live Procedural Power-of-Two CanvasTextures (zero shimmering/tearing + crisp trilinear mipmaps!)
  const wallScreens: LiveCanvasScreen[] = [
    createLiveCanvas(1024, 512, maxAniso, 'topology'),
    createLiveCanvas(1024, 512, maxAniso, 'telemetry'),
    createLiveCanvas(1024, 512, maxAniso, 'fleet'),
  ];
  const desktopScreens: LiveCanvasScreen[] = [
    createLiveCanvas(512, 256, maxAniso, 'desktop_code'),
    createLiveCanvas(512, 256, maxAniso, 'desktop_metrics'),
    createLiveCanvas(512, 256, maxAniso, 'desktop_nodes'),
  ];

  const wallScreenMats = wallScreens.map((sc) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map: sc.texture,
        emissive: 0xffffff,
        emissiveMap: sc.texture,
        emissiveIntensity: 0.9,
        roughness: 0.22,
        metalness: 0.1,
      })
    )
  );

  const desktopScreenMats = desktopScreens.map((sc) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map: sc.texture,
        emissive: 0xffffff,
        emissiveMap: sc.texture,
        emissiveIntensity: 0.88,
        roughness: 0.2,
        metalness: 0.12,
      })
    )
  );

  const darkShroudMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x121721,
      roughness: 0.45,
      metalness: 0.65,
      side: THREE.DoubleSide,
    })
  );

  // ============================================================================
  // 1. THREE MONUMENTAL CURVED CINEMA-SCALE NOC DISPLAY WALLS (15.6m × 6.4m!)
  // ============================================================================
  const sides = 8;
  const apothem = BUNKER_RADIUS * Math.cos(Math.PI / sides); // ~24.02m

  const createArcTube = (
    arcW: number,
    curveR: number,
    tubeR: number,
    zOff = 0
  ): THREE.TubeGeometry => {
    const halfA = arcW / (2 * curveR);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const a = -halfA + (i / 20) * halfA * 2;
      pts.push(
        new THREE.Vector3(
          Math.sin(a) * curveR,
          0,
          curveR * (1 - Math.cos(a)) + zOff
        )
      );
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, tubeR, 10, false);
  };

  // Curved screen + matching curved shell shroud + sculpted beveled truss pylons!
  const wallArcW = 15.2;
  const wallArcH = 6.1;
  const wallCurveR = 34.0;
  const wallScreenGeo = trackGeo(createCurvedDisplayGeometry(wallArcW, wallArcH, wallCurveR, 28));
  const wallBackShroudGeo = trackGeo(
    createCurvedDisplayGeometry(wallArcW + 0.48, wallArcH + 0.44, wallCurveR + 0.25, 28)
  );
  const wallRimArcGeo = trackGeo(createArcTube(wallArcW + 0.46, wallCurveR, 0.14, 0.02));
  const wallLedArcGeo = trackGeo(createArcTube(wallArcW - 0.6, wallCurveR, 0.048, 0.08));
  const wallSideTrimGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, wallArcH + 0.36, 10));

  // Sculpted tapered architectural floor-to-screen truss columns
  const pylonColGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.34, 8.6, 12));
  const pylonFootGeo = trackGeo(new THREE.CylinderGeometry(0.58, 0.72, 0.24, 12));
  const pylonBraceGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 1.35, 10));

  const bigWallConfigs = [
    { sideIndex: 6, screenIdx: 0 }, // West (-X) — prominent right in default camera view!
    { sideIndex: 2, screenIdx: 1 }, // East (+X) — Throughput Telemetry Wall
    { sideIndex: 4, screenIdx: 2 }, // South (+Z) — Maintenance Mech Fleet & Ops Wall
  ];

  bigWallConfigs.forEach(({ sideIndex, screenIdx }) => {
    const faceAngle = (sideIndex / sides) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.y = -faceAngle;

    const wallAnchor = new THREE.Group();
    wallAnchor.position.set(0, 0, -apothem + 1.32);

    // 3 Heavy sculpted floor-grounded cylindrical steel support towers behind the curved wall
    for (const px of [-5.8, 0, 5.8]) {
      const zCurveOff = (px * px) / (2 * wallCurveR);
      const pylon = new THREE.Mesh(pylonColGeo, darkChassisMat);
      pylon.position.set(px, 4.3, zCurveOff - 0.52);
      pylon.castShadow = !isSoftwareGl;
      pylon.receiveShadow = true;
      wallAnchor.add(pylon);

      const foot = new THREE.Mesh(pylonFootGeo, brushedAlumMat);
      foot.position.set(px, 0.12, zCurveOff - 0.52);
      wallAnchor.add(foot);

      for (const sy of [2.5, 5.2, 7.6]) {
        const brace = new THREE.Mesh(pylonBraceGeo, brushedAlumMat);
        brace.rotation.x = Math.PI / 2;
        brace.position.set(px, sy, zCurveOff - 0.92);
        wallAnchor.add(brace);
      }
    }

    const screenY = 5.25; // Spans y = 2.2 to y = 8.3 (taller than 5.6m server racks, clean below 9.8m catwalk!)

    // Curved rear aerospace housing shroud
    const backShell = new THREE.Mesh(wallBackShroudGeo, darkShroudMat);
    backShell.position.set(0, screenY, -0.18);
    backShell.castShadow = !isSoftwareGl;
    backShell.receiveShadow = true;
    wallAnchor.add(backShell);

    // Sculpted curved top, bottom, and side brushed-aluminum cinema rims
    for (const ry of [screenY + wallArcH * 0.5 + 0.14, screenY - wallArcH * 0.5 - 0.14]) {
      const rim = new THREE.Mesh(wallRimArcGeo, brushedAlumMat);
      rim.position.set(0, ry, 0);
      wallAnchor.add(rim);
    }
    const edgeA = (wallArcW + 0.42) / (2 * wallCurveR);
    for (const sgn of [-1, 1]) {
      const sideTrim = new THREE.Mesh(wallSideTrimGeo, brushedAlumMat);
      sideTrim.position.set(
        sgn * Math.sin(edgeA) * wallCurveR,
        screenY,
        wallCurveR * (1 - Math.cos(edgeA))
      );
      wallAnchor.add(sideTrim);
    }

    // Curved cyan LED accent underglow strip
    const ledArc = new THREE.Mesh(wallLedArcGeo, accentLedCyan);
    ledArc.position.set(0, screenY - wallArcH * 0.5 - 0.28, 0);
    wallAnchor.add(ledArc);

    // Curved Clickable Panoramic Display Surface
    const screenMesh = new THREE.Mesh(wallScreenGeo, wallScreenMats[screenIdx]);
    screenMesh.position.set(0, screenY, 0.03);
    screenMesh.userData.screenTarget = 'router';
    wallAnchor.add(screenMesh);
    screenPickables.push(screenMesh);

    holder.add(wallAnchor);
    group.add(holder);
  });

  // ============================================================================
  // 2. TWO HUGE CURVED DUAL-SIDED OVERHEAD GANTRY BOARDS (9.4m × 3.5m!)
  // ============================================================================
  const gantryW = 9.2;
  const gantryH = 3.4;
  const gantryR = 22.0;
  const gantryFrontGeo = trackGeo(createCurvedDisplayGeometry(gantryW, gantryH, gantryR, 20));
  const gantryRimGeo = trackGeo(createArcTube(gantryW + 0.28, gantryR, 0.13, 0.02));
  const gantryHangerGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 5.2, 10));

  const gantryConfigs = [
    { angle: -Math.PI * 0.75, radius: 15.8, screenIdx: 1 }, // NW bay
    { angle: Math.PI * 0.25, radius: 15.8, screenIdx: 0 }, // SE bay
  ];

  gantryConfigs.forEach(({ angle, radius, screenIdx }) => {
    const gGroup = new THREE.Group();
    const gy = 10.6;
    gGroup.position.set(Math.cos(angle) * radius, gy, Math.sin(angle) * radius);
    gGroup.lookAt(0, gy - 1.5, 0);

    // Front concave display facing room center
    const frontScr = new THREE.Mesh(gantryFrontGeo, wallScreenMats[screenIdx]);
    frontScr.position.z = 0.12;
    frontScr.userData.screenTarget = 'router';
    gGroup.add(frontScr);
    screenPickables.push(frontScr);

    // Back display facing outer perimeter
    const backScr = new THREE.Mesh(gantryFrontGeo, wallScreenMats[(screenIdx + 1) % 3]);
    backScr.rotation.y = Math.PI;
    backScr.position.z = -0.12;
    backScr.userData.screenTarget = 'router';
    gGroup.add(backScr);
    screenPickables.push(backScr);

    for (const ry of [gantryH * 0.5 + 0.08, -gantryH * 0.5 - 0.08]) {
      const rim = new THREE.Mesh(gantryRimGeo, brushedAlumMat);
      rim.position.set(0, ry, 0.1);
      gGroup.add(rim);
    }

    const rodLen = BUNKER_CEILING_Y - gy - 0.7;
    for (const rx of [-3.4, 3.4]) {
      const rod = new THREE.Mesh(gantryHangerGeo, brushedAlumMat);
      rod.scale.y = rodLen / 5.2;
      rod.position.set(rx, rodLen * 0.5 + gantryH * 0.5, 0.2);
      gGroup.add(rod);
    }

    group.add(gGroup);
  });

  // ============================================================================
  // 3. SIX TOWER-SCALE SCULPTED CRESCENT NOC WORKSTATIONS (Desk H = 1.56, W = 4.7!)
  // ============================================================================
  const deskSlabGeo = trackGeo(createCrescentDeskGeometry(4.75, 2.05, 0.13));
  const deskPadGeo = trackGeo(createRoundedPanelGeometry(1.95, 0.85, 0.02, 0.1, 0.008));
  deskPadGeo.rotateX(Math.PI / 2);

  // Sculpted cantilevered tubular steel C-frame legs (zero flat boxes!)
  const legCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.07, -0.72),
    new THREE.Vector3(0, 0.07, 0.72),
    new THREE.Vector3(0, 0.78, 0.76),
    new THREE.Vector3(0, 1.5, 0.65),
    new THREE.Vector3(0, 1.5, -0.68),
  ]);
  const legTubeGeo = trackGeo(new THREE.TubeGeometry(legCurve, 24, 0.082, 10, false));
  const modestyGeo = trackGeo(createRoundedPanelGeometry(4.2, 0.74, 0.07, 0.14, 0.02));

  // Center Curved 49-inch Ultrawide Monitor + 2 Sleek Beveled Side Wing Monitors!
  const centerMonShellGeo = trackGeo(createRoundedPanelGeometry(2.05, 1.06, 0.08, 0.08, 0.022));
  const centerMonScrGeo = trackGeo(new THREE.PlaneGeometry(1.94, 0.96));
  const sideMonShellGeo = trackGeo(createRoundedPanelGeometry(1.26, 0.86, 0.07, 0.07, 0.02));
  const sideMonScrGeo = trackGeo(new THREE.PlaneGeometry(1.16, 0.76));
  const monPostGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.082, 1.05, 12));
  const monCrossbarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.45, 0, -0.22),
    new THREE.Vector3(-0.7, 0, 0.02),
    new THREE.Vector3(0, 0, 0.08),
    new THREE.Vector3(0.7, 0, 0.02),
    new THREE.Vector3(1.45, 0, -0.22),
  ]);
  const monArmTubeGeo = trackGeo(new THREE.TubeGeometry(monCrossbarCurve, 20, 0.045, 8, false));

  // Sculpted Full-Tower Liquid-Cooled Workstation PC with Glowing Triple RGB Fans
  const pcChassisGeo = trackGeo(createRoundedPanelGeometry(0.62, 1.24, 1.15, 0.09, 0.025));
  const pcGlassGeo = trackGeo(new THREE.PlaneGeometry(0.95, 1.0));
  const pcFanRingGeo = trackGeo(new THREE.TorusGeometry(0.15, 0.028, 8, 20));
  const pcFanHubGeo = trackGeo(new THREE.TorusGeometry(0.052, 0.015, 6, 14));
  const pcFanRgbMats = [0, 1, 2].map(() =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.8,
        roughness: 0.18,
        metalness: 0.12,
      })
    )
  );

  // Mechanical Keyboard, Ergonomic Sculpted Mouse, Thermal Coffee Tumbler
  const kbBodyGeo = trackGeo(createRoundedPanelGeometry(0.94, 0.34, 0.055, 0.04, 0.012));
  kbBodyGeo.rotateX(Math.PI / 2);
  const kbGlowGeo = trackGeo(new THREE.PlaneGeometry(0.86, 0.25));
  const mouseGeo = trackGeo(new THREE.SphereGeometry(0.11, 12, 10));
  mouseGeo.scale(0.72, 0.45, 1.18);
  const mugLathePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.082, 0.0),
    new THREE.Vector2(0.095, 0.22),
    new THREE.Vector2(0.088, 0.24),
    new THREE.Vector2(0.075, 0.24),
    new THREE.Vector2(0.072, 0.04),
  ];
  const mugGeo = trackGeo(new THREE.LatheGeometry(mugLathePts, 14));
  const deskShadowGeo = trackGeo(new THREE.PlaneGeometry(6.4, 5.2));

  // Sculpted Ergonomic Executive Mesh Swivel Chair (Seat Y = 0.96, Backrest up to 2.55!)
  const chairStarArmGeo = trackGeo(new THREE.CapsuleGeometry(0.045, 0.62, 5, 8));
  chairStarArmGeo.rotateZ(Math.PI / 2);
  const chairWheelGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.055, 10));
  chairWheelGeo.rotateZ(Math.PI / 2);
  const chairLiftGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.092, 0.74, 12));
  const chairSeatGeo = trackGeo(createRoundedPanelGeometry(1.12, 1.04, 0.16, 0.22, 0.04));
  chairSeatGeo.rotateX(Math.PI / 2);
  const chairBackGeo = trackGeo(createRoundedPanelGeometry(1.02, 1.32, 0.13, 0.24, 0.035));
  const chairHeadrestGeo = trackGeo(createRoundedPanelGeometry(0.66, 0.3, 0.12, 0.12, 0.03));
  const chairArmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, -0.18),
    new THREE.Vector3(0, 0.38, -0.22),
    new THREE.Vector3(0, 0.44, 0.34),
  ]);
  const chairArmTubeGeo = trackGeo(new THREE.TubeGeometry(chairArmCurve, 14, 0.052, 8, false));

  const buildDesktopWorkstation = (
    id: string,
    sideIndex: number,
    lateralOffset: number,
    gender: 'male' | 'female',
    role: string,
    matShift: number
  ) => {
    const faceAngle = (sideIndex / sides) * Math.PI * 2;
    const distFromCenter = apothem - 5.45; // ~18.57m — generous space between outer robots & giant curved wall!

    const wallNormalX = Math.sin(faceAngle);
    const wallNormalZ = -Math.cos(faceAngle);
    const tangentX = Math.cos(faceAngle);
    const tangentZ = Math.sin(faceAngle);

    const wx = wallNormalX * distFromCenter + tangentX * lateralOffset;
    const wz = wallNormalZ * distFromCenter + tangentZ * lateralOffset;
    const facingY = Math.atan2(wallNormalX, wallNormalZ);

    const station = new THREE.Group();
    station.name = `noc_station_${id}`;
    station.position.set(wx, 0, wz);
    station.rotation.y = facingY;

    const shadow = new THREE.Mesh(deskShadowGeo, contactShadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.016, -0.55);
    station.add(shadow);

    // Sculpted Crescent Executive Desktop (y = 1.56)
    const deskTop = new THREE.Mesh(deskSlabGeo, deskTopMat);
    deskTop.position.set(0, 1.56, 0);
    deskTop.castShadow = !isSoftwareGl;
    deskTop.receiveShadow = true;
    station.add(deskTop);

    // Warm walnut under-bevel accent & cantilevered C-legs
    const modesty = new THREE.Mesh(modestyGeo, deskWalnutMat);
    modesty.position.set(0, 1.08, 0.84);
    modesty.castShadow = !isSoftwareGl;
    modesty.receiveShadow = true;
    station.add(modesty);

    for (const lx of [-2.05, 2.05]) {
      const leg = new THREE.Mesh(legTubeGeo, brushedAlumMat);
      leg.position.set(lx, 0, 0);
      leg.castShadow = !isSoftwareGl;
      leg.receiveShadow = true;
      station.add(leg);
    }

    // Desk Mat, Mechanical Backlit Keyboard, Sculpted Mouse, Lathe Coffee Tumbler
    const pad = new THREE.Mesh(deskPadGeo, deskPadMat);
    pad.position.set(-0.22, 1.64, -0.34);
    station.add(pad);

    const kb = new THREE.Mesh(kbBodyGeo, darkChassisMat);
    kb.position.set(-0.34, 1.67, -0.36);
    station.add(kb);

    const kbGlow = new THREE.Mesh(kbGlowGeo, accentLedCyan);
    kbGlow.rotation.x = -Math.PI / 2;
    kbGlow.position.set(-0.34, 1.702, -0.36);
    station.add(kbGlow);

    const mouse = new THREE.Mesh(mouseGeo, satinGunmetalMat);
    mouse.position.set(0.42, 1.68, -0.34);
    station.add(mouse);

    const mug = new THREE.Mesh(mugGeo, brushedAlumMat);
    mug.position.set(-1.45, 1.63, -0.32);
    station.add(mug);

    // Liquid-Cooled Full-Tower Workstation PC with 3 Glowing RGB Cooling Fan Rings!
    const pcGroup = new THREE.Group();
    pcGroup.position.set(1.88, 2.25, 0.12);
    const towerBody = new THREE.Mesh(pcChassisGeo, darkChassisMat);
    towerBody.castShadow = !isSoftwareGl;
    towerBody.receiveShadow = true;
    pcGroup.add(towerBody);

    const glassPanel = new THREE.Mesh(pcGlassGeo, glassSideMat);
    glassPanel.rotation.y = -Math.PI / 2;
    glassPanel.position.x = -0.315;
    glassPanel.renderOrder = 2;
    pcGroup.add(glassPanel);

    const fanYs = [-0.32, 0.0, 0.32];
    for (let fi = 0; fi < fanYs.length; fi++) {
      const fy = fanYs[fi];
      const fMat = pcFanRgbMats[(fi + matShift) % 3];
      const fanRing = new THREE.Mesh(pcFanRingGeo, fMat);
      fanRing.position.set(-0.18, fy, -0.52);
      pcGroup.add(fanRing);

      const fanHub = new THREE.Mesh(pcFanHubGeo, fMat);
      fanHub.position.set(-0.18, fy, -0.52);
      pcGroup.add(fanHub);
    }
    station.add(pcGroup);

    // Curved Triple-Monitor Panoramic Array (Center Ultrawide + 2 Angled Side Wings!)
    const standPost = new THREE.Mesh(monPostGeo, brushedAlumMat);
    standPost.position.set(-0.22, 2.12, 0.68);
    station.add(standPost);

    const armTube = new THREE.Mesh(monArmTubeGeo, brushedAlumMat);
    armTube.position.set(-0.22, 2.42, 0.6);
    station.add(armTube);

    // Center Ultrawide Monitor
    const centerMon = new THREE.Group();
    centerMon.position.set(-0.22, 2.42, 0.56);
    const cShell = new THREE.Mesh(centerMonShellGeo, darkChassisMat);
    cShell.castShadow = !isSoftwareGl;
    centerMon.add(cShell);
    const cScr = new THREE.Mesh(centerMonScrGeo, desktopScreenMats[(matShift + 1) % 3]);
    cScr.rotation.y = Math.PI;
    cScr.position.z = -0.044;
    cScr.userData.screenTarget = 'router';
    centerMon.add(cScr);
    screenPickables.push(cScr);
    station.add(centerMon);

    // Left & Right Angled Wing Monitors
    const wings = [
      { x: -1.78, z: 0.28, ry: 0.34, mIdx: matShift % 3 },
      { x: 1.34, z: 0.28, ry: -0.34, mIdx: (matShift + 2) % 3 },
    ];
    wings.forEach((w) => {
      const wGroup = new THREE.Group();
      wGroup.position.set(w.x, 2.4, w.z);
      wGroup.rotation.y = w.ry;
      const wShell = new THREE.Mesh(sideMonShellGeo, darkChassisMat);
      wShell.castShadow = !isSoftwareGl;
      wGroup.add(wShell);
      const wScr = new THREE.Mesh(sideMonScrGeo, desktopScreenMats[w.mIdx]);
      wScr.rotation.y = Math.PI;
      wScr.position.z = -0.038;
      wScr.userData.screenTarget = 'router';
      wGroup.add(wScr);
      screenPickables.push(wScr);
      station.add(wGroup);
    });

    // Sculpted Ergonomic Executive Mesh Swivel Chair (local z = -1.32, facing +Z!)
    const chair = new THREE.Group();
    chair.position.set(-0.22, 0, -1.32);

    // 5-Spoke Aluminum Star Base + Dual-Wheel Casters
    for (let s = 0; s < 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      const spokeHolder = new THREE.Group();
      spokeHolder.rotation.y = a;
      const arm = new THREE.Mesh(chairStarArmGeo, brushedAlumMat);
      arm.position.set(0.32, 0.14, 0);
      spokeHolder.add(arm);
      const wheel = new THREE.Mesh(chairWheelGeo, darkChassisMat);
      wheel.position.set(0.62, 0.068, 0);
      spokeHolder.add(wheel);
      chair.add(spokeHolder);
    }

    const lift = new THREE.Mesh(chairLiftGeo, darkChassisMat);
    lift.position.y = 0.52;
    chair.add(lift);

    const seat = new THREE.Mesh(chairSeatGeo, chairFabricMat);
    seat.position.y = 0.94;
    seat.castShadow = !isSoftwareGl;
    seat.receiveShadow = true;
    chair.add(seat);

    const backrest = new THREE.Mesh(chairBackGeo, chairFabricMat);
    backrest.position.set(0, 1.72, -0.46);
    backrest.rotation.x = -0.09;
    backrest.castShadow = !isSoftwareGl;
    backrest.receiveShadow = true;
    chair.add(backrest);

    // Accent lumbar trim bar on chair back
    const lumbarStrip = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.036, 0.62, 4, 8)),
      chairAccentMat
    );
    lumbarStrip.rotation.z = Math.PI / 2;
    lumbarStrip.position.set(0, 1.48, -0.54);
    chair.add(lumbarStrip);

    const headrest = new THREE.Mesh(chairHeadrestGeo, satinGunmetalMat);
    headrest.position.set(0, 2.52, -0.54);
    chair.add(headrest);

    for (const ax of [-0.58, 0.58]) {
      const armTubeChair = new THREE.Mesh(chairArmTubeGeo, brushedAlumMat);
      armTubeChair.position.set(ax, 0.96, -0.06);
      chair.add(armTubeChair);
    }
    station.add(chair);

    group.add(station);

    const seatLocal = new THREE.Vector3(-0.22, 0, -1.32);
    seatLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), facingY);
    seatAnchors.push({
      id,
      position: new THREE.Vector3(wx + seatLocal.x, 0, wz + seatLocal.z),
      facingY,
      gender,
      role,
    });
  };

  // Place 6 Tower-Scale Sculpted Workstations (3 Twin Command Pods facing the 3 Curved Big Walls!)
  buildDesktopWorkstation('west_1', 6, -3.15, 'female', 'Topology Ops', 0);
  buildDesktopWorkstation('west_2', 6, 3.15, 'male', 'Traffic Control', 1);
  buildDesktopWorkstation('east_1', 2, -3.15, 'female', 'Thermal Ops', 2);
  buildDesktopWorkstation('east_2', 2, 3.15, 'male', 'Core Routing', 0);
  buildDesktopWorkstation('south_1', 4, -3.15, 'female', 'Security Ops', 1);
  buildDesktopWorkstation('south_2', 4, 3.15, 'male', 'Fleet Dispatch', 2);

  const loadHistory: number[] = Array(42).fill(38);
  let lastWallTick = -1;
  let staggerIdx = 0;

  const update = (
    dt: number,
    elapsed: number,
    summary: RouterSummary,
    nodes: ServerNodeState[],
    logs: RequestLogEntry[],
    robotStatuses: Array<{ code: string; task: string; target: string; battery: number }>,
    fanRgbOn: boolean
  ) => {
    // Smooth 60fps load-reactive RGB color across all 18 workstation PC tower fans
    const effectiveLoad = summary.spikeActive ? 95 : summary.coreLoad;
    computeLoadRgbColor(effectiveLoad, summary.onlineNodes > 0, _pcFanRgbColor);
    const targetPcFanEmissive = fanRgbOn ? 1.55 + (effectiveLoad / 100) * 0.55 : 0.0;
    for (let fi = 0; fi < pcFanRgbMats.length; fi++) {
      const m = pcFanRgbMats[fi];
      if (fanRgbOn) {
        m.color.lerp(_pcFanRgbColor, Math.min(1, dt * 8));
        m.emissive.lerp(_pcFanRgbColor, Math.min(1, dt * 8));
      } else {
        m.color.lerp(_pcFanOffColor, Math.min(1, dt * 10));
        m.emissive.lerp(_pcFanOffColor, Math.min(1, dt * 10));
      }
      m.emissiveIntensity = THREE.MathUtils.damp(
        m.emissiveIntensity,
        targetPcFanEmissive,
        9,
        dt
      );
    }

    if (lastWallTick < 0) {
      lastWallTick = elapsed;
      drawWallTopology(wallScreens[0], summary, nodes, elapsed);
      drawWallTelemetry(wallScreens[1], summary, logs, loadHistory, elapsed);
      drawWallFleet(wallScreens[2], summary, robotStatuses);
      drawDesktopScreen(desktopScreens[0], summary, nodes, elapsed);
      drawDesktopScreen(desktopScreens[1], summary, nodes, elapsed);
      drawDesktopScreen(desktopScreens[2], summary, nodes, elapsed);
      return;
    }

    if (elapsed - lastWallTick < 0.11) return;
    lastWallTick = elapsed;

    if (staggerIdx === 0) {
      loadHistory.push(summary.coreLoad);
      if (loadHistory.length > 42) loadHistory.shift();
      drawWallTopology(wallScreens[0], summary, nodes, elapsed);
    } else if (staggerIdx === 1) {
      drawWallTelemetry(wallScreens[1], summary, logs, loadHistory, elapsed);
    } else if (staggerIdx === 2) {
      drawWallFleet(wallScreens[2], summary, robotStatuses);
    } else {
      drawDesktopScreen(desktopScreens[staggerIdx - 3], summary, nodes, elapsed);
    }
    staggerIdx = (staggerIdx + 1) % 6;
  };

  const dispose = () => {
    wallScreens.forEach((s) => s.texture.dispose());
    desktopScreens.forEach((s) => s.texture.dispose());
    disposablesGeo.forEach((g) => g.dispose());
    disposablesMat.forEach((m) => m.dispose());
  };

  return {
    group,
    screenPickables,
    seatAnchors,
    update,
    dispose,
  };
}
