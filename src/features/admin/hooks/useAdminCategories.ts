'use client';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import type { CategoryCreateInput, CategoryUpdateInput } from '@/features/admin/schemas/category.schema';

export interface AdminCategory {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** Every category (active and inactive), or only active ones with `activeOnly`. */
export async function fetchAdminCategories(activeOnly = false): Promise<AdminCategory[]> {
  try {
    const res = await axios.get('/api/admin/categories', activeOnly ? { params: { active: true } } : undefined);
    return res.data.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao carregar categorias'));
  }
}

export async function createAdminCategory(data: CategoryCreateInput): Promise<AdminCategory> {
  try {
    const res = await axios.post('/api/admin/categories', data);
    return res.data.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao criar categoria'));
  }
}

export async function updateAdminCategory(id: string, data: CategoryUpdateInput): Promise<AdminCategory> {
  try {
    const res = await axios.patch(`/api/admin/categories/${id}`, data);
    return res.data.data;
  } catch (err) {
    throw new Error(apiErrorMessage(err, 'Erro ao atualizar categoria'));
  }
}
