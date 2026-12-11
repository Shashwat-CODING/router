import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import { cn } from '../../lib/utils';

export function TooltipProvider({
  delay = 320,
  closeDelay = 80,
  ...props
}: TooltipPrimitive.Provider.Props) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delay={delay}
      closeDelay={closeDelay}
      {...props}
    />
  );
}

export const Tooltip = TooltipPrimitive.Root;

export function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

export function TooltipPopup({
  className,
  align = 'center',
  sideOffset = 8,
  side = 'top',
  children,
  ...props
}: TooltipPrimitive.Popup.Props & {
  align?: TooltipPrimitive.Positioner.Props['align'];
  side?: TooltipPrimitive.Positioner.Props['side'];
  sideOffset?: TooltipPrimitive.Positioner.Props['sideOffset'];
}) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        data-slot="tooltip-positioner"
        align={align}
        side={side}
        sideOffset={sideOffset}
        className="z-60 pointer-events-none"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-popup"
          className={cn(
            'relative flex items-center gap-1.5 rounded-md border border-border-strong bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-(--shadow-panel) transition-opacity duration-(--duration-fast) ease-(--ease-out) data-starting-style:opacity-0 data-ending-style:opacity-0',
            className
          )}
          {...props}
        >
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  );
}
