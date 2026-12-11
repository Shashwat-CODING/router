import type * as React from 'react';
import { cn } from '../../lib/utils';

export function Kbd({ className, ...props }: React.ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'inline-flex h-5 min-w-5 select-none items-center justify-center rounded-sm border border-border-strong bg-secondary px-1 font-mono text-xs font-semibold text-foreground',
        className
      )}
      {...props}
    />
  );
}
