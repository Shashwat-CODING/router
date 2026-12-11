import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

export const toggleVariants = cva(
  "inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent font-medium tracking-normal text-xs transition-[background-color,color,border-color] duration-(--duration-fast) ease-(--ease-out) disabled:pointer-events-none disabled:opacity-50 [&_svg:not([class*='size-'])]:size-3.5 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          'bg-transparent text-muted-foreground hover:bg-secondary hover:text-foreground data-pressed:bg-secondary data-pressed:text-foreground data-pressed:shadow-[inset_0_-2px_0_var(--focus)]',
        outline:
          'border-border-strong bg-transparent text-muted-foreground hover:bg-secondary hover:text-foreground data-pressed:bg-sky-400 data-pressed:text-slate-950 data-pressed:shadow-sm',
      },
      size: {
        xs: "h-7 px-2 text-xs pointer-coarse:min-h-11 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-8 px-2.5 text-sm pointer-coarse:min-h-11',
        default: 'h-9 px-3 text-sm pointer-coarse:min-h-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'sm',
    },
  }
);

export interface ToggleProps
  extends TogglePrimitive.Props,
    VariantProps<typeof toggleVariants> {}

export function Toggle({ className, variant, size, ...props }: ToggleProps) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  );
}
