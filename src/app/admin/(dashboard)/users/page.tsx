'use client';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { AdminTable } from '@/features/admin/components/AdminTable';
import { AdminListCard } from '@/features/admin/components/AdminListCard';
import { Button } from '@/reusable/ui/button';
import { Card } from '@/reusable/ui/card';
import { Input } from '@/reusable/ui/input';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { ListPagination } from '@/reusable/ui/ListPagination';
import { Typography } from '@/reusable/ui/typography';

interface User {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  orderCount: number;
}

const COLUMNS = ['Nome', 'E-mail', 'Telefone', 'Pedidos', 'Ações'];

export default function UsersListPage() {
  const router = useRouter();
  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(20);

  const load = useCallback(async (q: string, p: number, l: number) => {
    setIsLoading(true);
    setIsError(false);
    try {
      const res = await axios.get('/api/admin/users', { params: { page: p, limit: l, q } });
      setUsers(res.data.data);
      setTotal(res.data.total);
    } catch {
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { void load(search, page, limit); }, 300);
    return () => clearTimeout(t);
  }, [search, page, limit, load]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Clientes" />

      <div className="max-w-sm">
        <Input
          id="users-search"
          variant="onLightBG"
          placeholder="Buscar por nome ou e-mail..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="text-umber border-umber"
        />
      </div>

      <Card className="border-umber bg-surface p-0 overflow-hidden">
        <AdminTable<User>
          columns={COLUMNS}
          data={users}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhum cliente encontrado."
          onRetry={() => load(search, page, limit)}
          renderRow={(item) => (
            <TableRow key={item.id} className="hover:bg-surface-container/30">
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
                  {item.name}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.email}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.phone ?? '—'}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-semibold text-umber">
                  {String(item.orderCount)}
                </Typography>
              </TableCell>
              <TableCell>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-umber"
                  onClick={() => router.push(`/admin/users/${item.id}`)}
                >
                  <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                    Ver
                  </Typography>
                </Button>
              </TableCell>
            </TableRow>
          )}
          renderMobileCard={(item) => (
            <AdminListCard
              key={item.id}
              href={`/admin/users/${item.id}`}
              title={item.name}
              fields={[
                { label: 'E-mail', value: item.email },
                { label: 'Telefone', value: item.phone ?? '—' },
                { label: 'Pedidos', value: String(item.orderCount) },
              ]}
            />
          )}
        />
      </Card>

      {total > 0 && (
        <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
            {`${total} cliente${total !== 1 ? 's' : ''}`}
          </Typography>
          <ListPagination
            page={page}
            totalPages={totalPages}
            limit={limit}
            onPageChange={setPage}
            onLimitChange={(l) => { setLimit(l); setPage(1); }}
          />
        </div>
      )}
    </div>
  );
}
