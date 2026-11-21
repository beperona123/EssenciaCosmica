"use client";

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Typography } from '@/reusable/ui/typography';
import { cn } from '@/lib/utils';
import { Button } from '@/reusable/ui/button';

/** Each `/perfil` section's own URL (profile "Each profile section has its own URL"). */
export const PROFILE_PATHS = {
  personalData: '/perfil/dados',
  orders: '/perfil/pedidos',
  security: '/perfil/seguranca',
  addresses: '/perfil/enderecos',
} as const;

interface ProfileSidebarProps {
  firstName: string;
  /**
   * Called instead of following a menu link, with its URL — so the host can
   * run the unsaved-changes guard first. The links stay real `<a href>`s, so
   * opening one in a new tab still works.
   */
  onNavigate: (href: string) => void;
  onLogoutClick: () => void;
  authProvider?: string;
}

export function ProfileSidebar({
  firstName,
  onNavigate,
  onLogoutClick,
  authProvider
}: ProfileSidebarProps) {
  const pathname = usePathname();
  const menuItems = [
    { href: PROFILE_PATHS.personalData, label: 'Dados pessoais' },
    { href: PROFILE_PATHS.orders, label: 'Meus Pedidos' },
    ...(authProvider !== 'GOOGLE' ? [{ href: PROFILE_PATHS.security, label: 'Segurança' }] : []),
    { href: PROFILE_PATHS.addresses, label: 'Endereços' },
  ];

  return (
    <aside className="lg:w-[200px] 2xl:w-[350px] shrink-0 flex flex-col gap-4 px-4 2xl:px-8 pb-4 lg:py-12 border-b md:border-b-0 lg:border-r lg:border-outline/10">
      <div className="w-full flex justify-center lg:justify-start px-2">
        <Typography variant="sidebarMenuHeader" color="light-bg">
          Olá, {firstName}!
        </Typography>
      </div>

      <nav className="grid grid-cols-2 sm:grid-cols-4 lg:flex lg:flex-col gap-2">
        {menuItems.map((item) => {
          // An order page (`/perfil/pedidos/<id>`) belongs to "Meus Pedidos".
          const isSelected = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isSelected ? 'page' : undefined}
              onClick={(event) => {
                // Modified clicks (new tab/window) keep the browser's default.
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                event.preventDefault();
                onNavigate(item.href);
              }}
              className={cn(
                "px-3 py-3 rounded-lg transition-all w-full text-center lg:text-left cursor-pointer",
                isSelected ? "bg-black/5" : "hover:bg-black/5"
              )}
            >
              <Typography variant="sidebarMenuLink" color="light-bg">
                {item.label}
              </Typography>
            </Link>
          );
        })}
      </nav>

      <div className="w-full hidden lg:block flex flex-col justify-center lg:justify-start mt-auto pt-6 border-t border-black/10">
        <Button
          onClick={onLogoutClick}
          variant="destructive"
          size="lg"
        >
          Sair da conta
        </Button>
      </div>
    </aside >
  );
}
