"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/reusable/ui/button';
import { Typography } from '@/reusable/ui/typography';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';

/**
 * A block of saved data with two visible states (`profile-field-edit-state`):
 * view — values as read-only text — and edit — a secondary rail down the left
 * edge, an "Editando …" heading, lifted inputs and explicit save/cancel.
 * Cancelling with unsaved changes asks before discarding them.
 */

const DISCARD_TITLE = 'Descartar alterações?';
const DISCARD_MESSAGE = 'As alterações que você fez ainda não foram salvas.';

const FIRST_EDITABLE_FIELD =
  'input:not([readonly]):not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([readonly]):not([disabled])';

// ── Guard: one section edits at a time; leaving a dirty one asks first ──────

interface GuardEntry {
  isEditing: boolean;
  isDirty: boolean;
  discard: () => void;
}

interface EditingGuardValue {
  register: (id: string, entry: GuardEntry) => void;
  unregister: (id: string) => void;
  guard: (action: () => void, exceptId?: string) => void;
}

const EditingGuardContext = createContext<EditingGuardValue | null>(null);

function preventUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  // Legacy browsers only show the prompt when returnValue is set.
  event.returnValue = '';
}

export function EditingGuardProvider({ children }: { children: React.ReactNode }) {
  const entries = useRef(new Map<string, GuardEntry>());
  const [isAnyDirty, setIsAnyDirty] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);

  const refreshDirty = useCallback(() => {
    setIsAnyDirty([...entries.current.values()].some((e) => e.isEditing && e.isDirty));
  }, []);

  const register = useCallback((id: string, entry: GuardEntry) => {
    entries.current.set(id, entry);
    refreshDirty();
  }, [refreshDirty]);

  const unregister = useCallback((id: string) => {
    entries.current.delete(id);
    refreshDirty();
  }, [refreshDirty]);

  const guard = useCallback((action: () => void, exceptId?: string) => {
    const others = [...entries.current].filter(([id, e]) => id !== exceptId && e.isEditing);
    const proceed = () => {
      others.forEach(([, e]) => e.discard());
      action();
    };
    if (others.some(([, e]) => e.isDirty)) {
      setPending(() => proceed);
    } else {
      proceed();
    }
  }, []);

  useEffect(() => {
    if (!isAnyDirty) return;
    window.addEventListener('beforeunload', preventUnload);
    return () => window.removeEventListener('beforeunload', preventUnload);
  }, [isAnyDirty]);

  const value = useMemo(() => ({ register, unregister, guard }), [register, unregister, guard]);

  return (
    <EditingGuardContext.Provider value={value}>
      {children}
      <FeedbackModal
        isOpen={pending !== null}
        onClose={() => setPending(null)}
        title={DISCARD_TITLE}
        message={DISCARD_MESSAGE}
        confirmText="Descartar"
        cancelText="Continuar editando"
        destructive
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const run = pending;
          setPending(null);
          run?.();
        }}
      />
    </EditingGuardContext.Provider>
  );
}

/**
 * Runs `action` once no other section holds unsaved changes — straight away
 * when none do, after a discard confirmation otherwise. Outside an
 * `EditingGuardProvider` it just runs the action.
 */
export function useEditingGuard() {
  const ctx = useContext(EditingGuardContext);
  return useCallback(
    (action: () => void) => (ctx ? ctx.guard(action) : action()),
    [ctx],
  );
}

// ── The section itself ───────────────────────────────────────────────────────

interface EditableSectionContextValue {
  isEditing: boolean;
  /** Spread on each field: the input variant and `readOnly` for the state. */
  fieldProps: { variant: 'editOnLight' | 'readOnlyView'; readOnly: boolean };
  requestCancel: () => void;
}

const EditableSectionContext = createContext<EditableSectionContextValue>({
  isEditing: true,
  fieldProps: { variant: 'editOnLight', readOnly: false },
  requestCancel: () => {},
});

export function useEditableSection() {
  return useContext(EditableSectionContext);
}

export interface EditableSectionProps {
  /** Unique per page; used by the guard. */
  id: string;
  /** Heading in view, e.g. "Dados pessoais". */
  title: string;
  /** Heading in edit, e.g. "Editando dados pessoais". Defaults to `title`. */
  editingTitle?: string;
  /** Visible text and name of the "Editar" button at the bottom; must start with "Editar". */
  editLabel?: string;
  description?: React.ReactNode;
  isEditing: boolean;
  onEditingChange: (isEditing: boolean) => void;
  isDirty: boolean;
  /** Restore the saved values (e.g. `form.reset()`). */
  onDiscard: () => void;
  /** Off for forms that are always editing and titled by their container. */
  showHeader?: boolean;
  className?: string;
  children: React.ReactNode;
}

