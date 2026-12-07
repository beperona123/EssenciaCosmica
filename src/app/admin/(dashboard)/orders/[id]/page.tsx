'use client';
import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { StatusBadge } from '@/features/admin/components/StatusBadge';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { OrderPromotionBreakdown } from '@/features/admin/components/OrderPromotionBreakdown';
import { ShipmentEnvioCard, type ShipmentView } from '@/features/admin/components/ShipmentEnvioCard';
import { Card } from '@/reusable/ui/card';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/reusable/ui/select';
import { appToast } from '@/lib/toast';
import { adminSelectableFrom } from '@/services/orders/orderStatusMachine';
import { OrderStatus, ORDER_STATUS_LABELS, PAID_ORDER_STATUSES } from '@/lib/constants/order-status';
import { ManualNfeAttach } from '@/features/admin/components/ManualNfeAttach';
import { NFE_FAILED_MESSAGE } from '@/services/fiscal/nfe-stuck';
import { ExternalDispatchForm } from '@/features/admin/components/ExternalDispatchForm';
import { Input } from '@/reusable/ui/input';
import { CorrectedAddressFields, EMPTY_CORRECTED_ADDRESS, type CorrectedAddressForm } from '@/features/admin/components/CorrectedAddressFields';
import { isUf } from '@/lib/constants/brazilian-states';
import { AdminOrderDetailSkeleton } from '@/reusable/skeleton/AdminSkeletons';

interface OrderItem {
  id: string;
  productId: string;
  quantity: number;
  price: number;
  batchId: string | null;
  productName: string | null;
}

interface StatusHistory {
  id: string;
  status: string;
  createdAt: string;
}

interface OrderPromotion {
  id: string;
  promotionId: string | null;
  code: string | null;
  name: string;
  discountType: string;
  value: number;
  targetType: string;
  appliedAmount: number;
}

interface FiscalDocument {
  status: string;
  /** `PROVIDER` (Dados Jah) or `MANUAL` (issued outside the system and uploaded). */
  source?: string;
  chave: string | null;
  xmlUrl: string | null;
  danfeUrl: string | null;
  /** The provider's reason when the emission failed (`ERROR` / `AUTHORIZATION_ERROR`). */
  failureMessage?: string | null;
  /** Open (`PENDING`/`PROCESSING`) past the threshold: treated as failed, attach allowed. */
  stuck?: boolean;
  /** Set when the lazy reconcile on this read failed, so the admin sees why the status is old. */
  reconcileError?: string | null;
}

interface AdminTaskSummary {
  id: string;
  type: string;
  title: string;
  detail: string | null;
}

interface Order {
  id: string;
  userId: string;
  status: string;
  subtotal: number;
  shipping: number;
  discount: number;
  total: number;
  createdAt: string;
  orderItems: OrderItem[];
  /** Every item's batch has launched (the dispatch rule); false hides "Despachei por fora". */
  launched: boolean;
  user: { id: string; name: string; email: string } | null;
  promotions: OrderPromotion[];
  statusHistory: StatusHistory[];
  fiscalDocument: FiscalDocument | null;
  shipment: ShipmentView | null;
  openTasks: AdminTaskSummary[];
}

const NFE_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendente',
  PROCESSING: 'Processando',
  AUTHORIZED: 'Autorizada',
  AUTHORIZATION_ERROR: 'Erro de autorização',
  CANCELLED: 'Cancelada',
  DENIED: 'Denegada',
  ERROR: 'Erro',
};

const NFE_STATUS_COLOR: Record<string, string> = {
  PENDING: 'text-umber/75',
  PROCESSING: 'text-info',
  AUTHORIZED: 'text-success',
  AUTHORIZATION_ERROR: 'text-error',
  CANCELLED: 'text-umber/75',
  DENIED: 'text-error',
  ERROR: 'text-error',
};

