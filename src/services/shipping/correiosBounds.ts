import type { CorreiosConfig } from './packing.service';

/**
 * Real Correios/SuperFrete package bounds (PAC/SEDEX): 0.3–30kg, side bounds
 * 15–150cm (length) / 10–150cm (width) / 1–150cm (height), sum of the three
 * sides capped at 300cm (SuperFrete, "PAC Correios"). 24 × 16 × 4 cm is the
 * Mini Envios MAXIMUM, not a PAC/SEDEX minimum. Shared by the packing solver's caller and
 * `SuperFreteService`'s local input validation so both enforce the same
 * limits the carrier itself does.
 */
export const CORREIOS_BOUNDS: CorreiosConfig = {
  minKg: 0.3,
  maxKg: 30,
  side: {
    length: { minCm: 15, maxCm: 150 },
    width: { minCm: 10, maxCm: 150 },
    height: { minCm: 1, maxCm: 150 },
  },
  sumMaxCm: 300,
};
