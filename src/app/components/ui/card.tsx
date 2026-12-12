import * as React from 'react';
import { cn } from '@/app/lib/utils';

function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex flex-col gap-4 rounded-[var(--radius-card)] border border-card-border bg-card/95 py-5 text-card-foreground shadow-card',
        className,
      )}
      {...props}
    />
  );
}
const CardHeader = ({ className, ...props }: React.ComponentProps<'div'>) => (
  <div className={cn('flex flex-col gap-1.5 px-5', className)} {...props} />
);
const CardTitle = ({ className, ...props }: React.ComponentProps<'div'>) => (
  <div className={cn('leading-none font-semibold', className)} {...props} />
);
const CardDescription = ({ className, ...props }: React.ComponentProps<'div'>) => (
  <div className={cn('text-sm text-muted-foreground', className)} {...props} />
);
const CardContent = ({ className, ...props }: React.ComponentProps<'div'>) => (
  <div className={cn('px-5', className)} {...props} />
);
/** `band`: beige footer strip across the card bottom (prototype step footers). */
const CardFooter = ({ className, band, ...props }: React.ComponentProps<'div'> & { band?: boolean }) => (
  <div
    className={cn(
      'flex items-center px-5',
      band && '-mb-5 mt-auto flex-wrap gap-3 rounded-b-[inherit] border-t bg-muted/70 py-3',
      className,
    )}
    {...props}
  />
);

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };
