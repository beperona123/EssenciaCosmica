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
import { manualNfeUploadSchema } from '@/features/admin/schemas/manual-nfe.schema';

type Mode = 'attach' | 'replace';

interface ManualNfeAttachProps {
  orderId: string;
  /** `attach` a first manual NF-e, or `replace` a wrong one before dispatch ("Substituir NF-e"). */
  mode?: Mode;
  /** Called after the server records the NF-e, so the page can reload the order. */
  onAttached: () => void;
}

const COPY: Record<Mode, { open: string; submit: string; submitting: string; intro: string; done: string; error: string }> = {
  attach: {
    open: 'Anexar NF-e emitida por fora',
    submit: 'Anexar NF-e',
    submitting: 'Anexando...',
    intro:
      'Emitiu a NF-e no emissor do governo? Envie o XML autorizado e o DANFE em PDF. Conferimos o CNPJ da loja, o CPF do comprador e o total do pedido. O comprador recebe o DANFE junto com o envio.',
    done: 'NF-e anexada com sucesso.',
    error: 'Erro ao anexar NF-e.',
  },
  replace: {
    open: 'Substituir NF-e',
    submit: 'Enviar nova NF-e',
    submitting: 'Enviando...',
    intro:
      'Envie o XML e o DANFE corretos, com as mesmas conferências. Se for outra NF-e, a anterior continua válida na SEFAZ: cancele-a no emissor que você usou.',
    done: 'NF-e substituída com sucesso.',
    error: 'Erro ao substituir NF-e.',
  },
};

/**
 * Attaches an NF-e issued outside the system, or replaces a wrong one before
 * dispatch (`manual-fulfilment` D2/D3b): the authorized XML and its DANFE PDF,
 * both required. The server reads the XML, checks it against the store, the
 * buyer and the order total, and looks for the chave in the PDF (a miss only
 * warns).
 */
export function ManualNfeAttach({ orderId, mode = 'attach', onAttached }: ManualNfeAttachProps) {
  const copy = COPY[mode];
  const [isOpen, setIsOpen] = useState(false);
  const [xml, setXml] = useState<File | null>(null);
  const [danfe, setDanfe] = useState<File | null>(null);
  const [isSending, setIsSending] = useState(false);

  const send = async () => {
    const parsed = manualNfeUploadSchema.safeParse({ xml: xml ?? undefined, danfe: danfe ?? undefined });
    if (!parsed.success) {
      appToast.error(parsed.error.issues[0]?.message ?? 'Arquivos inválidos.');
      return;
    }
    const form = new FormData();
    form.append('xml', parsed.data.xml);
    form.append('danfe', parsed.data.danfe);

    setIsSending(true);
    try {
      const url = `/api/admin/orders/${orderId}/nfe/manual`;
      const res = mode === 'replace' ? await axios.put(url, form) : await axios.post(url, form);
      const { previousChave, danfeChaveFound } = res.data as { previousChave?: string | null; danfeChaveFound?: boolean };
      // Each warning is its own action for the admin, so both can show.
      if (previousChave) {
        appToast.warning(`NF-e substituída. Cancele a NF-e anterior (chave ${previousChave}) no emissor que você usou.`);
      }
      if (danfeChaveFound === false) {
        appToast.warning(
          `NF-e recebida, mas não encontramos a chave ${res.data.data?.chave ?? ''} no PDF. Abra o DANFE e confira se ele é desta NF-e.`,
        );
      }
      if (!previousChave && danfeChaveFound !== false) appToast.success(copy.done);
      setIsOpen(false);
      setXml(null);
      setDanfe(null);
      onAttached();
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, copy.error));
    } finally {
      setIsSending(false);
    }
  };

  if (!isOpen) {
    return (
      <Button variant="outline" size="sm" onClick={() => setIsOpen(true)}>
        <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
          {copy.open}
        </Typography>
      </Button>
    );
  }

  return (
    <div className="w-full space-y-3 border-t border-umber/30 pt-3">
      <Typography variant="body" color="light-bg" className="text-sm text-umber/75">
        {copy.intro}
      </Typography>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`manual-nfe-xml-${mode}`} className="text-umber">XML da NF-e (obrigatório)</Label>
          <Input
            id={`manual-nfe-xml-${mode}`}
            type="file"
            accept=".xml,text/xml,application/xml"
            variant="editOnLight"
            onChange={(e) => setXml(e.target.files?.[0] ?? null)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`manual-nfe-danfe-${mode}`} className="text-umber">DANFE em PDF (obrigatório)</Label>
          <Input
            id={`manual-nfe-danfe-${mode}`}
            type="file"
            accept=".pdf,application/pdf"
            variant="editOnLight"
            onChange={(e) => setDanfe(e.target.files?.[0] ?? null)}
          />
        </div>
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <Button variant="default" size="sm" disabled={!xml || !danfe || isSending} onClick={send}>
          <Typography
            as="span"
            variant="label"
            color="light-bg"
            className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
          >
            {isSending ? copy.submitting : copy.submit}
          </Typography>
        </Button>
        <Button variant="outline" size="sm" disabled={isSending} onClick={() => setIsOpen(false)}>
          <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal">
            Cancelar
          </Typography>
        </Button>
      </div>
    </div>
  );
}
