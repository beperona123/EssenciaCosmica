import React from 'react';

/**
 * Action bar of an admin form. Below `md` it is pinned to the bottom of the screen so the
 * save button is always reachable on a phone, with a spacer in the flow so it never covers
 * the last field; from `md` it is a plain row under the form. `z-20` keeps it over the page
 * content and under the mobile drawer (z-50) and the dialogs (z-100). `fixed` rather than
 * `sticky`: `<main>` is an `overflow-auto` container that never scrolls, so a sticky bar
 * would stay glued to the end of the form.
 */
export function AdminFormActions({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div aria-hidden="true" data-testid="admin-form-actions-spacer" className="h-24 md:hidden" />
      <div
        data-testid="admin-form-actions"
        className="fixed inset-x-0 bottom-0 z-20 flex flex-wrap gap-3 border-t border-outline bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:z-auto md:border-0 md:bg-transparent md:p-0 [&>button]:flex-1 md:[&>button]:flex-none"
      >
        {children}
      </div>
    </>
  );
}
