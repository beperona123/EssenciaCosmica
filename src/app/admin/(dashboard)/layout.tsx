import React from 'react';
import { AdminSidebar } from '@/features/admin/components/AdminSidebar';
import '@/features/admin/admin-touch.css';

// admin-layout-legibility AD1: no top bar on desktop (its near-white "Painel Admin" read at
// about 1.2:1); each page's AdminPageHeader carries the title. The content sits
// on the admin's near-white surface token, not a palette grey.
// admin-mobile-shell-and-lists: below lg the sidebar renders a slim top bar with a
// menu button above the content (column); from lg it is the fixed side column (row).
// admin-mobile-detail-and-forms: `data-admin` scopes admin-touch.css (44 px controls, 14 px text).
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-admin className="flex min-h-screen flex-col bg-surface lg:flex-row">
      <AdminSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <main className="p-4 lg:p-6 flex-1 bg-surface overflow-auto">{children}</main>
      </div>
    </div>
  );
}
