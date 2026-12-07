import type { ReactNode } from 'react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from './ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from './ui/sheet';
import { cn } from '../lib/utils';

/**
 * Prototype modal panel. `drawer` = right side sheet (~540px, full screen on mobile) with a
 * hairline under the header and the buttons right-aligned under the body; `dialog` = centred.
 * Same props either way so a form can open over the money list (drawer) or a round (dialog).
 */
export function Panel({
  open, onClose, title, description, children, footer, kind = 'drawer', className, role,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  kind?: 'drawer' | 'dialog';
  className?: string;
  role?: 'dialog' | 'alertdialog';
}) {
  const change = (o: boolean) => !o && onClose();
  const roleProp = role ? { role } : {}; // role={undefined} would wipe Radix's role="dialog"
  if (kind === 'dialog')
    return (
      <Dialog open={open} onOpenChange={change}>
        <DialogContent {...roleProp} className={className}>
          <DialogHeader className="pr-6">
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription asChild><div>{description}</div></DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
          </DialogHeader>
          {children}
          {footer && <DialogFooter>{footer}</DialogFooter>}
        </DialogContent>
      </Dialog>
    );
  return (
    <Sheet open={open} onOpenChange={change}>
      <SheetContent {...roleProp} className={cn('gap-0 overflow-y-auto bg-background px-6 pb-6', className)}>
        <div className="space-y-1.5 border-b pt-6 pb-4 pr-8">
          <SheetTitle className="text-lg leading-snug">{title}</SheetTitle>
          {description ? (
            <SheetDescription asChild><div className="text-sm text-muted-foreground">{description}</div></SheetDescription>
          ) : (
            <SheetDescription className="sr-only">{title}</SheetDescription>
          )}
        </div>
        {children && <div className="py-5">{children}</div>}
        {footer && (
          <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
            {footer}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
