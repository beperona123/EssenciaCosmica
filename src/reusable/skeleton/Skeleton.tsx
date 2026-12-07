import React, { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Use `dark` on dark surfaces (`bg-surface-container`) and `light` on light surfaces (`bg-surface`). */
  tone?: 'light' | 'dark';
}

export function Skeleton({ className, tone = 'light', ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'ec-skeleton rounded-[var(--radius)]',
        tone === 'dark' ? 'ec-skeleton-dark' : 'ec-skeleton-light',
        className,
      )}
      {...props}
    />
  );
}

export function SkeletonText({
  lines = 3,
  tone = 'light',
  className,
}: {
  lines?: number;
  tone?: 'light' | 'dark';
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={cn('space-y-2.5', className)}>
      {Array.from({ length: lines }).map((_, idx) => (
        <Skeleton
          key={idx}
          tone={tone}
          className={cn('h-3.5', idx === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')}
        />
      ))}
    </div>
  );
}

export function PageSkeletonShell({
  label = 'Carregando conteúdo',
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      data-route-skeleton=""
      className={cn('ec-skeleton-shell', className)}
    >
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
