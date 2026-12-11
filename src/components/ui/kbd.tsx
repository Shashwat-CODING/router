import type * as React from 'react';
import { cn } from '../../lib/utils';

export function Kbd({ className, ...props }: React.ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'inline-flex h-4.5 min-w-4.5 select-none items-center justify-center rounded bg-white/14 px-1 font-mono text-[10px] font-semibold text-foreground/85',
        className
      )}
      {...props}
    />
  );
}
