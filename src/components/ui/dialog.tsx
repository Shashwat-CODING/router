import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import type * as React from 'react';
import { cn } from '../../lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export function DialogBackdrop({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-backdrop"
      className={cn(
        'fixed inset-0 z-50 bg-black/70 transition-opacity duration-(--duration-base) ease-(--ease-out) data-starting-style:opacity-0 data-ending-style:opacity-0',
        className
      )}
      {...props}
    />
  );
}

export function DialogPopup({
  className,
  children,
  fullscreen = false,
  ...props
}: DialogPrimitive.Popup.Props & {
  fullscreen?: boolean;
}) {
  return (
    <DialogPortal>
      <DialogBackdrop />
      <DialogPrimitive.Viewport
        data-slot="dialog-viewport"
        className={cn(
          'fixed inset-0 z-50 flex items-center justify-center',
          fullscreen ? 'p-0' : 'p-0 sm:p-6'
        )}
      >
        <DialogPrimitive.Popup
          data-slot="dialog-popup"
          className={cn(
            'relative flex flex-col overflow-hidden border border-border bg-surface-raised text-foreground shadow-(--shadow-panel) outline-none transition-opacity duration-(--duration-base) ease-(--ease-out) data-starting-style:opacity-0 data-ending-style:opacity-0',
            fullscreen
              ? 'h-[100dvh] w-screen rounded-none border-0'
              : // Phones get a full-height sheet; from 640px it is a centred dialog.
                'h-[100dvh] w-full max-w-none rounded-none border-0 pb-[env(safe-area-inset-bottom)] sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-lg sm:border sm:pb-0',
            className
          )}
          {...props}
        >
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPortal>
  );
}

export function DialogHeader({
  className,
  ...props
}: React.ComponentProps<'header'>) {
  return (
    <header
      data-slot="dialog-header"
      className={cn(
        'flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 sm:pt-3',
        className
      )}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        'font-heading text-md font-semibold text-foreground sm:text-lg',
        className
      )}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export function DialogPanel({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-panel"
      className={cn('flex-1 overflow-y-auto px-4 py-5 sm:px-6', className)}
      {...props}
    />
  );
}

export function DialogFooter({
  className,
  ...props
}: React.ComponentProps<'footer'>) {
  return (
    <footer
      data-slot="dialog-footer"
      className={cn(
        'flex shrink-0 items-center justify-end gap-2 border-t border-border bg-card px-4 py-3 sm:px-6',
        className
      )}
      {...props}
    />
  );
}
