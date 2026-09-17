import { z } from 'zod';

export const NFE_STATUSES = [
  'PENDING',
  'PROCESSING',
  'AUTHORIZED',
  'AUTHORIZATION_ERROR',
  'CANCELLED',
  'DENIED',
  'ERROR',
] as const;

export type NfeStatus = (typeof NFE_STATUSES)[number];

export const nfeStatusSchema = z.enum(NFE_STATUSES);

export const NFE_STATUS_LABELS: Record<NfeStatus, string> = {
  PENDING: 'Pendente',
  PROCESSING: 'Processando',
  AUTHORIZED: 'Autorizada',
  AUTHORIZATION_ERROR: 'Erro de autorização',
  CANCELLED: 'Cancelada',
  DENIED: 'Denegada',
  ERROR: 'Erro',
};
