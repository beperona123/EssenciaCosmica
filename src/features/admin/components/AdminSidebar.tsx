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
  Image,
  ShoppingCart,
  Users,
  Tag,
  Layers,
  Truck,
  Shield,
  LogOut,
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
      { label: 'Product Media', href: '/admin/products', icon: <Image className="w-4 h-4" /> },
    ],
  },
  {
    header: 'Vendas',
    items: [
      { label: 'Pedidos', href: '/admin/orders', icon: <ShoppingCart className="w-4 h-4" /> },
      { label: 'Clientes', href: '/admin/users', icon: <Users className="w-4 h-4" /> },
    ],
  },
  {
    header: 'Comercial',
    items: [
      { label: 'Promoções', href: '/admin/promotions', icon: <Tag className="w-4 h-4" /> },
      { label: 'Lotes', href: '/admin/batches', icon: <Layers className="w-4 h-4" /> },
      { label: 'Frete', href: '/admin/shipping', icon: <Truck className="w-4 h-4" /> },
    ],
  },
  {
    header: 'Sistema',
    items: [
      { label: 'Segurança', href: '/admin/security', icon: <Shield className="w-4 h-4" /> },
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
        'flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors text-on-surface hover:bg-black/5',
        isActive && 'bg-black/10 font-medium'
      )}
    >
      <span className="text-on-surface opacity-70">{icon}</span>
      <span>{label}</span>
    </Link>
  );
}

export function AdminSidebar() {
  const router = useRouter();
  const pathname = usePathname();

  const handleLogout = async () => {
    try {
      await axios.post('/api/auth/logout');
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
        <Typography variant="h3" color="default" className="font-headline">
          Essência Cósmica
        </Typography>
        <span className="text-xs text-on-surface opacity-50 uppercase tracking-widest">
          Admin
        </span>
      </div>

      {/* Dashboard */}
      <div className="px-3 pt-4 pb-2">
        <Link
          href="/admin"
          className={cn(
            'flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors text-on-surface hover:bg-black/5',
            pathname === '/admin' && 'bg-black/10 font-medium'
          )}
        >
          <LayoutDashboard className="w-4 h-4 opacity-70" />
          <span>Dashboard</span>
        </Link>
      </div>

      {/* Sections */}
      <div className="flex-1 overflow-y-auto px-3 space-y-4 pb-4">
        {NAV_SECTIONS.map((section) => (
          <div key={section.header}>
            <Typography
              variant="label"
              color="default"
              className="px-3 py-1 text-[10px] opacity-50 uppercase tracking-widest block"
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
          className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-on-surface hover:bg-black/5 transition-colors w-full text-left cursor-pointer"
          aria-label="Sair do painel administrativo"
        >
          <LogOut className="w-4 h-4 opacity-70" />
          <span>Sair</span>
        </button>
      </div>
    </nav>
  );
}
