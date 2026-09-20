import type { CorreiosConfig } from './packing.service';

/**
 * Real Correios/SuperFrete package bounds (PAC/SEDEX): 0.3–30kg, side bounds
 * 24–150cm (length) / 16–150cm (width) / 4–150cm (height), sum of the three
 * sides capped at 300cm. Shared by the packing solver's caller and
 * `SuperFreteService`'s local input validation so both enforce the same
 * limits the carrier itself does.
 */
export const CORREIOS_BOUNDS: CorreiosConfig = {
  minKg: 0.3,
  maxKg: 30,
  side: {
    length: { minCm: 24, maxCm: 150 },
    width: { minCm: 16, maxCm: 150 },
    height: { minCm: 4, maxCm: 150 },
  },
  sumMaxCm: 300,
};
