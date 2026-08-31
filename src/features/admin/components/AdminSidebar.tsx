import Link from 'next/link';
import { Typography } from '@/reusable/ui/typography';

export function AdminSidebar() {
  return (
    <nav aria-label="admin sidebar" className="w-64 min-h-screen bg-surface border-r border-outline p-6 flex flex-col gap-4">
      <Typography variant="h2" className="mb-8">Admin</Typography>
      <Link href="/admin">
        <Typography variant="sidebarMenuLink" className="hover:text-secondary">Dashboard</Typography>
      </Link>
      <Link href="/admin/products">
        <Typography variant="sidebarMenuLink" className="hover:text-secondary">Produtos</Typography>
      </Link>
    </nav>
  );
}
