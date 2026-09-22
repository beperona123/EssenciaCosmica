'use client';
import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '@/lib/httpError';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { StoreConfigForm, StoreConfigFormValues } from '@/features/admin/components/StoreConfigForm';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';

interface StoreConfig {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  inscricaoEstadual: string;
  regimeTributario: number;
  logradouro: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  municipio: string;
  municipioIbge: string | null;
  cep: string;
  uf: string;
  nfeAmbiente: string;
  nfeSerie: number;
  superFreteEnvironment: string;
  superFreteFromCep: string;
  superFretePlatformName: string;
  superFreteContactEmail: string;
  defaultServiceIds: string;
  insuranceDefaultEnabled: boolean;
  adminNotificationEmail: string | null;
  whatsappUrl: string | null;
  instagramUrl: string | null;
  tiktokUrl: string | null;
  contactEmail: string | null;
  packingFillFactor: number;
  packingMaxBoxes: number;
  walletLowBalanceThreshold: number | null;
  concurrentLabelCap: number;
}

export default function StoreConfigPage() {
  const [config, setConfig] = useState<StoreConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setIsError(false);
    try {
      const res = await axios.get('/api/admin/config');
      setConfig(res.data.data);
    } catch {
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching data on mount is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const handleSubmit = async (data: StoreConfigFormValues) => {
    setIsSaving(true);
    try {
      const payload = {
        ...data,
        uf: data.uf.toUpperCase(),
        nomeFantasia: data.nomeFantasia?.trim() ? data.nomeFantasia : null,
        complemento: data.complemento?.trim() ? data.complemento : null,
        municipioIbge: data.municipioIbge?.trim() ? data.municipioIbge : null,
        walletLowBalanceThreshold: data.walletLowBalanceThreshold?.trim()
          ? parseFloat(data.walletLowBalanceThreshold)
          : null,
        adminNotificationEmail: data.adminNotificationEmail?.trim() ? data.adminNotificationEmail : null,
        whatsappUrl: data.whatsappUrl?.trim() ? data.whatsappUrl : null,
        instagramUrl: data.instagramUrl?.trim() ? data.instagramUrl : null,
        tiktokUrl: data.tiktokUrl?.trim() ? data.tiktokUrl : null,
        contactEmail: data.contactEmail?.trim() ? data.contactEmail : null,
      };
      const res = await axios.patch('/api/admin/config', payload);
      setConfig(res.data.data);
      appToast.success('Configurações salvas com sucesso.');
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao salvar configurações.'));
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) return <div className="h-64 rounded-lg border border-umber bg-surface-container/20 animate-pulse" />;
  if (isError || !config) {
    return (
      <RoughCard className="p-8 text-center">
        <Typography variant="body" color="light-bg" className="text-error">
          Erro ao carregar as configurações da loja.
        </Typography>
      </RoughCard>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Configurações" />

      <RoughCard className="p-8">
        <StoreConfigForm
          initialData={{
            ...config,
            nomeFantasia: config.nomeFantasia ?? '',
            complemento: config.complemento ?? '',
            municipioIbge: config.municipioIbge ?? '',
            adminNotificationEmail: config.adminNotificationEmail ?? '',
            whatsappUrl: config.whatsappUrl ?? '',
            instagramUrl: config.instagramUrl ?? '',
            tiktokUrl: config.tiktokUrl ?? '',
            contactEmail: config.contactEmail ?? '',
            walletLowBalanceThreshold:
              config.walletLowBalanceThreshold != null ? String(config.walletLowBalanceThreshold) : '',
            nfeAmbiente: config.nfeAmbiente as StoreConfigFormValues['nfeAmbiente'],
            superFreteEnvironment: config.superFreteEnvironment as StoreConfigFormValues['superFreteEnvironment'],
          }}
          onSubmit={handleSubmit}
          isLoading={isSaving}
          submitLabel={isSaving ? 'Salvando...' : 'Salvar Alterações'}
        />
      </RoughCard>
    </div>
  );
}
