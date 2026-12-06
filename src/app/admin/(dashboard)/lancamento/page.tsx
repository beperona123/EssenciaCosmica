'use client';

import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import Link from 'next/link';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { RoughCard } from '@/reusable/ui/RoughCard';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { appToast } from '@/lib/toast';
import { apiErrorMessage } from '@/lib/httpError';
import { CheckCircle2, AlertCircle, Rocket, ArrowRight } from 'lucide-react';

interface LaunchChecklist {
  config: boolean;
  product: boolean;
  category: boolean;
  packaging: boolean;
  contact: boolean;
}

interface LaunchReadinessData {
  isReady: boolean;
  isLaunched: boolean;
  launchedAt: string | null;
  checks: LaunchChecklist;
}

interface ChecklistItemConfig {
  key: keyof LaunchChecklist;
  title: string;
  description: string;
  linkHref: string;
  linkText: string;
}

const CHECKLIST_ITEMS: ChecklistItemConfig[] = [
  {
    key: 'config',
    title: 'Configurações da Loja',
    description: 'Dados cadastrais (CNPJ, Razão Social), endereço de envio e integrações fiscais e de frete configuradas.',
    linkHref: '/admin/config',
    linkText: 'Configurações',
  },
  {
    key: 'product',
    title: 'Produto à venda com mídia completa',
    description: 'Um produto com lote em pré-venda ou ativo, com foto do catálogo, imagem de hover, 6 fotos do carrossel e NCM, CFOP e origem.',
    linkHref: '/admin/products',
    linkText: 'Produtos',
  },
  {
    key: 'category',
    title: 'Categorias de Produtos',
    description: 'Pelo menos uma categoria de produto ativa cadastrada.',
    linkHref: '/admin/categories',
    linkText: 'Categorias',
  },
  {
    key: 'packaging',
    title: 'Embalagens de Envio',
    description: 'Pelo menos uma embalagem de envio personalizada ativa (não placeholder).',
    linkHref: '/admin/packaging',
    linkText: 'Embalagens',
  },
  {
    key: 'contact',
    title: 'Contato da Loja',
    description: 'E-mail de contato e pelo menos um link de WhatsApp, Instagram ou TikTok.',
    linkHref: '/admin/config',
    linkText: 'Configurações',
  },
];

