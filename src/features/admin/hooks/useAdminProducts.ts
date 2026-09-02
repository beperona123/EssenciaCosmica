'use client';
import { useState, useCallback } from 'react';

export interface AdminProduct {
  id: string;
  name: string;
  category: string;
  tarotCard: string;
  subtitle: string | null;
  description: string;
  ingredients: string | null;
  volume: string | null;
  fragrance: string | null;
  ritualGuidance: string | null;
  price: number;
  stock: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProductDetail extends AdminProduct {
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
  const params = new URLSearchParams({ page: String(page), limit: String(limit), q });
  const res = await fetch(`/api/admin/products?${params}`);
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error ?? 'Erro ao carregar produtos');
  }
  return res.json();
}

export async function fetchAdminProduct(id: string): Promise<AdminProductDetail> {
  const res = await fetch(`/api/admin/products/${id}`);
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error ?? 'Produto não encontrado');
  }
  const json = await res.json();
  return json.data;
}

type AdminProductInput = Omit<
  AdminProduct,
  'id' | 'price' | 'stock' | 'createdAt' | 'updatedAt' | 'subtitle' | 'ingredients' | 'volume' | 'fragrance' | 'ritualGuidance'
> & {
  subtitle?: string | null;
  ingredients?: string | null;
  volume?: string | null;
  fragrance?: string | null;
  ritualGuidance?: string | null;
};

export async function createAdminProduct(data: AdminProductInput): Promise<AdminProduct> {
  const res = await fetch('/api/admin/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error ?? 'Erro ao criar produto');
  }
  const json = await res.json();
  return json.data;
}

export async function updateAdminProduct(
  id: string,
  data: Partial<Omit<AdminProduct, 'id' | 'createdAt' | 'updatedAt'>>
): Promise<AdminProduct> {
  const res = await fetch(`/api/admin/products/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error ?? 'Erro ao atualizar produto');
  }
  const json = await res.json();
  return json.data;
}

export async function deleteAdminProduct(id: string): Promise<void> {
  const res = await fetch(`/api/admin/products/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error ?? 'Erro ao excluir produto');
  }
}
