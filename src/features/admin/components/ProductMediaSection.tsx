'use client';
import { mediaCompleteness, MIN_CAROUSEL_PHOTOS } from '@/lib/products/sellability';
import { useId, useRef, useState } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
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
import { Trash2, Pencil, Check, X, Upload } from 'lucide-react';
import { MEDIA_MAX_BYTES, MEDIA_UPLOAD_TYPES, type MediaType } from '@/features/admin/schemas/productMedia.schema';

interface ProductMedia {
  id: string;
  url: string;
  mediaType: MediaType;
  displayOrder: number;
}

const MEDIA_TYPE_LABELS: Record<MediaType, string> = {
  CATALOG_PHOTO: 'Foto Catálogo',
  // Owner decision 3 (product-media-required-to-sell): the hover slot takes a GIF or a still photo.
  CATALOG_GIF: 'Imagem de hover (GIF ou foto)',
  CAROUSEL_PHOTO: 'Foto Carrossel',
};

const UPLOAD_ACCEPT = Object.values(MEDIA_UPLOAD_TYPES).join(',');

/** Browser-side pre-check (`product-media-cdn` 3.1); the server still checks the content. */
function uploadFileError(file: File): string | null {
  if (!(Object.values(MEDIA_UPLOAD_TYPES) as string[]).includes(file.type)) {
    return 'Arquivo inválido: envie uma imagem JPEG, PNG, WebP ou GIF.';
  }
  if (file.size > MEDIA_MAX_BYTES) return 'Arquivo muito grande: o limite é 8 MB.';
  return null;
}

interface ProductMediaSectionProps {
  productId: string;
  initialMedia: ProductMedia[];
}

