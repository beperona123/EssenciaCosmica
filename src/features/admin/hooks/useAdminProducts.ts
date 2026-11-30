'use client';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';

export interface AdminProduct {
  id: string;
  name: string;
  categoryId: string;
  /** The related `Category.name` — the list endpoint flattens it to a display string. */
  category: string;
  tarotCard: string;
  subtitle: string | null;
  description: string;
  ingredients: string | null;
  volume: string | null;
  netWeight: string | null;
  fragrance: string | null;
  ritualGuidance: string | null;
  aromaNotesJson: Array<{ name: string; description: string }> | null;
  ritualPrePhrase: string | null;
  ritualPhrase: string | null;
  ritualComplementaryText: string | null;
  precautions: string | null;
  compositionInci: string | null;
  weightGrams: number | null;
  heightMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  ncm: string | null;
  cfop: string | null;
  originCode: number | null;
  unidadeComercial: string | null;
  price: number;
  stock: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProductDetail extends Omit<AdminProduct, 'category'> {
  category: { id: string; name: string; isActive: boolean };
  productMedia: Array<{
    id: string;
    url: string;
    mediaType: 'CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO';
    displayOrder: number;
  }>;
  batches: Array<{
    id: string;
    status: string;
    totalQuantity: number;
    availableQuantity: number;
    regularPrice: number;
    preSalePrice: number | null;
    launchDate: string | null;
  }>;
}

interface ListResponse {
  data: AdminProduct[];
  total: number;
  page: number;
  limit: number;
}

export async function fetchAdminProducts(
  page = 1,
  limit = 20,
  q = ''
): Promise<ListResponse> {
  try {
    const res = await axios.get('/api/admin/products', { params: { page, limit, q } });
    return res.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao carregar produtos'));
  }
}

export async function fetchAdminProduct(id: string): Promise<AdminProductDetail> {
  try {
    const res = await axios.get(`/api/admin/products/${id}`);
    return res.data.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Produto não encontrado'));
  }
}

type AdminProductInput = Omit<
  AdminProduct,
  | 'id'
  | 'category'
  | 'tarotCard'
  | 'price'
  | 'stock'
  | 'createdAt'
  | 'updatedAt'
  | 'subtitle'
  | 'ingredients'
  | 'volume'
  | 'netWeight'
  | 'fragrance'
  | 'ritualGuidance'
  | 'aromaNotesJson'
  | 'ritualPrePhrase'
  | 'ritualPhrase'
  | 'ritualComplementaryText'
  | 'precautions'
  | 'compositionInci'
  | 'weightGrams'
  | 'heightMm'
  | 'widthMm'
  | 'lengthMm'
  | 'ncm'
  | 'cfop'
  | 'originCode'
  | 'unidadeComercial'
> & {
  tarotCard?: string | null;
  subtitle?: string | null;
  ingredients?: string | null;
  volume?: string | null;
  netWeight?: string | null;
  fragrance?: string | null;
  ritualGuidance?: string | null;
  aromaNotesJson?: Array<{ name: string; description: string }> | null;
  ritualPrePhrase?: string | null;
  ritualPhrase?: string | null;
  ritualComplementaryText?: string | null;
  precautions?: string | null;
  compositionInci?: string | null;
  // The form submits these as text; the API coerces the numeric members.
  weightGrams: string | number;
  heightMm: string | number;
  widthMm: string | number;
  lengthMm: string | number;
  ncm: string;
  cfop: string;
  originCode: string | number;
  unidadeComercial: string;
};

export async function createAdminProduct(data: AdminProductInput): Promise<AdminProduct> {
  try {
    const res = await axios.post('/api/admin/products', data);
    return res.data.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao criar produto'));
  }
}

/** Physical/fiscal members `ProductForm` submits as text but `productUpdateSchema`
 * requires as real numbers (it deliberately doesn't coerce, so an explicit
 * `null` is still rejected instead of silently becoming `0`). */
const NUMERIC_PHYSICAL_FISCAL_FIELDS = ['weightGrams', 'heightMm', 'widthMm', 'lengthMm', 'originCode'] as const;

function withCoercedPhysicalFiscalNumbers(
  data: Partial<AdminProductInput>
): Partial<AdminProductInput> {
  const coerced = { ...data };
  for (const field of NUMERIC_PHYSICAL_FISCAL_FIELDS) {
    const value = coerced[field];
    if (typeof value === 'string') {
      (coerced as Record<string, unknown>)[field] = Number(value);
    }
  }
  return coerced;
}

/** PATCH returns the product's own columns only — no flattened `category` name. */
export async function updateAdminProduct(
  id: string,
  data: Partial<AdminProductInput>
): Promise<Omit<AdminProduct, 'category'>> {
  try {
    const res = await axios.patch(`/api/admin/products/${id}`, withCoercedPhysicalFiscalNumbers(data));
    return res.data.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao atualizar produto'));
  }
}

export async function deleteAdminProduct(id: string): Promise<void> {
  try {
    await axios.delete(`/api/admin/products/${id}`);
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao excluir produto'));
  }
}
