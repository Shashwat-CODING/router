import { useEffect, useRef } from 'react';
import { cn } from '../../lib/utils';

interface LiveWaveformChartProps {
  streamKey: string;
  primaryValue: number;
  primaryMax?: number;
  primaryColor: string;
  primaryLabel: string;
  secondaryValue: number;
  secondaryMinMax?: number;
  secondaryColor?: string;
  secondaryLabel: string;
  className?: string;
}

interface SamplePoint {
  t: number;
  p: number;
  s: number;
}

const WINDOW_MS = 18000;
const SAMPLE_INTERVAL_MS = 140;

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function LiveWaveformChart({
  streamKey,
  primaryValue,
  primaryMax = 100,
  primaryColor,
  primaryLabel,
  secondaryValue,
  secondaryMinMax = 40,
  secondaryColor = '#fbbf24',
  secondaryLabel,
  className,
}: LiveWaveformChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const targetRef = useRef({
    primary: primaryValue,
    secondary: secondaryValue,
    primaryColor,
    secondaryColor,
    primaryMax,
    secondaryMinMax,
    primaryLabel,
    secondaryLabel,
  });

  targetRef.current = {
    primary: Number.isFinite(primaryValue) ? primaryValue : 0,
    secondary: Number.isFinite(secondaryValue) ? secondaryValue : 0,
    primaryColor,
    secondaryColor,
    primaryMax,
    secondaryMinMax,
    primaryLabel,
    secondaryLabel,
  };

  const stateRef = useRef<{
    samples: SamplePoint[];
    smoothP: number;
    smoothS: number;
    smoothSecScale: number;
    lastSampleAt: number;
    lastFrameAt: number;
    key: string;
  }>({
    samples: [],
    smoothP: primaryValue,
    smoothS: secondaryValue,
    smoothSecScale: Math.max(secondaryMinMax, secondaryValue * 1.35),
    lastSampleAt: 0,
    lastFrameAt: 0,
    key: streamKey,
  });

  // Seed smooth initial timeline whenever switching nodes/screens
  useEffect(() => {
    const now = performance.now();
    const p0 = Number.isFinite(primaryValue) ? primaryValue : 0;
    const s0 = Number.isFinite(secondaryValue) ? secondaryValue : 0;
    const count = Math.ceil(WINDOW_MS / SAMPLE_INTERVAL_MS) + 2;
    const seeded: SamplePoint[] = [];
    for (let i = count; i >= 0; i--) {
      seeded.push({
        t: now - i * SAMPLE_INTERVAL_MS,
        p: p0,
        s: s0,
      });
    }
    stateRef.current = {
      samples: seeded,
      smoothP: p0,
      smoothS: s0,
      smoothSecScale: Math.max(secondaryMinMax, s0 * 1.35),
      lastSampleAt: now,
      lastFrameAt: now,
      key: streamKey,
    };
  }, [streamKey]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 640;
    let height = container.clientHeight || 210;

    const syncCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(200, Math.floor(rect.width));
      height = Math.max(140, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    syncCanvasSize();
    const observer = new ResizeObserver(syncCanvasSize);
    observer.observe(container);

    let rafId = 0;

    const drawSmoothCurve = (pts: Array<{ x: number; y: number }>) => {
      if (pts.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) * 0.5;
        const midY = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    };

    const renderFrame = (now: number) => {
      const st = stateRef.current;
      const cfg = targetRef.current;

      const dt = Math.min(0.05, Math.max(0.001, (now - st.lastFrameAt) / 1000));
      st.lastFrameAt = now;

      // Smooth exponential damping toward live telemetry values + subtle organic micro-motion
      const alpha = 1 - Math.exp(-5.5 * dt);
      st.smoothP += (cfg.primary - st.smoothP) * alpha;
      st.smoothS += (cfg.secondary - st.smoothS) * alpha;

      // Record evenly-spaced smoothed samples so the waveform glides continuously
      if (now - st.lastSampleAt >= SAMPLE_INTERVAL_MS) {
        st.lastSampleAt = now;
        st.samples.push({
          t: now,
          p: st.smoothP,
          s: st.smoothS,
        });
        const cutoff = now - WINDOW_MS - SAMPLE_INTERVAL_MS * 4;
        while (st.samples.length > 2 && st.samples[0].t < cutoff) {
          st.samples.shift();
        }
      }

      // Compute dynamic smooth scale for secondary series
      let peakSec = cfg.secondaryMinMax;
      for (const sample of st.samples) {
        if (sample.s * 1.25 > peakSec) peakSec = sample.s * 1.25;
      }
      if (st.smoothS * 1.25 > peakSec) peakSec = st.smoothS * 1.25;
      st.smoothSecScale += (peakSec - st.smoothSecScale) * (1 - Math.exp(-3.5 * dt));

      ctx.clearRect(0, 0, width, height);

      const padLeft = 10;
      const padRight = 56;
      const padTop = 16;
      const padBottom = 18;
      const plotW = Math.max(60, width - padLeft - padRight);
      const plotH = Math.max(60, height - padTop - padBottom);
      const baseY = padTop + plotH;

      // Subtle horizontal gridlines + right percentage labels
      ctx.save();
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const ratio of [0.25, 0.5, 0.75, 1]) {
        const y = baseY - ratio * plotH;
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.08)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();

        ctx.fillStyle = 'rgba(203, 213, 225, 0.65)';
        ctx.fillText(`${Math.round(ratio * cfg.primaryMax)}%`, padLeft + plotW + 10, y);
      }
      ctx.setLineDash([]);

      // Moving subtle vertical time-tick gridlines
      const tickMs = 3000;
      const firstTick = Math.ceil((now - WINDOW_MS) / tickMs) * tickMs;
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.045)';
      ctx.lineWidth = 1;
      for (let t = firstTick; t <= now; t += tickMs) {
        const x = padLeft + ((t - (now - WINDOW_MS)) / WINDOW_MS) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, baseY);
        ctx.stroke();
      }
      ctx.restore();

      // Build live screen coordinates including exact live leading tip at x = padLeft + plotW
      const allSamples: SamplePoint[] = [
        ...st.samples,
        { t: now, p: st.smoothP, s: st.smoothS },
      ];

      const primaryPts: Array<{ x: number; y: number }> = [];
      const secondaryPts: Array<{ x: number; y: number }> = [];

      for (const pt of allSamples) {
        const normX = (pt.t - (now - WINDOW_MS)) / WINDOW_MS;
        const x = padLeft + normX * plotW;
        const pClamped = Math.max(0, Math.min(cfg.primaryMax, pt.p));
        const sClamped = Math.max(0, Math.min(st.smoothSecScale, pt.s));
        primaryPts.push({
          x,
          y: baseY - (pClamped / Math.max(1, cfg.primaryMax)) * plotH,
        });
        secondaryPts.push({
          x,
          y: baseY - (sClamped / Math.max(1, st.smoothSecScale)) * plotH,
        });
      }

      // Clip to plot area so scrolling left edge exits cleanly
      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop - 8, plotW + 6, plotH + 14);
      ctx.clip();

      // 1. Primary gradient area fill
      if (primaryPts.length >= 2) {
        drawSmoothCurve(primaryPts);
        const lastP = primaryPts[primaryPts.length - 1];
        const firstP = primaryPts[0];
        ctx.lineTo(lastP.x, baseY);
        ctx.lineTo(firstP.x, baseY);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, padTop, 0, baseY);
        grad.addColorStop(0, hexToRgba(cfg.primaryColor, 0.34));
        grad.addColorStop(0.65, hexToRgba(cfg.primaryColor, 0.09));
        grad.addColorStop(1, hexToRgba(cfg.primaryColor, 0.0));
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // 2. Secondary smooth dashed curve
      if (secondaryPts.length >= 2) {
        drawSmoothCurve(secondaryPts);
        ctx.strokeStyle = hexToRgba(cfg.secondaryColor, 0.85);
        ctx.lineWidth = 1.75;
        ctx.setLineDash([5, 4]);
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 3. Primary glowing smooth curve
      if (primaryPts.length >= 2) {
        // Soft outer glow pass
        drawSmoothCurve(primaryPts);
        ctx.strokeStyle = hexToRgba(cfg.primaryColor, 0.28);
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Crisp core line
        drawSmoothCurve(primaryPts);
        ctx.strokeStyle = cfg.primaryColor;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      ctx.restore();

      // 4. Live pulsing beacon & right-edge horizontal guide at tip
      const tipP = primaryPts[primaryPts.length - 1];
      const tipS = secondaryPts[secondaryPts.length - 1];

      if (tipS) {
        ctx.beginPath();
        ctx.arc(tipS.x, tipS.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = cfg.secondaryColor;
        ctx.fill();
      }

      if (tipP) {
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
        const haloR = 7 + pulse * 6;

        // Pulsing halo ring
        ctx.beginPath();
        ctx.arc(tipP.x, tipP.y, haloR, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(cfg.primaryColor, 0.22 * (1 - pulse * 0.55));
        ctx.fill();

        // Crisp glowing tip dot
        ctx.beginPath();
        ctx.arc(tipP.x, tipP.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = cfg.primaryColor;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(tipP.x, tipP.y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        // Live right-edge pill tag aligned with current load tip
        const pillText = `${Math.round(st.smoothP)}%`;
        const pillX = padLeft + plotW + 7;
        const pillY = Math.max(padTop + 10, Math.min(baseY - 10, tipP.y));
        const pillW = 42;
        const pillH = 20;

        ctx.fillStyle = cfg.primaryColor;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY - pillH / 2, pillW, pillH, 5);
        ctx.fill();

        ctx.fillStyle = '#090d16';
        ctx.font = '700 10.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, pillX + pillW / 2, pillY + 0.5);
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative h-56 w-full overflow-hidden rounded-2xl bg-white/[0.04]',
        className
      )}
      aria-label={`${primaryLabel} and ${secondaryLabel} live animated chart`}
    >
      <canvas ref={canvasRef} className="block size-full" />
    </div>
  );
}