export default function AdminLaunchPage() {
  const [data, setData] = useState<LaunchReadinessData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);

  const fetchReadiness = useCallback(async () => {
    setIsLoading(true);
    setIsError(false);
    try {
      const res = await axios.get('/api/admin/store/launch');
      setData(res.data?.data ?? null);
    } catch {
      setIsError(true);
      appToast.error('Erro ao verificar critérios de lançamento.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching data on mount is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchReadiness();
  }, [fetchReadiness]);

  const handleLaunch = async () => {
    if (!data?.isReady || isLaunching) return;

    setIsLaunching(true);
    try {
      const res = await axios.post('/api/admin/store/launch');
      setData((prev) =>
        prev
          ? {
              ...prev,
              isLaunched: true,
              launchedAt: res.data?.data?.launchedAt ?? new Date().toISOString(),
            }
          : null,
      );
      appToast.success('Loja lançada com sucesso!');
    } catch (err) {
      appToast.error(apiErrorMessage(err, 'Erro ao lançar a loja.'));
    } finally {
      setIsLaunching(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <AdminPageHeader title="Lançamento da Loja" />
        <RoughCard className="p-6">
          <Typography variant="body" color="light-bg" className="text-umber">
            Carregando checklist de lançamento...
          </Typography>
        </RoughCard>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="space-y-6">
        <AdminPageHeader title="Lançamento da Loja" />
        <RoughCard className="p-6">
          <Typography variant="body" color="light-bg" className="text-umber mb-4">
            Não foi possível carregar o status de prontidão da loja.
          </Typography>
          <Button variant="outline" className="border-umber" onClick={fetchReadiness}>
            <Typography variant="label" color="light-bg" className="text-umber">
              Tentar novamente
            </Typography>
          </Button>
        </RoughCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Lançamento da Loja" />

      {/* Status Hero Card */}
      <RoughCard className="p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <Typography variant="label" color="light-bg" className="text-xs uppercase tracking-widest text-umber/75">
              Status Atual
            </Typography>
            <Typography variant="h2" color="light-bg" className="text-umber font-headline">
              {data.isLaunched ? 'Loja Oficialmente Lançada' : 'Loja em Pré-Lançamento'}
            </Typography>
            <Typography variant="body" color="light-bg" className="text-umber opacity-80 text-sm max-w-xl">
              {data.isLaunched
                ? 'A loja está aberta ao público. Visitantes acessam o catálogo e podem realizar compras normalmente.'
                : 'O storefront público está bloqueado pela tela de Em Breve. Apenas administradores autenticados e IPs autorizados têm acesso antecipado.'}
            </Typography>
            {data.launchedAt && (
              <Typography variant="body" color="light-bg" className="text-xs text-umber/75 block pt-1">
                Lançada em: {new Date(data.launchedAt).toLocaleDateString('pt-BR')}
              </Typography>
            )}
          </div>

          {!data.isLaunched && (
            <div className="pt-2 md:pt-0">
              <Button
                id="launch-store-button"
                variant="default"
                disabled={!data.isReady || isLaunching}
                onClick={handleLaunch}
                className="gap-2 cursor-pointer"
              >
                <Rocket className="w-4 h-4" />
                <Typography variant="label" color="light-bg">
                  {isLaunching ? 'Lançando loja...' : 'Lançar Loja ao Público'}
                </Typography>
              </Button>
            </div>
          )}
        </div>
      </RoughCard>

      {/* Checklist Section */}
      <div className="space-y-4">
        <div>
          <Typography variant="h2" color="light-bg" className="text-umber font-headline">
            Critérios de Prontidão
          </Typography>
          <Typography variant="body" color="light-bg" className="text-umber opacity-70 text-sm mt-1">
            Todos os critérios abaixo devem ser atendidos antes que a loja possa ser aberta ao público.
          </Typography>
        </div>

        <div className="space-y-3">
          {CHECKLIST_ITEMS.map((item) => {
            const isPassed = data.checks[item.key];

            return (
              <RoughCard key={item.key} className="p-4">
                <div className="flex items-start md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5">
                      {isPassed ? (
                        <CheckCircle2
                          className="w-5 h-5 text-umber"
                          aria-label={`Critério ${item.title}: Pronto`}
                        />
                      ) : (
                        <AlertCircle
                          className="w-5 h-5 text-umber/75"
                          aria-label={`Critério ${item.title}: Pendente`}
                        />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <Typography variant="h3" color="light-bg" className="text-sm font-medium text-umber">
                          {item.title}
                        </Typography>
                        <Typography
                          as="span"
                          variant="label"
                          color="light-bg"
                          data-badge
                          className="text-xs uppercase tracking-wider px-2 py-0.5 rounded border border-umber text-umber"
                        >
                          {isPassed ? 'Pronto' : 'Pendente'}
                        </Typography>
                      </div>
                      <Typography variant="body" color="light-bg" className="text-xs text-umber opacity-70 mt-1">
                        {item.description}
                      </Typography>
                    </div>
                  </div>

                  <Link
                    href={item.linkHref}
                    className="inline-flex items-center gap-1 hover:opacity-80 transition-opacity shrink-0"
                  >
                    <Typography variant="label" color="light-bg" className="text-xs text-umber underline">
                      {item.linkText}
                    </Typography>
                    <ArrowRight className="w-3 h-3 text-umber" />
                  </Link>
                </div>
              </RoughCard>
            );
          })}
        </div>
      </div>
    </div>
  );
}
