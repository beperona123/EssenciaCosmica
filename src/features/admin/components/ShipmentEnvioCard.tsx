'use client';
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { NewTabLink } from '@/reusable/ui/NewTabLink';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/reusable/ui/select';
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';

export interface ShipmentPackageView {
  id: string;
  packagingOptionId: string | null;
  weightGrams: number;
  heightMm: number;
  widthMm: number;
  lengthMm: number;
  contentsJson: Array<{ productId: string; quantity: number }> | null;
}

export interface ShipmentView {
  id: string;
  status: string;
  trackingCode: string | null;
  trackingUrl: string | null;
  labelUrl: string | null;
  packagingConfirmedAt: string | null;
  /** The SuperFrete label this shipment is linked to, confirmed or not. */
  superfreteOrderId?: string | null;
  packages: ShipmentPackageView[];
}

interface PackagingOption {
  id: string;
  name: string;
  innerHeightMm: number;
  innerWidthMm: number;
  innerLengthMm: number;
  maxWeightGrams: number;
  isActive: boolean;
}

interface ShipmentEnvioCardProps {
  orderId: string;
  shipment: ShipmentView | null;
  /** Product names by id, for package contents; an unknown id falls back to its first 8 characters. */
  productNames?: Record<string, string>;
  /** Human-readable reason the shipment can't dispatch yet (e.g. a pending pre-sale item), if any. */
  blockedReason: string | null;
  onShipmentChange: (shipment: ShipmentView) => void;
  /** Re-reads the order from the server, which also asks SuperFrete about a label still waiting. */
  onReload: () => void | Promise<void>;
}

const SHIPMENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Rascunho',
  QUOTE_LOCKED: 'Cotação bloqueada',
  LABEL_PURCHASED: 'Etiqueta comprada',
  PRINTED: 'Etiqueta impressa',
  POSTED: 'Postado',
  IN_TRANSIT: 'Em trânsito',
  OUT_FOR_DELIVERY: 'Saiu para entrega',
  DELIVERED: 'Entregue',
  UNDELIVERED: 'Não entregue',
  RETURNED: 'Devolvido',
  CANCELLED: 'Cancelado',
  EXPIRED: 'Expirado',
};

const DISPATCHABLE_SHIPMENT_STATUSES = new Set(['DRAFT', 'QUOTE_LOCKED']);

