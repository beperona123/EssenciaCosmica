"use client";

import React, { useState } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { Label } from '@/reusable/ui/label';
import { Typography } from '@/reusable/ui/typography';
import { apiErrorMessage } from '@/lib/httpError';
import { appToast } from '@/lib/toast';
import { dispatchExternalSchema } from '@/features/admin/schemas/dispatch-external.schema';

type Via = 'superfrete' | 'carrier';

interface ExternalDispatchFormProps {
  orderId: string;
  /** Why the dispatch can't be recorded yet (no authorized NF-e), or `null` when it can. */
  blockedReason: string | null;
  /** Called after the server records the dispatch, so the page can reload the order. */
  onRecorded: () => void;
}

/**
 * "Despachei por fora" (`manual-fulfilment` D4): records a parcel posted
 * outside the system. With the SuperFrete internal order id, tracking keeps
 * updating the order; a label bought in the SuperFrete panel has no such id
 * (D1), so it goes in as another carrier and the admin marks it delivered.
 */
export function ExternalDispatchForm({ orderId, blockedReason, onRecorded }: ExternalDispatchFormProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [via, setVia] = useState<Via>('superfrete');
  const [superfreteOrderId, setSuperfreteOrderId] = useState('');
  const [carrier, setCarrier] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [isRecording, setIsRecording] = useState(false);

  const record = async () => {
    const parsed = dispatchExternalSchema.safeParse(
      via === 'superfrete' ? { superfreteOrderId } : { carrier, trackingCode },
    );
    if (!parsed.success) {
      appToast.error(parsed.error.issues[0]?.message ?? 'Dados do despacho inválidos.');
      return;
    }
    setIsRecording(true);
    try {
      await axios.post(`/api/admin/orders/${orderId}/dispatch-external`, parsed.data);
      appToast.success('Despacho registrado. O comprador foi avisado por e-mail.');
      setIsOpen(false);
      onRecorded();
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao registrar o despacho.'));
    } finally {
      setIsRecording(false);
    }
  };

  if (!isOpen) {
    return (
      <div className="space-y-1">
        <Button variant="outline" size="sm" disabled={Boolean(blockedReason)} onClick={() => setIsOpen(true)}>
          <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
            Despachei por fora
          </Typography>
        </Button>
        {blockedReason && (
          <Typography variant="body" color="light-bg" className="text-sm text-umber/75">
            {blockedReason}
          </Typography>
        )}
      </div>
    );
  }

  const viaButton = (value: Via, label: string) => (
    <Button variant={via === value ? 'default' : 'outline'} size="sm" aria-pressed={via === value} onClick={() => setVia(value)}>
      <Typography
        as="span"
        variant="label"
        color="light-bg"
        className={`normal-case tracking-normal ${via === value ? 'text-[color:var(--color-text-on-image-dark)]' : ''}`}
      >
        {label}
      </Typography>
    </Button>
  );

  return (
    <div className="w-full space-y-3 border-t border-umber/30 pt-3">
      <Typography variant="body" color="light-bg" className="text-sm text-umber/75">
        Comprou e postou a etiqueta fora do sistema? Registre o despacho: o pedido passa para Enviado e o comprador
        recebe o e-mail com o rastreio e a nota fiscal.
      </Typography>
      <div className="flex items-center gap-2 flex-wrap">
        {viaButton('superfrete', 'Etiqueta da SuperFrete')}
        {viaButton('carrier', 'Outra transportadora')}
      </div>

      {via === 'superfrete' ? (
        <div className="space-y-1">
          <Label htmlFor="external-dispatch-superfrete-id" className="text-umber">ID interno do pedido na SuperFrete</Label>
          <Input
            id="external-dispatch-superfrete-id"
            variant="editOnLight"
            placeholder="ex.: 6yU3JPLJoMn6G3WX2XZx"
            value={superfreteOrderId}
            onChange={(e) => setSuperfreteOrderId(e.target.value)}
          />
          {/* The SuperFrete API takes only its internal id: the panel's "Pedido Nº SND-…", its
              digits and the tracking code all come back "Pedido não encontrado" (manual-fulfilment D1). */}
          <Typography variant="body" color="light-bg" className="text-sm text-umber/75">
            Não é o “Pedido Nº SND-…” nem o código de rastreio. Etiqueta comprada no painel da SuperFrete? Use “Outra
            transportadora”, com o código de rastreio.
          </Typography>
          <Typography variant="body" color="light-bg" className="text-sm text-umber/75">
            Com esse ID, o rastreio atualiza o pedido sozinho, até a entrega.
          </Typography>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="external-dispatch-carrier" className="text-umber">Transportadora</Label>
              <Input
                id="external-dispatch-carrier"
                variant="editOnLight"
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="external-dispatch-tracking" className="text-umber">Código de rastreio</Label>
              <Input
                id="external-dispatch-tracking"
                variant="editOnLight"
                value={trackingCode}
                onChange={(e) => setTrackingCode(e.target.value)}
              />
            </div>
          </div>
          <Typography variant="body" color="light-bg" className="text-sm text-umber/75">
            O rastreio não é automático: marque o pedido como Entregue quando ele chegar.
          </Typography>
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <Button variant="default" size="sm" disabled={isRecording} onClick={record}>
          <Typography
            as="span"
            variant="label"
            color="light-bg"
            className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
          >
            {isRecording ? 'Registrando...' : 'Registrar despacho'}
          </Typography>
        </Button>
        <Button variant="outline" size="sm" disabled={isRecording} onClick={() => setIsOpen(false)}>
          <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
            Cancelar
          </Typography>
        </Button>
      </div>
    </div>
  );
}
