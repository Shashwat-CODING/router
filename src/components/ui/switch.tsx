import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import { cn } from '../../lib/utils';

export function Switch({
  className,
  size = 'default',
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: 'sm' | 'default';
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'group/switch inline-flex shrink-0 cursor-pointer items-center rounded-full border border-white/15 bg-white/10 p-0.5 outline-none transition-[background-color,border-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring data-checked:border-info/55 data-checked:bg-info/80 data-disabled:pointer-events-none data-disabled:opacity-50',
        size === 'sm' ? 'h-4 w-7' : 'h-4.5 w-8',
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          'pointer-events-none block rounded-full bg-white shadow-xs transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] translate-x-0',
          size === 'sm'
            ? 'size-2.5 group-data-checked/switch:translate-x-3'
            : 'size-3.5 group-data-checked/switch:translate-x-3.5'
        )}
      />
    </SwitchPrimitive.Root>
  );
}
