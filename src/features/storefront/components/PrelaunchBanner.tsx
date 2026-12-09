import React from 'react';
import { connection } from 'next/server';
import { isStoreLaunched } from '@/services/config/store-config.service';
import { PrelaunchStrip } from './PrelaunchStrip';

/**
 * AD34: before launch the gate lets only admins and allowlisted IPs see the
 * storefront, so the owner always saw it as if it were public. This strip says so
 * on gated storefront routes, but stays hidden on `/em-breve` which is public.
 */
export async function PrelaunchBanner() {
  await connection();
  let launched = true;
  try {
    launched = await isStoreLaunched();
  } catch {
    return null;
  }

  if (launched) return null;
  return <PrelaunchStrip />;
}
