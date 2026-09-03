'use client';
import { useState } from 'react';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/reusable/ui/select';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { appToast } from '@/lib/toast';
import { Trash2, Pencil, Check, X } from 'lucide-react';

type MediaType = 'CATALOG_PHOTO' | 'CATALOG_GIF' | 'CAROUSEL_PHOTO';

interface ProductMedia {
  id: string;
  url: string;
  mediaType: MediaType;
  displayOrder: number;
}

const MEDIA_TYPE_LABELS: Record<MediaType, string> = {
  CATALOG_PHOTO: 'Foto Catálogo',
  CATALOG_GIF: 'GIF Catálogo',
  CAROUSEL_PHOTO: 'Foto Carrossel',
};

interface ProductMediaSectionProps {
  productId: string;
  initialMedia: ProductMedia[];
}

export function ProductMediaSection({ productId, initialMedia }: ProductMediaSectionProps) {
  const [media, setMedia] = useState<ProductMedia[]>(initialMedia);
  const [isAdding, setIsAdding] = useState(false);
  const [newUrl, setNewUrl] = useState('');
  const [newType, setNewType] = useState<MediaType>('CATALOG_PHOTO');
  const [newOrder, setNewOrder] = useState('1');
  const [isSavingNew, setIsSavingNew] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editType, setEditType] = useState<MediaType>('CATALOG_PHOTO');
  const [editOrder, setEditOrder] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<ProductMedia | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleAddSave = async () => {
    if (!newUrl.trim()) {
      appToast.error('URL é obrigatória.');
      return;
    }
    setIsSavingNew(true);
    try {
      const res = await fetch(`/api/admin/products/${productId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: newUrl, mediaType: newType, displayOrder: parseInt(newOrder, 10) || 1 }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Erro ao adicionar mídia');
      }
      const json = await res.json();
      setMedia((prev) => [...prev, json.data]);
      setNewUrl('');
      setNewType('CATALOG_PHOTO');
      setNewOrder('1');
      setIsAdding(false);
      appToast.success('Mídia adicionada com sucesso.');
    } catch (err: unknown) {
      appToast.error(err instanceof Error ? err.message : 'Erro ao adicionar mídia.');
    } finally {
      setIsSavingNew(false);
    }
  };

  const startEdit = (m: ProductMedia) => {
    setEditingId(m.id);
    setEditUrl(m.url);
    setEditType(m.mediaType);
    setEditOrder(String(m.displayOrder));
  };

  const handleEditSave = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/products/${productId}/media/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: editUrl, mediaType: editType, displayOrder: parseInt(editOrder, 10) || 1 }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Erro ao atualizar mídia');
      }
      const json = await res.json();
      setMedia((prev) => prev.map((m) => (m.id === id ? json.data : m)));
      setEditingId(null);
      appToast.success('Mídia atualizada.');
    } catch (err: unknown) {
      appToast.error(err instanceof Error ? err.message : 'Erro ao atualizar mídia.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/admin/products/${productId}/media/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Erro ao excluir mídia');
      }
      setMedia((prev) => prev.filter((m) => m.id !== deleteTarget.id));
      setDeleteTarget(null);
      appToast.success('Mídia excluída.');
    } catch (err: unknown) {
      appToast.error(err instanceof Error ? err.message : 'Erro ao excluir mídia.');
    } finally {
      setIsDeleting(false);
    }
  };

  const sorted = [...media].sort((a, b) => a.displayOrder - b.displayOrder);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Typography variant="h3" color="default">Product Media</Typography>
        <Button
          variant="outline"
          size="sm"
          className="text-on-surface border-outline"
          onClick={() => setIsAdding(true)}
          disabled={isAdding}
        >
          + Adicionar Mídia
        </Button>
      </div>

      {/* Add form */}
      {isAdding && (
        <div className="border border-outline rounded-lg p-4 bg-gray-50 space-y-3">
          <Typography variant="body" color="default" className="font-medium text-sm">Nova Mídia</Typography>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Input
              placeholder="URL da imagem/gif"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              className="text-on-surface border-outline md:col-span-2"
            />
            <Select value={newType} onValueChange={(v) => setNewType(v as MediaType)}>
              <SelectTrigger className="text-on-surface border-outline">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(MEDIA_TYPE_LABELS) as MediaType[]).map((t) => (
                  <SelectItem key={t} value={t}>{MEDIA_TYPE_LABELS[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-sm text-on-surface">Ordem:</label>
            <Input
              type="number"
              min="1"
              value={newOrder}
              onChange={(e) => setNewOrder(e.target.value)}
              className="w-20 text-on-surface border-outline"
            />
          </div>
          <div className="flex gap-2">
            <Button variant="default" size="sm" onClick={handleAddSave} isLoading={isSavingNew}>
              Salvar
            </Button>
            <Button variant="outline" size="sm" className="text-on-surface border-outline" onClick={() => setIsAdding(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {/* Media list */}
      {sorted.length === 0 && !isAdding ? (
        <p className="text-sm text-on-surface opacity-50 py-4">Nenhuma mídia adicionada.</p>
      ) : (
        <div className="space-y-2">
          {sorted.map((m) => (
            <div
              key={m.id}
              className="flex items-center gap-3 border border-outline rounded-lg p-3 bg-white"
            >
              {/* Preview */}
              <div className="w-14 h-14 shrink-0 rounded overflow-hidden border border-outline bg-gray-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.url} alt="preview" className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
              </div>

              {editingId === m.id ? (
                <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
                  <Input
                    value={editUrl}
                    onChange={(e) => setEditUrl(e.target.value)}
                    className="text-on-surface border-outline md:col-span-2"
                  />
                  <Select value={editType} onValueChange={(v) => setEditType(v as MediaType)}>
                    <SelectTrigger className="text-on-surface border-outline">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(MEDIA_TYPE_LABELS) as MediaType[]).map((t) => (
                        <SelectItem key={t} value={t}>{MEDIA_TYPE_LABELS[t]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-on-surface">Ordem:</label>
                    <Input type="number" min="1" value={editOrder} onChange={(e) => setEditOrder(e.target.value)} className="w-16 text-on-surface border-outline" />
                  </div>
                  <div className="flex gap-1">
                    <Button variant="success" size="sm" onClick={() => handleEditSave(m.id)}>
                      <Check className="w-4 h-4" />
                    </Button>
                    <Button variant="outline" size="sm" className="text-on-surface border-outline" onClick={() => setEditingId(null)}>
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-on-surface font-medium">{MEDIA_TYPE_LABELS[m.mediaType]}</p>
                  <p className="text-xs text-on-surface opacity-60 truncate">{m.url}</p>
                  <p className="text-xs text-on-surface opacity-40">Ordem: {m.displayOrder}</p>
                </div>
              )}

              {editingId !== m.id && (
                <div className="flex gap-1 shrink-0">
                  <Button variant="outline" size="sm" className="text-on-surface border-outline" onClick={() => startEdit(m)}>
                    <Pencil className="w-3 h-3" />
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => setDeleteTarget(m)}>
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        title="Excluir mídia?"
        description="Esta ação não poderá ser desfeita."
        confirmText={isDeleting ? 'Excluindo...' : 'Excluir'}
      />
    </div>
  );
}
