import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '../../lib/utils';

export const buttonVariants = cva(
  "relative inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent font-medium tracking-normal text-sm transition-[background-color,color,border-color] duration-(--duration-fast) ease-(--ease-out) disabled:pointer-events-none disabled:opacity-50 [&_svg:not([class*='size-'])]:size-3.5 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
        secondary:
          'border-border bg-secondary text-foreground hover:bg-[color-mix(in_oklch,var(--secondary),white_8%)]',
        outline:
          'border-border-strong bg-transparent text-foreground hover:bg-secondary',
        ghost:
          'bg-transparent text-muted-foreground hover:bg-secondary hover:text-foreground',
        info:
          'bg-sky-400 text-slate-950 shadow-sm hover:bg-sky-300',
        success:
          'bg-emerald-400 text-slate-950 shadow-sm hover:bg-emerald-300',
        warning:
          'bg-amber-400 text-slate-950 shadow-sm hover:bg-amber-300',
        destructive:
          'bg-rose-500 text-white shadow-sm hover:bg-rose-400',
        link: 'bg-transparent text-info-foreground underline-offset-4 hover:underline',
      },
      size: {
        xs: "h-7 gap-1 rounded-sm px-2 text-xs pointer-coarse:min-h-11 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-8 gap-1.5 rounded-md px-2.5 text-sm pointer-coarse:min-h-11',
        default: 'h-9 rounded-md px-3 text-sm pointer-coarse:min-h-11',
        lg: 'h-10 rounded-md px-4 text-base pointer-coarse:min-h-11',
        'icon-xs': "size-7 rounded-sm p-0 pointer-coarse:size-11 [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8 rounded-md p-0 pointer-coarse:size-11',
        icon: 'size-9 rounded-md p-0 pointer-coarse:size-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends useRender.ComponentProps<'button'>,
    VariantProps<typeof buttonVariants> {}

export function Button({
  className,
  variant,
  size,
  render,
  type,
  ...props
}: ButtonProps) {
  const defaultProps: React.ComponentProps<'button'> = {
    className: cn(buttonVariants({ variant, size, className })),
    type: render ? undefined : (type ?? 'button'),
  };

  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(defaultProps, props),
    render,
    state: {
      slot: 'button',
    },
  });
}
