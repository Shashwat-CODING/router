import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '../../lib/utils';

export const buttonVariants = cva(
  "relative inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent font-medium tracking-normal text-xs outline-none transition-[background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg:not([class*='size-'])]:size-3.5 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-[0.97]',
        secondary:
          'bg-white/11 text-foreground/90 hover:bg-white/18 hover:text-white active:scale-[0.97]',
        outline:
          'bg-white/10 text-foreground/90 hover:bg-white/17 hover:text-white active:scale-[0.97]',
        ghost:
          'bg-transparent text-muted-foreground hover:bg-white/11 hover:text-foreground active:scale-[0.97]',
        info:
          'bg-sky-400 text-slate-950 shadow-sm hover:bg-sky-300 active:scale-[0.97]',
        success:
          'bg-emerald-400 text-slate-950 shadow-sm hover:bg-emerald-300 active:scale-[0.97]',
        warning:
          'bg-amber-400 text-slate-950 shadow-sm hover:bg-amber-300 active:scale-[0.97]',
        destructive:
          'bg-rose-500 text-white shadow-sm hover:bg-rose-400 active:scale-[0.97]',
        link: 'bg-transparent text-info-foreground underline-offset-4 hover:underline',
      },
      size: {
        xs: "h-6 gap-1 rounded-md px-2 text-[11px] [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-7 gap-1.5 rounded-md px-2.5 text-[11.5px]',
        default: 'h-8 px-3 text-xs',
        lg: 'h-9 px-3.5 text-sm',
        'icon-xs': "size-6 rounded-md p-0 [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-7 rounded-md p-0',
        icon: 'size-8 p-0',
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
