import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';

interface AnimatedCounterProps {
  value: number;
  decimals?: number;
  locale?: boolean;
  prefix?: string;
  suffix?: string;
  stiffness?: number;
  className?: string;
}

export function AnimatedCounter({
  value,
  decimals = 0,
  locale = true,
  prefix = '',
  suffix = '',
  stiffness = 10,
  className,
}: AnimatedCounterProps) {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(safeTarget);
  const currentRef = useRef<number>(safeTarget);
  const targetRef = useRef<number>(safeTarget);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  useEffect(() => {
    targetRef.current = safeTarget;

    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      currentRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    if (rafRef.current !== null) return;

    lastTimeRef.current = performance.now();
    const threshold = decimals > 0 ? Math.pow(10, -(decimals + 1)) : 0.08;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;

      const target = targetRef.current;
      const cur = currentRef.current;
      const diff = target - cur;

      if (Math.abs(diff) <= threshold) {
        currentRef.current = target;
        setDisplay(target);
        rafRef.current = null;
        return;
      }

      const next = cur + diff * (1 - Math.exp(-stiffness * dt));
      currentRef.current = next;
      setDisplay(next);
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, [safeTarget, decimals, stiffness]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const formatted = locale
    ? display.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : display.toFixed(decimals);

  return (
    <span className={cn('tabular-nums', className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