const brl = (n: number) =>
  Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Parent statuses eligible for `OrderRecreationService.recreate` — see `order-recreation` spec. */
const RECREATE_ELIGIBLE_STATUSES = ['PAYMENT_APPROVED', 'SEPARATING', 'CANCELLED'];

function orderLoadErrorMessage(err: unknown): string {
  const status = (err as { response?: { status?: number } })?.response?.status;
  if (status === 404) return 'Pedido não encontrado.';
  if (status === 403) return 'Você não tem acesso a este pedido.';
  if (status === 401) return 'Sua sessão terminou. Entre novamente.';
  return 'Não foi possível carregar o pedido. Tente novamente.';
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <Typography as="span" variant="body" color="light-bg" className="mt-2 text-sm text-umber/75 md:mt-0">
        {label}
      </Typography>
      {children}
    </>
  );
}

export default function OrderDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const router = useRouter();

  const [order, setOrder] = useState<Order | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [recreateMode, setRecreateMode] = useState<'plain' | 'corrected' | null>(null);
  const [correctedAddress, setCorrectedAddress] = useState<CorrectedAddressForm>(EMPTY_CORRECTED_ADDRESS);
  const [confirmRecreate, setConfirmRecreate] = useState(false);
  const [isRecreating, setIsRecreating] = useState(false);

  const [newStatus, setNewStatus] = useState<OrderStatus | ''>('');
  const [cancelReason, setCancelReason] = useState('');
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const [isEmittingNfe, setIsEmittingNfe] = useState(false);
  const [nfeCancelReason, setNfeCancelReason] = useState('');
  const [showNfeCancelInput, setShowNfeCancelInput] = useState(false);
  const [confirmNfeCancel, setConfirmNfeCancel] = useState(false);
  const [isCancelingNfe, setIsCancelingNfe] = useState(false);

  const selectableEdges = order ? adminSelectableFrom(order.status as OrderStatus) : [];
  const isManualNfe = order?.fiscalDocument?.source === 'MANUAL';
  // An NF-e issued outside the system can be attached to a paid order unless
  // one is authorized or a provider emission is still in progress (manual-fulfilment D3).
  const isPaid = order ? PAID_ORDER_STATUSES.includes(order.status as OrderStatus) : false;
  const nfeStatus = order?.fiscalDocument?.status ?? '';
  const nfeOpen = nfeStatus === 'PENDING' || nfeStatus === 'PROCESSING';
  const nfeStuck = Boolean(order?.fiscalDocument?.stuck);
  // A failed emission, or one stuck past the threshold, shows the owner's copy.
  const nfeFailed = nfeStatus === 'ERROR' || (nfeOpen && nfeStuck);
  // An open emission that is not yet stuck may still be authorized, so no attach until it is.
  const canAttachManualNfe = isPaid && nfeStatus !== 'AUTHORIZED' && (!nfeOpen || nfeStuck);
  // Re-emitting is meaningless while a document is open (the server answers "already in progress").
  const canEmitNfe = isPaid && !nfeOpen;
  // "Despachei por fora" (D4): a paid, unshipped order whose shipment has no
  // label yet, every item launched. Without an authorized NF-e it shows, disabled, with the reason.
  const canRecordExternalDispatch = Boolean(
    order
      && (order.status === 'PAYMENT_APPROVED' || order.status === 'SEPARATING')
      && order.launched
      && order.shipment
      && ['DRAFT', 'QUOTE_LOCKED'].includes(order.shipment.status)
      && !order.shipment.superfreteOrderId,
  );
  // "Substituir NF-e" (D3b): a wrong manual NF-e can be re-uploaded until the
  // chave is on a label — no shipment label yet and the order not shipped.
  const canReplaceManualNfe = Boolean(
    order
      && isManualNfe
      && order.fiscalDocument?.status === 'AUTHORIZED'
      && (order.status === 'PAYMENT_APPROVED' || order.status === 'SEPARATING')
      && (!order.shipment
        || order.shipment.status === 'CANCELLED'
        || (['DRAFT', 'QUOTE_LOCKED'].includes(order.shipment.status) && !order.shipment.superfreteOrderId)),
  );
  const canRecreate = order ? RECREATE_ELIGIBLE_STATUSES.includes(order.status) : false;

  const correctedAddressComplete =
    correctedAddress.cep.trim().length > 0 &&
    correctedAddress.street.trim().length > 0 &&
    correctedAddress.number.trim().length > 0 &&
    correctedAddress.district.trim().length > 0 &&
    correctedAddress.city.trim().length > 0 &&
    isUf(correctedAddress.state);

  // Only the newest read of the order, or the newest local change to it, may set it: answers can arrive
  // out of order, and a slow one must not put back what a later action already changed.
  const orderSeqRef = useRef(0);
  // How many reads of the order are still on their way, so a local change can tell whether it just
  // discarded one (and read again once, so the page does not keep the state from before that read).
  const readsInFlightRef = useRef(0);

  /** Marks every read in flight as stale; true when there was one. The caller applies its change, then re-reads. */
  const discardReadsInFlight = () => {
    orderSeqRef.current += 1;
    return readsInFlightRef.current > 0;
  };

  useEffect(() => {
    const seq = ++orderSeqRef.current;
    readsInFlightRef.current += 1;
    axios.get(`/api/admin/orders/${id}`)
      .then((res) => {
        if (seq !== orderSeqRef.current) return;
        setLoadError(null);
        setOrder(res.data.data);
      })
      .catch((err: unknown) => {
        if (seq === orderSeqRef.current) setLoadError(orderLoadErrorMessage(err));
      })
      .finally(() => {
        readsInFlightRef.current -= 1;
        if (seq === orderSeqRef.current) setIsLoading(false);
      });
    // Leaving the order (or the page) drops whatever is still in flight.
    return () => { orderSeqRef.current += 1; };
  }, [id]);

  /** Re-reads the order after an action with side effects elsewhere on the page. */
  const reloadOrder = async () => {
    const seq = ++orderSeqRef.current;
    readsInFlightRef.current += 1;
    try {
      const detail = await axios.get(`/api/admin/orders/${id}`);
      if (seq === orderSeqRef.current) {
        setOrder(detail.data.data);
        setIsLoading(false);
      }
    } catch {
      if (seq === orderSeqRef.current) appToast.error('Não foi possível atualizar o pedido. Tente de novo.');
    } finally {
      readsInFlightRef.current -= 1;
    }
  };

  const handleStatusUpdate = async () => {
    if (!newStatus || isUpdating) return;
    setIsUpdating(true);
    try {
      const payload: { status: string; reason?: string } = { status: newStatus };
      if (newStatus === 'CANCELLED') {
        if (!cancelReason.trim()) {
          appToast.error('Motivo do cancelamento é obrigatório');
          setIsUpdating(false);
          return;
        }
        payload.reason = cancelReason;
      }
      
      const res = await axios.patch(`/api/admin/orders/${id}`, payload);
      orderSeqRef.current += 1;
      setOrder((prev) => prev
        ? {
            ...prev,
            status: res.data.data.status,
            statusHistory: [
              ...prev.statusHistory,
              { id: Date.now().toString(), status: res.data.data.status, createdAt: new Date().toISOString() },
            ],
          }
        : null
      );
      appToast.success('Status atualizado com sucesso.');
      // A status change can have side effects on the rest of the page (entering
      // SEPARATING requests the NF-e): reload the order so the cards show them.
      void reloadOrder();
      setNewStatus('');
      setCancelReason('');
      setConfirmStatus(false);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao atualizar status.'));
    } finally {
      setIsUpdating(false);
    }
  };

  const handleEmitNfe = async () => {
    setIsEmittingNfe(true);
    try {
      const res = await axios.post(`/api/admin/orders/${id}/nfe`);
      const discarded = discardReadsInFlight();
      setOrder((prev) =>
        prev ? { ...prev, fiscalDocument: { status: res.data.data.status, chave: null, xmlUrl: null, danfeUrl: null } } : null,
      );
      if (discarded) void reloadOrder();
      appToast.success('Emissão da NF-e solicitada com sucesso.');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao emitir NF-e.'));
    } finally {
      setIsEmittingNfe(false);
    }
  };

  const handleCancelNfe = async () => {
    if (isCancelingNfe) return;
    setIsCancelingNfe(true);
    try {
      const res = await axios.delete(`/api/admin/orders/${id}/nfe`, { data: { justificativa: nfeCancelReason } });
      const discarded = discardReadsInFlight();
      setOrder((prev) => (prev ? { ...prev, fiscalDocument: res.data.data } : null));
      if (discarded) void reloadOrder();
      appToast.success('NF-e cancelada com sucesso.');
      setNfeCancelReason('');
      setShowNfeCancelInput(false);
      setConfirmNfeCancel(false);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao cancelar NF-e.'));
    } finally {
      setIsCancelingNfe(false);
    }
  };

  const handleRecreate = async () => {
    if (isRecreating) return;
    setIsRecreating(true);
    try {
      const body =
        recreateMode === 'corrected'
          ? {
              correctedAddress: {
                cep: correctedAddress.cep.replace(/\D/g, ''),
                street: correctedAddress.street,
                number: correctedAddress.number,
                complement: correctedAddress.complement || undefined,
                district: correctedAddress.district,
                city: correctedAddress.city,
                state: correctedAddress.state.toUpperCase(),
              },
            }
          : {};
      const res = await axios.post(`/api/admin/orders/${id}/recreate`, body);
      appToast.success('Pedido recriado com sucesso.');
      router.push(`/admin/orders/${res.data.data.id}`);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao recriar pedido.'));
    } finally {
      setIsRecreating(false);
      setConfirmRecreate(false);
    }
  };

  if (isLoading) return <AdminOrderDetailSkeleton />;
  if (!order) {
    return (
      <Card className="border-umber bg-surface p-8 text-center">
        <Typography variant="body" color="light-bg" className="text-error">
          {loadError ?? 'Pedido não encontrado.'}
        </Typography>
      </Card>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <AdminPageHeader
        title={`Pedido #${order.id.slice(0, 8)}`}
        backHref="/admin/orders"
        backLabel="Pedidos"
      />

      {/* Status + Update */}
      <Card className="border-umber bg-surface p-6">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3">
            <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
              Status:
            </Typography>
            <StatusBadge status={order.status} />
          </div>
          {selectableEdges.length > 0 && (
            <div className="flex w-full flex-col gap-2 md:w-auto md:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <Select value={newStatus} onValueChange={(val) => setNewStatus(val as OrderStatus)}>
                  <SelectTrigger className="w-full text-umber border-umber md:w-52">
                    <SelectValue placeholder="Novo status..." />
                  </SelectTrigger>
                  <SelectContent>
                    {selectableEdges.map((val) => (
                      <SelectItem key={val} value={val}>{ORDER_STATUS_LABELS[val]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="default"
                  size="sm"
                  disabled={!newStatus || (newStatus === 'CANCELLED' && !cancelReason.trim())}
                  onClick={() => setConfirmStatus(true)}
                >
                  <Typography
                    as="span"
                    variant="label"
                    color="light-bg"
                    className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
                  >
                    Atualizar
                  </Typography>
                </Button>
              </div>
              {newStatus === 'CANCELLED' && (
                <div className="w-full flex gap-2 items-center mt-2">
                  <Input 
                    placeholder="Motivo do cancelamento (obrigatório)" 
                    value={cancelReason} 
                    onChange={(e) => setCancelReason(e.target.value)} 
                    className="flex-1 border-umber text-umber"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Order Info */}
      <Card className="border-umber bg-surface p-6 space-y-4">
        <Typography variant="h3" as="h3" color="light-bg" className="text-umber">Informações</Typography>
        <div className="grid grid-cols-1 gap-y-1 md:grid-cols-2 md:gap-y-2">
          <InfoRow label="Cliente">
            <Typography asChild variant="body" color="light-bg" className="text-sm text-umber underline hover:opacity-80">
              <Link href={`/admin/users/${order.userId}`}>{order.user?.name ?? '—'}</Link>
            </Typography>
          </InfoRow>
          <InfoRow label="E-mail">
            <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
              {order.user?.email ?? '—'}
            </Typography>
          </InfoRow>
          <InfoRow label="Data">
            <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
              {new Date(order.createdAt).toLocaleString('pt-BR')}
            </Typography>
          </InfoRow>
          <InfoRow label="Subtotal">
            <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
              {brl(order.subtotal)}
            </Typography>
          </InfoRow>
          <InfoRow label="Frete">
            <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
              {brl(order.shipping)}
            </Typography>
          </InfoRow>
          <OrderPromotionBreakdown
            promotions={order.promotions ?? []}
            discountTotal={Number(order.discount)}
          />
          <Typography as="span" variant="body" color="light-bg" className="text-sm font-semibold text-umber">
            Total
          </Typography>
          <Typography as="span" variant="body" color="light-bg" className="text-sm font-semibold text-umber">
            {brl(order.total)}
          </Typography>
        </div>
      </Card>

      {/* Nota Fiscal */}
      <Card className="border-umber bg-surface p-6 space-y-4">
        <Typography variant="h3" as="h3" color="light-bg" className="text-umber">Nota Fiscal</Typography>
        {order.fiscalDocument ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
                Status:
              </Typography>
              <Typography
                as="span"
                variant="body"
                color="light-bg"
                className={`text-sm font-medium ${NFE_STATUS_COLOR[order.fiscalDocument.status] ?? 'text-umber'}`}
              >
                {NFE_STATUS_LABELS[order.fiscalDocument.status] ?? order.fiscalDocument.status}
              </Typography>
              {order.fiscalDocument.chave && (
                <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75 font-mono min-w-0 break-all">
                  {order.fiscalDocument.chave}
                </Typography>
              )}
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
                Origem:
              </Typography>
              <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                {isManualNfe ? 'Emitida fora do sistema' : 'Dados Jah'}
              </Typography>
            </div>

            {nfeFailed && (
              <div className="space-y-1" role="alert">
                <Typography as="p" variant="body" color="light-bg" className="text-sm font-medium text-error">
                  {NFE_FAILED_MESSAGE}
                </Typography>
                {order.fiscalDocument.failureMessage && (
                  <Typography as="p" variant="body" color="light-bg" className="text-xs text-umber/75">
                    {order.fiscalDocument.failureMessage}
                  </Typography>
                )}
              </div>
            )}
            {order.fiscalDocument.reconcileError && (
              <Typography as="p" variant="body" color="light-bg" className="text-xs text-umber/75">
                {order.fiscalDocument.reconcileError}
              </Typography>
            )}

            <div className="flex items-center gap-4 flex-wrap">
              {order.fiscalDocument.danfeUrl && (
                <Typography asChild variant="body" color="light-bg" className="text-sm text-umber underline hover:opacity-80">
                  <a href={order.fiscalDocument.danfeUrl} target="_blank" rel="noreferrer">Ver DANFE</a>
                </Typography>
              )}
              {order.fiscalDocument.xmlUrl && (
                <Typography asChild variant="body" color="light-bg" className="text-sm text-umber underline hover:opacity-80">
                  <a href={order.fiscalDocument.xmlUrl} target="_blank" rel="noreferrer">Ver XML</a>
                </Typography>
              )}
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              {order.fiscalDocument.status !== 'AUTHORIZED' && canEmitNfe && (
                <Button variant="outline" size="sm" disabled={isEmittingNfe} onClick={handleEmitNfe}>
                  <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                    {isEmittingNfe ? 'Reemitindo...' : 'Reemitir'}
                  </Typography>
                </Button>
              )}
              {order.fiscalDocument.status === 'AUTHORIZED' && !isManualNfe && !showNfeCancelInput && (
                <Button variant="outline" size="sm" onClick={() => setShowNfeCancelInput(true)}>
                  <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                    Cancelar NF-e
                  </Typography>
                </Button>
              )}
              {order.fiscalDocument.status === 'AUTHORIZED' && isManualNfe && (
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
                  Para cancelar esta NF-e, use o emissor em que ela foi emitida.
                </Typography>
              )}
            </div>

            {showNfeCancelInput && (
              <div className="w-full flex gap-2 items-center">
                <Input
                  placeholder="Justificativa do cancelamento (15–255 caracteres)"
                  value={nfeCancelReason}
                  onChange={(e) => setNfeCancelReason(e.target.value)}
                  className="flex-1 border-umber text-umber"
                />
                <Button
                  variant="default"
                  size="sm"
                  disabled={nfeCancelReason.trim().length < 15}
                  onClick={() => setConfirmNfeCancel(true)}
                >
                  <Typography
                    as="span"
                    variant="label"
                    color="light-bg"
                    className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
                  >
                    Confirmar
                  </Typography>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between flex-wrap gap-4">
            <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
              Nenhuma NF-e emitida para este pedido.
            </Typography>
            {isPaid ? (
              <Button variant="outline" size="sm" disabled={isEmittingNfe} onClick={handleEmitNfe}>
                <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                  {isEmittingNfe ? 'Emitindo...' : 'Emitir NF-e'}
                </Typography>
              </Button>
            ) : (
              <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
                A NF-e só pode ser emitida depois da aprovação do pagamento.
              </Typography>
            )}
          </div>
        )}
        {canAttachManualNfe && <ManualNfeAttach orderId={id} onAttached={reloadOrder} />}
        {canReplaceManualNfe && <ManualNfeAttach orderId={id} mode="replace" onAttached={reloadOrder} />}
      </Card>

      {/* Envio */}
      <Card className="border-umber bg-surface p-6 space-y-4">
        <Typography variant="h3" as="h3" color="light-bg" className="text-umber">Envio</Typography>
        <ShipmentEnvioCard
          orderId={order.id}
          shipment={order.shipment}
          productNames={Object.fromEntries(
            order.orderItems.flatMap((item): [string, string][] => (item.productName ? [[item.productId, item.productName]] : [])),
          )}
          blockedReason={
            order.openTasks.find((t) => t.type === 'PRE_SALE_ITEM_PENDING')?.detail
              ?? (order.openTasks.some((t) => t.type === 'PRE_SALE_ITEM_PENDING') ? 'Item em pré-venda impede o despacho.' : null)
          }
          onShipmentChange={(shipment) => {
            const discarded = discardReadsInFlight();
            setOrder((prev) => (prev ? { ...prev, shipment } : null));
            if (discarded) void reloadOrder();
          }}
          onReload={reloadOrder}
        />
        {canRecordExternalDispatch && (
          <ExternalDispatchForm
            orderId={order.id}
            blockedReason={
              order.fiscalDocument?.status === 'AUTHORIZED' ? null : 'Emita ou anexe a NF-e antes de registrar o despacho.'
            }
            onRecorded={reloadOrder}
          />
        )}
      </Card>

      {/* Items */}
      <Card className="border-umber bg-surface p-6">
        <Typography variant="h3" as="h3" color="light-bg" className="mb-4 text-umber">Itens</Typography>
        <div className="space-y-2">
          {order.orderItems.map((item) => (
            <div key={item.id} className="flex justify-between gap-3 border-b border-umber/20 pb-2">
              <div className="min-w-0 break-words">
                <Typography asChild variant="body" color="light-bg" className="text-sm text-umber underline hover:opacity-80">
                  <Link href={`/admin/products/${item.productId}`}>
                    {item.productName ?? `Produto ${item.productId.slice(0, 8)}`}
                  </Link>
                </Typography>
                {item.batchId && (
                  <Typography as="span" variant="body" color="light-bg" className="ml-2 text-xs text-umber/75">
                    {`Lote: ${item.batchId.slice(0, 8)}`}
                  </Typography>
                )}
              </div>
              <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                {`${item.quantity}x ${brl(item.price)}`}
              </Typography>
            </div>
          ))}
        </div>
      </Card>

      {/* Recriar pedido */}
      {canRecreate && (
        <Card className="border-umber bg-surface p-6 space-y-4">
          <Typography variant="h3" as="h3" color="light-bg" className="text-umber">Recriar pedido</Typography>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRecreateMode('plain');
                setConfirmRecreate(true);
              }}
            >
              <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                Recriar pedido
              </Typography>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRecreateMode((prev) => (prev === 'corrected' ? null : 'corrected'))}
            >
              <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
                Recriar com endereço corrigido
              </Typography>
            </Button>
          </div>

          {recreateMode === 'corrected' && (
            <div className="flex flex-col gap-3">
              <CorrectedAddressFields value={correctedAddress} onChange={setCorrectedAddress} />
              <Button
                variant="default"
                size="sm"
                disabled={!correctedAddressComplete}
                onClick={() => setConfirmRecreate(true)}
              >
                <Typography
                  as="span"
                  variant="label"
                  color="light-bg"
                  className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
                >
                  Confirmar endereço e recriar
                </Typography>
              </Button>
            </div>
          )}
        </Card>
      )}

      {/* Timeline */}
      <Card className="border-umber bg-surface p-6">
        <Typography variant="h3" as="h3" color="light-bg" className="mb-4 text-umber">Histórico de Status</Typography>
        <div className="space-y-2">
          {order.statusHistory.map((h, i) => (
            <div key={h.id} className="flex items-center gap-3">
              <div className={`w-2 h-2 rounded-full ${i === order.statusHistory.length - 1 ? 'bg-umber' : 'bg-umber/30'}`} />
              <StatusBadge status={h.status} />
              <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">
                {new Date(h.createdAt).toLocaleString('pt-BR')}
              </Typography>
            </div>
          ))}
        </div>
      </Card>

      <ConfirmDialog
        isOpen={confirmStatus}
        onClose={() => setConfirmStatus(false)}
        onConfirm={handleStatusUpdate}
        title="Atualizar status do pedido?"
        description={`O status será alterado para: ${newStatus ? ORDER_STATUS_LABELS[newStatus as OrderStatus] : ''}`}
        confirmText={isUpdating ? 'Atualizando...' : 'Confirmar'}
      />

      <ConfirmDialog
        destructive
        isOpen={confirmNfeCancel}
        onClose={() => setConfirmNfeCancel(false)}
        onConfirm={handleCancelNfe}
        title="Cancelar a NF-e deste pedido?"
        description="Esta ação solicita o cancelamento da nota fiscal junto à SEFAZ e não poderá ser desfeita."
        confirmText={isCancelingNfe ? 'Cancelando...' : 'Confirmar'}
      />

      <ConfirmDialog
        destructive
        isOpen={confirmRecreate}
        onClose={() => setConfirmRecreate(false)}
        onConfirm={handleRecreate}
        title="Recriar este pedido?"
        description="O pedido atual será marcado como substituído e essa ação não poderá ser revertida. Um novo pedido, já pago, será criado com os mesmos itens e preços."
        confirmText={isRecreating ? 'Recriando...' : 'Confirmar'}
      />
    </div>
  );
}
