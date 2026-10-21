'use client';
import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import axios from 'axios';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { StatusBadge } from '@/features/admin/components/StatusBadge';
import { Card } from '@/reusable/ui/card';
import { Typography } from '@/reusable/ui/typography';
import { formatCpf } from '@/lib/cpf';

interface Address {
  id: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
  cep: string;
  isMain: boolean;
}

interface Order {
  id: string;
  status: string;
  total: number;
  createdAt: string;
}

interface UserDetail {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  cpf: string | null;
  createdAt: string;
  addresses: Address[];
  orders: Order[];
}

const brl = (n: number) =>
  Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/60">
        {label}
      </Typography>
      <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
        {value}
      </Typography>
    </>
  );
}

export default function UserDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const [user, setUser] = useState<UserDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    axios.get(`/api/admin/users/${id}`)
      .then((res) => setUser(res.data.data))
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, [id]);

  if (isLoading) return <div className="h-64 rounded-lg border border-umber bg-surface-container/20 animate-pulse" />;
  if (!user) {
    return (
      <Card className="border-umber bg-surface p-8 text-center">
        <Typography variant="body" color="light-bg" className="text-error">Cliente não encontrado.</Typography>
      </Card>
    );
  }

  const mainAddress = user.addresses.find((a) => a.isMain) ?? user.addresses[0];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <AdminPageHeader title={user.name} backHref="/admin/users" />

      {/* Profile */}
      <Card className="border-umber bg-surface p-6 space-y-3">
        <Typography variant="h3" as="h3" color="light-bg" className="text-umber">Informações Pessoais</Typography>
        <div className="grid grid-cols-2 gap-y-2">
          <InfoRow label="Nome" value={user.name} />
          <InfoRow label="E-mail" value={user.email} />
          <InfoRow label="Telefone" value={user.phone ?? '—'} />
          <InfoRow label="CPF" value={user.cpf ? formatCpf(user.cpf) : '—'} />
          <InfoRow label="Cliente desde" value={new Date(user.createdAt).toLocaleDateString('pt-BR')} />
        </div>
      </Card>

      {/* Address */}
      {mainAddress && (
        <Card className="border-umber bg-surface p-6 space-y-2">
          <Typography variant="h3" as="h3" color="light-bg" className="text-umber">Endereço Principal</Typography>
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
            {`${mainAddress.street}, ${mainAddress.number}${mainAddress.complement ? `, ${mainAddress.complement}` : ''}`}
          </Typography>
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
            {`${mainAddress.district} — ${mainAddress.city}, ${mainAddress.state} — ${mainAddress.cep}`}
          </Typography>
        </Card>
      )}

      {/* Orders */}
      <Card className="border-umber bg-surface p-6">
        <Typography variant="h3" as="h3" color="light-bg" className="mb-4 text-umber">
          {`Pedidos (${user.orders.length})`}
        </Typography>
        {user.orders.length === 0 ? (
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/50">
            Nenhum pedido registrado.
          </Typography>
        ) : (
          <div className="space-y-2">
            {user.orders.map((order) => (
              <Link key={order.id} href={`/admin/orders/${order.id}`}>
                <div className="flex items-center justify-between border border-umber rounded-lg px-4 py-3 bg-surface hover:bg-umber/5 transition-colors cursor-pointer">
                  <div>
                    <Typography as="span" variant="body" color="light-bg" className="block text-sm text-umber font-mono">
                      {`#${order.id.slice(0, 8)}`}
                    </Typography>
                    <Typography as="span" variant="body" color="light-bg" className="block text-xs text-umber/50">
                      {new Date(order.createdAt).toLocaleDateString('pt-BR')}
                    </Typography>
                  </div>
                  <div className="flex items-center gap-3">
                    <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber font-medium">
                      {brl(order.total)}
                    </Typography>
                    <StatusBadge status={order.status} />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
