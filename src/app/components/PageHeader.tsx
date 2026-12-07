import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { cn } from '../lib/utils';

/** Prototype page header: optional back link, big title, muted description, actions on the right. */
export function PageHeader({
  title,
  description,
  actions,
  back,
  aside,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { to: string; label: string };
  /** Right side of the title line (status chip, date). */
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('space-y-2', className)}>
      {back && (
        <Link to={back.to} className="inline-flex items-center gap-1 text-sm text-primary-text hover:underline">
          <ArrowLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="page-title">{title}</h1>
            {aside}
          </div>
          {description && <p className="text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
