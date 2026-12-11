import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../lib/utils';

interface MobileJoystickOverlayProps {
  visible: boolean;
  cameraMode: 'fpp' | 'orbit';
  dockCollapsed: boolean;
  onMove: (strafeX: number, forwardY: number, sprint: boolean) => void;
  onJump: () => void;
  onToggleCrouch: (nextCrouching: boolean) => void;
}

const MAX_RADIUS = 42;
const DEADZONE = 0.08;
const SPRINT_THRESHOLD = 0.86;

export function MobileJoystickOverlay({
  visible,
  cameraMode,
  dockCollapsed,
  onMove,
  onJump,
  onToggleCrouch,
}: MobileJoystickOverlayProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [dragging, setDragging] = useState(false);
  const [knobPos, setKnobPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [sprinting, setSprinting] = useState(false);
  const [crouching, setCrouching] = useState(false);
  const [jumpActive, setJumpActive] = useState(false);

  const resetStick = useCallback(() => {
    pointerIdRef.current = null;
    setDragging(false);
    setSprinting(false);
    setKnobPos({ x: 0, y: 0 });
    onMove(0, 0, false);
  }, [onMove]);

  useEffect(() => {
    if (!visible) {
      resetStick();
      setCrouching(false);
      onToggleCrouch(false);
    }
  }, [visible, resetStick, onToggleCrouch]);

  useEffect(() => {
    return () => {
      onMove(0, 0, false);
      onToggleCrouch(false);
    };
  }, [onMove, onToggleCrouch]);

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const dx = clientX - centerRef.current.x;
      const dy = clientY - centerRef.current.y;
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, MAX_RADIUS);
      const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;

      const clampedX = Math.cos(angle) * clampedDist;
      const clampedY = Math.sin(angle) * clampedDist;
      setKnobPos({ x: clampedX, y: clampedY });

      const normMag = clampedDist / MAX_RADIUS;
      if (normMag < DEADZONE) {
        setSprinting(false);
        onMove(0, 0, false);
        return;
      }

      const scaledMag = (normMag - DEADZONE) / (1 - DEADZONE);
      const strafeX = Math.cos(angle) * scaledMag;
      // Screen Y goes down, forward is up (-Y)
      const forwardY = -Math.sin(angle) * scaledMag;
      const isSprint = normMag >= SPRINT_THRESHOLD && forwardY > 0.45;
      setSprinting(isSprint);
      onMove(strafeX, forwardY, isSprint);
    },
    [onMove]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (pointerIdRef.current !== null) return;
      e.stopPropagation();
      e.preventDefault();
      const rect = baseRef.current?.getBoundingClientRect();
      if (!rect) return;
      centerRef.current = {
        x: rect.left + rect.width * 0.5,
        y: rect.top + rect.height * 0.5,
      };
      pointerIdRef.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
      updateFromClient(e.clientX, e.clientY);
    },
    [updateFromClient]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (pointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      updateFromClient(e.clientX, e.clientY);
    },
    [updateFromClient]
  );

  const handlePointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (pointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      resetStick();
    },
    [resetStick]
  );

  const handleCrouchToggle = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      setCrouching((prev) => {
        const next = !prev;
        onToggleCrouch(next);
        return next;
      });
    },
    [onToggleCrouch]
  );

  const handleJumpPress = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      setJumpActive(true);
      onJump();
    },
    [onJump]
  );

  const handleJumpRelease = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setJumpActive(false);
  }, []);

  if (!visible) return null;

  // GPU-composited upward shift above expanded bottom dock on compact screens
  const dockShiftClass = dockCollapsed
    ? 'translate-y-0'
    : '-translate-y-44 md:translate-y-0';

  return (
    <div
      data-hand-ui="true"
      className="pointer-events-none fixed inset-0 z-15 select-none"
      aria-label="Touch movement controls"
    >
      {/* Bottom-Left Analog Virtual Joystick */}
      <div
        className={cn(
          'pointer-events-auto fixed bottom-6 left-5 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] sm:left-7',
          dockShiftClass
        )}
      >
        <div
          ref={baseRef}
          role="application"
          aria-label="Movement joystick"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className={cn(
            'relative flex size-32 touch-none items-center justify-center rounded-full border bg-popover/58 backdrop-blur-md transition-colors duration-150',
            sprinting
              ? 'border-sky-400/75 shadow-[0_0_24px_rgba(56,189,248,0.28)]'
              : dragging
                ? 'border-white/30 shadow-xl'
                : 'border-white/14 shadow-lg'
          )}
        >
          {/* Subtle inner guide ring & directional tick marks */}
          <div className="pointer-events-none absolute inset-3 rounded-full border border-white/10" />
          <div className="pointer-events-none absolute top-2 left-1/2 h-1.5 w-0.5 -translate-x-1/2 rounded-full bg-white/35" />
          <div className="pointer-events-none absolute bottom-2 left-1/2 h-1.5 w-0.5 -translate-x-1/2 rounded-full bg-white/25" />
          <div className="pointer-events-none absolute left-2 top-1/2 h-0.5 w-1.5 -translate-y-1/2 rounded-full bg-white/25" />
          <div className="pointer-events-none absolute right-2 top-1/2 h-0.5 w-1.5 -translate-y-1/2 rounded-full bg-white/25" />

          {/* Tactile Thumb Knob */}
          <div
            style={{
              transform: `translate3d(${knobPos.x}px, ${knobPos.y}px, 0)`,
            }}
            className={cn(
              'pointer-events-none flex size-13 items-center justify-center rounded-full border shadow-lg',
              !dragging && 'transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]',
              sprinting
                ? 'border-sky-300 bg-sky-400/90 text-slate-950 shadow-[0_0_16px_rgba(56,189,248,0.6)]'
                : dragging
                  ? 'border-white/60 bg-white/85 text-slate-950'
                  : 'border-white/25 bg-white/20 text-white/90'
            )}
          >
            <span className="size-2.5 rounded-full bg-current opacity-85" />
          </div>
        </div>
      </div>

      {/* Bottom-Right Ergonomic FPP Action Buttons (Jump & Crouch) */}
      {cameraMode === 'fpp' && (
        <div
          className={cn(
            'pointer-events-auto fixed bottom-6 right-5 flex flex-col items-end gap-3 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] sm:right-7',
            dockShiftClass
          )}
        >
          <button
            type="button"
            onPointerDown={handleJumpPress}
            onPointerUp={handleJumpRelease}
            onPointerCancel={handleJumpRelease}
            onPointerLeave={handleJumpRelease}
            aria-label="Jump"
            className={cn(
              'flex size-13 touch-none items-center justify-center rounded-full border backdrop-blur-md transition-transform duration-100 active:scale-95',
              jumpActive
                ? 'border-sky-300 bg-sky-400 text-slate-950 shadow-[0_0_16px_rgba(56,189,248,0.5)]'
                : 'border-white/18 bg-popover/68 text-foreground shadow-lg hover:bg-popover/85'
            )}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden="true">
              <path d="M12 4.5a1.2 1.2 0 0 1 .88.38l6.1 6.45a1.2 1.2 0 0 1-.87 2.02h-3.61v5.15a1.25 1.25 0 0 1-1.25 1.25h-2.5A1.25 1.25 0 0 1 9.5 18.5v-5.15H5.89a1.2 1.2 0 0 1-.87-2.02l6.1-6.45A1.2 1.2 0 0 1 12 4.5Z" />
            </svg>
          </button>

          <button
            type="button"
            onPointerDown={handleCrouchToggle}
            aria-label={crouching ? 'Stand up' : 'Crouch'}
            aria-pressed={crouching}
            className={cn(
              'flex size-13 touch-none items-center justify-center rounded-full border backdrop-blur-md transition-[background-color,border-color,opacity] duration-150 active:scale-95',
              crouching
                ? 'border-sky-300 bg-sky-400 text-slate-950 shadow-[0_0_16px_rgba(56,189,248,0.5)]'
                : 'border-white/18 bg-popover/68 text-foreground shadow-lg hover:bg-popover/85'
            )}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden="true">
              <path d="M12 19.5a1.2 1.2 0 0 1-.88-.38l-6.1-6.45a1.2 1.2 0 0 1 .87-2.02h3.61V5.5a1.25 1.25 0 0 1 1.25-1.25h2.5A1.25 1.25 0 0 1 14.5 5.5v5.15h3.61a1.2 1.2 0 0 1 .87 2.02l-6.1 6.45a1.2 1.2 0 0 1-.88.38Z" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
