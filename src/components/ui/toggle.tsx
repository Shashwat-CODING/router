import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

export const toggleVariants = cva(
  "inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent font-medium tracking-normal text-[11.5px] outline-none transition-[background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 active:scale-[0.97] [&_svg:not([class*='size-'])]:size-3.5 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          'bg-transparent text-muted-foreground hover:bg-white/10 hover:text-foreground data-pressed:bg-white data-pressed:text-slate-950 data-pressed:shadow-sm',
        outline:
          'bg-white/10 text-muted-foreground hover:bg-white/16 hover:text-foreground data-pressed:bg-sky-400 data-pressed:text-slate-950 data-pressed:shadow-sm',
      },
      size: {
        xs: "h-6 px-2 text-[11px] [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-6.5 px-2.5 text-[11px]',
        default: 'h-7.5 px-3 text-xs',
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
