"use client";

import React from 'react';
import { Typography } from '@/reusable/ui/typography';
import { cn } from '@/lib/utils';

export type ProfileSection = 'personal_data' | 'security' | 'addresses';

interface ProfileSidebarProps {
  firstName: string;
  currentSection: ProfileSection;
  onSelectSection: (section: ProfileSection) => void;
  onLogoutClick: () => void;
}

export function ProfileSidebar({
  firstName,
  currentSection,
  onSelectSection,
  onLogoutClick
}: ProfileSidebarProps) {
  const menuItems = [
    { id: 'personal_data', label: 'Dados pessoais' },
    { id: 'security', label: 'Segurança' },
    { id: 'addresses', label: 'Endereços' },
  ] as const;

  return (
    <aside className="w-full lg:w-[250px] shrink-0 flex flex-col gap-6 px-4 py-8 lg:py-12 border-b lg:border-b-0 lg:border-r border-black/10 h-full">
      <div className="px-2">
        <Typography variant="sidebarMenuHeader" color="light-bg">
          Olá, {firstName}!
        </Typography>
      </div>

      <nav className="flex flex-col gap-2">
        {menuItems.map((item) => {
          const isSelected = currentSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectSection(item.id)}
              className={cn(
                "px-3 py-3 rounded-lg transition-all text-left w-full cursor-pointer",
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

      <div className="mt-auto pt-6 border-t border-black/10">
        <button
          onClick={onLogoutClick}
          className="px-3 py-3 rounded-lg hover:bg-error-container/20 transition-all text-left w-full cursor-pointer group"
        >
          <Typography variant="sidebarMenuLink" color="light-bg" className="text-error">
            Sair da conta
          </Typography>
        </button>
      </div>
    </aside>
  );
}
