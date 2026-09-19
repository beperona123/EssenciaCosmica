import React from 'react';
import { AdminSidebar } from '@/features/admin/components/AdminSidebar';
import { Typography } from '@/reusable/ui/typography';

// The admin panel is auth-gated and client-driven (search params, live data);
// never statically prerendered.
export const dynamic = 'force-dynamic';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-surface">
      <AdminSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <header
          aria-label="admin header"
          className="h-14 border-b border-outline flex items-center px-6 bg-surface shrink-0"
        >
          <div className="ml-auto flex items-center gap-3">
            <Typography
              as="span"
              variant="body"
              color="light-bg"
              className="text-xs text-on-surface opacity-50 uppercase tracking-widest"
            >
              Painel Admin
            </Typography>
          </div>
        </header>
        <main className="p-6 flex-1 bg-gray-50 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
