'use client';

import React from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import Link from 'next/link';
import * as DialogPrimitive from '@radix-ui/react-dialog';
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
  Menu,
  X,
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

interface NavLinkProps extends NavItem {
  onNavigate?: () => void;
}

function NavLink({ href, label, icon, onNavigate }: NavLinkProps) {
  const pathname = usePathname();
  const isActive = pathname === href || (href !== '/admin' && pathname.startsWith(href));

  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn(
        'flex min-h-11 items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors text-umber hover:bg-black/5',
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

interface SidebarBodyProps {
  onNavigate?: () => void;
  onLogout: () => void;
}

/** Brand, links and "Sair": shared by the fixed desktop column and the mobile drawer. */
function SidebarBody({ onNavigate, onLogout }: SidebarBodyProps) {
  const pathname = usePathname();

  return (
    <>
      {/* Brand */}
      <div className="px-6 py-5 border-b border-outline">
        <Typography variant="h3" color="light-bg" className="font-headline text-umber">
          Essência Cósmica
        </Typography>
        <Typography
          as="span"
          variant="label"
          color="light-bg"
          className="text-sm text-umber/75 uppercase tracking-widest block"
        >
          Admin
        </Typography>
      </div>

      {/* Dashboard */}
      <div className="px-3 pt-4 pb-2">
        <Link
          href="/admin"
          onClick={onNavigate}
          className={cn(
            'flex min-h-11 items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors text-umber hover:bg-black/5',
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
              className="px-3 py-1 text-sm text-umber/75 uppercase tracking-widest block"
            >
              {section.header}
            </Typography>
            <div className="space-y-0.5 mt-1">
              {section.items.map((item) => (
                <NavLink key={item.href + item.label} {...item} onNavigate={onNavigate} />
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Logout */}
      <div className="px-3 py-4 border-t border-outline">
        <button
          onClick={onLogout}
          className="flex min-h-11 items-center gap-2 px-3 py-2 rounded-md text-sm text-umber hover:bg-black/5 transition-colors w-full text-left cursor-pointer"
          aria-label="Sair do painel administrativo"
        >
          <LogOut className="w-4 h-4 opacity-70" />
          <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal text-umber">
            Sair
          </Typography>
        </button>
      </div>
    </>
  );
}

const DESKTOP_QUERY = '(min-width: 1024px)';

export function AdminSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  // Any navigation (link tap, back button, redirect) closes the drawer. The path is
  // adjusted during render so a stale drawer never paints, nor reopens on return.
  const [isOpen, setIsOpen] = React.useState(false);
  const [lastPathname, setLastPathname] = React.useState(pathname);
  if (lastPathname !== pathname) {
    setLastPathname(pathname);
    setIsOpen(false);
  }
  const menuButtonRef = React.useRef<HTMLButtonElement>(null);

  // Growing past `lg` hides the drawer; close it so the modal lock is released.
  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(DESKTOP_QUERY);
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setIsOpen(false);
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const closeDrawer = () => setIsOpen(false);

  const handleLogout = async () => {
    try {
      await axios.post('/api/admin/auth/logout');
      router.push('/admin/login');
    } catch {
      appToast.error('Erro ao fazer logout. Tente novamente.');
    }
  };

  return (
    <>
      {/* Mobile top bar: below lg the navigation lives in a drawer. */}
      <header className="lg:hidden sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-outline bg-surface px-3">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Abrir menu"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          className="flex h-11 w-11 items-center justify-center rounded-md text-umber hover:bg-black/5 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
        <Typography as="span" variant="label" color="light-bg" className="font-headline normal-case tracking-normal text-umber">
          Essência Cósmica
        </Typography>
      </header>

      <DialogPrimitive.Root open={isOpen} onOpenChange={(next) => setIsOpen(next)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 lg:hidden" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              menuButtonRef.current?.focus();
            }}
            className="fixed inset-y-0 left-0 z-50 flex h-dvh w-72 max-w-[85vw] flex-col border-r border-outline bg-surface shadow-lg lg:hidden"
          >
            <DialogPrimitive.Title className="sr-only">Menu de navegação</DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Fechar menu"
              className="absolute right-2 top-3 flex h-11 w-11 items-center justify-center rounded-md text-umber hover:bg-black/5 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </DialogPrimitive.Close>
            <nav aria-label="Menu do admin" className="flex min-h-0 flex-1 flex-col">
              <SidebarBody onNavigate={closeDrawer} onLogout={handleLogout} />
            </nav>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <nav
        aria-label="admin sidebar"
        className="hidden lg:flex w-64 min-h-screen bg-surface border-r border-outline flex-col"
      >
        <SidebarBody onLogout={handleLogout} />
      </nav>
    </>
  );
}
