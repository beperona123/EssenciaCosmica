import React from 'react';
import { AdminSidebar } from '@/features/admin/components/AdminSidebar';

// admin-layout-legibility AD1: no top bar (its near-white "Painel Admin" read at
// about 1.2:1); each page's AdminPageHeader carries the title. The content sits
// on the admin's near-white surface token, not a palette grey.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-surface">
      <AdminSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <main className="p-6 flex-1 bg-surface overflow-auto">{children}</main>
      </div>
    </div>
  );
}
