'use client';
import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { AdminTable } from '@/features/admin/components/AdminTable';
import { AdminListCard } from '@/features/admin/components/AdminListCard';
import { StatusBadge } from '@/features/admin/components/StatusBadge';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';
import { stateName } from '@/lib/constants/brazilian-states';

interface ShippingRule {
  id: string;
  state: string;
  price: number;
  isActive: boolean;
}

type EditMap = Record<string, string>;

const COLUMNS = ['UF', 'Estado', 'Preço (R$)', 'Status', 'Ações'];

export default function ShippingPage() {
  const [rules, setRules] = useState<ShippingRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [editValues, setEditValues] = useState<EditMap>({});
  const [isSaving, setIsSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<ShippingRule | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setIsError(false);
    try {
      const res = await axios.get('/api/admin/shipping');
      const data: ShippingRule[] = res.data.data;
      setRules(data);
      const initial: EditMap = {};
      data.forEach((r) => { initial[r.id] = Number(r.price).toFixed(2); });
      setEditValues(initial);
    } catch {
      setIsError(true);
      appToast.error('Erro ao carregar regras de frete.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching data on mount is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handlePriceChange = (id: string, value: string) => {
    setEditValues((prev) => ({ ...prev, [id]: value }));
    setDirty(true);
  };

  const handleToggleConfirm = async () => {
    if (!toggleTarget || isToggling) return;
    setIsToggling(true);
    try {
      await axios.patch(`/api/admin/shipping/${toggleTarget.id}`, { isActive: !toggleTarget.isActive });
      appToast.success(`${toggleTarget.state} ${toggleTarget.isActive ? 'desativado' : 'ativado'}.`);
      setToggleTarget(null);
      void load();
    } catch {
      appToast.error('Erro ao atualizar estado.');
    } finally {
      setIsToggling(false);
    }
  };

  const handleSaveAll = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const updates = rules.map((r) => ({
        state: r.state,
        price: parseFloat(editValues[r.id] ?? String(r.price)) || 0,
      }));
      await axios.patch('/api/admin/shipping', { updates });
      appToast.success('Preços de frete salvos com sucesso.');
      setDirty(false);
      void load();
    } catch {
      appToast.error('Erro ao salvar fretes.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <AdminPageHeader title="Regras de Frete" />
        {dirty && (
          <Button variant="default" onClick={handleSaveAll} isLoading={isSaving} id="shipping-save-all">
            <Typography
              as="span"
              variant="label"
              color="light-bg"
              className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
            >
              Salvar todos os preços
            </Typography>
          </Button>
        )}
      </div>

      <div className="bg-surface rounded-lg border border-umber shadow-sm overflow-hidden">
        <AdminTable<ShippingRule>
          columns={COLUMNS}
          data={rules}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhuma regra de frete cadastrada."
          onRetry={load}
          renderMobileCard={(rule) => (
            <AdminListCard
              key={rule.id}
              title={`${rule.state} — ${stateName(rule.state)}`}
              badge={<StatusBadge status={rule.isActive ? 'active' : 'inactive'} />}
              fields={[
                {
                  label: 'Preço (R$)',
                  value: (
                    <Input
                      variant="onLightBG"
                      type="number"
                      step="0.01"
                      min="0"
                      value={editValues[rule.id] ?? ''}
                      onChange={(e) => handlePriceChange(rule.id, e.target.value)}
                      className="w-28 border-umber text-right"
                      aria-label={`Preço frete ${rule.state}`}
                    />
                  ),
                },
              ]}
              actions={
                <Button variant="outline" size="sm" className="min-h-11 border-umber" onClick={() => setToggleTarget(rule)}>
                  <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                    {rule.isActive ? 'Desativar' : 'Ativar'}
                  </Typography>
                </Button>
              }
            />
          )}
          renderRow={(rule) => (
            <TableRow key={rule.id} className="hover:bg-surface-container/30">
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-mono font-semibold text-umber">
                  {rule.state}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {stateName(rule.state)}
                </Typography>
              </TableCell>
              <TableCell>
                <Input
                  variant="onLightBG"
                  type="number"
                  step="0.01"
                  min="0"
                  value={editValues[rule.id] ?? ''}
                  onChange={(e) => handlePriceChange(rule.id, e.target.value)}
                  className="w-28 border-umber text-right"
                  aria-label={`Preço frete ${rule.state}`}
                />
              </TableCell>
              <TableCell>
                <StatusBadge status={rule.isActive ? 'active' : 'inactive'} />
              </TableCell>
              <TableCell>
                <Button variant="outline" size="sm" className="border-umber" onClick={() => setToggleTarget(rule)}>
                  <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                    {rule.isActive ? 'Desativar' : 'Ativar'}
                  </Typography>
                </Button>
              </TableCell>
            </TableRow>
          )}
        />
      </div>

      <ConfirmDialog
        isOpen={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggleConfirm}
        title={toggleTarget ? `${toggleTarget.isActive ? 'Desativar' : 'Ativar'} frete para ${toggleTarget.state}?` : ''}
        description={toggleTarget ? `O frete para ${toggleTarget.state} será ${toggleTarget.isActive ? 'desativado' : 'ativado'} imediatamente no checkout.` : undefined}
        confirmText={isToggling ? 'Atualizando...' : 'Confirmar'}
      />
    </div>
  );
}
