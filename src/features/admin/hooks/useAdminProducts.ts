'use client';
import { useState, useCallback } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '@/lib/http-error';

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
  'id' | 'price' | 'stock' | 'createdAt' | 'updatedAt' | 'subtitle' | 'ingredients' | 'volume' | 'fragrance' | 'ritualGuidance'
> & {
  subtitle?: string | null;
  ingredients?: string | null;
  volume?: string | null;
  fragrance?: string | null;
  ritualGuidance?: string | null;
};

export async function createAdminProduct(data: AdminProductInput): Promise<AdminProduct> {
  try {
    const res = await axios.post('/api/admin/products', data);
    return res.data.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao criar produto'));
  }
}

export async function updateAdminProduct(
  id: string,
  data: Partial<Omit<AdminProduct, 'id' | 'createdAt' | 'updatedAt'>>
): Promise<AdminProduct> {
  try {
    const res = await axios.patch(`/api/admin/products/${id}`, data);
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
