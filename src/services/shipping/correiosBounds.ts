import type { CorreiosConfig } from './packing.service';

// Limites reais PAC/SEDEX dos Correios (0.3-30kg, 15-150 / 10-150 / 1-150cm, soma <= 300cm) compartilhados entre packing e SuperFreteService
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
