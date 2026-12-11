import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

export const badgeVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-transparent font-semibold tracking-[0.025em] transition-colors [&_svg:not([class*='size-'])]:size-3 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground',
        secondary: 'bg-white/12 text-foreground',
        outline: 'bg-white/10 text-foreground',
        info: 'bg-sky-400 text-slate-950',
        success: 'bg-emerald-400 text-slate-950',
        warning: 'bg-amber-400 text-slate-950',
        error: 'bg-rose-500 text-white',
      },
      size: {
        sm: 'h-4.5 px-1.5 text-[10px]',
        default: 'h-5 px-2 text-[11px]',
        lg: 'h-6 px-2.5 text-xs',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface BadgeProps
  extends useRender.ComponentProps<'span'>,
    VariantProps<typeof badgeVariants> {}

export function Badge({
  className,
  variant,
  size,
  render,
  ...props
}: BadgeProps) {
  return useRender({
    defaultTagName: 'span',
    props: mergeProps<'span'>(
      {
        className: cn(badgeVariants({ variant, size, className })),
      },
      props
    ),
    render,
    state: {
      slot: 'badge',
    },
  });
}
