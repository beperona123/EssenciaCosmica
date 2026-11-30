'use client';
import { useId, useState } from 'react';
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
import { Checkbox } from '@/reusable/ui/checkbox';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { appToast } from '@/lib/toast';
import { Trash2 } from 'lucide-react';

interface Product {
  id: string;
  name: string;
}

interface Override {
  id: string;
  productId: string;
  fits: boolean;
  maxQuantity: number | null;
}

interface PackagingOverridesSectionProps {
  packagingOptionId: string;
  initialOverrides: Override[];
  products: Product[];
}

/**
 * The packaging edit page's product-override sub-list: pick a product, mark
 * whether it always/never fits this box, and (when it fits) cap units per
 * box instance. Mirrors `ProductMediaSection`'s inline add/edit/remove shape.
 */
export function PackagingOverridesSection({ packagingOptionId, initialOverrides, products }: PackagingOverridesSectionProps) {
  const [overrides, setOverrides] = useState<Override[]>(initialOverrides);
  const [isAdding, setIsAdding] = useState(false);
  const maxQuantityId = useId();
  const [newProductId, setNewProductId] = useState('');
  const [newFits, setNewFits] = useState(true);
  const [newMaxQuantity, setNewMaxQuantity] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Override | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? id;
  const overriddenProductIds = new Set(overrides.map((o) => o.productId));
  const availableProducts = products.filter((p) => !overriddenProductIds.has(p.id));

  const handleAddSave = async () => {
    if (!newProductId) {
      appToast.error('Selecione um produto.');
      return;
    }
    setIsSaving(true);
    try {
      const res = await axios.post(`/api/admin/packaging/${packagingOptionId}/overrides`, {
        productId: newProductId,
        fits: newFits,
        maxQuantity: newFits && newMaxQuantity ? parseInt(newMaxQuantity, 10) : null,
      });
      setOverrides((prev) => [...prev, res.data.data]);
      setNewProductId('');
      setNewFits(true);
      setNewMaxQuantity('');
      setIsAdding(false);
      appToast.success('Exceção adicionada com sucesso.');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao adicionar exceção.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleFits = async (o: Override) => {
    try {
      const res = await axios.patch(`/api/admin/packaging/${packagingOptionId}/overrides/${o.id}`, { fits: !o.fits });
      setOverrides((prev) => prev.map((item) => (item.id === o.id ? res.data.data : item)));
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao atualizar exceção.'));
    }
  };

  const handleMaxQuantityBlur = async (o: Override, value: string) => {
    const maxQuantity = value ? parseInt(value, 10) : null;
    if (maxQuantity === o.maxQuantity) return;
    try {
      const res = await axios.patch(`/api/admin/packaging/${packagingOptionId}/overrides/${o.id}`, { maxQuantity });
      setOverrides((prev) => prev.map((item) => (item.id === o.id ? res.data.data : item)));
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao atualizar exceção.'));
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await axios.delete(`/api/admin/packaging/${packagingOptionId}/overrides/${deleteTarget.id}`);
      setOverrides((prev) => prev.filter((o) => o.id !== deleteTarget.id));
      setDeleteTarget(null);
      appToast.success('Exceção removida.');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao remover exceção.'));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Typography variant="h3" color="light-bg" className="text-umber">Exceções por Produto</Typography>
        <Button
          variant="outline"
          size="sm"
          className="text-umber border-umber"
          onClick={() => setIsAdding(true)}
          disabled={isAdding || availableProducts.length === 0}
        >
          + Adicionar Exceção
        </Button>
      </div>

      {/* Add form */}
      {isAdding && (
        <div className="border border-umber rounded-lg p-4 bg-surface-container/30 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Select value={newProductId} onValueChange={setNewProductId}>
              <SelectTrigger className="text-umber border-umber md:col-span-2">
                <SelectValue placeholder="Selecione um produto..." />
              </SelectTrigger>
              <SelectContent>
                {availableProducts.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-2">
              <Checkbox id="new-override-fits" checked={newFits} onCheckedChange={(c) => setNewFits(c === true)} />
              <Typography asChild variant="body" color="light-bg" className="text-sm text-umber">
                <label htmlFor="new-override-fits">Permite (fits)</label>
              </Typography>
            </div>
          </div>
          {newFits && (
            <div className="flex items-center gap-2">
              <Typography asChild variant="label" color="light-bg" className="text-sm normal-case tracking-normal text-umber">
                <label htmlFor={maxQuantityId}>Qtd. máxima por caixa:</label>
              </Typography>
              <Input
                type="number"
                min="1"
                id={maxQuantityId}
                placeholder="Sem limite"
                aria-label="Quantidade máxima por caixa"
                value={newMaxQuantity}
                onChange={(e) => setNewMaxQuantity(e.target.value)}
                className="w-32 text-umber border-umber"
              />
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="default" size="sm" onClick={handleAddSave} isLoading={isSaving}>
              Salvar
            </Button>
            <Button variant="outline" size="sm" className="text-umber border-umber" onClick={() => setIsAdding(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {/* Overrides list */}
      {overrides.length === 0 && !isAdding ? (
        <Typography as="p" variant="body" color="light-bg" className="text-sm text-umber/75 py-4">
          Nenhuma exceção cadastrada — o solver usa apenas a heurística de volume para todos os produtos.
        </Typography>
      ) : (
        <ul className="space-y-2">
          {overrides.map((o) => (
            <li key={o.id} className="flex items-center gap-3 border border-umber rounded-lg p-3 bg-surface">
              <div className="flex-1 min-w-0">
                <Typography as="p" variant="body" color="light-bg" className="text-sm font-medium text-umber truncate">
                  {productName(o.productId)}
                </Typography>
                <Typography as="p" variant="body" color="light-bg" className="text-xs text-umber/75">
                  {o.fits ? `Sempre cabe${o.maxQuantity ? ` (máx. ${o.maxQuantity}/caixa)` : ''}` : 'Nunca cabe'}
                </Typography>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button variant="outline" size="sm" className="text-umber border-umber" onClick={() => handleToggleFits(o)}>
                  {o.fits ? 'Marcar como não cabe' : 'Marcar como cabe'}
                </Button>
                {o.fits && (
                  <Input
                    type="number"
                    min="1"
                    placeholder="Sem limite"
                    aria-label={`Quantidade máxima para ${productName(o.productId)}`}
                    defaultValue={o.maxQuantity ?? ''}
                    onBlur={(e) => handleMaxQuantityBlur(o, e.target.value)}
                    className="w-24 text-umber border-umber"
                  />
                )}
                <Button variant="destructive" size="sm" aria-label={`Remover exceção de ${productName(o.productId)}`} onClick={() => setDeleteTarget(o)}>
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        destructive
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        title="Remover exceção?"
        description="O produto voltará a usar apenas a heurística de volume para esta embalagem."
        confirmText={isDeleting ? 'Removendo...' : 'Remover'}
      />
    </div>
  );
}
