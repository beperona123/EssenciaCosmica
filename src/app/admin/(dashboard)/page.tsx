'use client';
import { useState, useEffect, useCallback, useMemo } from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import Link from 'next/link';
import { subDays, startOfDay, endOfDay, format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Clock, Package, Truck } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { Card } from '@/reusable/ui/card';
import { DateRangePicker, type DateRange$ } from '@/reusable/ui/date-range-picker';
import { StatusBadge } from '@/features/admin/components/StatusBadge';

interface ActionRequired {
  ordersToShip: number;
  ordersInProduction: number;
  ordersAwaitingPayment: number;
  lowStockBatches: number;
  soldOutBatches: number;
  draftBatches: number;
  promotionsExpiringSoon: number;
}

interface RecentOrder {
  id: string;
  customerName: string;
  status: string;
  total: number;
  createdAt: string;
}

interface Kpis {
  revenue: number;
  orders: number;
  averageOrderValue: number;
  unitsSold: number;
  newCustomers: number;
}

interface SalesBucket {
  date: string;
  revenue: number;
  orders: number;
}

interface TopProduct {
  productId: string;
  name: string;
  units: number;
  revenue: number;
}

interface DashboardResponse {
  actionRequired: ActionRequired;
  recentOrders: RecentOrder[];
  period: { from: string; to: string; bucket: 'day' | 'week' };
  kpis: Kpis;
  charts: { sales: SalesBucket[]; topProducts: TopProduct[] };
}

const brl = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const defaultRange = (): DateRange$ => ({
  from: startOfDay(subDays(new Date(), 30)),
  to: endOfDay(new Date()),
});

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <Typography
      as="h2"
      variant="h3"
      color="light-bg"
      className="mb-3 text-sm uppercase tracking-widest text-umber/75"
    >
      {children}
    </Typography>
  );
}

