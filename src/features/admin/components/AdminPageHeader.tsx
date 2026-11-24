'use client';

import React from 'react';
import Link from 'next/link';
import { Button } from '@/reusable/ui/button';
import { Typography } from '@/reusable/ui/typography';
import { ArrowLeft } from 'lucide-react';
import { AdminLinkPending } from './AdminLinkPending';

interface AdminPageHeaderProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
  backHref?: string;
  backLabel?: string;
}

export function AdminPageHeader({
  title,
  actionLabel,
  onAction,
  actionHref,
  backHref,
  backLabel = 'Voltar',
}: AdminPageHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
      <div className="flex min-w-0 items-center gap-3">
        {backHref && (
          <Link href={backHref}>
            <Button
              variant="outline"
              size="sm"
              className="border-umber"
              aria-label={backLabel ?? 'Voltar'}
            >
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>
        )}
        <Typography variant="h1" as="h1" color="light-bg" className="min-w-0 break-words text-umber">
          {title}
        </Typography>
      </div>

      {actionLabel && (
        <>
          {actionHref ? (
            <Link href={actionHref}>
              <Button variant="default" id="admin-header-action">
                <Typography
                  as="span"
                  variant="label"
                  color="light-bg"
                  className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
                >
                  {actionLabel}
                </Typography>
                <AdminLinkPending />
              </Button>
            </Link>
          ) : (
            <Button variant="default" onClick={onAction} id="admin-header-action">
              <Typography
                as="span"
                variant="label"
                color="light-bg"
                className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
              >
                {actionLabel}
              </Typography>
            </Button>
          )}
        </>
      )}
    </div>
  );
}
