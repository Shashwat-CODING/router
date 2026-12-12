import { ProjectedLabel } from '../types/router';
import { cn } from '../lib/utils';

interface NodeLabelsOverlayProps {
  labels: ProjectedLabel[];
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string) => void;
  onHover?: (id: string | null) => void;
}

export function NodeLabelsOverlay({
  labels,
  selectedId,
  hoveredId,
  onSelect,
  onHover,
}: NodeLabelsOverlayProps) {
  if (labels.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {labels.map((item) => {
        if (!item.visible) return null;
        const isSelected = selectedId === item.id;
        const isHovered = hoveredId === item.id;
        const isRouter = item.status === 'router';

        const surfaceClass = isSelected
          ? isRouter
            ? 'bg-amber-400 text-slate-950 shadow-lg'
            : 'bg-sky-400 text-slate-950 shadow-lg'
          : isHovered
            ? 'bg-white/95 text-slate-950 shadow-lg'
            : item.status === 'offline'
              ? 'bg-popover/80 text-muted-foreground'
              : item.status === 'overloaded'
                ? 'bg-rose-500/90 text-white'
                : 'bg-popover/82 text-foreground';

        const sublabelColorClass =
          isSelected || isHovered
            ? 'opacity-80'
            : item.status === 'offline'
              ? 'text-destructive-foreground'
              : item.status === 'paused' || item.status === 'elevated' || isRouter
                ? 'text-amber-300'
                : item.status === 'overloaded'
                  ? 'text-white/90'
                  : 'text-sky-300';

        return (
          <button
            key={item.id}
            type="button"
            title="Double-click to select"
            onDoubleClick={() => onSelect(item.id)}
            onMouseEnter={() => onHover?.(item.id)}
            onMouseLeave={() => onHover?.(null)}
            style={{
              transform: `translate3d(${item.x}px, ${item.y}px, 0) translate(-50%, -100%)`,
            }}
            className={cn(
              'pointer-events-auto absolute top-0 left-0 cursor-pointer whitespace-nowrap rounded-md border border-white/10 px-2 py-0.5 font-mono text-xs tracking-wide tabular-nums shadow-md outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring',
              surfaceClass
            )}
          >
            <span className="font-semibold">{item.label}</span>
            <span className="mx-1.5 opacity-45" aria-hidden="true">
              ·
            </span>
            <span className={sublabelColorClass}>{item.sublabel}</span>
          </button>
        );
      })}
    </div>
  );
}
