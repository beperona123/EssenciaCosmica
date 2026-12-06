'use client';
import { useState, useEffect, useCallback } from 'react';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { AdminTable } from '@/features/admin/components/AdminTable';
import { AdminListCard } from '@/features/admin/components/AdminListCard';
import { StatusBadge } from '@/features/admin/components/StatusBadge';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { CategoryForm } from '@/features/admin/components/CategoryForm';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import { Button } from '@/reusable/ui/button';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';
import type { CategoryFormValues } from '@/features/admin/schemas/category.schema';
import {
  AdminCategory,
  createAdminCategory,
  fetchAdminCategories,
  updateAdminCategory,
} from '@/features/admin/hooks/useAdminCategories';

const COLUMNS = ['Nome', 'Ordem', 'Status', 'Ações'];

/** `null` = closed; `{ category: null }` = creating; `{ category }` = editing that one. */
type EditorState = { category: AdminCategory | null } | null;

/**
 * Admin-managed product categories (`product-categories`). No hard delete — a
 * category is retired via Desativar, and the API refuses to deactivate the
 * last active one (surfaced here as an error toast).
 */
export default function CategoriesListPage() {
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);

  const [editor, setEditor] = useState<EditorState>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<AdminCategory | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setIsError(false);
    try {
      setCategories(await fetchAdminCategories());
    } catch {
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching data on mount is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleSave = async (data: CategoryFormValues) => {
    if (!editor) return;
    setIsSaving(true);
    try {
      if (editor.category) {
        await updateAdminCategory(editor.category.id, data);
        appToast.success('Categoria atualizada com sucesso.');
      } else {
        await createAdminCategory(data);
        appToast.success('Categoria criada com sucesso.');
      }
      setEditor(null);
      void load();
    } catch (err: unknown) {
      appToast.error(err instanceof Error ? err.message : 'Erro ao salvar categoria.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleConfirm = async () => {
    if (!toggleTarget) return;
    setIsToggling(true);
    try {
      await updateAdminCategory(toggleTarget.id, { isActive: !toggleTarget.isActive });
      appToast.success(`Categoria ${toggleTarget.isActive ? 'desativada' : 'ativada'} com sucesso.`);
      void load();
    } catch (err: unknown) {
      appToast.error(err instanceof Error ? err.message : 'Erro ao atualizar categoria.');
    } finally {
      setToggleTarget(null);
      setIsToggling(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Categorias"
        actionLabel="+ Nova Categoria"
        onAction={() => setEditor({ category: null })}
      />

      <div className="bg-surface rounded-lg border border-umber shadow-sm overflow-hidden">
        <AdminTable<AdminCategory>
          columns={COLUMNS}
          data={categories}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhuma categoria cadastrada."
          onRetry={load}
          renderRow={(item) => (
            <TableRow key={item.id} className="hover:bg-surface-container/30">
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
                  {item.name}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {String(item.sortOrder)}
                </Typography>
              </TableCell>
              <TableCell>
                <StatusBadge status={item.isActive ? 'active' : 'inactive'} />
              </TableCell>
              <TableCell>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-umber"
                    onClick={() => setEditor({ category: item })}
                  >
                    <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                      Editar
                    </Typography>
                  </Button>
                  <Button
                    variant={item.isActive ? 'destructive' : 'success'}
                    size="sm"
                    onClick={() => setToggleTarget(item)}
                  >
                    {item.isActive ? 'Desativar' : 'Ativar'}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )}
          renderMobileCard={(item) => (
            <AdminListCard
              key={item.id}
              title={item.name}
              badge={<StatusBadge status={item.isActive ? 'active' : 'inactive'} />}
              fields={[{ label: 'Ordem', value: String(item.sortOrder) }]}
              actions={
                <>
                  <Button variant="outline" size="sm" className="min-h-11 border-umber" onClick={() => setEditor({ category: item })}>
                    <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                      Editar
                    </Typography>
                  </Button>
                  <Button
                    variant={item.isActive ? 'destructive' : 'success'}
                    size="sm"
                    className="min-h-11"
                    onClick={() => setToggleTarget(item)}
                  >
                    {item.isActive ? 'Desativar' : 'Ativar'}
                  </Button>
                </>
              }
            />
          )}
        />
      </div>

      <FeedbackModal
        isOpen={!!editor}
        onClose={() => setEditor(null)}
        title={editor?.category ? 'Editar categoria' : 'Nova categoria'}
        type="custom"
      >
        {editor && (
          <CategoryForm
            key={editor.category?.id ?? 'new'}
            initialData={editor.category ?? undefined}
            onSubmit={handleSave}
            onCancel={() => setEditor(null)}
            isLoading={isSaving}
          />
        )}
      </FeedbackModal>

      <ConfirmDialog
        isOpen={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggleConfirm}
        title={toggleTarget?.isActive ? 'Desativar categoria?' : 'Ativar categoria?'}
        description={
          toggleTarget?.isActive
            ? 'A categoria deixará de aparecer ao criar ou editar produtos. Produtos já associados a ela a mantêm.'
            : 'A categoria voltará a ficar disponível para produtos.'
        }
        confirmText={isToggling ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