export function ShipmentEnvioCard({ orderId, shipment, productNames = {}, blockedReason, onShipmentChange, onReload }: ShipmentEnvioCardProps) {
  void orderId;
  const [options, setOptions] = useState<PackagingOption[]>([]);
  const [editingPackageId, setEditingPackageId] = useState<string | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [selectedOptionId, setSelectedOptionId] = useState('');
  const [manualDims, setManualDims] = useState({ weightGrams: '', heightMm: '', widthMm: '', lengthMm: '' });
  const [isSavingPackage, setIsSavingPackage] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isDispatching, setIsDispatching] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const checkingRef = useRef(false);
  const dispatchingRef = useRef(false);
  const printingRef = useRef(false);

  const fetchOptions = () => {
    axios.get('/api/admin/packaging').then((res) => setOptions(res.data.data)).catch(() => {});
  };

  // Fetch once for display (option names), and again whenever the picker
  // opens (design D9) — a box created in another tab is selectable on
  // return without a full page reload.
  useEffect(() => {
    fetchOptions();
  }, []);

  if (!shipment) {
    return (
      <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
        Nenhum envio criado ainda.
      </Typography>
    );
  }

  const optionById = new Map(options.map((o) => [o.id, o]));

  const startEdit = (pkg: ShipmentPackageView) => {
    setEditingPackageId(pkg.id);
    setManualMode(!pkg.packagingOptionId);
    setSelectedOptionId(pkg.packagingOptionId ?? '');
    setManualDims({
      weightGrams: String(pkg.weightGrams),
      heightMm: String(pkg.heightMm),
      widthMm: String(pkg.widthMm),
      lengthMm: String(pkg.lengthMm),
    });
    fetchOptions();
  };

  const cancelEdit = () => setEditingPackageId(null);

  const savePackage = async (pkg: ShipmentPackageView) => {
    setIsSavingPackage(true);
    try {
      const body = manualMode
        ? {
            weightGrams: Number(manualDims.weightGrams),
            heightMm: Number(manualDims.heightMm),
            widthMm: Number(manualDims.widthMm),
            lengthMm: Number(manualDims.lengthMm),
          }
        : { packagingOptionId: selectedOptionId };

      const res = await axios.patch(`/api/admin/shipments/${shipment.id}/packages/${pkg.id}`, body);
      const updatedPackage: ShipmentPackageView = res.data.data;

      onShipmentChange({
        ...shipment,
        packagingConfirmedAt: null,
        packages: shipment.packages.map((p) => (p.id === pkg.id ? updatedPackage : p)),
      });
      appToast.success('Pacote atualizado com sucesso.');
      setEditingPackageId(null);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao atualizar pacote.'));
    } finally {
      setIsSavingPackage(false);
    }
  };

  const confirmPackaging = async () => {
    setIsConfirming(true);
    try {
      const res = await axios.post(`/api/admin/shipments/${shipment.id}/confirm-packaging`);
      onShipmentChange({
        ...shipment,
        packagingConfirmedAt: res.data.data.packagingConfirmedAt,
      });
      appToast.success('Embalagem confirmada.');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao confirmar embalagem.'));
    } finally {
      setIsConfirming(false);
    }
  };

  /** "Verificar confirmação": one re-read at a time, however fast the admin clicks. */
  const checkConfirmation = async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setIsChecking(true);
    try {
      await onReload();
    } finally {
      checkingRef.current = false;
      setIsChecking(false);
    }
  };

  /** One dispatch request at a time: two clicks in the same tick would leave an unpaid cart at SuperFrete. */
  const dispatch = async () => {
    if (dispatchingRef.current) return;
    dispatchingRef.current = true;
    setIsDispatching(true);
    try {
      const res = await axios.post('/api/admin/shipments/dispatch', { shipmentIds: [shipment.id] });
      const result = res.data.data?.[0];
      if (result?.ok) {
        // Only SuperFrete's confirmation moves the status, so the card shows what the server has.
        if (result.awaitingConfirmation) {
          appToast.info('Etiqueta enviada à SuperFrete. Aguardando a confirmação da compra.');
        } else {
          appToast.success('Envio despachado com sucesso.');
        }
        void onReload();
      } else {
        const errorContent = (
          <div className="flex flex-col gap-1">
            <Typography as="span" variant="body" color="light-bg">
              {result?.message ?? 'Despacho bloqueado.'}
            </Typography>
            {(result?.actionUrl || result?.taskId) && (
              <div className="flex items-center gap-3 text-xs mt-0.5">
                {result?.actionUrl && (
                  <NewTabLink href={result.actionUrl} className="underline font-semibold">
                    Recarregar carteira
                  </NewTabLink>
                )}
                {result?.taskId && (
                  <NewTabLink href={`/admin/tarefas?id=${result.taskId}`} className="underline font-semibold">
                    Ver tarefa
                  </NewTabLink>
                )}
              </div>
            )}
          </div>
        );
        appToast.error(errorContent);
        // An unknown payment outcome keeps the label linked on the server, so the card must not stay stale.
        void onReload();
      }
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao despachar envio.'));
      void onReload();
    } finally {
      dispatchingRef.current = false;
      setIsDispatching(false);
    }
  };

  const printLabel = async () => {
    if (printingRef.current) return;
    printingRef.current = true;
    setIsPrinting(true);
    try {
      const res = await axios.post(`/api/admin/shipments/${shipment.id}/print`);
      const result = res.data.data;
      if (result?.ok) {
        // Only a bought label moves on to PRINTED: a shipment that is already PRINTED (or past it) keeps its status.
        onShipmentChange({
          ...shipment,
          status: shipment.status === 'LABEL_PURCHASED' ? 'PRINTED' : shipment.status,
          labelUrl: result.labelUrl ?? shipment.labelUrl,
        });
        appToast.success('Etiqueta impressa com sucesso.');
      } else {
        const errorContent = (
          <div className="flex flex-col gap-1">
            <Typography as="span" variant="body" color="light-bg">
              {result?.message ?? 'Falha ao imprimir etiqueta.'}
            </Typography>
            {result?.actionUrl && (
              <div className="flex items-center gap-3 text-xs mt-0.5">
                <NewTabLink href={result.actionUrl} className="underline font-semibold">
                  Recarregar carteira
                </NewTabLink>
              </div>
            )}
          </div>
        );
        appToast.error(errorContent);
      }
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao imprimir etiqueta.'));
    } finally {
      printingRef.current = false;
      setIsPrinting(false);
      // After every outcome: the click's snapshot may be older than the server (a webhook can move the
      // shipment on meanwhile), and a refused or failed print may have changed the label's state there.
      void onReload();
    }
  };

  const packagingConfirmed = Boolean(shipment.packagingConfirmedAt);
  const hasLabel = Boolean(shipment.superfreteOrderId);
  const isOpen = DISPATCHABLE_SHIPMENT_STATUSES.has(shipment.status);
  const awaitingConfirmation = isOpen && hasLabel;
  /** SuperFrete may generate the label by itself (`order.generated`), so PRINTED with no file is still printable. */
  const canPrint =
    shipment.status === 'LABEL_PURCHASED' || (shipment.status === 'PRINTED' && hasLabel && !shipment.labelUrl);
  /** The packages are editable, and confirmable, only until a label is bought for them. */
  const canEditPackaging = isOpen && !hasLabel;
  const dispatchBlockedReason = !packagingConfirmed
    ? 'Confirme a embalagem antes de despachar.'
    : blockedReason;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
          Status:
        </Typography>
        <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
          {awaitingConfirmation
            ? 'Aguardando confirmação da SuperFrete'
            : (SHIPMENT_STATUS_LABELS[shipment.status] ?? shipment.status)}
        </Typography>
      </div>

      {shipment.trackingCode && (
        <div className="flex items-center gap-3 flex-wrap">
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
            Rastreio:
          </Typography>
          {shipment.trackingUrl ? (
            <Typography asChild variant="body" color="light-bg" className="text-sm text-umber underline hover:opacity-80">
              <a href={shipment.trackingUrl} target="_blank" rel="noreferrer">{shipment.trackingCode}</a>
            </Typography>
          ) : (
            <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber font-mono">
              {shipment.trackingCode}
            </Typography>
          )}
        </div>
      )}

      {shipment.labelUrl && (
        <Typography asChild variant="body" color="light-bg" className="text-sm text-umber underline hover:opacity-80">
          <a href={shipment.labelUrl} target="_blank" rel="noreferrer">Ver etiqueta</a>
        </Typography>
      )}

      <div className="space-y-3">
        <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
          Pacotes
        </Typography>
        {shipment.packages.map((pkg) => {
          const option = pkg.packagingOptionId ? optionById.get(pkg.packagingOptionId) : undefined;
          const boxLabel = pkg.packagingOptionId ? (option?.name ?? pkg.packagingOptionId) : 'Personalizado';
          const isEditing = editingPackageId === pkg.id;

          return (
            <div key={pkg.id} className="border-b border-umber/20 pb-3 space-y-2">
              <div className="flex justify-between flex-wrap gap-2">
                <div>
                  <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber font-medium">
                    {boxLabel}
                  </Typography>
                  <Typography as="span" variant="body" color="light-bg" className="ml-2 text-sm text-umber">
                    {`${pkg.weightGrams}g · ${pkg.lengthMm}×${pkg.widthMm}×${pkg.heightMm}mm`}
                  </Typography>
                  {pkg.contentsJson && (
                    <Typography as="span" variant="body" color="light-bg" className="block text-xs text-umber/75">
                      {pkg.contentsJson.map((c) => `${c.quantity}x ${productNames[c.productId] ?? c.productId.slice(0, 8)}`).join(', ')}
                    </Typography>
                  )}
                </div>
                {!isEditing && canEditPackaging && (
                  <Button variant="outline" size="sm" onClick={() => startEdit(pkg)}>
                    <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                      Editar
                    </Typography>
                  </Button>
                )}
              </div>

              {isEditing && canEditPackaging && (
                <div className="space-y-3 bg-surface-container/20 p-3 rounded-md">
                  {!manualMode ? (
                    <div className="flex flex-col gap-1">
                      <label htmlFor={`packaging-option-${pkg.id}`} className="text-sm text-umber/75">
                        Caixa do catálogo
                      </label>
                      <Select
                        value={selectedOptionId}
                        onValueChange={setSelectedOptionId}
                        onOpenChange={(open) => { if (open) fetchOptions(); }}
                      >
                        <SelectTrigger id={`packaging-option-${pkg.id}`} aria-label="Caixa do catálogo" className="w-full text-umber border-umber">
                          <SelectValue placeholder="Selecione uma caixa..." />
                        </SelectTrigger>
                        <SelectContent>
                          {options.filter((o) => o.isActive).map((o) => (
                            <SelectItem key={o.id} value={o.id}>
                              {`${o.name} (${o.innerLengthMm}×${o.innerWidthMm}×${o.innerHeightMm}mm, até ${o.maxWeightGrams}g)`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div className="flex items-center gap-3 mt-1">
                        <Button variant="outline" size="sm" onClick={() => setManualMode(true)} className="w-fit">
                          <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                            Personalizar dimensões
                          </Typography>
                        </Button>
                        <NewTabLink href="/admin/packaging/new" className="text-sm text-umber underline hover:opacity-80">
                          criar nova opção de embalagem
                        </NewTabLink>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`weight-${pkg.id}`} className="text-sm text-umber/75">Peso (g)</label>
                        <Input
                          id={`weight-${pkg.id}`}
                          type="number"
                          value={manualDims.weightGrams}
                          onChange={(e) => setManualDims((d) => ({ ...d, weightGrams: e.target.value }))}
                          className="border-umber text-umber"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`height-${pkg.id}`} className="text-sm text-umber/75">Altura (mm)</label>
                        <Input
                          id={`height-${pkg.id}`}
                          type="number"
                          value={manualDims.heightMm}
                          onChange={(e) => setManualDims((d) => ({ ...d, heightMm: e.target.value }))}
                          className="border-umber text-umber"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`width-${pkg.id}`} className="text-sm text-umber/75">Largura (mm)</label>
                        <Input
                          id={`width-${pkg.id}`}
                          type="number"
                          value={manualDims.widthMm}
                          onChange={(e) => setManualDims((d) => ({ ...d, widthMm: e.target.value }))}
                          className="border-umber text-umber"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`length-${pkg.id}`} className="text-sm text-umber/75">Comprimento (mm)</label>
                        <Input
                          id={`length-${pkg.id}`}
                          type="number"
                          value={manualDims.lengthMm}
                          onChange={(e) => setManualDims((d) => ({ ...d, lengthMm: e.target.value }))}
                          className="border-umber text-umber"
                        />
                      </div>
                      <Button variant="outline" size="sm" onClick={() => setManualMode(false)} className="w-fit sm:col-span-2">
                        <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                          Usar caixa do catálogo
                        </Typography>
                      </Button>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Button
                      variant="default"
                      size="sm"
                      disabled={isSavingPackage || (!manualMode && !selectedOptionId)}
                      onClick={() => savePackage(pkg)}
                    >
                      <Typography
                        as="span"
                        variant="label"
                        color="light-bg"
                        className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
                      >
                        {isSavingPackage ? 'Salvando...' : 'Salvar'}
                      </Typography>
                    </Button>
                    <Button variant="outline" size="sm" onClick={cancelEdit}>
                      <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                        Cancelar
                      </Typography>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {blockedReason && (
        <div className="rounded-md border border-warning bg-warning-container p-3">
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-warning">
            {blockedReason}
          </Typography>
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        {!packagingConfirmed && canEditPackaging && (
          <Button variant="outline" size="sm" disabled={isConfirming} onClick={confirmPackaging}>
            <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
              {isConfirming ? 'Confirmando...' : 'Confirmar embalagem'}
            </Typography>
          </Button>
        )}
        {awaitingConfirmation && (
          <Button variant="outline" size="sm" disabled={isChecking} onClick={checkConfirmation}>
            <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
              {isChecking ? 'Verificando...' : 'Verificar confirmação'}
            </Typography>
          </Button>
        )}
        {isOpen && !hasLabel && (
          <Button
            variant="default"
            size="sm"
            disabled={isDispatching || !packagingConfirmed || Boolean(blockedReason)}
            onClick={dispatch}
          >
            <Typography
              as="span"
              variant="label"
              color="light-bg"
              className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
            >
              {isDispatching ? 'Despachando...' : 'Despachar'}
            </Typography>
          </Button>
        )}
        {canPrint && (
          <Button variant="outline" size="sm" disabled={isPrinting} onClick={printLabel}>
            <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
              {isPrinting ? 'Imprimindo...' : 'Imprimir etiqueta'}
            </Typography>
          </Button>
        )}
      </div>

      {!packagingConfirmed && isOpen && !hasLabel && (
        <Typography as="span" variant="body" color="light-bg" className="text-sm text-warning">
          {dispatchBlockedReason}
        </Typography>
      )}
    </div>
  );
}
