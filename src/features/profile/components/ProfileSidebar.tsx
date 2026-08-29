"use client";

import React from 'react';
import { Typography } from '@/reusable/ui/typography';
import { cn } from '@/lib/utils';
import { Button } from '@/reusable/ui/button';

export type ProfileSection = 'personal_data' | 'orders' | 'security' | 'addresses';

interface ProfileSidebarProps {
  firstName: string;
  currentSection: ProfileSection;
  onSelectSection: (section: ProfileSection) => void;
  onLogoutClick: () => void;
  authProvider?: string;
}

export function ProfileSidebar({
  firstName,
  currentSection,
  onSelectSection,
  onLogoutClick,
  authProvider
}: ProfileSidebarProps) {
  const menuItems = [
    { id: 'personal_data', label: 'Dados pessoais' },
    { id: 'orders', label: 'Meus Pedidos' },
    ...(authProvider !== 'GOOGLE' ? [{ id: 'security', label: 'Redefinir Senha' } as const] : []),
    { id: 'addresses', label: 'Endereços' },
  ] as const;

  return (
    <aside className="lg:w-[200px] 2xl:w-[350px] shrink-0 flex flex-col gap-4 px-4 2xl:px-8 pb-4 lg:py-12 border-b md:border-b-0 lg:border-r lg:border-outline/10">
      <div className="w-full flex justify-center lg:justify-start px-2">
        <Typography variant="sidebarMenuHeader" color="light-bg">
          Olá, {firstName}!
        </Typography>
      </div>

      <nav className="flex flex-row lg:flex-col gap-2">
        {menuItems.map((item) => {
          const isSelected = currentSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectSection(item.id)}
              className={cn(
                "px-3 py-3 rounded-lg transition-all w-fit lg:w-full text-center lg:text-left w-full cursor-pointer",
                isSelected ? "bg-black/5" : "hover:bg-black/5"
              )}
            >
              <Typography variant="sidebarMenuLink" color="light-bg">
                {item.label}
              </Typography>
            </button>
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
