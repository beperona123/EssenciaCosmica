"use client";

import React, { useState } from 'react';
import axios from 'axios';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { Label } from '@/reusable/ui/label';
import { Typography } from '@/reusable/ui/typography';
import { apiErrorMessage } from '@/lib/httpError';
import { appToast } from '@/lib/toast';
import { manualNfeUploadSchema } from '@/features/admin/schemas/manual-nfe.schema';

interface ManualNfeAttachProps {
  orderId: string;
  /** Called after the server records the NF-e, so the page can reload the order. */
  onAttached: () => void;
}

/**
 * Attaches an NF-e issued outside the system (`manual-fulfilment` D2): the
 * authorized XML, and optionally its DANFE PDF. The server reads the XML and
 * checks it against the store, the buyer and the order total.
 */
export function ManualNfeAttach({ orderId, onAttached }: ManualNfeAttachProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [xml, setXml] = useState<File | null>(null);
  const [danfe, setDanfe] = useState<File | null>(null);
  const [isAttaching, setIsAttaching] = useState(false);

  const attach = async () => {
    const parsed = manualNfeUploadSchema.safeParse({ xml: xml ?? undefined, danfe: danfe ?? undefined });
    if (!parsed.success) {
      appToast.error(parsed.error.issues[0]?.message ?? 'Arquivos inválidos.');
      return;
    }
    const form = new FormData();
    form.append('xml', parsed.data.xml);
    if (parsed.data.danfe) form.append('danfe', parsed.data.danfe);

    setIsAttaching(true);
    try {
      await axios.post(`/api/admin/orders/${orderId}/nfe/manual`, form);
      appToast.success('NF-e anexada com sucesso.');
      setIsOpen(false);
      setXml(null);
      setDanfe(null);
      onAttached();
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao anexar NF-e.'));
    } finally {
      setIsAttaching(false);
    }
  };

  if (!isOpen) {
    return (
      <Button variant="outline" size="sm" onClick={() => setIsOpen(true)}>
        <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
          Anexar NF-e emitida por fora
        </Typography>
      </Button>
    );
  }

  return (
    <div className="w-full space-y-3 border-t border-umber/30 pt-3">
      <Typography variant="body" color="light-bg" className="text-sm text-umber/70">
        Emitiu a NF-e no emissor do governo? Envie o XML autorizado. Conferimos o CNPJ da loja, o CPF do comprador e o
        total do pedido.
      </Typography>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="manual-nfe-xml" className="text-umber">XML da NF-e (obrigatório)</Label>
          <Input
            id="manual-nfe-xml"
            type="file"
            accept=".xml,text/xml,application/xml"
            variant="editOnLight"
            onChange={(e) => setXml(e.target.files?.[0] ?? null)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="manual-nfe-danfe" className="text-umber">DANFE em PDF (opcional)</Label>
          <Input
            id="manual-nfe-danfe"
            type="file"
            accept=".pdf,application/pdf"
            variant="editOnLight"
            onChange={(e) => setDanfe(e.target.files?.[0] ?? null)}
          />
        </div>
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <Button variant="default" size="sm" disabled={!xml || isAttaching} onClick={attach}>
          <Typography
            as="span"
            variant="label"
            color="light-bg"
            className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
          >
            {isAttaching ? 'Anexando...' : 'Anexar NF-e'}
          </Typography>
        </Button>
        <Button variant="outline" size="sm" disabled={isAttaching} onClick={() => setIsOpen(false)}>
          <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
            Cancelar
          </Typography>
        </Button>
      </div>
    </div>
  );
}
