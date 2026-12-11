import { Progress as ProgressPrimitive } from '@base-ui/react/progress';
import { cn } from '../../lib/utils';

export function Progress({
  className,
  children,
  indicatorClassName,
  trackClassName,
  indicatorStyle,
  ...props
}: ProgressPrimitive.Root.Props & {
  indicatorClassName?: string;
  trackClassName?: string;
  indicatorStyle?: React.CSSProperties;
}) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn('flex w-full flex-col gap-1', className)}
      {...props}
    >
      {children ? (
        children
      ) : (
        <ProgressTrack className={trackClassName}>
          <ProgressIndicator
            className={indicatorClassName}
            style={indicatorStyle}
          />
        </ProgressTrack>
      )}
    </ProgressPrimitive.Root>
  );
}

export function ProgressTrack({
  className,
  ...props
}: ProgressPrimitive.Track.Props) {
  return (
    <ProgressPrimitive.Track
      data-slot="progress-track"
      className={cn(
        'relative block h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken',
        className
      )}
      {...props}
    />
  );
}

export function ProgressIndicator({
  className,
  ...props
}: ProgressPrimitive.Indicator.Props) {
  return (
    <ProgressPrimitive.Indicator
      data-slot="progress-indicator"
      className={cn(
        'h-full rounded-full bg-info transition-[width,transform] duration-(--duration-base) ease-(--ease-out)',
        className
      )}
      {...props}
    />
  );
}
