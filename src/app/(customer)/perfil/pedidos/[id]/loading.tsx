"use client";

import React from 'react';
import { Typography } from '@/reusable/ui/typography';
import { useTransitionReady } from '@/reusable/providers/TransitionProvider';

export default function ProfileOrderLoading() {
  useTransitionReady(false);

  return (
    <div role="status" aria-live="polite" className="w-full py-12 flex justify-center">
      <Typography variant="body" color="light-bg">Carregando pedido...</Typography>
    </div>
  );
}