function StatCard({
  icon,
  label,
  value,
  href,
  lead,
  highlight,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  href?: string;
  lead?: boolean;
  highlight?: boolean;
}) {
  const body = (
    <Card
      className={`flex items-center gap-4 border-umber transition-colors ${lead ? 'p-6' : 'p-5'} ${
        highlight ? 'bg-warning-container' : 'bg-surface hover:bg-surface-container/10'
      }`}
    >
      <div
        className={`rounded-lg border border-umber ${lead ? 'p-4' : 'p-3'} ${
          highlight ? 'bg-warning-container' : 'bg-surface-container/20'
        }`}
      >
        <span className={highlight ? 'text-warning' : 'text-umber'}>{icon}</span>
      </div>
      <div>
        <Typography
          as="p"
          variant={lead ? 'h1' : 'h2'}
          color="light-bg"
          className={`font-bold text-umber ${lead ? 'text-5xl' : 'text-3xl'}`}
        >
          {value}
        </Typography>
        <Typography
          as="p"
          variant="label"
          color="light-bg"
          className="mt-0.5 text-xs normal-case tracking-normal text-umber/75"
        >
          {label}
        </Typography>
      </div>
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

function AttentionRow({
  label,
  count,
  href,
}: {
  label: string;
  count: number;
  href: string;
}) {
  if (count <= 0) return null;
  return (
    <Link
      href={href}
      className="flex items-center justify-between px-4 py-3 hover:bg-surface-container/10 transition-colors"
    >
      <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
        {label}
      </Typography>
      <Typography as="span" variant="body" color="light-bg" className="text-sm font-bold text-umber">
        {count}
      </Typography>
    </Link>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card className="border-umber bg-surface p-6 flex flex-col items-start gap-3">
      <Typography as="p" variant="body" color="light-bg" className="text-sm text-error">
        {message}
      </Typography>
      <Button type="button" variant="outline" onClick={onRetry} className="border-umber">
        <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
          Tentar novamente
        </Typography>
      </Button>
    </Card>
  );
}

function KpiTile({ label, value }: { label: string; value: string | number }) {
  return (
    <Card className="border-umber bg-surface p-4">
      <Typography as="p" variant="h2" color="light-bg" className="text-2xl font-bold text-umber">
        {value}
      </Typography>
      <Typography
        as="p"
        variant="label"
        color="light-bg"
        className="mt-1 text-xs normal-case tracking-normal text-umber/75"
      >
        {label}
      </Typography>
    </Card>
  );
}

function SalesChart({ data, bucket }: { data: SalesBucket[]; bucket: 'day' | 'week' }) {
  const fmt = (iso: string) =>
    format(new Date(iso), bucket === 'week' ? "dd/MM" : 'dd/MM', { locale: ptBR });
  return (
    <Card className="border-umber bg-surface p-4" data-testid="sales-chart">
      <SectionTitle>Vendas no período</SectionTitle>
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--color-umber)" strokeOpacity={0.15} vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={fmt}
              stroke="var(--color-umber)"
              tick={{ fill: 'var(--color-umber)', fontSize: 11 }}
            />
            <YAxis
              yAxisId="rev"
              stroke="var(--color-umber)"
              tick={{ fill: 'var(--color-umber)', fontSize: 11 }}
              tickFormatter={(v: number) => brl(v)}
              width={80}
            />
            <YAxis
              yAxisId="ord"
              orientation="right"
              stroke="var(--color-umber)"
              tick={{ fill: 'var(--color-umber)', fontSize: 11 }}
              allowDecimals={false}
              width={32}
            />
            <Tooltip
              labelFormatter={(l: string) => fmt(l)}
              formatter={(v: number, name: string) =>
                name === 'revenue' ? [brl(v), 'Receita'] : [v, 'Pedidos']
              }
            />
            <Area
              yAxisId="rev"
              type="monotone"
              dataKey="revenue"
              stroke="var(--color-umber)"
              fill="var(--color-umber)"
              fillOpacity={0.12}
              strokeWidth={2}
            />
            <Line
              yAxisId="ord"
              type="monotone"
              dataKey="orders"
              stroke="var(--color-primary)"
              strokeWidth={2}
              dot={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

function TopProducts({ data }: { data: TopProduct[] }) {
  const max = Math.max(1, ...data.map((d) => d.units));
  return (
    <Card className="border-umber bg-surface p-4">
      <SectionTitle>Produtos mais vendidos</SectionTitle>
      {data.length === 0 ? (
        <Typography as="p" variant="body" color="light-bg" className="text-sm text-umber/75">
          Nenhuma venda no período.
        </Typography>
      ) : (
        <ul className="space-y-3">
          {data.map((p) => (
            <li key={p.productId}>
              <div className="flex items-center justify-between">
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {p.name}
                </Typography>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-bold text-umber">
                  {`${p.units} un · ${brl(p.revenue)}`}
                </Typography>
              </div>
              <div className="mt-1 h-2 w-full rounded-full bg-surface-container/40">
                <div
                  className="h-2 rounded-full bg-umber"
                  style={{ width: `${(p.units / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function AdminDashboard() {
  const [action, setAction] = useState<ActionRequired | null>(null);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [perf, setPerf] = useState<Pick<DashboardResponse, 'kpis' | 'charts' | 'period'> | null>(null);
  const [range, setRange] = useState<DateRange$>(defaultRange);
  const [loadingAction, setLoadingAction] = useState(true);
  const [loadingPerf, setLoadingPerf] = useState(true);
  const [actionError, setActionError] = useState(false);
  const [error, setError] = useState(false);

  const fetchDashboard = useCallback(
    (r: DateRange$): Promise<DashboardResponse> => {
      const params = { from: format(r.from, 'yyyy-MM-dd'), to: format(r.to, 'yyyy-MM-dd') };
      return axios.get('/api/admin/dashboard', { params }).then((res) => res.data);
    },
    [],
  );

  const applyInitial = useCallback((json: DashboardResponse) => {
    setAction(json.actionRequired);
    setRecentOrders(json.recentOrders);
    setPerf({ kpis: json.kpis, charts: json.charts, period: json.period });
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchDashboard(defaultRange())
      .then((json) => {
        if (!cancelled) applyInitial(json);
      })
      .catch(() => {
        if (!cancelled) {
          setActionError(true);
          setError(true);
        }
      })
      .finally(() => {
        if (cancelled) return;
        setLoadingAction(false);
        setLoadingPerf(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchDashboard, applyInitial]);

  const reloadAll = useCallback(() => {
    setActionError(false);
    setError(false);
    setLoadingAction(true);
    setLoadingPerf(true);
    fetchDashboard(defaultRange())
      .then(applyInitial)
      .catch(() => {
        setActionError(true);
        setError(true);
      })
      .finally(() => {
        setLoadingAction(false);
        setLoadingPerf(false);
      });
  }, [fetchDashboard, applyInitial]);

  const onRangeChange = useCallback(
    (r: DateRange$) => {
      setRange(r);
      setError(false);
      setLoadingPerf(true);
      fetchDashboard(r)
        .then((json) => setPerf({ kpis: json.kpis, charts: json.charts, period: json.period }))
        .catch(() => setError(true))
        .finally(() => setLoadingPerf(false));
    },
    [fetchDashboard],
  );

  const skeleton = useMemo(
    () => (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-lg border border-umber bg-surface-container/20 animate-pulse" />
        ))}
      </div>
    ),
    [],
  );

  return (
    <div className="space-y-10">
      <div>
        <Typography as="h1" variant="h1" color="light-bg" className="text-umber">
          Dashboard
        </Typography>
        <Typography as="p" variant="body" color="light-bg" className="mt-1 text-sm text-umber/75">
          Visão geral do painel administrativo
        </Typography>
      </div>

      {/* Zone 1 — Ação necessária (always current) */}
      <section className="space-y-6">
        <SectionTitle>Ação necessária</SectionTitle>

        {loadingAction ? (
          skeleton
        ) : actionError || !action ? (
          <ErrorState
            message="Não foi possível carregar as informações do painel."
            onRetry={reloadAll}
          />
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="lg:col-span-1">
                <StatCard
                  lead
                  icon={<Truck className="h-6 w-6" />}
                  label="Pedidos a enviar"
                  value={action.ordersToShip}
                  href="/admin/orders?status=PAYMENT_APPROVED"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 lg:col-span-2">
                <StatCard
                  icon={<Package className="h-5 w-5" />}
                  label="Em produção"
                  value={action.ordersInProduction}
                  href="/admin/orders?status=PRODUCING"
                />
                <StatCard
                  icon={<Clock className="h-5 w-5" />}
                  label="Aguardando pagamento"
                  value={action.ordersAwaitingPayment}
                  href="/admin/orders?status=AWAITING_PAYMENT"
                />
                <StatCard
                  icon={<AlertTriangle className="h-5 w-5" />}
                  label="Lotes com estoque baixo"
                  value={action.lowStockBatches}
                  href="/admin/batches"
                  highlight={action.lowStockBatches > 0}
                />
              </div>
            </div>

            {action.soldOutBatches + action.draftBatches + action.promotionsExpiringSoon > 0 && (
              <Card className="border-umber bg-surface divide-y divide-umber/20 p-0">
                <AttentionRow
                  label="Lotes esgotados"
                  count={action.soldOutBatches}
                  href="/admin/batches?status=SOLD_OUT"
                />
                <AttentionRow
                  label="Lotes em rascunho"
                  count={action.draftBatches}
                  href="/admin/batches?status=DRAFT"
                />
                <AttentionRow
                  label="Promoções expirando em 7 dias"
                  count={action.promotionsExpiringSoon}
                  href="/admin/promotions"
                />
              </Card>
            )}

            <div>
              <div className="mb-3 flex items-center justify-between">
                <SectionTitle>Pedidos recentes</SectionTitle>
                <Typography
                  asChild
                  variant="label"
                  color="light-bg"
                  className="text-xs normal-case tracking-normal text-umber underline hover:opacity-80"
                >
                  <Link href="/admin/orders">Ver todos</Link>
                </Typography>
              </div>
              <Card className="border-umber bg-surface p-0 overflow-hidden">
                {recentOrders.length === 0 ? (
                  <Typography as="p" variant="body" color="light-bg" className="p-6 text-sm text-umber/75">
                    Nenhum pedido ainda.
                  </Typography>
                ) : (
                  <ul className="divide-y divide-umber/20">
                    {recentOrders.map((order) => (
                      <li key={order.id}>
                        <Link
                          href={`/admin/orders/${order.id}`}
                          className="flex items-center justify-between px-5 py-3 hover:bg-surface-container/10 transition-colors"
                        >
                          <div>
                            <Typography as="p" variant="body" color="light-bg" className="text-sm font-medium text-umber">
                              {order.customerName}
                            </Typography>
                            <Typography as="p" variant="body" color="light-bg" className="text-xs text-umber/75">
                              {`#${order.id.slice(0, 8)} · ${format(new Date(order.createdAt), 'dd/MM/yyyy', { locale: ptBR })}`}
                            </Typography>
                          </div>
                          <div className="flex items-center gap-3">
                            <Typography as="span" variant="body" color="light-bg" className="text-sm font-semibold text-umber">
                              {brl(Number(order.total))}
                            </Typography>
                            <StatusBadge status={order.status} />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </>
        )}
      </section>

      {/* Zone 2 — Desempenho (date-range filtered) */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionTitle>Desempenho</SectionTitle>
          <DateRangePicker value={range} onChange={onRangeChange} />
        </div>

        {error && !perf ? (
          <ErrorState
            message="Não foi possível carregar o desempenho do período."
            onRetry={() => onRangeChange(range)}
          />
        ) : loadingPerf || !perf ? (
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-20 rounded-lg border border-umber bg-surface-container/20 animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
              <KpiTile label="Receita" value={brl(perf.kpis.revenue)} />
              <KpiTile label="Pedidos" value={perf.kpis.orders} />
              <KpiTile label="Ticket médio" value={brl(perf.kpis.averageOrderValue)} />
              <KpiTile label="Itens vendidos" value={perf.kpis.unitsSold} />
              <KpiTile label="Novos clientes" value={perf.kpis.newCustomers} />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <SalesChart data={perf.charts.sales} bucket={perf.period.bucket} />
              </div>
              <TopProducts data={perf.charts.topProducts} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
