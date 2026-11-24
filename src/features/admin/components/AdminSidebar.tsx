'use client';

import React from 'react';
import axios from 'axios';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Typography } from '@/reusable/ui/typography';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Users,
  Tag,
  Layers,
  Truck,
  Box,
  Settings,
  LogOut,
  ListChecks,
  FileText,
  Tags,
  Rocket,
  Activity,
} from 'lucide-react';
import { appToast } from '@/lib/toast';

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
}

interface NavSection {
  header: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    header: 'Catálogo',
    items: [
      { label: 'Produtos', href: '/admin/products', icon: <Package className="w-4 h-4" /> },
      { label: 'Categorias', href: '/admin/categories', icon: <Tags className="w-4 h-4" /> },
    ],
  },
  {
    header: 'Vendas',
    items: [
      { label: 'Pedidos', href: '/admin/orders', icon: <ShoppingCart className="w-4 h-4" /> },
      { label: 'Tarefas', href: '/admin/tarefas', icon: <ListChecks className="w-4 h-4" /> },
      { label: 'Clientes', href: '/admin/users', icon: <Users className="w-4 h-4" /> },
      { label: 'Notas Fiscais', href: '/admin/nfe', icon: <FileText className="w-4 h-4" /> },
    ],
  },
  {
    header: 'Comercial',
    items: [
      { label: 'Promoções', href: '/admin/promotions', icon: <Tag className="w-4 h-4" /> },
      { label: 'Lotes', href: '/admin/batches', icon: <Layers className="w-4 h-4" /> },
      { label: 'Frete', href: '/admin/shipping', icon: <Truck className="w-4 h-4" /> },
      { label: 'Embalagens', href: '/admin/packaging', icon: <Box className="w-4 h-4" /> },
    ],
  },
  {
    header: 'Sistema',
    items: [
      { label: 'Lançamento', href: '/admin/lancamento', icon: <Rocket className="w-4 h-4" /> },
      { label: 'Monitoramento', href: '/admin/monitoring', icon: <Activity className="w-4 h-4" /> },
      { label: 'Configurações', href: '/admin/config', icon: <Settings className="w-4 h-4" /> },
    ],
  },
];

function NavLink({ href, label, icon }: NavItem) {
  const pathname = usePathname();
  const isActive = pathname === href || (href !== '/admin' && pathname.startsWith(href));

  return (
    <Link
      href={href}
      className={cn(
        'flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors text-umber hover:bg-black/5',
        isActive && 'bg-black/10 font-medium'
      )}
    >
      <span className="opacity-70">{icon}</span>
      <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal text-umber">
        {label}
      </Typography>
    </Link>
  );
}

export function AdminSidebar() {
  const router = useRouter();
  const pathname = usePathname();

  const handleLogout = async () => {
    try {
      await axios.post('/api/admin/auth/logout');
      router.push('/admin/login');
    } catch {
      appToast.error('Erro ao fazer logout. Tente novamente.');
    }
  };

  return (
    <nav
      aria-label="admin sidebar"
      className="w-64 min-h-screen bg-surface border-r border-outline flex flex-col"
    >
      {/* Brand */}
      <div className="px-6 py-5 border-b border-outline">
        <Typography variant="h3" color="light-bg" className="font-headline text-umber">
          Essência Cósmica
        </Typography>
        <Typography
          as="span"
          variant="label"
          color="light-bg"
          className="text-xs text-umber opacity-50 uppercase tracking-widest block"
        >
          Admin
        </Typography>
      </div>

      {/* Dashboard */}
      <div className="px-3 pt-4 pb-2">
        <Link
          href="/admin"
          className={cn(
            'flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors text-umber hover:bg-black/5',
            pathname === '/admin' && 'bg-black/10 font-medium'
          )}
        >
          <LayoutDashboard className="w-4 h-4 opacity-70" />
          <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal text-umber">
            Dashboard
          </Typography>
        </Link>
      </div>

      {/* Sections */}
      <div className="flex-1 overflow-y-auto px-3 space-y-4 pb-4">
        {NAV_SECTIONS.map((section) => (
          <div key={section.header}>
            <Typography
              variant="label"
              color="light-bg"
              className="px-3 py-1 text-[10px] text-umber opacity-50 uppercase tracking-widest block"
            >
              {section.header}
            </Typography>
            <div className="space-y-0.5 mt-1">
              {section.items.map((item) => (
                <NavLink key={item.href + item.label} {...item} />
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Logout */}
      <div className="px-3 py-4 border-t border-outline">
        <button
          onClick={handleLogout}
          className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-umber hover:bg-black/5 transition-colors w-full text-left cursor-pointer"
          aria-label="Sair do painel administrativo"
        >
          <LogOut className="w-4 h-4 opacity-70" />
          <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal text-umber">
            Sair
          </Typography>
        </button>
      </div>
    </nav>
  );
}
