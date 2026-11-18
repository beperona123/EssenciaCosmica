import React from 'react';
import { Typography } from '@/reusable/ui/typography';
import { priceChangeMessage, type PriceChange } from '../lib/priceChanges';

/** Tells the buyer which cart lines are now charged at a different price. */
export function PriceChangeNotice({ changes }: { changes: PriceChange[] }) {
  if (changes.length === 0) return null;
  return (
    <div role="status" className="flex flex-col gap-1 rounded-[var(--radius)] border border-outline p-3">
      {changes.map((change) => (
        <Typography key={change.productId} variant="body" color="light-bg" className="!text-sm">
          {priceChangeMessage(change)}
        </Typography>
      ))}
    </div>
  );
}