function EditableSectionRoot({
  id,
  title,
  editingTitle,
  editLabel,
  description,
  isEditing,
  onEditingChange,
  isDirty,
  onDiscard,
  showHeader = true,
  className,
  children,
}: EditableSectionProps) {
  const guardCtx = useContext(EditingGuardContext);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false);

  // The latest callbacks, so the guard registration doesn't churn on every render.
  const callbacks = useRef({ onDiscard, onEditingChange });
  useEffect(() => {
    callbacks.current = { onDiscard, onEditingChange };
  });

  const discard = useCallback(() => {
    callbacks.current.onDiscard();
    callbacks.current.onEditingChange(false);
  }, []);

  useEffect(() => {
    if (!guardCtx) return;
    guardCtx.register(id, { isEditing, isDirty, discard });
  }, [guardCtx, id, isEditing, isDirty, discard]);

  useEffect(() => {
    if (!guardCtx) return;
    return () => guardCtx.unregister(id);
  }, [guardCtx, id]);

  useEffect(() => {
    if (!isEditing) return;
    containerRef.current?.querySelector<HTMLElement>(FIRST_EDITABLE_FIELD)?.focus();
  }, [isEditing]);

  const startEditing = () => {
    const start = () => onEditingChange(true);
    if (guardCtx) guardCtx.guard(start, id);
    else start();
  };

  const requestCancel = useCallback(() => {
    if (isDirty) setIsConfirmingDiscard(true);
    else discard();
  }, [isDirty, discard]);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape' || !isEditing || isConfirmingDiscard) return;
    // Keep the Escape from also dismissing an enclosing dialog.
    event.stopPropagation();
    requestCancel();
  };

  const contextValue = useMemo<EditableSectionContextValue>(
    () => ({
      isEditing,
      fieldProps: isEditing
        ? { variant: 'editOnLight', readOnly: false }
        : { variant: 'readOnlyView', readOnly: true },
      requestCancel,
    }),
    [isEditing, requestCancel],
  );

  return (
    <EditableSectionContext.Provider value={contextValue}>
      {/* Escape/Enter from any field inside bubble up to this one handler; the
          fields themselves are the interactive elements. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div
        ref={containerRef}
        data-testid={`editable-section-${id}`}
        data-editing={isEditing ? 'true' : 'false'}
        onKeyDown={handleKeyDown}
        className={cn('relative flex flex-col gap-6 lg:pl-6', className)}
      >
        <span
          aria-hidden="true"
          className={cn(
            'absolute -left-3 lg:left-0 top-0 bottom-0 w-[3px] rounded-full bg-secondary transition-opacity duration-150 motion-reduce:transition-none',
            isEditing ? 'opacity-100' : 'opacity-0',
          )}
        />

        {showHeader && (
          <div className="flex items-start gap-4">
            <div className="flex flex-col gap-2">
              <Typography as="h2" variant="h3" color="light-bg">
                {isEditing ? (editingTitle ?? title) : title}
              </Typography>
              {description && (
                <Typography variant="body" color="light-bg">
                  {description}
                </Typography>
              )}
            </div>
          </div>
        )}

        {children}

        {/* Where "Salvar alterações" sits in edit: each state's main action in one place. */}
        {!isEditing && editLabel && (
          <Button
            type="button"
            variant="modal"
            size="modal"
            onClick={startEditing}
            className="focus-visible:ring-secondary"
          >
            <Pencil aria-hidden="true" />
            {editLabel}
          </Button>
        )}
      </div>

      <FeedbackModal
        isOpen={isConfirmingDiscard}
        onClose={() => setIsConfirmingDiscard(false)}
        title={DISCARD_TITLE}
        message={DISCARD_MESSAGE}
        confirmText="Descartar"
        cancelText="Continuar editando"
        destructive
        onCancel={() => setIsConfirmingDiscard(false)}
        onConfirm={() => {
          setIsConfirmingDiscard(false);
          discard();
        }}
      />
    </EditableSectionContext.Provider>
  );
}

interface EditableSectionActionsProps {
  saveLabel: string;
  isSaving?: boolean;
  /** For forms with nowhere to go back to. */
  hideCancel?: boolean;
  className?: string;
}

/** "Salvar" (submits the enclosing form) and "Cancelar" — shown only in edit. */
function EditableSectionActions({ saveLabel, isSaving, hideCancel, className }: EditableSectionActionsProps) {
  const { isEditing, requestCancel } = useEditableSection();
  if (!isEditing) return null;

  return (
    <div className={cn('flex flex-wrap items-center gap-4 pt-2', className)}>
      <Button type="submit" variant="modal" size="modal" isLoading={isSaving}>
        {saveLabel}
      </Button>
      {!hideCancel && (
        <Button
          type="button"
          variant="ghost"
          onClick={requestCancel}
          className="text-umber underline-offset-4 hover:underline focus-visible:ring-secondary"
        >
          Cancelar
        </Button>
      )}
    </div>
  );
}

export const EditableSection = Object.assign(EditableSectionRoot, {
  Actions: EditableSectionActions,
});