export function ProductMediaSection({ productId, initialMedia }: ProductMediaSectionProps) {
  const [media, setMedia] = useState<ProductMedia[]>(initialMedia);
  const [isAdding, setIsAdding] = useState(false);
  const newOrderId = useId();
  const editOrderId = useId();
  const [newUrl, setNewUrl] = useState('');
  const newFileId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [newFile, setNewFile] = useState<File | null>(null);
  // Guards a second click before the pending state re-renders (double submit).
  const isSavingNewRef = useRef(false);
  const [newType, setNewType] = useState<MediaType>('CATALOG_PHOTO');
  const [newOrder, setNewOrder] = useState('1');
  const [isSavingNew, setIsSavingNew] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editType, setEditType] = useState<MediaType>('CATALOG_PHOTO');
  const [editOrder, setEditOrder] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<ProductMedia | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const clearNewFile = () => {
    setNewFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFileChange = (file: File | undefined) => {
    if (!file) return clearNewFile();
    const error = uploadFileError(file);
    if (error) {
      appToast.error(error);
      return clearNewFile();
    }
    setNewFile(file);
  };

  const resetAddForm = () => {
    setNewUrl('');
    clearNewFile();
    setNewType('CATALOG_PHOTO');
    setNewOrder('1');
    setIsAdding(false);
  };

  /** An uploaded file, or the URL typed in; the file wins when both are set. */
  const postNewMedia = () => {
    const displayOrder = parseInt(newOrder, 10) || 1;
    if (newFile) {
      const form = new FormData();
      form.append('file', newFile);
      form.append('mediaType', newType);
      form.append('displayOrder', String(displayOrder));
      return axios.post(`/api/admin/products/${productId}/media/upload`, form);
    }
    return axios.post(`/api/admin/products/${productId}/media`, { url: newUrl, mediaType: newType, displayOrder });
  };

  const handleAddSave = async () => {
    if (isSavingNewRef.current) return;
    if (!newFile && !newUrl.trim()) {
      appToast.error('Informe a URL ou envie um arquivo.');
      return;
    }
    isSavingNewRef.current = true;
    setIsSavingNew(true);
    try {
      const res = await postNewMedia();
      setMedia((prev) => [...prev, res.data.data]);
      resetAddForm();
      appToast.success('Mídia adicionada com sucesso.');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao adicionar mídia.'));
    } finally {
      isSavingNewRef.current = false;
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
      const res = await axios.patch(`/api/admin/products/${productId}/media/${id}`, {
        url: editUrl,
        mediaType: editType,
        displayOrder: parseInt(editOrder, 10) || 1,
      });
      setMedia((prev) => prev.map((m) => (m.id === id ? res.data.data : m)));
      setEditingId(null);
      appToast.success('Mídia atualizada.');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao atualizar mídia.'));
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await axios.delete(`/api/admin/products/${productId}/media/${deleteTarget.id}`);
      setMedia((prev) => prev.filter((m) => m.id !== deleteTarget.id));
      setDeleteTarget(null);
      appToast.success('Mídia excluída.');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao excluir mídia.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const sorted = [...media].sort((a, b) => a.displayOrder - b.displayOrder);

  // Same rule the server enforces before a batch goes on sale
  // (product-media-required-to-sell), derived from the loaded media.
  const hasCatalogPhoto = media.some((m) => m.mediaType === 'CATALOG_PHOTO');
  const hasCatalogGif = media.some((m) => m.mediaType === 'CATALOG_GIF');
  const carouselCount = media.filter((m) => m.mediaType === 'CAROUSEL_PHOTO').length;
  const isMediaComplete = mediaCompleteness(media).complete;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Typography as="h3" variant="h3" color="light-bg" className="text-umber">Mídias do Produto</Typography>
        <Button
          variant="outline"
          size="sm"
          className="text-umber border-umber"
          onClick={() => setIsAdding(true)}
          disabled={isAdding}
        >
          + Adicionar Mídia
        </Button>
      </div>

      {/* Media completeness: required before a batch can go on sale */}
      <div
        className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border px-3 py-2 text-xs ${
          isMediaComplete
            ? 'border-success bg-success-container text-success'
            : 'border-warning bg-warning-container text-warning'
        }`}
      >
        <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal font-medium">
          {isMediaComplete ? 'Mídia completa' : 'Mídia incompleta: o produto não pode ser vendido'}
        </Typography>
        <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
          {`Foto principal: ${hasCatalogPhoto ? '✓' : '✗'}`}
        </Typography>
        <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
          {`Imagem de hover: ${hasCatalogGif ? '✓' : '✗'}`}
        </Typography>
        <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
          {`Galeria: ${carouselCount}/${MIN_CAROUSEL_PHOTOS}`}
        </Typography>
      </div>

      {/* Add form */}
      {isAdding && (
        <div className="border border-umber/30 rounded-lg p-4 bg-surface space-y-3">
          <Typography variant="body" color="light-bg" className="font-medium text-sm text-umber">Nova Mídia</Typography>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Input
              placeholder="URL da imagem/gif"
              aria-label="URL da mídia"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              disabled={!!newFile}
              className="text-umber border-umber md:col-span-2"
            />
            <Select value={newType} onValueChange={(v) => setNewType(v as MediaType)}>
              <SelectTrigger className="text-umber border-umber">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(MEDIA_TYPE_LABELS) as MediaType[]).map((t) => (
                  <SelectItem key={t} value={t}>{MEDIA_TYPE_LABELS[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              id={newFileId}
              type="file"
              accept={UPLOAD_ACCEPT}
              aria-label="Arquivo da mídia"
              className="sr-only"
              disabled={isSavingNew}
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />
            <Button
              variant="outline"
              size="sm"
              className="text-umber border-umber"
              disabled={isSavingNew}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-3 h-3" />
              Enviar arquivo
            </Button>
            {newFile ? (
              <>
                <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber truncate max-w-48">{newFile.name}</Typography>
                <Button variant="outline" size="sm" aria-label="Remover arquivo" className="text-umber border-umber" disabled={isSavingNew} onClick={clearNewFile}>
                  <X className="w-3 h-3" />
                </Button>
              </>
            ) : (
              <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">JPEG, PNG, WebP ou GIF, até 8 MB</Typography>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Typography asChild variant="label" color="light-bg" className="text-sm normal-case tracking-normal text-umber"><label htmlFor={newOrderId}>Ordem:</label></Typography>
            <Input
              id={newOrderId}
              type="number"
              min="1"
              aria-label="Ordem da nova mídia"
              value={newOrder}
              onChange={(e) => setNewOrder(e.target.value)}
              className="w-20 text-umber border-umber"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="default" size="sm" onClick={handleAddSave} isLoading={isSavingNew}>
              Salvar
            </Button>
            <Button variant="outline" size="sm" className="text-umber border-umber" disabled={isSavingNew} onClick={resetAddForm}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {/* Media list */}
      {sorted.length === 0 && !isAdding ? (
        <Typography as="p" variant="body" color="light-bg" className="text-sm text-umber/75 py-4">Nenhuma mídia adicionada.</Typography>
      ) : (
        <ul className="space-y-2">
          {sorted.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center gap-3 border border-umber rounded-lg p-3 bg-surface"
            >
              {/* Preview */}
              <div className="w-14 h-14 shrink-0 rounded overflow-hidden border border-umber/40 bg-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={m.url}
                  alt={`Pré-visualização da mídia ${MEDIA_TYPE_LABELS[m.mediaType]}`}
                  className="w-full h-full object-cover"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              </div>

              {editingId === m.id ? (
                <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
                  <Input
                    value={editUrl}
                    onChange={(e) => setEditUrl(e.target.value)}
                    className="text-umber border-umber md:col-span-2"
                  />
                  <Select value={editType} onValueChange={(v) => setEditType(v as MediaType)}>
                    <SelectTrigger className="text-umber border-umber">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(MEDIA_TYPE_LABELS) as MediaType[]).map((t) => (
                        <SelectItem key={t} value={t}>{MEDIA_TYPE_LABELS[t]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-2">
                    <Typography asChild variant="label" color="light-bg" className="text-xs normal-case tracking-normal text-umber"><label htmlFor={editOrderId}>Ordem:</label></Typography>
                    <Input id={editOrderId} type="number" min="1" aria-label="Ordem" value={editOrder} onChange={(e) => setEditOrder(e.target.value)} className="w-16 text-umber border-umber" />
                  </div>
                  <div className="flex gap-1">
                    <Button variant="success" size="sm" aria-label="Salvar edição" onClick={() => handleEditSave(m.id)}>
                      <Check className="w-4 h-4" />
                    </Button>
                    <Button variant="outline" size="sm" aria-label="Cancelar edição" className="text-umber border-umber" onClick={() => setEditingId(null)}>
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-w-0">
                  <Typography as="p" variant="body" color="light-bg" className="text-xs text-umber font-medium">{MEDIA_TYPE_LABELS[m.mediaType]}</Typography>
                  <Typography as="p" variant="body" color="light-bg" className="text-xs text-umber/75 truncate">{m.url}</Typography>
                  <Typography as="p" variant="body" color="light-bg" className="text-xs text-umber/75">{`Ordem: ${m.displayOrder}`}</Typography>
                </div>
              )}

              {editingId !== m.id && (
                <div className="flex shrink-0 gap-1">
                  <Button variant="outline" size="sm" aria-label="Editar mídia" className="text-umber border-umber" onClick={() => startEdit(m)}>
                    <Pencil className="w-3 h-3" />
                  </Button>
                  <Button variant="destructive" size="sm" aria-label="Excluir mídia" onClick={() => setDeleteTarget(m)}>
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        destructive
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
