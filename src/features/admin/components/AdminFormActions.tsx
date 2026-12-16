import React from 'react';

// Usa fixed (não sticky) abaixo de md porque <main> é overflow-auto; z-20 fica abaixo do drawer (z-50) e diálogos (z-100)
export function AdminFormActions({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-testid="admin-form-actions"
      className="fixed inset-x-0 bottom-0 z-20 flex flex-wrap gap-3 border-t border-outline bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:z-auto md:border-0 md:bg-transparent md:p-0 [&>button]:flex-1 md:[&>button]:flex-none"
    >
      {children}
    </div>
  );
}
