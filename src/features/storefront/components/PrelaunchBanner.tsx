import React from 'react';
import { connection } from 'next/server';
import { isStoreLaunched } from '@/services/config/store-config.service';
import { PrelaunchStrip } from './PrelaunchStrip';

// Avisa admins/IPs autorizados que a vitrine está em preview pré-lançamento; oculto em /em-breve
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
